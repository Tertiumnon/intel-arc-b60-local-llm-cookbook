import importlib.machinery
import importlib.util
from pathlib import Path
import unittest


HELPER = Path(__file__).resolve().parents[2] / "server" / "usr" / "local" / "sbin" / "llama-model-switch"
# The helper has no .py suffix, so importlib needs the source loader for it.
spec = importlib.util.spec_from_loader("model_switch", importlib.machinery.SourceFileLoader("model_switch", str(HELPER)))
switch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(switch)

UNIT = """[Unit]
Description=llama.cpp SYCL server (Arc B60)

[Service]
ExecStartPre=-/usr/bin/docker rm -f llama-cpp
ExecStart=/usr/bin/docker run --rm --name llama-cpp --device /dev/dri -p 8080:8000 -v /models/gguf:/models:ro ghcr.io/ggml-org/llama.cpp:server-intel -m /models/model.gguf --host 0.0.0.0 --port 8000 --ctx-size 131072 --jinja
ExecStop=/usr/bin/docker stop llama-cpp
"""


class SyclKnobTest(unittest.TestCase):
    def test_a_knob_lands_on_the_docker_command_once(self):
        updated = switch.apply_sycl(UNIT, "sparsefa", "1")
        self.assertIn("-p 8080:8000 -e GGML_SYCL_SPARSE_FA=1 -v", updated)
        self.assertEqual({"GGML_SYCL_SPARSE_FA": "1"}, switch.sycl_state(updated))

    def test_setting_a_knob_twice_replaces_the_value(self):
        once = switch.apply_sycl(UNIT, "xmx-esimd", "0")
        twice = switch.apply_sycl(once, "xmx-esimd", "0")
        self.assertEqual(once, twice)
        self.assertEqual(1, twice.count("GGML_SYCL_ENABLE_XMX_ESIMD"))

    def test_two_different_knobs_coexist(self):
        updated = switch.apply_sycl(switch.apply_sycl(UNIT, "sparsefa", "1"), "graph", "1")
        self.assertEqual({"GGML_SYCL_SPARSE_FA": "1", "GGML_SYCL_ENABLE_GRAPH": "1"}, switch.sycl_state(updated))

    def test_unset_removes_only_that_knob_and_reset_removes_all(self):
        both = switch.apply_sycl(switch.apply_sycl(UNIT, "sparsefa", "1"), "mmid-schedule", "3")
        one = switch.apply_sycl(both, "sparsefa", None)
        self.assertEqual({"GGML_SYCL_MMID_SCHED": "3"}, switch.sycl_state(one))
        cleared = switch.apply_sycl(both, None, None)
        self.assertEqual({}, switch.sycl_state(cleared))
        self.assertIn("-p 8080:8000 -v", cleared)
        self.assertIn("--ctx-size 131072 --jinja", cleared)

    def test_a_reset_on_a_clean_unit_changes_nothing(self):
        self.assertEqual(UNIT, switch.apply_sycl(UNIT, None, None))

    def test_values_outside_the_helper_table_are_refused(self):
        for knob, value in [("sparsefa", "2"), ("sparsefa", "high"), ("xmx-gather-types", "iq4_xs"), ("graph", "yes")]:
            with self.assertRaises(ValueError, msg=f"{knob}={value}"):
                switch.apply_sycl(UNIT, knob, value)

    def test_an_unknown_knob_names_the_allowed_ones(self):
        with self.assertRaises(ValueError) as caught:
            switch.apply_sycl(UNIT, "sparse-fa", "1")
        self.assertIn("sparsefa", str(caught.exception))

    def test_the_gather_mask_accepts_the_bit_documentation_lists(self):
        # IQ4_XS is bit 4 and Q4_K is 1024, so a combined mask has to pass the helper's pattern.
        updated = switch.apply_sycl(UNIT, "xmx-gather-types", "1028")
        self.assertEqual({"GGML_SYCL_XMX_GATHER_TYPES": "1028"}, switch.sycl_state(updated))

    def test_a_model_switch_keeps_the_tuned_switches(self):
        tuned = switch.apply_sycl(UNIT, "sparsefa", "1")
        switched = switch.replace_unit(tuned, "other.gguf", 65536, False, None, "", "qwen4")
        self.assertEqual({"GGML_SYCL_SPARSE_FA": "1"}, switch.sycl_state(switched))
        self.assertIn("--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU --jinja", switched)
        self.assertIn("--ctx-size 65536", switched)

    def test_every_knob_in_the_client_list_is_known_to_the_helper(self):
        client = (Path(__file__).resolve().parent / "engine--tune.knobs.ts").read_text(encoding="utf-8")
        for knob in switch.SYCL_KNOBS:
            self.assertIn(knob, client, f"{knob} is missing from scripts/engine--tune/engine--tune.knobs.ts")


if __name__ == "__main__":
    unittest.main(verbosity=2)