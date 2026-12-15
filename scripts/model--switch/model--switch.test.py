import importlib.machinery
import importlib.util
import os
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest
from unittest.mock import patch


HELPER = Path(__file__).resolve().parents[2] / "server" / "usr" / "local" / "sbin" / "llama-model-switch"
# The helper has no .py suffix (it is installed under that exact name), so give importlib the loader.
spec = importlib.util.spec_from_loader("model_switch", importlib.machinery.SourceFileLoader("model_switch", str(HELPER)))
switch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(switch)

RUNNER = """#!/usr/bin/env bash
set -euo pipefail
export XEN_MODEL=/models/xenithium/qwen38-27b-w4a16
export XEN_SERVED_NAME=qwen38-27b-w4a16
export XEN_TP=1
export XEN_SLOTS=1
export XEN_CONTEXT=65536
export XEN_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export XEN_CONTEXT="$1"; fi
exec /models/Xenithium/scripts/start-server.sh "$@""
"""


class ServerPathsTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.patch(switch, "Path", side_effect=self.local)

    def patch(self, target: object, name: str, **kwargs) -> None:
        patcher = patch.object(target, name, **kwargs)
        patcher.start()
        self.addCleanup(patcher.stop)

    def local(self, value: str) -> Path:
        if str(value).startswith("/models"):
            return self.root / "models" / str(value)[len("/models/") :]
        if str(value).startswith("/etc/systemd/system"):
            return self.root / str(value)[len("/etc/systemd/system/") :]
        return Path(value)

    def install_runner(self, tag: str = "qwen38-27b-w4a16", text: str = RUNNER) -> Path:
        runner = self.root / "models" / "Xenithium" / f"run-{tag}.sh"
        runner.parent.mkdir(parents=True, exist_ok=True)
        runner.write_text(text)
        runner.chmod(0o755)
        (self.root / "models" / "xenithium" / "qwen38-27b-w4a16").mkdir(parents=True, exist_ok=True)
        unit = self.root / "xenithium.service"
        unit.write_text("ExecStart=/models/Xenithium/run-xenithium.sh\n")
        return unit

    def run_select(self, args: list[str]) -> None:
        self.patch(switch, "units", return_value=["xenithium.service"])
        self.patch(switch, "unit_state", return_value=True)
        self.patch(switch, "service")
        self.patch(switch, "wait_service")
        self.patch(switch, "install_unit", side_effect=lambda path, content: path.write_text(content))
        self.patch(sys, "stdout", new=StringIO())
        switch.select("xenithium", args)


class XenithiumSwitchTest(ServerPathsTest):
    def test_switch_points_the_unit_at_the_installed_runner(self):
        unit = self.install_runner()
        self.run_select(["qwen38-27b-w4a16"])
        self.assertIn(f"ExecStart={self.root / 'models/Xenithium/run-qwen38-27b-w4a16.sh'} 65536", unit.read_text())

    def test_a_runner_default_off_the_ladder_is_refused_with_guidance(self):
        self.install_runner(text=RUNNER.replace("export XEN_CONTEXT=65536\n", "export XEN_CONTEXT=49152\n"))
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen38-27b-w4a16"])
        self.assertIn("context must be one of 32768, 65536, 131072, 262144", str(raised.exception))
        self.assertIn("runner default is 49152", str(raised.exception))

    def test_another_listed_context_reaches_the_unit_as_a_runner_argument(self):
        unit = self.install_runner()
        self.run_select(["qwen38-27b-w4a16", "131072"])
        self.assertIn(f"run-qwen38-27b-w4a16.sh 131072", unit.read_text())
        self.assertNotIn("131072 131072", unit.read_text())

    def test_a_context_above_the_runner_ceiling_is_refused(self):
        self.install_runner()
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen38-27b-w4a16", "262144"])
        self.assertIn("serves up to 131072 tokens", str(raised.exception))

    def test_an_off_ladder_context_is_refused(self):
        self.install_runner()
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen38-27b-w4a16", "49152"])
        self.assertIn("context must be one of 32768, 65536, 131072, 262144", str(raised.exception))

    def test_a_runner_without_a_ceiling_serves_only_its_own_context(self):
        self.install_runner(text=RUNNER.replace("export XEN_MAX_CONTEXT=131072\n", ""))
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen38-27b-w4a16", "131072"])
        self.assertIn("serves up to 65536 tokens", str(raised.exception))

    def test_a_missing_runner_names_the_file_to_install(self):
        self.install_runner()
        with self.assertRaises(FileNotFoundError) as raised:
            self.run_select(["flint-int4"])
        self.assertIn("run-flint-int4.sh", str(raised.exception))

    def test_a_runner_tag_cannot_escape_the_models_folder(self):
        self.install_runner()
        with self.assertRaises(ValueError):
            self.run_select(["../../etc/passwd"])


XESERVE_RUNNER = """#!/usr/bin/env bash
set -euo pipefail
export XES_MODEL=/models/xe-serve/models/Qwen4-35B-A3B-exl3-3.65
export XES_SERVED_NAME=qwen4-35b-exl3-3.65
export XES_CONTEXT=65536
export XES_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export XES_CONTEXT="$1"; fi
exec /home/ai/.local/bin/xe-serve serve --model "$XES_MODEL" --port 8080
"""


class XeServeSwitchTest(ServerPathsTest):
    def install(self, text: str = XESERVE_RUNNER, tag: str = "qwen4-35b-exl3-3.65", checkpoint: bool = True,
                exec_start: str = "ExecStart=/models/xe-serve/run-some-other-runner.sh\n") -> Path:
        runner = self.root / "models" / "xe-serve" / f"run-{tag}.sh"
        runner.parent.mkdir(parents=True, exist_ok=True)
        runner.write_text(text)
        runner.chmod(0o755)
        if checkpoint:
            (self.root / "models" / "xe-serve" / "models" / "Qwen4-35B-A3B-exl3-3.65").mkdir(parents=True, exist_ok=True)
        unit = self.root / "xe-serve.service"
        unit.write_text(exec_start)
        return unit

    def run_select(self, args: list[str]) -> None:
        self.patch(switch, "units", return_value=["xe-serve.service"])
        self.patch(switch, "unit_state", return_value=True)
        self.patch(switch, "service")
        self.patch(switch, "wait_service")
        self.patch(switch, "install_unit", side_effect=lambda path, content: path.write_text(content))
        self.patch(sys, "stdout", new=StringIO())
        switch.select("xe-serve", args)

    def test_switch_points_the_unit_at_the_installed_runner(self):
        unit = self.install()
        self.run_select(["qwen4-35b-exl3-3.65"])
        self.assertIn(f"ExecStart={self.root / 'models/xe-serve/run-qwen4-35b-exl3-3.65.sh'} 65536", unit.read_text())

    def test_a_unit_that_already_carries_a_context_is_rewritten(self):
        # 2026-12-15: the first runner was created by hand with its context in ExecStart, and the hand-written unit
        # kept it, so the rewrite matched nothing and every switch died with "has no runner ExecStart".
        unit = self.install(exec_start="ExecStart=/models/xe-serve/run-qwen4-35b-exl3-3.65.sh 65536\n")
        self.run_select(["qwen4-35b-exl3-3.65", "131072"])
        self.assertIn(f"ExecStart={self.root / 'models/xe-serve/run-qwen4-35b-exl3-3.65.sh'} 131072", unit.read_text())
        self.assertNotIn(" 65536", unit.read_text())

    def test_a_runner_default_off_the_ladder_is_refused_with_guidance(self):
        self.install(text=XESERVE_RUNNER.replace("export XES_CONTEXT=65536\n", "export XES_CONTEXT=49152\n"))
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen4-35b-exl3-3.65"])
        self.assertIn("runner default is 49152", str(raised.exception))

    def test_a_context_above_the_runner_ceiling_is_refused(self):
        self.install()
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen4-35b-exl3-3.65", "262144"])
        self.assertIn("XES_MAX_CONTEXT", str(raised.exception))

    def test_a_missing_runner_names_the_install_guide(self):
        self.install()
        (self.root / "models" / "xe-serve" / "run-qwen4-35b-exl3-3.65.sh").unlink()
        with self.assertRaises(FileNotFoundError) as raised:
            self.run_select(["qwen4-35b-exl3-3.65"])
        self.assertIn("content/code_generation/INSTALL.md", str(raised.exception))

    def test_a_runner_without_a_checkpoint_is_refused(self):
        self.install(checkpoint=False)
        with self.assertRaises(FileNotFoundError):
            self.run_select(["qwen4-35b-exl3-3.65"])

    def test_a_runner_tag_cannot_escape_the_models_folder(self):
        self.install()
        with self.assertRaises(ValueError):
            self.run_select(["../../etc/passwd"])


ARCIS_RUNNER = """#!/usr/bin/env bash
set -euo pipefail
export ARCIS_REPO=urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ
export ARCIS_CACHE=/models/.hf-cache/hub/models--urakozz--Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ
export ARCIS_SERVED_NAME=qwen4-35b-w4a16
export ARCIS_CONTEXT=32768
export ARCIS_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export ARCIS_CONTEXT="$1"; fi
exec docker run --rm -p 8080:8000 urakozz/intel-arc-inference-server:1.9.1 "$ARCIS_REPO" --max-len "$ARCIS_CONTEXT"
"""


class ArcisSwitchTest(ServerPathsTest):
    def install(self, text: str = ARCIS_RUNNER, tag: str = "qwen4-35b-w4a16", checkpoint: bool = True,
                exec_start: str = "ExecStart=/models/arcis/run-qwen4-35b-w4a16.sh\n") -> Path:
        runner = self.root / "models" / "arcis" / f"run-{tag}.sh"
        runner.parent.mkdir(parents=True, exist_ok=True)
        runner.write_text(text)
        runner.chmod(0o755)
        if checkpoint:
            (self.root / "models" / ".hf-cache" / "hub" / "models--urakozz--Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ").mkdir(
                parents=True, exist_ok=True)
        unit = self.root / "arcis.service"
        unit.write_text(exec_start)
        return unit

    def run_select(self, args: list[str]) -> None:
        self.patch(switch, "units", return_value=["arcis.service"])
        self.patch(switch, "unit_state", return_value=True)
        self.patch(switch, "service")
        self.patch(switch, "wait_service")
        self.patch(switch, "install_unit", side_effect=lambda path, content: path.write_text(content))
        self.patch(sys, "stdout", new=StringIO())
        switch.select("arcis", args)

    def test_switch_points_the_unit_at_the_installed_runner(self):
        unit = self.install()
        self.run_select(["qwen4-35b-w4a16"])
        self.assertIn(f"ExecStart={self.root / 'models/arcis/run-qwen4-35b-w4a16.sh'} 32768", unit.read_text())

    def test_a_unit_that_already_carries_a_context_is_rewritten(self):
        # Same trap as xe-serve: the hand-written unit keeps the context of the last switch, so the rewrite has to
        # match the form with the number on it as well as the bare one.
        unit = self.install(exec_start="ExecStart=/models/arcis/run-qwen4-35b-w4a16.sh 32768\n")
        self.run_select(["qwen4-35b-w4a16", "131072"])
        self.assertIn(f"ExecStart={self.root / 'models/arcis/run-qwen4-35b-w4a16.sh'} 131072", unit.read_text())
        self.assertNotIn(" 32768", unit.read_text())

    def test_a_context_above_the_runner_ceiling_is_refused(self):
        self.install()
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen4-35b-w4a16", "262144"])
        self.assertIn("ARCIS_MAX_CONTEXT", str(raised.exception))

    def test_a_runner_default_off_the_ladder_is_refused_with_guidance(self):
        self.install(text=ARCIS_RUNNER.replace("export ARCIS_CONTEXT=32768\n", "export ARCIS_CONTEXT=49152\n"))
        with self.assertRaises(ValueError) as raised:
            self.run_select(["qwen4-35b-w4a16"])
        self.assertIn("runner default is 49152", str(raised.exception))

    def test_a_missing_runner_names_the_install_guide(self):
        self.install()
        (self.root / "models" / "arcis" / "run-qwen4-35b-w4a16.sh").unlink()
        with self.assertRaises(FileNotFoundError) as raised:
            self.run_select(["qwen4-35b-w4a16"])
        self.assertIn("content/code_generation/INSTALL.md", str(raised.exception))

    def test_a_runner_without_a_downloaded_checkpoint_is_refused(self):
        # The engine never downloads: a switch that starts an empty cache would only burn a load cycle.
        self.install(checkpoint=False)
        with self.assertRaises(FileNotFoundError):
            self.run_select(["qwen4-35b-w4a16"])

    def test_the_id_printed_after_a_switch_is_the_one_the_server_serves(self):
        # The client writes MODEL_ID into .env and the VS Code provider, so printing the runner's guess would leave
        # every request asking for a model the engine does not list.
        self.install()
        with patch.object(switch, "units", return_value=["arcis.service"]), patch.object(
            switch, "unit_state", return_value=True
        ), patch.object(switch, "service"), patch.object(
            switch, "install_unit", side_effect=lambda path, content: path.write_text(content)
        ), patch.object(
            switch, "wait_service", return_value="urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ"
        ), patch.object(sys, "stdout", StringIO()):
            switch.select("arcis", ["qwen4-35b-w4a16"])
            printed = sys.stdout.getvalue()
        self.assertIn("MODEL_ID=urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ", printed)
        self.assertNotIn("MODEL_ID=qwen4-35b-w4a16", printed)

    def test_a_runner_tag_cannot_escape_the_models_folder(self):
        self.install()
        with self.assertRaises(ValueError):
            self.run_select(["../../etc/passwd"])


class ServiceMapTest(unittest.TestCase):
    def test_the_removed_arc_lab_engine_is_not_in_the_service_map(self):
        # Its unit and weights were deleted on 2026-12-14; a stale key would start a unit that is gone.
        self.assertNotIn("arc-lab", switch.SERVICES)
        self.assertNotIn("arc-llm-lab.service", switch.SERVICES.values())

    def test_arcis_is_in_the_service_map(self):
        # 2026-12-15: urakozz/intel-arc-inference-server joins the one-port-at-a-time set as "arcis".
        self.assertEqual(switch.SERVICES["arcis"], "arcis.service")


class ReadinessTest(unittest.TestCase):
    def test_xenithium_is_ready_once_its_model_list_names_it(self):
        # Its /health is a bare 200 with no body; a second urlopen call would exhaust this one-element list.
        with patch.object(switch, "unit_state", return_value=True), patch.object(
            switch, "urlopen", side_effect=[BytesIO(b'{"data":[{"id":"qwen38-27b-w4a16"}]}')]
        ) as opened:
            self.assertEqual(switch.wait_service("xenithium", "qwen38-27b-w4a16", 5), "qwen38-27b-w4a16")
        self.assertEqual(opened.call_count, 1)

    def test_xe_serve_is_ready_once_its_model_list_names_it(self):
        # It has no /health at all, so the listing is the whole check and must be the only request made.
        with patch.object(switch, "unit_state", return_value=True), patch.object(
            switch, "urlopen", side_effect=[BytesIO(b'{"data":[{"id":"qwen4-35b-exl3-3.65"}]}')]
        ) as opened:
            self.assertEqual(switch.wait_service("xe-serve", "qwen4-35b-exl3-3.65", 5), "qwen4-35b-exl3-3.65")
        self.assertEqual(opened.call_count, 1)

    def test_arcis_is_ready_on_its_own_health_id_and_serves_that_id(self):
        # 2026-12-15: b70-serve names the model after the repo id it was started with, so the runner's served name is
        # never in /v1/models. Health carries the id; the listing only has to agree with it.
        with patch.object(switch, "unit_state", return_value=True), patch.object(
            switch, "urlopen",
            side_effect=[BytesIO(b'{"status":"ok","model":"urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ"}'),
                         BytesIO(b'{"data":[{"id":"urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ"}]}')],
        ) as opened:
            self.assertEqual(
                switch.wait_service("arcis", "qwen4-35b-w4a16", 5), "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ")
        self.assertEqual(opened.call_count, 2)
        self.assertEqual(opened.call_args_list[0].args[0], "http://127.0.0.1:8080/health")

    def test_arcis_keeps_waiting_when_health_names_a_model_the_listing_does_not_carry(self):
        # A stale process answering on the port must not be taken for the model this switch asked for.
        served = BytesIO(b'{"status":"ok","model":"something-else"}')
        listed = BytesIO(b'{"data":[{"id":"other"}]}')
        with patch.object(switch, "unit_state", return_value=True), patch.object(
            switch, "urlopen", side_effect=[served, listed]
        ), patch.object(switch.time, "sleep", side_effect=TimeoutError("still waiting for the model")):
            with self.assertRaises(TimeoutError):
                switch.wait_service("arcis", "qwen4-35b-w4a16", 5)


class StrataTagTest(unittest.TestCase):
    def test_strata_accepts_installed_and_context_variant_tags(self):
        for tag in ("coder-iq1_m-ctx32768", "inkling-2-mini-sq-20", "qwen4-ud-q4_k_xl", "qwen4-ud-q4_k_xl-ctx131072", "coder-iq1_m-ctx262144"):
            self.assertIsNotNone(switch.TAG.fullmatch(tag))
        self.assertIsNone(switch.TAG.fullmatch("coder-iq1_m-ctx12345"))
        self.assertIsNone(switch.TAG.fullmatch("coder-iq1_m-ctx49152"))


class LlamaProfileTest(unittest.TestCase):
    UNIT = (
        "[Service]\n"
        "ExecStart=/usr/bin/docker run --rm --device /dev/dri -p 8001:8000 ghcr.io/ggml-org/llama.cpp:server-intel"
        " -m /models/old.gguf --host 0.0.0.0 --port 8000 --n-gpu-layers 999 --ctx-size 32768"
        " --cache-type-k q8_0 --jinja\n"
    )

    def test_a_profile_adds_the_qwen4_flags_once(self):
        updated = switch.replace_unit(self.UNIT, "unsloth__Qwen4.gguf", 65536, False, None, "-", "qwen4")
        self.assertEqual(updated.count("--load-mode mmap"), 1)
        self.assertIn("-ot per_layer_token_embd=CPU", updated)
        self.assertIn("--ctx-size 65536", updated)
        self.assertNotIn("--moe-cache-mib", updated)

    def test_a_stale_profile_flag_is_replaced_not_duplicated(self):
        staged = switch.replace_unit(self.UNIT, "new.gguf", 32768, True, None, "temperature=1", "qwen4-moe-cache")
        self.assertIn("--moe-cache-mib 4096", staged)
        updated = switch.replace_unit(staged, "new.gguf", 65536, True, None, "temperature=1", "qwen4")
        for flag in ("--load-mode", "--lazy-mode", "-ot "):
            self.assertEqual(updated.count(flag), 1, flag)
        self.assertNotIn("--moe-cache-mib", updated)
        self.assertIn("--spec-type draft-mtp --spec-draft-n-max 1", updated)

    def test_a_preset_without_a_profile_clears_an_earlier_profiles_flags(self):
        # 2026-12-14: --moe-cache-mib survived a switch away from qwen4-moe-cache and Terse Coder then died with
        # "MoE cache requires a MoE model", crash-looping until the readiness wait timed out.
        staged = switch.replace_unit(self.UNIT, "unsloth__Qwen4.gguf", 65536, False, None, "", "qwen4-moe-cache")
        self.assertIn("--moe-cache-mib 4096", staged)
        updated = switch.replace_unit(staged, "signal-terse.gguf", 131072, False, None, "", "")
        for flag in ("--load-mode", "--lazy-mode", "--moe-cache-mib", "-ot ", "--spec-type"):
            self.assertNotIn(flag, updated, flag)

    def test_no_profile_leaves_the_command_without_extra_flags(self):
        updated = switch.replace_unit(self.UNIT, "old.gguf", 32768, False, None, "-")
        self.assertNotIn("--load-mode", updated)
        self.assertEqual(updated, switch.replace_unit(self.UNIT, "old.gguf", 32768, False, None, "-", ""))

    def test_an_unknown_or_repeated_profile_is_refused(self):
        with self.assertRaises(ValueError) as raised:
            switch.llama_profile(["a.gguf", "32768", "0", "-", "-", "--profile=qwen5"])
        self.assertIn("qwen4-moe-cache", str(raised.exception))
        with self.assertRaises(ValueError):
            switch.llama_profile(["--profile=qwen4", "--profile=qwen4"])

    def test_a_valid_profile_keeps_the_five_positional_arguments(self):
        previous = os.environ.get("LLAMA_SWITCH_PROFILE")
        self.addCleanup(lambda: os.environ.__setitem__("LLAMA_SWITCH_PROFILE", previous) if previous else os.environ.pop("LLAMA_SWITCH_PROFILE", None))
        os.environ.pop("LLAMA_SWITCH_PROFILE", None)
        rest = switch.llama_profile(["a.gguf", "65536", "1", "-", "-", "--profile=qwen4"])
        self.assertEqual(rest, ["a.gguf", "65536", "1", "-", "-"])
        self.assertEqual(os.environ.get("LLAMA_SWITCH_PROFILE"), "qwen4")


if __name__ == "__main__":
    unittest.main()