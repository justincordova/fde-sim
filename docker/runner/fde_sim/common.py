"""The shared read convention for scenario CSVs.

Every reader uses exactly this rule: the assistant's `dfs`, the scripts' `load_csv`
and the app's data previews. Values are kept as written ("N/A", "null", leading zeros);
type conversion is left to the code. Blank means an empty or whitespace-only string.
"""

import pandas as pd


def read_csv(path):
    return pd.read_csv(path, dtype=str, keep_default_na=False)
