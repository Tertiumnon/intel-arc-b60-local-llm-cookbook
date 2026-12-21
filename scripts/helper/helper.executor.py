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

Strictly typed like the helper it drives (`bun run typecheck:python`), for one reason beyond hygiene: the helper is
loaded from a path with no .py suffix, and a module that is never registered in sys.modules cannot use dataclasses or
resolved annotations at all. Registering it here is what keeps the two files loadable together.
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
from types import ModuleType
from typing import Any, Callable, Final, NoReturn, cast

HELPER: Final[pathlib.Path] = pathlib.Path(__file__).resolve().parents[2] / "server" / "usr" / "local" / "sbin" / "llama-model-switch"

# Every URL a patched urlopen was asked for, so a case can assert the readiness wait made exactly the requests it
# should and nothing else.
CALLS: list[str] = []


def load_helper() -> ModuleType:
    loader = importlib.machinery.SourceFileLoader("llama_model_switch", str(HELPER))
    spec = importlib.util.spec_from_loader("llama_model_switch", loader)
    module_loader = spec.loader if spec else None
    if spec is None or module_loader is None:
        raise RuntimeError(f"{HELPER} could not be loaded as a Python module; the mirror is missing or unreadable")
    module = importlib.util.module_from_spec(spec)
    # Registered before exec_module: the helper's dataclasses and string annotations resolve their module through
    # sys.modules, and an unregistered module raises AttributeError at class-creation time.
    sys.modules[loader.name] = module
    module_loader.exec_module(module)
    return module


def local_path(root: str) -> Callable[[object], pathlib.Path]:
    """A pathlib.Path that keeps the helper inside a temporary tree, the way the suites used unittest.mock."""
    base = pathlib.Path(root)

    def path(value: object) -> pathlib.Path:
        text = str(value)
        if text.startswith("/models"):
            return base / "models" / text[len("/models/"):]
        if text.startswith("/etc/systemd/system"):
            return base / text[len("/etc/systemd/system/"):]
        return pathlib.Path(text)

    return path


def raiser(error: dict[str, str]) -> Callable[..., NoReturn]:
    kind = getattr(builtins, error["type"])

    def raise_(*_args: object, **_kwargs: object) -> NoReturn:
        # The fixed message wins over whatever the call passed: the case asserts on the refusal it asked for.
        raise kind(error["message"])

    return raise_


def responses(bodies: list[Any]) -> Callable[..., io.BytesIO]:
    queue = list(bodies)

    def urlopen(url: object, **_kwargs: object) -> io.BytesIO:
        CALLS.append(str(url))
        return io.BytesIO(json.dumps(queue.pop(0)).encode())

    return urlopen


def write_unit(unit: pathlib.Path, content: str) -> None:
    unit.write_text(content)


def apply(module: ModuleType, patch: dict[str, Any]) -> None:
    name, kind = patch["name"], patch["kind"]
    value = patch.get("value")
    target, _, attribute = name.rpartition(".")
    holder = getattr(module, target) if target else module
    if kind == "fixture":
        fixture = patch["fixture"]
        if fixture == "localPath":
            if not isinstance(value, str):
                raise ValueError("a localPath patch needs the temporary root as its value")
            setattr(holder, attribute, local_path(value))
        elif fixture == "writeUnit":
            setattr(holder, attribute, write_unit)
        else:
            raise ValueError(f"Unknown fixture {fixture}")
    elif kind == "return":
        setattr(holder, attribute, lambda *args, **kwargs: value)
    elif kind == "raise":
        if not isinstance(value, dict):
            raise ValueError("a raise patch needs a {type, message} object as its value")
        setattr(holder, attribute, raiser(cast("dict[str, str]", value)))
    elif kind == "noop":
        setattr(holder, attribute, lambda *args, **kwargs: None)
    elif kind == "sequence":
        if not isinstance(value, list):
            raise ValueError("a sequence patch needs a list of response bodies")
        setattr(holder, attribute, responses(value))
    else:
        raise ValueError(f"Unknown patch kind {kind}")


def answer(module: ModuleType, request: dict[str, Any], stdout: io.StringIO) -> dict[str, Any]:
    """Run what the request names and return the JSON answer, including the environment the call left behind."""
    if "call" in request:
        call = request["call"]
        value = getattr(module, call["name"])(*call["args"])
    elif "attr" in request:
        value = getattr(module, request["attr"])
    elif "attrKeys" in request:
        value = list(getattr(module, request["attrKeys"]).keys())
    elif "fullmatch" in request:
        asked = request["fullmatch"]
        value = getattr(module, asked["attr"]).fullmatch(asked["value"]) is not None
    else:
        raise ValueError("A request needs call, attr, attrKeys or fullmatch")
    result: dict[str, Any] = {"ok": True, "value": value, "stdout": stdout.getvalue(), "calls": CALLS}
    if request.get("after"):
        # A case that asserts on an environment variable the call set reads it here: the helper runs in this process,
        # not in the test's.
        result["env"] = os.environ.get(request["after"])
    return result


def main() -> None:
    request = json.load(sys.stdin)
    stdout = io.StringIO()
    try:
        module = load_helper()
        for patch in request.get("patches", []):
            apply(module, patch)
        with contextlib.redirect_stdout(stdout):
            answer_json = answer(module, request, stdout)
    except Exception as error:  # noqa: BLE001 - the caller asserts on the message
        print(json.dumps({
            "ok": False,
            "error": str(error),
            "errorType": type(error).__name__,
            "stdout": stdout.getvalue(),
            "calls": CALLS,
        }))
        return
    print(json.dumps(answer_json))


if __name__ == "__main__":
    main()