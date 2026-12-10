import importlib.machinery
import importlib.util
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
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


class ReadinessTest(unittest.TestCase):
    def test_arc_lab_accepts_a_health_response_without_a_loaded_flag(self):
        responses = [BytesIO(b'{"data":[{"id":"arc-lab-qwen38"}]}'), BytesIO(b'{"status":"ok"}')]
        with patch.object(switch, "unit_state", return_value=True), patch.object(switch, "urlopen", side_effect=responses):
            self.assertEqual(switch.wait_service("arc-lab", "arc-lab-qwen38", 5), "arc-lab-qwen38")

    def test_xenithium_is_ready_once_its_model_list_names_it(self):
        # Its /health is a bare 200 with no body; a second urlopen call would exhaust this one-element list.
        with patch.object(switch, "unit_state", return_value=True), patch.object(
            switch, "urlopen", side_effect=[BytesIO(b'{"data":[{"id":"qwen38-27b-w4a16"}]}')]
        ) as opened:
            self.assertEqual(switch.wait_service("xenithium", "qwen38-27b-w4a16", 5), "qwen38-27b-w4a16")
        self.assertEqual(opened.call_count, 1)


class StrataTagTest(unittest.TestCase):
    def test_strata_accepts_installed_and_context_variant_tags(self):
        for tag in ("coder-iq1_m-ctx32768", "inkling-2-mini-sq-20", "qwen4-ud-q4_k_xl", "qwen4-ud-q4_k_xl-ctx131072", "coder-iq1_m-ctx262144"):
            self.assertIsNotNone(switch.TAG.fullmatch(tag))
        self.assertIsNone(switch.TAG.fullmatch("coder-iq1_m-ctx12345"))
        self.assertIsNone(switch.TAG.fullmatch("coder-iq1_m-ctx49152"))


if __name__ == "__main__":
    unittest.main()