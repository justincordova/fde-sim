"""Reference solution: group vendor records that are the same company, and find inactive
vendors that were still paid.

Two records are the same company when they share a real tax ID (digits only), or when at
least one of them has no real tax ID and they share a normalized name and 5-digit ZIP.
Placeholder tax IDs (999999999, 000000000) count as missing. An inactive vendor has a
problem only if it has spend dated after it was made inactive.

NAIVE=<fact id> turns off that hidden fact's rule.
"""

import json
import re

import pandas as pd

PLACEHOLDERS = {"999999999", "000000000"}
SUFFIXES = {"inc", "incorporated", "llc", "corp", "corporation", "co", "company", "ltd", "limited"}

vendors = load_csv("vendors")
spend = load_csv("spend")


def norm_tax(value):
    digits = re.sub(r"[^0-9]", "", value)
    if len(digits) != 9:
        return ""
    if NAIVE != "placeholder_tax_ids" and digits in PLACEHOLDERS:
        return ""
    return digits


def norm_name(value):
    s = value.lower().replace(".", "")
    s = re.sub(r"[^a-z0-9&]+", " ", s)
    return " ".join(t for t in s.split() if t not in SUFFIXES)


def norm_zip(value):
    digits = value.strip().split("-")[0]
    digits = re.sub(r"[^0-9]", "", digits)
    return digits.zfill(5) if digits else ""


v = vendors.copy()
v["tax"] = v["tax_id"].map(norm_tax)
v["name_key"] = v["vendor_name"].map(norm_name) + "|" + v["zip"].map(norm_zip)

parent = {vid: vid for vid in v["vendor_id"]}


def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb:
        parent[max(ra, rb)] = min(ra, rb)


for _, ids in v[v["tax"] != ""].groupby("tax")["vendor_id"]:
    ids = list(ids)
    for other in ids[1:]:
        union(ids[0], other)

if NAIVE != "name_zip_fallback":
    for _, group in v.groupby("name_key"):
        if len(group) < 2 or (group["tax"] != "").all():
            continue
        missing = group[group["tax"] == ""]["vendor_id"].tolist()
        for a in missing:
            for b in group["vendor_id"]:
                union(a, b)

v["root"] = v["vendor_id"].map(find)
sizes = v.groupby("root")["vendor_id"].transform("size")
clustered = v[sizes >= 2].sort_values(["root", "vendor_id"]).copy()
clustered["group_number"] = clustered.groupby("root", sort=True).ngroup() + 1
clustered["company_group"] = clustered["group_number"].map(lambda n: f"C{n:03d}")
write_csv(clustered[["vendor_id", "company_group"]].reset_index(drop=True), "result", target="output")

s = spend.copy()
s["cents"] = s["amount"].map(lambda a: int(round(float(a) * 100)))
inactive = v[v["status"].str.strip().str.upper() == "INACTIVE"][["vendor_id", "status_date"]]
joined = s.merge(inactive, on="vendor_id", how="inner")
if NAIVE != "spend_after_inactive":
    joined = joined[joined["invoice_date"] > joined["status_date"]]

n_clusters = int(clustered["company_group"].nunique())
facts = [
    {"name": "duplicate_cluster_count", "value": n_clusters, "unit": "count", "tolerance": 0},
    {"name": "records_in_clusters", "value": int(len(clustered)), "unit": "count", "tolerance": 0},
    {"name": "extra_vendor_records", "value": int(len(clustered)) - n_clusters, "unit": "count", "tolerance": 0},
    {"name": "missing_tax_id_count", "value": int((v["tax"] == "").sum()), "unit": "count", "tolerance": 0},
    {"name": "inactive_vendor_count", "value": int(len(inactive)), "unit": "count", "tolerance": 0},
    {"name": "inactive_with_spend_count", "value": int(joined["vendor_id"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "inactive_spend_usd", "value": int(joined["cents"].sum()) / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "vendor_rows", "value": int(len(vendors)), "unit": "count", "tolerance": 0},
    {"name": "spend_rows", "value": int(len(spend)), "unit": "count", "tolerance": 0},
    {"name": "distinct_spend_vendor_ids", "value": int(spend["vendor_id"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "blank_tax_id_count", "value": int((vendors["tax_id"].str.strip() == "").sum()), "unit": "count", "tolerance": 0},
    {"name": "spend_amount_total_usd", "value": int(s["cents"].sum()) / 100, "unit": "usd", "tolerance": 0.01},
]
print(json.dumps({"facts": facts}))
