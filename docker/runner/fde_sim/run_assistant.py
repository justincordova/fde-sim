"""Runs one assistant answer: `/work/src/code.py` against preloaded `dfs`.

Prints a single JSON envelope, prefixed by RESULT_MARKER, as the last stdout line.
"""

import contextlib
import io
import json
import math
import os
import sys
import traceback

sys.path.insert(0, "/opt/fde-sim")

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from ast_check import CheckError, check  # noqa: E402
from common import read_csv  # noqa: E402

RESULT_MARKER = "__FDE_SIM_RESULT__"
CODE_PATH = "/work/src/code.py"
DATA_DIR = "/work/data"
MAX_ROWS = 50
MAX_TEXT = 10_000
MAX_PRINTED = 5_000
CODE_FILENAME = "<assistant>"


def emit(envelope):
    sys.stdout.write("\n" + RESULT_MARKER + json.dumps(envelope, default=str) + "\n")
    sys.stdout.flush()


def load_dfs():
    dfs = {}
    for name in sorted(os.listdir(DATA_DIR)):
        if name.endswith(".csv"):
            dfs[name[: -len(".csv")]] = read_csv(os.path.join(DATA_DIR, name))
    return dfs


def as_number(value):
    """Returns a float for Python/NumPy numbers (not bools), else None."""
    if isinstance(value, (bool, np.bool_)):
        return None
    if isinstance(value, (int, float, np.integer, np.floating)):
        number = float(value)
        return number if math.isfinite(number) else None
    return None


def render(result):
    pd.set_option("display.width", 200)
    pd.set_option("display.max_columns", 50)
    pd.set_option("display.max_colwidth", 80)
    if isinstance(result, pd.DataFrame):
        if result.shape == (1, 1):
            scalar = as_number(result.iat[0, 0])
        else:
            scalar = None
        return {
            "type": "dataframe",
            "text": result.head(MAX_ROWS).to_string(),
            "rows": int(result.shape[0]),
            "cols": int(result.shape[1]),
            "truncated": result.shape[0] > MAX_ROWS,
            "scalar": scalar,
        }
    if isinstance(result, pd.Series):
        scalar = as_number(result.iat[0]) if len(result) == 1 else None
        return {
            "type": "series",
            "text": result.head(MAX_ROWS).to_string(),
            "rows": int(len(result)),
            "cols": 1,
            "truncated": len(result) > MAX_ROWS,
            "scalar": scalar,
        }
    scalar = as_number(result)
    if scalar is not None:
        text = str(result.item() if isinstance(result, np.generic) else result)
        return {"type": "number", "text": text, "rows": None, "cols": None, "truncated": False, "scalar": scalar}
    text = repr(result)
    return {
        "type": "other",
        "text": text[:MAX_TEXT],
        "rows": None,
        "cols": None,
        "truncated": len(text) > MAX_TEXT,
        "scalar": None,
    }


def user_traceback(exc):
    """Formats the error, keeping only frames from the assistant's own code."""
    frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename == CODE_FILENAME]
    where = f"line {frames[-1].lineno}: " if frames else ""
    return f"{where}{type(exc).__name__}: {exc}"


def main():
    with open(CODE_PATH, encoding="utf-8") as fh:
        source = fh.read()
    try:
        tree = check(source, CODE_FILENAME)
    except SyntaxError as exc:
        emit({"status": "error", "kind": "syntax", "error": f"line {exc.lineno}: {exc.msg}", "printed": ""})
        return
    except CheckError as exc:
        emit({"status": "error", "kind": "check", "error": str(exc), "printed": ""})
        return

    namespace = {"__name__": "__main__", "dfs": load_dfs(), "pd": pd, "np": np}
    printed = io.StringIO()
    try:
        with contextlib.redirect_stdout(printed):
            exec(compile(tree, CODE_FILENAME, "exec"), namespace)  # noqa: S102
    except Exception as exc:  # noqa: BLE001
        emit(
            {
                "status": "error",
                "kind": "runtime",
                "error": user_traceback(exc),
                "printed": printed.getvalue()[:MAX_PRINTED],
            }
        )
        return

    if "result" not in namespace:
        emit(
            {
                "status": "error",
                "kind": "no_result",
                "error": "the code must assign its answer to `result`",
                "printed": printed.getvalue()[:MAX_PRINTED],
            }
        )
        return

    try:
        rendered = render(namespace["result"])
    except Exception as exc:  # noqa: BLE001
        emit({"status": "error", "kind": "render", "error": f"{type(exc).__name__}: {exc}", "printed": ""})
        return
    emit({"status": "ok", "result": rendered, "printed": printed.getvalue()[:MAX_PRINTED]})


if __name__ == "__main__":
    main()
