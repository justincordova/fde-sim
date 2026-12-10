"""Runs a tool function over test cases, or lints a server.py.

Usage: run_tool.py tests | run_tool.py reference | run_tool.py lint

- tests: /work/src/server.py is the candidate's FastMCP server. It's imported as a module
  named "server", so its `if __name__ == "__main__": mcp.run()` block never runs, and the
  tool function is called directly (FastMCP's decorator returns the plain function).
- reference: /work/src/script.py is the scenario's solution_tool.py. It passes the AST
  check, then the tool function is called the same way.
- lint: compiles /work/src/server.py and reports the first error Python would stop on.

Cases come from /work/src/cases.json:
  {"function": name, "cases": [{"name", "args": {param: {"file", "rows": [ids] | "all"}}}]}
Each param gets a list of dicts of strings read with csv.DictReader from data/<file>.csv,
picked by the value of the file's first column.

Prints one JSON envelope, prefixed by RESULT_MARKER, as the last stdout line. Expected
results never enter the container: the app compares them.
"""

import contextlib
import copy
import csv
import datetime
import decimal
import importlib.util
import io
import json
import math
import os
import signal
import sys
import traceback

sys.path.insert(0, "/opt/fde-sim")

from ast_check import CheckError, check  # noqa: E402

RESULT_MARKER = "__FDE_SIM_RESULT__"
SERVER_PATH = "/work/src/server.py"
SCRIPT_PATH = "/work/src/script.py"
CASES_PATH = "/work/src/cases.json"
DATA_DIR = "/work/data"
CASE_TIMEOUT_S = 5
MAX_RESULT_CHARS = 40_000
MAX_PRINTED = 4_000
NO_PROBLEMS = "No syntax errors"


class CaseTimeout(BaseException):
    """A BaseException, so a bare `except Exception` in the tool can't swallow it."""


class SetupError(Exception):
    """The case itself is broken (unknown file or row id): a scenario problem."""


def emit(envelope):
    sys.stdout.write("\n" + RESULT_MARKER + json.dumps(envelope) + "\n")
    sys.stdout.flush()


def read_source(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def lint(source, filename):
    try:
        compile(source, filename, "exec")
    except SyntaxError as exc:
        return {"ok": False, "message": f"Line {exc.lineno}: {exc.msg}", "line": exc.lineno}
    except ValueError as exc:
        return {"ok": False, "message": str(exc), "line": None}
    return {"ok": True, "message": NO_PROBLEMS, "line": None}


def describe_error(exc, filename):
    """The error with the line in the given file where it happened, if any."""
    frames = [f for f in traceback.extract_tb(exc.__traceback__) if os.path.basename(f.filename) == filename]
    where = f"Line {frames[-1].lineno}: " if frames else ""
    if isinstance(exc, SyntaxError) and exc.lineno and not frames:
        where = f"Line {exc.lineno}: "
    return f"{where}{type(exc).__name__}: {exc}"


def to_json(value):
    """Converts a tool's result to plain JSON. Decimals become floats; sets become sorted lists."""
    if value is None or isinstance(value, (bool, str)):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, decimal.Decimal):
        return to_json(float(value))
    # numpy arrays and pandas objects first: .item() only works on a single value. A huge one
    # can't be compared anyway, so it isn't expanded.
    if hasattr(value, "tolist") and type(value).__module__.split(".")[0] in ("numpy", "pandas"):
        if getattr(value, "size", 0) > MAX_RESULT_CHARS:
            raise ValueError("the result is too large to compare")
        return to_json(value.tolist())
    if type(value).__module__ == "numpy" and hasattr(value, "item"):
        return to_json(value.item())
    if isinstance(value, dict):
        return {str(k): to_json(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json(v) for v in value]
    if isinstance(value, (set, frozenset)):
        items = [to_json(v) for v in value]
        return sorted(items, key=lambda v: json.dumps(v, sort_keys=True))
    if isinstance(value, (datetime.date, datetime.datetime)):
        return value.isoformat()
    return f"<{type(value).__name__}>"


class Inputs:
    """Reads each data file once and hands every case its own copy of the selected rows."""

    def __init__(self):
        self.files = {}

    def rows(self, name):
        if name not in self.files:
            path = os.path.join(DATA_DIR, f"{name}.csv")
            if not os.path.isfile(path):
                raise SetupError(f"data/{name}.csv doesn't exist")
            with open(path, encoding="utf-8", newline="") as fh:
                reader = csv.DictReader(fh)
                self.files[name] = (reader.fieldnames or [], list(reader))
        return self.files[name]

    def build(self, args):
        built = {}
        for param, spec in args.items():
            fields, rows = self.rows(spec["file"])
            if spec["rows"] == "all":
                picked = rows
            else:
                if not fields:
                    raise SetupError(f"data/{spec['file']}.csv has no header")
                wanted = set(spec["rows"])
                picked = [r for r in rows if r.get(fields[0]) in wanted]
                found = {r.get(fields[0]) for r in picked}
                missing = [i for i in spec["rows"] if i not in found]
                if missing:
                    raise SetupError(f"{param}: no rows in {spec['file']}.csv with {fields[0]} {', '.join(missing)}")
            built[param] = copy.deepcopy(picked)
        return built


# Set while a case runs; `fired` records that it ran out of time even if the tool swallowed it.
ALARM = {"armed": False, "fired": False}


def on_alarm(signum, frame):
    if ALARM["armed"]:
        ALARM["fired"] = True
        raise CaseTimeout()


def call_case(function, inputs, case, filename, printed):
    try:
        args = inputs.build(case["args"])
    except SetupError as exc:
        return {"name": case["name"], "status": "setup", "result": None, "error": str(exc)}
    timeout = {"name": case["name"], "status": "timeout", "result": None, "error": f"Took longer than {CASE_TIMEOUT_S} s"}
    signal.signal(signal.SIGALRM, on_alarm)
    ALARM.update(armed=True, fired=False)
    # The alarm repeats, so a tool that swallows one CaseTimeout in a loop still gets stopped.
    signal.setitimer(signal.ITIMER_REAL, CASE_TIMEOUT_S, 0.5)
    raised = None
    # The alarm is disarmed in the inner finally, so the handlers below run with no timer: an
    # alarm that lands as the tool returns is caught by the outer try instead of escaping.
    try:
        try:
            with contextlib.redirect_stdout(printed):
                raw = function(**args)
        finally:
            ALARM["armed"] = False
            signal.setitimer(signal.ITIMER_REAL, 0)
    except CaseTimeout:
        # It may have landed before the inner finally switched the timer off.
        ALARM["armed"] = False
        signal.setitimer(signal.ITIMER_REAL, 0)
        return timeout
    except BaseException as exc:  # noqa: BLE001 - includes SystemExit from the tool
        raised = exc
    if ALARM["fired"]:
        return timeout
    if raised is not None:
        # The exception's own text is the tool's code too, so it gets a short timer of its own.
        message = type(raised).__name__
        ALARM.update(armed=True, fired=False)
        signal.setitimer(signal.ITIMER_REAL, 1.0)
        try:
            try:
                message = describe_error(raised, filename)
            finally:
                ALARM["armed"] = False
                signal.setitimer(signal.ITIMER_REAL, 0)
        except BaseException:  # noqa: BLE001 - an exception whose text fails or never ends
            pass
        return {"name": case["name"], "status": "error", "result": None, "error": message}
    # One case's odd result (a cycle, an unconvertible object) fails that case, not the whole run.
    try:
        result = to_json(raw)
        size = len(json.dumps(result))
    except BaseException as exc:  # noqa: BLE001
        return {"name": case["name"], "status": "error", "result": None, "error": f"The result can't be turned into JSON: {exc if type(exc) is ValueError else type(exc).__name__}"}
    if size > MAX_RESULT_CHARS:
        return {"name": case["name"], "status": "error", "result": None, "error": f"The result is too large to compare ({size:,} characters)"}
    return {"name": case["name"], "status": "ok", "result": result, "error": None}


def load_server(printed):
    """Imports server.py as a module (not as __main__). Returns (function or None, error)."""
    spec = importlib.util.spec_from_file_location("server", SERVER_PATH)
    module = importlib.util.module_from_spec(spec)
    sys.modules["server"] = module
    sys.path.insert(0, os.path.dirname(SERVER_PATH))
    try:
        with contextlib.redirect_stdout(printed):
            spec.loader.exec_module(module)
    except BaseException as exc:  # noqa: BLE001
        return module, describe_error(exc, "server.py")
    return module, None


def load_reference():
    source = read_source(SCRIPT_PATH)
    try:
        tree = check(source, "solution_tool.py")
    except SyntaxError as exc:
        return None, f"solution_tool.py line {exc.lineno}: {exc.msg}"
    except CheckError as exc:
        return None, f"solution_tool.py {exc}"
    namespace = {"__name__": "solution_tool"}
    try:
        exec(compile(tree, "solution_tool.py", "exec"), namespace)  # noqa: S102
    except Exception as exc:  # noqa: BLE001
        return None, describe_error(exc, "solution_tool.py")
    return namespace, None


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode not in ("tests", "reference", "lint"):
        sys.stderr.write("usage: run_tool.py tests|reference|lint\n")
        sys.exit(2)

    if mode == "lint":
        emit({"lint": lint(read_source(SERVER_PATH), "server.py")})
        return

    spec = json.loads(read_source(CASES_PATH))
    name = spec["function"]
    printed = io.StringIO()
    envelope = {"lint": None, "importError": None, "cases": [], "printed": ""}

    if mode == "tests":
        envelope["lint"] = lint(read_source(SERVER_PATH), "server.py")
        filename = "server.py"
        if envelope["lint"]["ok"]:
            module, error = load_server(printed)
            scope = vars(module)
        else:
            error, scope = envelope["lint"]["message"], {}
    else:
        filename = "solution_tool.py"
        scope, error = load_reference()

    function = None
    if error is None:
        function = scope.get(name)
        if not callable(function):
            error = f"{filename} has no function named {name}"
    if error is not None:
        envelope["importError"] = error
        envelope["cases"] = [
            {"name": c["name"], "status": "error", "result": None, "error": error} for c in spec["cases"]
        ]
        emit(envelope)
        return

    inputs = Inputs()
    for case in spec["cases"]:
        try:
            outcome = call_case(function, inputs, case, filename, printed)
        except CaseTimeout:
            # Last resort if an alarm still slipped out: this case timed out, the run goes on.
            ALARM["armed"] = False
            signal.setitimer(signal.ITIMER_REAL, 0)
            outcome = {"name": case["name"], "status": "timeout", "result": None, "error": f"Took longer than {CASE_TIMEOUT_S} s"}
        envelope["cases"].append(outcome)
    envelope["printed"] = printed.getvalue()[:MAX_PRINTED]
    emit(envelope)


if __name__ == "__main__":
    main()
