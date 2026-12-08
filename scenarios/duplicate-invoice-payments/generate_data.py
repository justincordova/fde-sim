"""Generates payments.csv and vendors.csv for the duplicate invoice payments scenario.

Deterministic: one seeded RNG, consumed in a fixed order. Amounts are written as
formatted strings, so the output is the same on every CPU architecture.
"""

import random
import re
from datetime import date, timedelta

import pandas as pd

rng = random.Random(41027)

VENDORS = [
    ("V1001", "Atlas Industrial Supply", "Inc."),
    ("V1002", "Bayside Electrical", "LLC"),
    ("V1003", "Cardinal Office Products", "Inc."),
    ("V1004", "Delta Hydraulics", "Corp."),
    ("V1005", "Evergreen Janitorial", "LLC"),
    ("V1006", "Foxglove Logistics", "Inc."),
    ("V1007", "Granite Safety Gear", "LLC"),
    ("V1008", "Harborview Paints", "Inc."),
    ("V1009", "Ironclad Welding", "Corp."),
    ("V1010", "Juniper IT Services", "LLC"),
    ("V1011", "Keystone Rope & Rigging", "Inc."),
    ("V1012", "Lighthouse Marine Electronics", "LLC"),
    ("V1013", "Meridian Freight", "Inc."),
    ("V1014", "Nautilus Pumps", "Corp."),
    ("V1015", "Harbor Point Properties", "LLC"),
    ("V1016", "Osprey Uniforms", "Inc."),
    ("V1017", "Pinnacle Coatings", "LLC"),
    ("V1018", "Quayside Fuel Services", "Inc."),
    ("V1019", "Riverbend Packaging", "LLC"),
    ("V1020", "Saltmarsh Engineering", "Inc."),
    ("V1021", "Tidewater Steel", "Corp."),
    ("V1022", "Cobalt Telecom", "Inc."),
    ("V1023", "Upland Lumber", "LLC"),
    ("V1024", "Vanguard Valves", "Inc."),
    ("V1025", "Westport Canvas", "LLC"),
    ("V1026", "Yardarm Hardware", "Inc."),
    ("V1027", "Zephyr Cleaning Supply", "LLC"),
    ("V1028", "Anchor Point Insurance", "Inc."),
    ("V1029", "Bluewater Diesel", "Corp."),
    ("V1030", "Coastline Printing", "LLC"),
    ("V1031", "Driftwood Catering", "Inc."),
    ("V1032", "Eastbay Generators", "LLC"),
    ("V1033", "Fathom Sonar Systems", "Inc."),
    ("V1034", "Gulfstream Batteries", "Corp."),
    ("V1035", "Helmsman Training", "LLC"),
    ("V1036", "Inlet Sandblasting", "Inc."),
    ("V1037", "Jetty Waste Removal", "LLC"),
    ("V1038", "Kelp Coast Chemicals", "Inc."),
    ("V1039", "Leeward Cranes", "Corp."),
    ("V1040", "Mooring Line Supply", "LLC"),
    ("V1041", "Outrigger Software", "Inc."),
    ("V1042", "Portside Tools", "LLC"),
    ("V1043", "Northwind Fasteners", "LLC"),
]
MERGED_OLD, MERGED_NEW = "V1043", "V1187"
MIGRATION = date(2026, 5, 1)
RECURRING = {"V1015": ("RENT", "18500.00", 1), "V1022": ("MONTHLY-SVC", "2340.75", 5)}
START, END = date(2026, 1, 5), date(2026, 6, 26)


def full_name(vid):
    if vid == MERGED_NEW:
        return "Northwind Fasteners, LLC"
    for v, name, suffix in VENDORS:
        if v == vid:
            return f"{name} {suffix}"
    raise ValueError(vid)


def invoice_format(vid):
    initials = "".join(w[0] for w in full_name(vid).split()[:2]).upper()
    style = int(vid[1:]) % 4
    if style == 0:
        return lambda n: f"INV-{n:05d}"
    if style == 1:
        return lambda n: f"{n}"
    if style == 2:
        return lambda n: f"A{n:06d}"
    return lambda n: f"{initials}-{n:04d}"


def random_date(lo, hi):
    return lo + timedelta(days=rng.randint(0, (hi - lo).days))


def random_amount():
    return round(min(rng.lognormvariate(7.1, 0.95), 95000.0), 2)


def render_name(name):
    r = rng.random()
    if r < 0.7:
        return name
    if r < 0.8:
        return name.upper()
    if r < 0.9:
        return name + " "
    return name.replace(" Inc.", " Inc").replace(" LLC", ", LLC").replace(" Corp.", " Corp")


def variant_invoice(number):
    r = rng.random()
    if r < 0.3:
        return number.lower()
    if r < 0.55:
        return number.replace("-", " ")
    if r < 0.8:
        stripped = re.sub(r"(?<![0-9])0+(?=[0-9])", "", number)
        return stripped if stripped != number else number + " "
    return number + " "


def render_amount(value):
    r = rng.random()
    if r < 0.6:
        return f"{value:.2f}"
    if r < 0.85:
        return f"{value:,.2f}"
    return f"${value:,.2f}"


def render_date(d):
    return d.isoformat() if rng.random() < 0.65 else d.strftime("%m/%d/%Y")


invoices = []
for vid, _name, _suffix in VENDORS:
    if vid in RECURRING:
        continue
    fmt = invoice_format(vid)
    n = rng.randint(100, 9000)
    for _ in range(rng.randint(18, 36)):
        n += rng.randint(1, 9)
        inv_date = random_date(START, END)
        owner = vid
        if vid == MERGED_OLD and inv_date >= MIGRATION:
            owner = MERGED_NEW
        invoices.append({"vendor_id": owner, "invoice_number": fmt(n), "invoice_date": inv_date, "amount": random_amount()})

for vid, (number, amount, day) in RECURRING.items():
    for month in range(1, 7):
        invoices.append({"vendor_id": vid, "invoice_number": number, "invoice_date": date(2026, month, day), "amount": float(amount)})


def payment(inv, status="CLEARED", variant=False, delay=None):
    paid = inv["invoice_date"] + timedelta(days=delay if delay is not None else rng.randint(15, 45))
    vid = inv["vendor_id"]
    return {
        "vendor_id": vid,
        "vendor_name": render_name(full_name(vid)),
        "invoice_number": variant_invoice(inv["invoice_number"]) if variant else inv["invoice_number"],
        "invoice_date": inv["invoice_date"],
        "amount": inv["amount"],
        "payment_date": paid,
        "payment_status": status,
        "payment_method": rng.choice(["ACH", "ACH", "CHECK", "WIRE"]),
    }


payments = [payment(inv) for inv in invoices]

ordinary = [i for i, inv in enumerate(invoices) if inv["vendor_id"] not in RECURRING and inv["vendor_id"] not in (MERGED_OLD, MERGED_NEW)]
picked = rng.sample(ordinary, 47)
true_dups, voided, blanks = picked[:30], picked[30:38], picked[38:45]

for k, idx in enumerate(true_dups):
    copies = 2 if k < 2 else 1
    for _ in range(copies):
        payments.append(payment(invoices[idx], variant=True, delay=rng.randint(30, 70)))

for idx in voided:
    payments.append(payment(invoices[idx], status="VOID", variant=True, delay=rng.randint(30, 70)))

for idx in blanks:
    payments[idx]["invoice_number"] = ""

old_vendor = [i for i, inv in enumerate(invoices) if inv["vendor_id"] == MERGED_OLD]
for idx in rng.sample(old_vendor, 6):
    copy = dict(invoices[idx], vendor_id=MERGED_NEW)
    p = payment(copy, variant=True)
    p["payment_date"] = random_date(MIGRATION, date(2026, 6, 30))
    payments.append(p)

march_rent = next(inv for inv in invoices if inv["vendor_id"] == "V1015" and inv["invoice_date"].month == 3)
payments.append(payment(march_rent, delay=19))

rows = []
for p in sorted(payments, key=lambda p: (p["payment_date"], p["vendor_id"], p["invoice_number"], p["amount"])):
    rows.append(
        {
            "vendor_id": p["vendor_id"],
            "vendor_name": p["vendor_name"],
            "invoice_number": p["invoice_number"],
            "invoice_date": render_date(p["invoice_date"]),
            "amount": render_amount(p["amount"]),
            "payment_date": p["payment_date"].isoformat(),
            "payment_status": p["payment_status"],
            "payment_method": p["payment_method"],
        }
    )
payments_df = pd.DataFrame(rows)
payments_df.insert(0, "payment_id", [f"P{i:06d}" for i in range(100001, 100001 + len(rows))])

vendor_rows = []
for vid, name, suffix in VENDORS + [(MERGED_NEW, "Northwind Fasteners,", "LLC")]:
    tax_id = f"{rng.randint(10, 99)}-{rng.randint(1000000, 9999999)}"
    if vid == MERGED_NEW:
        tax_id = next(r["tax_id"] for r in vendor_rows if r["vendor_id"] == MERGED_OLD)
    vendor_rows.append(
        {
            "vendor_id": vid,
            "vendor_name": f"{name} {suffix}",
            "tax_id": "" if rng.random() < 0.08 else tax_id,
            "status": "INACTIVE" if vid == MERGED_OLD else "ACTIVE",
            "payment_terms": rng.choice(["NET30", "NET30", "NET45"]),
            "created_date": (date(2026, 5, 1) if vid == MERGED_NEW else random_date(date(2015, 1, 1), date(2025, 6, 30))).isoformat(),
        }
    )

write_csv(pd.DataFrame(vendor_rows), "vendors")
write_csv(payments_df, "payments")
