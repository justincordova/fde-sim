"""Static check for untrusted assistant code and scenario scripts.

The container is the security boundary; this check isn't. It gives models clear,
repairable errors and keeps the assistant answering from `dfs` instead of opening
files itself. Only the code's own statements are checked, so pandas' and numpy's
internal imports are unaffected.
"""

import ast

ALLOWED_IMPORTS = frozenset(
    {
        "pandas",
        "numpy",
        "math",
        "statistics",
        "re",
        "datetime",
        "json",
        "collections",
        "itertools",
        "functools",
        "operator",
        "random",
        "decimal",
        "fractions",
        "string",
        "difflib",
        "unicodedata",
        "textwrap",
    }
)

BANNED_NAMES = frozenset(
    {
        "open",
        "eval",
        "exec",
        "compile",
        "__import__",
        "getattr",
        "setattr",
        "delattr",
        "globals",
        "locals",
        "vars",
        "input",
        "breakpoint",
        "exit",
        "quit",
    }
)

# Modules reachable as attributes of allowed ones, e.g. `pd.io.common.os.listdir(...)`.
BANNED_ATTRS = frozenset({"os", "sys", "io", "builtins", "subprocess", "shutil", "pathlib", "open_memmap"})

NUMPY_IO = frozenset({"load", "save", "savez", "savez_compressed", "savetxt", "loadtxt", "genfromtxt", "fromfile", "memmap", "tofile"})

# pandas `to_*` methods that transform data rather than write files.
PANDAS_TO_ALLOWED = frozenset(
    {
        "to_datetime",
        "to_numeric",
        "to_timedelta",
        "to_dict",
        "to_list",
        "to_string",
        "to_numpy",
        "to_frame",
        "to_period",
        "to_timestamp",
        "to_records",
        "to_series",
        "to_flat_index",
        "to_offset",
        "to_pydatetime",
        "to_pytimedelta",
        "to_tuples",
        "to_dense",
        "to_coo",
    }
)


class CheckError(Exception):
    def __init__(self, line, message):
        super().__init__(f"line {line}: {message}")
        self.line = line
        self.message = message


def _is_io_attr(name):
    if name.startswith("read_"):
        return True
    if name.startswith("to_") and name not in PANDAS_TO_ALLOWED:
        return True
    return name in NUMPY_IO


def check(source, filename="<code>"):
    """Raises SyntaxError or CheckError when `source` breaks a rule."""
    tree = ast.parse(source, filename=filename)
    for node in ast.walk(tree):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_IMPORTS:
                    raise CheckError(line, f"import of '{alias.name}' is not allowed")
        elif isinstance(node, ast.ImportFrom):
            root = (node.module or "").split(".")[0]
            if node.level or root not in ALLOWED_IMPORTS:
                raise CheckError(line, f"import from '{node.module or '.'}' is not allowed")
            for alias in node.names:
                if alias.name.startswith("_"):
                    raise CheckError(line, f"importing private name '{alias.name}' is not allowed")
                if alias.name in BANNED_NAMES or _is_io_attr(alias.name):
                    raise CheckError(line, f"importing '{alias.name}' is not allowed")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_"):
                raise CheckError(line, f"private attribute '{node.attr}' is not allowed")
            if node.attr in BANNED_ATTRS:
                raise CheckError(line, f"attribute '{node.attr}' is not allowed; use the data that's already loaded")
            if _is_io_attr(node.attr):
                raise CheckError(line, f"file I/O function '{node.attr}' is not allowed; use the data that's already loaded")
        elif isinstance(node, ast.Name):
            if node.id in BANNED_NAMES:
                raise CheckError(line, f"'{node.id}' is not allowed")
            if node.id.startswith("__") and node.id != "__name__":
                raise CheckError(line, f"'{node.id}' is not allowed")
    return tree
