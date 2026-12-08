"""Reference solution: find duplicate invoice payments.

A duplicate is two or more non-void payments for the same vendor (after merging
re-created vendor IDs), the same invoice number (ignoring case, spaces, dashes and
leading zeros) and the same amount. For vendors that reuse one invoice number every
month, the invoice month must match too.

NAIVE=<fact id> turns off that hidden fact's rule, to prove the fact changes the answer.
"""

import json
import re

import pandas as pd

MERGED_VENDOR_IDS = {"V1043": "V1187"}
RECURRING_VENDORS = {"V1015", "V1022"}


def norm_invoice(value):
    s = re.sub(r"[^A-Z0-9]", "", value.strip().upper())
    return re.sub(r"(?<![0-9])0+(?=[0-9])", "", s)


def parse_amount(value):
    return round(float(value.replace("$", "").replace(",", "").strip()), 2)


def parse_date(value):
    value = value.strip()
    return pd.to_datetime(value, format="%m/%d/%Y" if "/" in value else "%Y-%m-%d")


def blank(series):
    return int((series.str.strip() == "").sum())


payments = load_csv("payments")
vendors = load_csv("vendors")

df = payments.copy()
df["cents"] = df["amount"].map(lambda v: int(round(parse_amount(v) * 100)))
df["inv"] = df["invoice_number"].map(norm_invoice)
df["vendor"] = df["vendor_id"].str.strip()
if NAIVE != "vendor_merge":
    df["vendor"] = df["vendor"].replace(MERGED_VENDOR_IDS)
df["paid"] = df["payment_date"].map(parse_date)
df["is_void"] = df["payment_status"].str.strip().str.upper() == "VOID"

candidates = df[df["inv"] != ""]
if NAIVE != "voided_payments":
    candidates = candidates[~candidates["is_void"]]
if NAIVE != "recurring_invoices":
    period = candidates.apply(
        lambda r: parse_date(r["invoice_date"]).strftime("%Y-%m") if r["vendor"] in RECURRING_VENDORS else "",
        axis=1,
    )
else:
    period = pd.Series("", index=candidates.index)
candidates = candidates.assign(period=period)

key = ["vendor", "inv", "cents", "period"]
sizes = candidates.groupby(key)["payment_id"].transform("size")
dups = candidates[sizes >= 2].sort_values(key + ["paid", "payment_id"]).copy()
dups["group_number"] = dups.groupby(key, sort=True).ngroup() + 1
dups["duplicate_group"] = dups["group_number"].map(lambda n: f"D{n:03d}")

result = dups[["payment_id", "duplicate_group"]].reset_index(drop=True)
write_csv(result, "result", target="output")

group_sizes = dups.groupby("duplicate_group")["payment_id"].size()
group_cents = dups.groupby("duplicate_group")["cents"].first()
extra_cents = int(((group_sizes - 1) * group_cents).sum())
amounts = df["cents"]

facts = [
    {"name": "duplicate_group_count", "value": int(len(group_sizes)), "unit": "count", "tolerance": 0},
    {"name": "duplicate_payment_count", "value": int((group_sizes - 1).sum()), "unit": "count", "tolerance": 0},
    {"name": "duplicate_amount_usd", "value": extra_cents / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "payment_rows", "value": int(len(payments)), "unit": "count", "tolerance": 0},
    {"name": "vendor_rows", "value": int(len(vendors)), "unit": "count", "tolerance": 0},
    {"name": "distinct_payment_ids", "value": int(payments["payment_id"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "distinct_payment_vendor_ids", "value": int(df["vendor_id"].str.strip().nunique()), "unit": "count", "tolerance": 0},
    {"name": "void_payment_count", "value": int(df["is_void"].sum()), "unit": "count", "tolerance": 0},
    {"name": "blank_invoice_number_count", "value": blank(payments["invoice_number"]), "unit": "count", "tolerance": 0},
    {"name": "blank_vendor_tax_id_count", "value": blank(vendors["tax_id"]), "unit": "count", "tolerance": 0},
    {"name": "payment_amount_total_usd", "value": int(amounts.sum()) / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "non_void_payment_amount_total_usd", "value": int(amounts[~df["is_void"]].sum()) / 100, "unit": "usd", "tolerance": 0.01},
]
print(json.dumps({"facts": facts}))
