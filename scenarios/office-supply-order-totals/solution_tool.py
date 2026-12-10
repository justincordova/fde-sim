"""Reference implementation of the Part 2 tool: order_totals.

Same rules as solution.py. A line costs quantity x unit_price, with 10% off when the line's
quantity is 10 or more. Cancelled lines cost nothing. Order ids are trimmed and upper-cased.
"""

BULK_QUANTITY = 10
BULK_DISCOUNT = 0.10


def parse_price(value):
    return float(value.replace("$", "").replace(",", "").strip())


def order_totals(order_lines):
    totals = {}
    for row in order_lines:
        order_id = row["order_id"].strip().upper()
        quantity = int(row["quantity"].strip())
        cost = quantity * parse_price(row["unit_price"])
        if quantity >= BULK_QUANTITY:
            cost = cost * (1 - BULK_DISCOUNT)
        if row["status"].strip().upper() == "CANCELLED":
            cost = 0.0
        totals[order_id] = totals.get(order_id, 0.0) + cost
    return {
        "totals": [
            {"order_id": order_id, "total_usd": round(total, 2)}
            for order_id, total in sorted(totals.items())
        ]
    }
