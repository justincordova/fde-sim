"""Reference implementation of the Part 2 tool: overdue_invoices.

Same rules as solution.py. An invoice is overdue when it's unpaid and its due date is before
March 31, 2026, the day the export was pulled. Paid and Settled both mean paid; Open and Sent
are unpaid. Due dates are YYYY-MM-DD or MM/DD/YYYY.
"""

from datetime import date, datetime

AS_OF = date(2026, 3, 31)
PAID = {"PAID", "SETTLED"}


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


def overdue_invoices(invoices):
    overdue = []
    total = 0.0
    for row in invoices:
        if row["status"].strip().upper() in PAID:
            continue
        if parse_date(row["due_date"]) < AS_OF:
            overdue.append(row["invoice_id"].strip())
            total += parse_amount(row["amount"])
    return {"overdue": sorted(overdue), "count": len(overdue), "amount_due_usd": round(total, 2)}
