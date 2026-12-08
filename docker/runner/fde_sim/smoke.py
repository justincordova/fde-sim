"""Setup-check smoke test: pandas imports and the network is unreachable."""

import json
import socket

import pandas as pd


def network_blocked():
    try:
        socket.create_connection(("1.1.1.1", 53), timeout=1).close()
    except OSError:
        return True
    return False


print(json.dumps({"pandas": pd.__version__, "networkBlocked": network_blocked()}))
