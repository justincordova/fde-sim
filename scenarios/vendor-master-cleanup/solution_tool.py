"""Reference implementation of the Part 2 tool: review_vendor_master.

Same rules as solution.py. Two records are the same company when they share a real tax ID
(9 digits, not a placeholder like 999999999 or 000000000), or when at least one of them
has no real tax ID and they share a normalized name and 5-digit ZIP. An inactive vendor
was paid after deactivation when it has an invoice dated after its status_date.
"""

import re

PLACEHOLDERS = {"999999999", "000000000"}
SUFFIXES = {"inc", "incorporated", "llc", "corp", "corporation", "co", "company", "ltd", "limited"}


def norm_tax(value):
    digits = re.sub(r"[^0-9]", "", value)
    if len(digits) != 9 or digits in PLACEHOLDERS:
        return ""
    return digits


def norm_name(value):
    s = value.lower().replace(".", "")
    s = re.sub(r"[^a-z0-9&]+", " ", s)
    return " ".join(t for t in s.split() if t not in SUFFIXES)


def norm_zip(value):
    digits = re.sub(r"[^0-9]", "", value.strip().split("-")[0])
    return digits.zfill(5) if digits else ""


def duplicate_groups(vendors):
    ids = [row["vendor_id"] for row in vendors]
    parent = {vid: vid for vid in ids}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    by_tax = {}
    by_name = {}
    for row in vendors:
        tax = norm_tax(row["tax_id"])
        if tax:
            by_tax.setdefault(tax, []).append(row["vendor_id"])
        key = norm_name(row["vendor_name"]) + "|" + norm_zip(row["zip"])
        by_name.setdefault(key, []).append((row["vendor_id"], tax))
    for group in by_tax.values():
        for other in group[1:]:
            union(group[0], other)
    for members in by_name.values():
        missing = [vid for vid, tax in members if tax == ""]
        if len(members) < 2 or not missing:
            continue
        for a in missing:
            for b, _ in members:
                union(a, b)

    clusters = {}
    for vid in ids:
        clusters.setdefault(find(vid), []).append(vid)
    return sorted(sorted(c) for c in clusters.values() if len(c) >= 2)


def review_vendor_master(vendors, spend):
    inactive = {
        row["vendor_id"]: row["status_date"]
        for row in vendors
        if row["status"].strip().upper() == "INACTIVE"
    }
    paid = set()
    cents = 0
    for row in spend:
        since = inactive.get(row["vendor_id"])
        if since is not None and row["invoice_date"] > since:
            paid.add(row["vendor_id"])
            cents += int(round(float(row["amount"]) * 100))
    return {
        "duplicate_groups": duplicate_groups(vendors),
        "inactive_paid": sorted(paid),
        "inactive_spend_usd": round(cents / 100, 2),
    }
