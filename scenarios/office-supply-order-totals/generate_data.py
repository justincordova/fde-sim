"""Generates order_lines.csv for the office supply order totals scenario.

The lines are fixed; one seeded RNG, consumed in a fixed order, picks how each value is
typed. Prices are written as formatted strings, so the output is the same on every machine.
"""

import random

import pandas as pd

rng = random.Random(30117)

# (order_id, item, quantity, unit_price, status)
LINES = [
    ("O-101", "Copy paper (case)", 2, 38.50, "shipped"),
    ("O-101", "Blue pens (box of 12)", 3, 6.25, "shipped"),
    ("O-101", "Sticky notes (pack)", 4, 3.80, "shipped"),
    ("O-102", "Toner cartridge", 1, 89.00, "shipped"),
    ("O-102", "Binder clips (box)", 12, 2.10, "shipped"),
    ("O-102", "Folders (pack of 25)", 2, 9.75, "cancelled"),
    ("O-103", "Dry-erase markers (set)", 5, 7.40, "shipped"),
    ("O-103", "Copy paper (case)", 10, 38.50, "shipped"),
    ("O-103", "Stapler", 1, 14.99, "shipped"),
    ("O-104", "Sticky notes (pack)", 9, 3.80, "shipped"),
    ("O-104", "Blue pens (box of 12)", 2, 6.25, "cancelled"),
    ("O-104", "Hand sanitizer (bottle)", 6, 4.25, "shipped"),
    ("O-105", "Toner cartridge", 2, 89.00, "shipped"),
    ("O-105", "Copy paper (case)", 3, 38.50, "shipped"),
    ("O-106", "Exam gloves (box)", 20, 8.60, "shipped"),
    ("O-106", "Paper cups (sleeve)", 15, 2.95, "shipped"),
    ("O-106", "Toner cartridge", 1, 89.00, "cancelled"),
    ("O-107", "Binder clips (box)", 4, 2.10, "shipped"),
    ("O-107", "Folders (pack of 25)", 1, 9.75, "shipped"),
    ("O-107", "Dry-erase markers (set)", 2, 7.40, "shipped"),
    ("O-108", "Exam gloves (box)", 10, 8.60, "shipped"),
    ("O-108", "Hand sanitizer (bottle)", 12, 4.25, "cancelled"),
    ("O-108", "Stapler", 2, 14.99, "shipped"),
    ("O-109", "Copy paper (case)", 1, 38.50, "shipped"),
    ("O-109", "Paper cups (sleeve)", 8, 2.95, "shipped"),
]

# Lines whose order id is typed sloppily, so the sample tests show it.
SLOPPY_IDS = {7, 24}


def render_order(order_id, n):
    if n in SLOPPY_IDS:
        return order_id.lower() if n == 7 else order_id + " "
    return rng.choice([order_id, order_id, order_id, order_id.lower(), order_id + " "])


def render_quantity(q):
    return rng.choice([str(q), str(q), str(q), f" {q}", f"{q} "])


def render_price(p):
    return rng.choice([f"{p:.2f}", f"{p:.2f}", f"${p:.2f}", f"$ {p:.2f}", f"{p:g}"])


def render_status(s):
    return rng.choice([s.capitalize(), s.capitalize(), s.upper(), s, s.capitalize() + " "])


rows = []
for n, (order_id, item, quantity, price, status) in enumerate(LINES, start=1):
    rows.append({
        "line_id": f"L{n:02d}",
        "order_id": render_order(order_id, n),
        "item": item,
        "quantity": render_quantity(quantity),
        "unit_price": render_price(price),
        "status": render_status(status),
    })

write_csv(pd.DataFrame(rows), "order_lines")
