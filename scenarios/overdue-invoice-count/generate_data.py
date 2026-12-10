"""Generates invoices.csv for the overdue invoices scenario.

The invoices are fixed; one seeded RNG, consumed in a fixed order, picks how each date,
amount and status is typed. Amounts are written as formatted strings, so the output is the
same on every machine.
"""

import random
from datetime import date

import pandas as pd

rng = random.Random(71540)

# (client, issue date, due date, amount, status)
INVOICES = [
    ("Alder Cafe", date(2026, 1, 5), date(2026, 2, 4), 1250.00, "paid"),
    ("Birchwood Hotel", date(2026, 1, 12), date(2026, 2, 11), 3400.00, "open"),
    ("Copperline Realty", date(2026, 1, 20), date(2026, 2, 19), 860.50, "settled"),
    ("Dunmore Residence", date(2026, 1, 28), date(2026, 2, 27), 2100.00, "sent"),
    ("Alder Cafe", date(2026, 2, 2), date(2026, 3, 4), 475.00, "paid"),
    ("Elmstead Clinic", date(2026, 2, 6), date(2026, 3, 8), 5200.00, "open"),
    ("Fernhill Bakery", date(2026, 2, 10), date(2026, 3, 12), 640.00, "settled"),
    ("Birchwood Hotel", date(2026, 2, 15), date(2026, 3, 17), 1980.00, "paid"),
    ("Granger Office Park", date(2026, 2, 20), date(2026, 3, 22), 7450.00, "sent"),
    ("Copperline Realty", date(2026, 2, 25), date(2026, 3, 27), 920.00, "open"),
    ("Hollis Apartments", date(2026, 3, 1), date(2026, 3, 31), 3150.00, "open"),
    ("Dunmore Residence", date(2026, 3, 3), date(2026, 4, 2), 1375.00, "open"),
    ("Ivybridge School", date(2026, 3, 6), date(2026, 4, 5), 2640.00, "sent"),
    ("Elmstead Clinic", date(2026, 3, 9), date(2026, 4, 8), 890.00, "paid"),
    ("Fernhill Bakery", date(2026, 3, 12), date(2026, 4, 11), 415.75, "open"),
    ("Juniper Lofts", date(2026, 3, 16), date(2026, 4, 15), 4800.00, "sent"),
    ("Granger Office Park", date(2026, 3, 20), date(2026, 4, 19), 1120.00, "settled"),
    ("Alder Cafe", date(2026, 3, 24), date(2026, 4, 23), 560.00, "open"),
    ("Larkspur Gallery", date(2026, 3, 27), date(2026, 4, 26), 2275.00, "sent"),
    ("Birchwood Hotel", date(2026, 3, 30), date(2026, 4, 29), 3060.00, "open"),
    ("Hollis Apartments", date(2026, 1, 15), date(2026, 2, 14), 1500.00, "settled"),
    ("Ivybridge School", date(2026, 2, 28), date(2026, 3, 30), 980.00, "open"),
]


def render_date(d):
    if rng.random() < 0.65:
        return d.isoformat()
    return f"{d.month:02d}/{d.day:02d}/{d.year}"


def render_amount(v):
    return rng.choice([f"{v:.2f}", f"{v:.2f}", f"${v:,.2f}", f"{v:,.2f}", f"{v:g}"])


def render_status(s):
    return rng.choice([s.capitalize(), s.capitalize(), s.capitalize(), s.upper(), s + " "])


rows = []
for n, (client, issued, due, amount, status) in enumerate(INVOICES, start=1):
    rows.append({
        "invoice_id": f"I{n:02d}",
        "client": client,
        "issue_date": issued.isoformat(),
        "due_date": render_date(due),
        "amount": render_amount(amount),
        "status": render_status(status),
    })

write_csv(pd.DataFrame(rows), "invoices")
