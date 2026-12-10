"""Reference solution: what each office supply order costs.

A line costs quantity x unit_price, with 10% off when the line's quantity is 10 or more.
Cancelled lines cost nothing. Order ids are trimmed and upper-cased.

NAIVE=<fact id> turns off that hidden fact's rule, to prove the fact changes the answer.
"""

import json

BULK_QUANTITY = 10
BULK_DISCOUNT = 0.10


def parse_price(value):
    return float(value.replace("$", "").replace(",", "").strip())


lines = load_csv("order_lines")

df = lines.copy()
df["order"] = df["order_id"].str.strip().str.upper()
df["qty"] = df["quantity"].str.strip().astype(int)
df["price"] = df["unit_price"].map(parse_price)
df["cancelled"] = df["status"].str.strip().str.upper() == "CANCELLED"
df["list_cost"] = df["qty"] * df["price"]


def line_cost(row):
    if NAIVE != "cancelled_lines" and row["cancelled"]:
        return 0.0
    cost = row["list_cost"]
    if NAIVE != "bulk_discount" and row["qty"] >= BULK_QUANTITY:
        cost = cost * (1 - BULK_DISCOUNT)
    return cost


df["cost"] = df.apply(line_cost, axis=1)
totals = df.groupby("order")["cost"].sum().map(lambda v: round(v, 2))

facts = [
    {"name": "grand_total_usd", "value": round(float(totals.sum()), 2), "unit": "usd", "tolerance": 0.01},
    {"name": "largest_order_total_usd", "value": round(float(totals.max()), 2), "unit": "usd", "tolerance": 0.01},
    {"name": "order_line_rows", "value": int(len(lines)), "unit": "count", "tolerance": 0},
    {"name": "distinct_order_count", "value": int(df["order"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "cancelled_line_count", "value": int(df["cancelled"].sum()), "unit": "count", "tolerance": 0},
    {"name": "bulk_line_count", "value": int((df["qty"] >= BULK_QUANTITY).sum()), "unit": "count", "tolerance": 0},
    {"name": "units_ordered", "value": int(df["qty"].sum()), "unit": "count", "tolerance": 0},
    {"name": "list_price_total_usd", "value": round(float(df["list_cost"].sum()), 2), "unit": "usd", "tolerance": 0.01},
]
print(json.dumps({"facts": facts}))
