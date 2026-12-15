"""Run one request against the root helper and answer in JSON.

This is test infrastructure, not a test. The helper is Python, installed byte-for-byte on the host, so its cases live
as data in the TypeScript suites under scripts/ and are executed here. One process per request keeps every patched
global and every temporary path isolated from the next case.

A request looks like:

    {
      "patches": [{"name": "units", "kind": "return", "value": ["xenithium.service"]}],
      "call": {"name": "select", "args": ["xenithium", ["qwen38-27b-w4a16"]]}
    }

and the answer is {"ok": true, "value": ..., "stdout": ..., "calls": [...], "env": ...} or
{"ok": false, "error": ..., "errorType": ..., "stdout": ..., "calls": [...]}. `calls` lists every URL a patched
`urlopen` was asked for and `env` appears only when the request names an `after` variable.
"""

import builtins
import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
import pathlib
import sys

HELPER = pathlib.Path(__file__).resolve().parents[2] / "server" / "usr" / "local" / "sbin" / "llama-model-switch"

# Every URL a patched urlopen was asked for, so a case can assert the readiness wait made exactly the requests it
# should and nothing else.
CALLS = []


def load_helper():
    # The helper has no .py suffix, so importlib needs the source loader for it.
    loader = importlib.machinery.SourceFileLoader("llama_model_switch", str(HELPER))
    spec = importlib.util.spec_from_loader("llama_model_switch", loader)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def local_path(root):
    """A pathlib.Path that keeps the helper inside a temporary tree, the way the suites used unittest.mock."""
    base = pathlib.Path(root)

    def path(value):
        text = str(value)
        if text.startswith("/models"):
            return base / "models" / text[len("/models/"):]
        if text.startswith("/etc/systemd/system"):
            return base / text[len("/etc/systemd/system/"):]
        return pathlib.Path(text)

    return path


def raiser(error):
    kind = getattr(builtins, error["type"])

    def raise_(*args):
        # The fixed message wins over whatever the call passed: the case asserts on the refusal it asked for.
        raise kind(error["message"])

    return raise_


def responses(bodies):
    queue = list(bodies)

    def urlopen(url, **kwargs):
        CALLS.append(str(url))
        return io.BytesIO(json.dumps(queue.pop(0)).encode())

    return urlopen


def write_unit(unit, content):
    unit.write_text(content)
    return None


def apply(module, patch):
    name, kind = patch["name"], patch["kind"]
    value = patch.get("value")
    target, _, attribute = name.rpartition(".")
    holder = getattr(module, target) if target else module
    if kind == "fixture":
        fixture = patch["fixture"]
        if fixture == "localPath":
            setattr(holder, attribute, local_path(value))
        elif fixture == "writeUnit":
            setattr(holder, attribute, write_unit)
        else:
            raise ValueError(f"Unknown fixture {fixture}")
    elif kind == "return":
        setattr(holder, attribute, lambda *args, **kwargs: value)
    elif kind == "raise":
        setattr(holder, attribute, raiser(value))
    elif kind == "noop":
        setattr(holder, attribute, lambda *args, **kwargs: None)
    elif kind == "sequence":
        setattr(holder, attribute, responses(value))
    else:
        raise ValueError(f"Unknown patch kind {kind}")


def main():
    request = json.load(sys.stdin)
    stdout = io.StringIO()
    try:
        module = load_helper()
        for patch in request.get("patches", []):
            apply(module, patch)
        with contextlib.redirect_stdout(stdout):
            if "call" in request:
                call = request["call"]
                value = getattr(module, call["name"])(*call["args"])
            elif "attr" in request:
                value = getattr(module, request["attr"])
            elif "attrKeys" in request:
                value = list(getattr(module, request["attrKeys"]).keys())
            elif "fullmatch" in request:
                value = getattr(module, request["fullmatch"]["attr"]).fullmatch(request["fullmatch"]["value"]) is not None
            else:
                raise ValueError("A request needs call, attr, attrKeys or fullmatch")
        # A case that asserts on an environment variable the call set reads it here: the helper runs in this process,
        # not in the test's.
        answer = {"ok": True, "value": value, "stdout": stdout.getvalue(), "calls": CALLS}
        if request.get("after"):
            answer["env"] = os.environ.get(request["after"])
        print(json.dumps(answer))
    except Exception as error:  # noqa: BLE001 - the caller asserts on the message
        print(json.dumps({"ok": False, "error": str(error), "errorType": type(error).__name__, "stdout": stdout.getvalue(), "calls": CALLS}))


if __name__ == "__main__":
    main()