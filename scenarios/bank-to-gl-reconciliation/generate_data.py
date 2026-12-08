"""Generates bank.csv and gl.csv for the March bank-to-GL reconciliation scenario. Deterministic.

Every amount is unique, so matches are never ambiguous by amount alone.
"""

import random
from datetime import date, timedelta

import pandas as pd

rng = random.Random(90314)

CUSTOMERS = [
    "Arden Foods", "Blackstone Retail", "Cedar Grove Markets", "Dunmore Hardware", "Elkhorn Grocers",
    "Fernwood Pharmacy", "Glenrock Outfitters", "Hollis Building Supply", "Ivy Lane Bakeries",
    "Jasper Farm Co-op", "Kingsley Beverages", "Lowell Auto Parts",
]
VENDORS = [
    "Pacer Fuel", "Roadline Tires", "Summit Fleet Leasing", "Tollway Authority", "Unified Insurance",
    "Vantage Telematics", "Wexford Parts", "Yellowpine Warehousing", "Zenith Uniforms", "Granger Repair",
]
STORES = ["01", "02", "03", "04"]
MONTH_START, MONTH_END = date(2026, 3, 1), date(2026, 3, 31)

used_cents = set()


def unique_amount(mu, sigma, lo=20.0, hi=250000.0):
    while True:
        cents = int(round(min(max(rng.lognormvariate(mu, sigma), lo), hi) * 100))
        if cents not in used_cents:
            used_cents.add(cents)
            return cents


def claim(cents):
    if cents in used_cents:
        return False
    used_cents.add(cents)
    return True


def is_business(d):
    return d.weekday() < 5


def next_business(d):
    d = d + timedelta(days=1)
    while not is_business(d):
        d += timedelta(days=1)
    return d


BUSINESS_DAYS = [MONTH_START + timedelta(days=i) for i in range(31) if is_business(MONTH_START + timedelta(days=i))]

gl = []
bank = []


def gl_entry(d, memo, reference, cents):
    gl.append({"date": d, "memo": memo, "reference": reference, "cents": cents})


def bank_line(d, description, cents):
    bank.append({"date": d, "description": description, "cents": cents})


# Customer receipts: the bank posts them the same or the next business day.
for n in range(105):
    d = rng.choice(BUSINESS_DAYS[:-1])
    customer = rng.choice(CUSTOMERS)
    cents = unique_amount(8.2, 0.9)
    ref = f"RCPT-{4100 + n}"
    gl_entry(d, f"Customer receipt - {customer}", ref, cents)
    posted = d if rng.random() < 0.3 else next_business(d)
    label = rng.choice(["DEPOSIT", f"ACH CREDIT {customer.upper()}"])
    bank_line(posted, label, cents)

# Two receipts booked on March 31 that the bank posts in April: deposits in transit.
for n in range(2):
    gl_entry(MONTH_END, f"Customer receipt - {rng.choice(CUSTOMERS)}", f"RCPT-{4300 + n}", unique_amount(8.2, 0.9))

# Vendor checks: clear 1 to 7 calendar days after they're written.
check_number = 20410
for n in range(125):
    d = rng.choice(BUSINESS_DAYS[:-6])
    vendor = rng.choice(VENDORS)
    cents = unique_amount(7.6, 0.8)
    check_number += rng.randint(1, 3)
    gl_entry(d, f"Check {check_number} - {vendor}", f"CHK{check_number}", -cents)
    slow = rng.random() < 0.35
    options = [b for b in BUSINESS_DAYS if (4 <= (b - d).days <= 7 if slow else 1 <= (b - d).days <= 3)]
    bank_line(rng.choice(options), f"CHECK {check_number}", -cents)

# Outstanding checks: written late in March, not yet cleared.
for n in range(3):
    check_number += 2
    gl_entry(BUSINESS_DAYS[-2 - n], f"Check {check_number} - {rng.choice(VENDORS)}", f"CHK{check_number}", -unique_amount(7.6, 0.8))

# ACH vendor payments and payroll: same day.
for n in range(70):
    d = rng.choice(BUSINESS_DAYS)
    vendor = rng.choice(VENDORS)
    cents = unique_amount(8.0, 0.9)
    gl_entry(d, f"ACH payment - {vendor}", f"ACH-{7700 + n}", -cents)
    bank_line(d, f"ACH DEBIT {vendor.upper()}", -cents)
for d in [date(2026, 3, 13), date(2026, 3, 27)]:
    cents = unique_amount(11.8, 0.05)
    gl_entry(d, "Payroll funding", "", -cents)
    bank_line(d, "PAYROLL ADP FUNDING", -cents)

# Card settlements: one GL entry per store per day; the bank deposits the day's total
# as one lump the next business day. March 31's batch lands in April.
for d in BUSINESS_DAYS:
    while True:
        parts = [int(round(rng.lognormvariate(7.9, 0.5) * 100)) for _ in STORES[: rng.choice([3, 4])]]
        total = sum(parts)
        if len(set(parts)) == len(parts) and all(p not in used_cents for p in parts) and total not in used_cents:
            break
    for store, cents in zip(STORES, parts):
        claim(cents)
        gl_entry(d, f"Card settlement - Store {store}", f"CS-{d.strftime('%m%d')}-{store}", cents)
    claim(total)
    if d != MONTH_END:
        bank_line(next_business(d), f"MERCHANT DEPOSIT BATCH {d.strftime('%m%d')}", total)

# Entries posted in error and reversed the same month; neither touches the bank.
for n in range(5):
    d = rng.choice(BUSINESS_DAYS[:-3])
    vendor = rng.choice(VENDORS)
    cents = unique_amount(7.8, 0.7)
    ref = f"ACH-{7900 + n}"
    gl_entry(d, f"ACH payment - {vendor}", ref, -cents)
    gl_entry(next_business(d), f"REV ACH payment - {vendor} (posted in error)", ref, cents)

# Bank-only items: service charges and a returned customer check.
for d, cents in [(date(2026, 3, 3), 3500), (date(2026, 3, 16), 4250), (date(2026, 3, 31), 1575)]:
    claim(cents)
    bank_line(d, "SERVICE CHARGE", -cents)
bank_line(date(2026, 3, 19), "RETURNED ITEM NSF", -unique_amount(8.0, 0.5))


def money(cents):
    return f"{cents / 100:.2f}"


gl.sort(key=lambda e: (e["date"], e["reference"], e["memo"], e["cents"]))
bank.sort(key=lambda b: (b["date"], b["description"], b["cents"]))

gl_rows = [
    {
        "gl_entry_id": f"JE-{50001 + i}",
        "entry_date": e["date"].isoformat(),
        "account": "1010 Operating Cash",
        "memo": e["memo"],
        "reference": e["reference"],
        "debit": money(e["cents"]) if e["cents"] > 0 else "",
        "credit": money(-e["cents"]) if e["cents"] < 0 else "",
    }
    for i, e in enumerate(gl)
]
bank_rows = [
    {
        "bank_txn_id": f"BK{880001 + i}",
        "post_date": b["date"].strftime("%m/%d/%Y"),
        "description": b["description"],
        "amount": money(b["cents"]),
    }
    for i, b in enumerate(bank)
]

write_csv(pd.DataFrame(bank_rows), "bank")
write_csv(pd.DataFrame(gl_rows), "gl")
