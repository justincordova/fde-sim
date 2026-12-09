"""Reference implementation of the Part 2 tool: reconcile_cash.

Same rules as solution.py. GL amount = debit - credit, the same sign as the bank.
1. Entries posted in error and their reversals (memo starts with "REV", same reference)
   are left out: they cancel out and never reach the bank.
2. One-to-one: same amount, and the bank date is 0 to 7 days after the GL date. Bank lines
   are matched in date order, each to the earliest unmatched GL entry that fits.
3. Card batches: a bank MERCHANT DEPOSIT equals the sum of the previous business day's
   card settlement entries.
"""

from datetime import date, datetime, timedelta

WINDOW_DAYS = 7


def cents(value):
    value = value.strip()
    return int(round(float(value) * 100)) if value else 0


def previous_business_day(d):
    d = d - timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def reconcile_cash(bank, gl):
    lines = sorted(
        (datetime.strptime(r["post_date"].strip(), "%m/%d/%Y").date(), r["bank_txn_id"], cents(r["amount"]), r["description"])
        for r in bank
    )
    reversal_refs = {
        r["reference"].strip() for r in gl if r["memo"].strip().upper().startswith("REV")
    }
    entries = []
    for r in gl:
        ref = r["reference"].strip()
        if ref and ref in reversal_refs:
            continue
        entries.append(
            (
                date.fromisoformat(r["entry_date"].strip()),
                r["gl_entry_id"],
                cents(r["debit"]) - cents(r["credit"]),
                r["memo"].strip().lower(),
            )
        )
    entries.sort()

    matched_gl = set()
    matches = {}
    for day, bank_id, amount, _ in lines:
        for gl_day, gl_id, gl_amount, _ in entries:
            if gl_amount == amount and gl_id not in matched_gl and 0 <= (day - gl_day).days <= WINDOW_DAYS:
                matched_gl.add(gl_id)
                matches[bank_id] = [gl_id]
                break

    cards = [e for e in entries if e[3].startswith("card settlement")]
    for day, bank_id, amount, description in lines:
        if bank_id in matches or "MERCHANT DEPOSIT" not in description.upper():
            continue
        batch = [e for e in cards if e[0] == previous_business_day(day) and e[1] not in matched_gl]
        if batch and sum(e[2] for e in batch) == amount:
            ids = [e[1] for e in batch]
            matched_gl.update(ids)
            matches[bank_id] = ids

    return {
        "matches": [{"bank": b, "gl": sorted(ids)} for b, ids in sorted(matches.items())],
        "unmatched_bank": sorted(b for _, b, _, _ in lines if b not in matches),
        "unmatched_gl": sorted(e[1] for e in entries if e[1] not in matched_gl),
    }
