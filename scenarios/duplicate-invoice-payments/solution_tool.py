"""Reference implementation of the Part 2 tool: find_duplicate_payments.

Same rule as solution.py: two or more non-void payments for the same supplier (vendor
records that share a tax ID are one supplier), the same invoice number (ignoring case,
spaces, dashes and leading zeros) and the same amount. For the two vendors that bill the
same invoice number every month, the invoice month must match too.
"""

import re
from datetime import datetime

RECURRING_VENDORS = {"V1015", "V1022"}


def norm_invoice(value):
    s = re.sub(r"[^A-Z0-9]", "", value.strip().upper())
    return re.sub(r"(?<![0-9])0+(?=[0-9])", "", s)


def cents(value):
    return int(round(float(value.replace("$", "").replace(",", "").strip()) * 100))


def month(value):
    value = value.strip()
    parsed = datetime.strptime(value, "%m/%d/%Y" if "/" in value else "%Y-%m-%d")
    return parsed.strftime("%Y-%m")


def supplier_ids(vendors):
    """Maps each vendor ID to one ID per supplier: records sharing a tax ID are one supplier."""
    by_tax = {}
    for row in vendors:
        tax = re.sub(r"[^0-9]", "", row["tax_id"])
        if tax:
            by_tax.setdefault(tax, []).append(row["vendor_id"].strip())
    canonical = {}
    for ids in by_tax.values():
        for vid in ids:
            canonical[vid] = min(ids)
    return canonical


def find_duplicate_payments(payments, vendors):
    supplier = supplier_ids(vendors)
    groups = {}
    for row in payments:
        if row["payment_status"].strip().upper() == "VOID":
            continue
        invoice = norm_invoice(row["invoice_number"])
        if invoice == "":
            continue
        vendor = row["vendor_id"].strip()
        period = month(row["invoice_date"]) if vendor in RECURRING_VENDORS else ""
        key = (supplier.get(vendor, vendor), invoice, cents(row["amount"]), period)
        groups.setdefault(key, []).append(row["payment_id"].strip())
    found = sorted(sorted(ids) for ids in groups.values() if len(ids) >= 2)
    extra = sum((len(ids) - 1) * key[2] for key, ids in groups.items() if len(ids) >= 2)
    return {"groups": found, "duplicate_amount_usd": round(extra / 100, 2)}
