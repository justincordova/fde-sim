"""Reference solution: match March bank lines to GL cash entries.

GL amount = debit - credit, the same sign as the bank (money in is positive).
1. Entries posted in error and their reversals (memo starts with "REV", same reference)
   are set aside: they cancel out and never reach the bank.
2. One-to-one: same amount, and the bank date is 0 to 7 days after the GL date.
3. Card batches: a bank MERCHANT DEPOSIT equals the sum of the previous business day's
   card settlement entries.

NAIVE=<fact id> turns off that hidden fact's rule.
"""

import json
from datetime import timedelta

import pandas as pd

bank = load_csv("bank")
gl = load_csv("gl")


def cents(value):
    value = value.strip()
    return int(round(float(value) * 100)) if value else 0


b = bank.copy()
b["date"] = pd.to_datetime(b["post_date"], format="%m/%d/%Y")
b["cents"] = b["amount"].map(cents)

g = gl.copy()
g["date"] = pd.to_datetime(g["entry_date"], format="%Y-%m-%d")
g["cents"] = g["debit"].map(cents) - g["credit"].map(cents)

reversal_refs = set(g[g["memo"].str.strip().str.upper().str.startswith("REV")]["reference"].str.strip())
g["reversal_pair"] = g["reference"].str.strip().isin(reversal_refs) & (g["reference"].str.strip() != "")
if NAIVE == "reversed_entries":
    g["reversal_pair"] = False
active_gl = g[~g["reversal_pair"]]

window_days = 3 if NAIVE == "check_clearing_window" else 7
groups = []
matched_gl = set()

gl_by_cents = {}
for row in active_gl.sort_values(["date", "gl_entry_id"]).itertuples():
    gl_by_cents.setdefault(row.cents, []).append(row)

for row in b.sort_values(["date", "bank_txn_id"]).itertuples():
    for candidate in gl_by_cents.get(row.cents, []):
        lag = (row.date - candidate.date).days
        if candidate.gl_entry_id not in matched_gl and 0 <= lag <= window_days:
            matched_gl.add(candidate.gl_entry_id)
            groups.append((row.bank_txn_id, [candidate.gl_entry_id], row.date))
            break

matched_bank = {bank_id for bank_id, _, _ in groups}


def previous_business_day(d):
    d = d - timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


if NAIVE != "batched_card_deposits":
    cards = active_gl[active_gl["memo"].str.strip().str.lower().str.startswith("card settlement")]
    for row in b.sort_values(["date", "bank_txn_id"]).itertuples():
        if row.bank_txn_id in matched_bank or "MERCHANT DEPOSIT" not in row.description.upper():
            continue
        day = cards[(cards["date"] == previous_business_day(row.date)) & ~cards["gl_entry_id"].isin(matched_gl)]
        if len(day) > 0 and int(day["cents"].sum()) == row.cents:
            ids = day["gl_entry_id"].tolist()
            matched_gl.update(ids)
            matched_bank.add(row.bank_txn_id)
            groups.append((row.bank_txn_id, ids, row.date))

groups.sort(key=lambda grp: (grp[2], grp[0]))
out = []
for n, (bank_id, gl_ids, _) in enumerate(groups, start=1):
    label = f"M{n:03d}"
    out.append({"source": "bank", "id": bank_id, "match_id": label})
    out.extend({"source": "gl", "id": gid, "match_id": label} for gid in gl_ids)
write_csv(pd.DataFrame(out, columns=["source", "id", "match_id"]), "result", target="output")

unmatched_bank = b[~b["bank_txn_id"].isin(matched_bank)]
unmatched_gl = active_gl[~active_gl["gl_entry_id"].isin(matched_gl)]

facts = [
    {"name": "matched_group_count", "value": len(groups), "unit": "count", "tolerance": 0},
    {"name": "matched_bank_count", "value": len(matched_bank), "unit": "count", "tolerance": 0},
    {"name": "unmatched_bank_count", "value": int(len(unmatched_bank)), "unit": "count", "tolerance": 0},
    {"name": "unmatched_gl_count", "value": int(len(unmatched_gl)), "unit": "count", "tolerance": 0},
    {"name": "unmatched_bank_net_usd", "value": int(unmatched_bank["cents"].sum()) / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "unmatched_gl_net_usd", "value": int(unmatched_gl["cents"].sum()) / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "bank_rows", "value": int(len(bank)), "unit": "count", "tolerance": 0},
    {"name": "gl_rows", "value": int(len(gl)), "unit": "count", "tolerance": 0},
    {"name": "bank_net_total_usd", "value": int(b["cents"].sum()) / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "gl_net_total_usd", "value": int(g["cents"].sum()) / 100, "unit": "usd", "tolerance": 0.01},
    {"name": "blank_gl_reference_count", "value": int((gl["reference"].str.strip() == "").sum()), "unit": "count", "tolerance": 0},
]
print(json.dumps({"facts": facts}))
