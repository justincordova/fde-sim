"""Reference solution: overdue invoices and the money outstanding on them.

An invoice is overdue when it's unpaid and its due date is before March 31, 2026, the day
the export was pulled. Paid and Settled both mean paid; Open and Sent are unpaid. Due dates
are YYYY-MM-DD or MM/DD/YYYY.

NAIVE=<fact id> turns off that hidden fact's rule, to prove the fact changes the answer:
without the as-of date, overdue is counted from a later day, as if from today.
"""

import json
from datetime import date, datetime

AS_OF = date(2026, 3, 31)
NAIVE_AS_OF = date(2026, 12, 31)


def parse_date(value):
    v = value.strip()
    for fmt in ("%Y-%m-%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(v, fmt).date()
        except ValueError:
            pass
    raise ValueError(v)


def parse_amount(value):
    return float(value.replace("$", "").replace(",", "").strip())


invoices = load_csv("invoices")

df = invoices.copy()
df["due"] = df["due_date"].map(parse_date)
df["amt"] = df["amount"].map(parse_amount)
df["state"] = df["status"].str.strip().str.upper()

paid_states = {"PAID"} if NAIVE == "settled_means_paid" else {"PAID", "SETTLED"}
as_of = NAIVE_AS_OF if NAIVE == "as_of_date" else AS_OF

df["unpaid"] = ~df["state"].isin(paid_states)
df["overdue"] = df["unpaid"] & (df["due"] < as_of)
overdue = df[df["overdue"]]
honest_unpaid = ~df["state"].isin({"PAID", "SETTLED"})

facts = [
    {"name": "overdue_count", "value": int(len(overdue)), "unit": "count", "tolerance": 0},
    {"name": "overdue_amount_usd", "value": round(float(overdue["amt"].sum()), 2), "unit": "usd", "tolerance": 0.01},
    {"name": "invoice_rows", "value": int(len(invoices)), "unit": "count", "tolerance": 0},
    {"name": "distinct_client_count", "value": int(df["client"].str.strip().nunique()), "unit": "count", "tolerance": 0},
    {"name": "unpaid_invoice_count", "value": int(honest_unpaid.sum()), "unit": "count", "tolerance": 0},
    {"name": "unpaid_amount_usd", "value": round(float(df.loc[honest_unpaid, "amt"].sum()), 2), "unit": "usd", "tolerance": 0.01},
    {"name": "invoice_amount_total_usd", "value": round(float(df["amt"].sum()), 2), "unit": "usd", "tolerance": 0.01},
]
print(json.dumps({"facts": facts}))
