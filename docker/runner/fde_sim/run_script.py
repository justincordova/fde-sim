"""Runs a scenario script (`generate_data.py` or `solution.py`) staged as `/work/src/script.py`.

Usage: run_script.py generate | run_script.py solution [NAIVE_FACT_ID]

The script's own stdout passes through unchanged; `solution.py` prints its facts as JSON.
"""

import os
import re
import sys

sys.path.insert(0, "/opt/fde-sim")

from ast_check import CheckError, check  # noqa: E402
from common import read_csv  # noqa: E402

SCRIPT_PATH = "/work/src/script.py"
DATA_DIR = "/work/data"
OUTPUT_DIR = "/work/output"
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_]{0,63}$")
EXIT_CHECK_FAILED = 3


def load_csv(name):
    if not NAME_RE.match(name):
        raise ValueError(f"invalid file name: {name!r}")
    return read_csv(os.path.join(DATA_DIR, f"{name}.csv"))


def write_csv(df, name, target="data"):
    if not NAME_RE.match(name):
        raise ValueError(f"invalid file name: {name!r}")
    if target not in ("data", "output"):
        raise ValueError("target must be 'data' or 'output'")
    folder = DATA_DIR if target == "data" else OUTPUT_DIR
    df.to_csv(os.path.join(folder, f"{name}.csv"), index=False, lineterminator="\n")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode not in ("generate", "solution"):
        sys.stderr.write("usage: run_script.py generate|solution [NAIVE]\n")
        sys.exit(2)
    naive = sys.argv[2] if mode == "solution" and len(sys.argv) > 2 else None

    with open(SCRIPT_PATH, encoding="utf-8") as fh:
        source = fh.read()
    filename = "generate_data.py" if mode == "generate" else "solution.py"
    try:
        tree = check(source, filename)
    except SyntaxError as exc:
        sys.stderr.write(f"fde-sim check failed: {filename} line {exc.lineno}: {exc.msg}\n")
        sys.exit(EXIT_CHECK_FAILED)
    except CheckError as exc:
        sys.stderr.write(f"fde-sim check failed: {filename} {exc}\n")
        sys.exit(EXIT_CHECK_FAILED)

    namespace = {
        "__name__": "__main__",
        "DATA_DIR": DATA_DIR,
        "OUTPUT_DIR": OUTPUT_DIR,
        "NAIVE": naive,
        "load_csv": load_csv,
        "write_csv": write_csv,
    }
    exec(compile(tree, filename, "exec"), namespace)  # noqa: S102


if __name__ == "__main__":
    main()
