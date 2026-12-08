"""Generates vendors.csv and spend.csv for the vendor master cleanup scenario. Deterministic."""

import random
from datetime import date, timedelta

import pandas as pd

rng = random.Random(77311)

FIRST = [
    "Allied", "Apex", "Beacon", "Benchmark", "Cascade", "Centennial", "Clearview", "Commonwealth",
    "Crescent", "Crestline", "Eastgate", "Elm Street", "Empire", "Fairfield", "Frontier", "Gateway",
    "Golden Gate", "Harbor", "Heritage", "Highland", "Hudson", "Keystone", "Lakeside", "Liberty",
    "Madison", "Metro", "Midland", "Mission", "Northgate", "Oakridge", "Pacific", "Patriot",
    "Pioneer", "Prairie", "Premier", "Quantum", "Redwood", "Regal", "Ridgeline", "Riverside",
    "Sterling", "Summit", "Sunrise", "Tristate", "Union", "Valley", "Vista", "Westfield",
]
SECOND = [
    "Medical Supply", "Linen Services", "Lab Diagnostics", "Imaging", "Staffing", "Pharmacy Services",
    "Biomedical", "Courier", "Food Services", "Facilities", "HVAC", "Security", "Waste Solutions",
    "Surgical", "Uniforms", "Printing", "Consulting", "Software", "Elevator", "Electric",
]
SUFFIXES = ["Inc.", "LLC", "Corp.", "Co.", "Ltd."]
SUFFIX_VARIANTS = {
    "Inc.": ["Inc", ", Inc.", "Incorporated", "INC"],
    "LLC": ["L.L.C.", ", LLC", "llc"],
    "Corp.": ["Corp", "Corporation", ", Corp."],
    "Co.": ["Co", "Company"],
    "Ltd.": ["Ltd", "Limited"],
}
PLACES = [
    ("Boston", "MA", "021"), ("Worcester", "MA", "016"), ("Providence", "RI", "029"),
    ("Hartford", "CT", "061"), ("Newark", "NJ", "071"), ("Trenton", "NJ", "086"),
    ("Albany", "NY", "122"), ("Buffalo", "NY", "142"), ("Pittsburgh", "PA", "152"),
    ("Philadelphia", "PA", "191"), ("Baltimore", "MD", "212"), ("Richmond", "VA", "232"),
]
STREETS = ["Main St", "Commerce Dr", "Industrial Way", "Harbor Rd", "Park Ave", "Mill St", "Elm St", "Route 9"]
PLACEHOLDER_TAX_IDS = ["999999999", "000000000"]

names = rng.sample([f"{a} {b}" for a in FIRST for b in SECOND], 300)
used_tax_ids = set()


def new_tax_id():
    while True:
        t = f"{rng.randint(10, 98)}{rng.randint(1000000, 9999999)}"
        if t not in used_tax_ids:
            used_tax_ids.add(t)
            return t


companies = []
for base in names:
    city, state, prefix = rng.choice(PLACES)
    companies.append(
        {
            "base": base,
            "suffix": rng.choice(SUFFIXES),
            "tax_id": new_tax_id(),
            "address": f"{rng.randint(10, 9800)} {rng.choice(STREETS)}",
            "city": city,
            "state": state,
            "zip": f"{prefix}{rng.randint(1, 99):02d}",
        }
    )


def fmt_tax(t):
    return f"{t[:2]}-{t[2:]}" if rng.random() < 0.5 else t


def record(company, variant):
    suffix = company["suffix"]
    name = f"{company['base']} {suffix}"
    zip_code = company["zip"]
    if variant:
        alt = rng.choice(SUFFIX_VARIANTS[suffix])
        name = f"{company['base']}{alt}" if alt.startswith(",") else f"{company['base']} {alt}"
        r = rng.random()
        if r < 0.3:
            name = name.upper()
        elif r < 0.5:
            name = name.replace(".", "")
        z = rng.random()
        if z < 0.35 and zip_code.startswith("0"):
            zip_code = zip_code.lstrip("0")
        elif z < 0.6:
            zip_code = f"{zip_code}-{rng.randint(1000, 9999)}"
    return {
        "vendor_name": name,
        "tax_id": fmt_tax(company["tax_id"]),
        "address": company["address"],
        "city": company["city"],
        "state": company["state"],
        "zip": zip_code,
    }


records = []
for i, company in enumerate(companies):
    records.append(dict(record(company, False), company=i))

dup_companies = rng.sample(range(len(companies)), 52)
extra_records = []
for k, ci in enumerate(dup_companies):
    copies = 2 if k < 8 else 1
    for _ in range(copies):
        rec = dict(record(companies[ci], True), company=ci)
        extra_records.append(rec)
        records.append(rec)

# Blank tax IDs: a third of the extra records (so only name + ZIP can link them) plus some singles.
for rec in rng.sample(extra_records, 20):
    rec["tax_id"] = ""
singles = [r for r in records if r["company"] not in dup_companies]
for rec in rng.sample(singles, 18):
    rec["tax_id"] = ""

# Placeholder tax IDs: some on duplicate records, the rest on unrelated single records.
with_tax = [r for r in extra_records if r["tax_id"] != ""]
for rec in rng.sample(with_tax, 5):
    rec["tax_id"] = rng.choice(PLACEHOLDER_TAX_IDS)
for rec in rng.sample([r for r in singles if r["tax_id"] != ""], 11):
    rec["tax_id"] = rng.choice(PLACEHOLDER_TAX_IDS)
    if rng.random() < 0.5:
        rec["tax_id"] = f"{rec['tax_id'][:2]}-{rec['tax_id'][2:]}"

rng.shuffle(records)
vendor_rows = []
for i, rec in enumerate(records):
    created = date(2014, 1, 1) + timedelta(days=rng.randint(0, 4000))
    vendor_rows.append(
        {
            "vendor_id": f"VN{20001 + i}",
            "vendor_name": rec["vendor_name"],
            "tax_id": rec["tax_id"],
            "address": rec["address"],
            "city": rec["city"],
            "state": rec["state"],
            "zip": rec["zip"],
            "status": "ACTIVE",
            "status_date": created.isoformat(),
            "created_date": created.isoformat(),
        }
    )

inactive = rng.sample(range(len(vendor_rows)), 36)
for i in inactive:
    changed = date(2025, 1, 1) + timedelta(days=rng.randint(0, 500))
    vendor_rows[i]["status"] = "INACTIVE"
    vendor_rows[i]["status_date"] = changed.isoformat()

SPEND_START, SPEND_END = date(2025, 1, 1), date(2026, 6, 30)
spend = []
for i, row in enumerate(vendor_rows):
    if i in inactive:
        continue
    for _ in range(rng.choice([0, 1, 2, 3, 5, 8, 12])):
        spend.append((row["vendor_id"], SPEND_START + timedelta(days=rng.randint(0, (SPEND_END - SPEND_START).days))))

for k, i in enumerate(inactive[:22]):
    row = vendor_rows[i]
    changed = date.fromisoformat(row["status_date"])
    for _ in range(rng.randint(1, 4)):
        before = changed - timedelta(days=rng.randint(1, 120))
        spend.append((row["vendor_id"], max(before, SPEND_START)))
    if k < 13:
        for _ in range(rng.randint(1, 3)):
            spend.append((row["vendor_id"], min(changed + timedelta(days=rng.randint(1, 150)), SPEND_END)))

spend.sort(key=lambda s: (s[1], s[0]))
spend_rows = [
    {
        "invoice_id": f"SI-{300001 + n}",
        "vendor_id": vid,
        "invoice_date": d.isoformat(),
        "amount": f"{round(rng.lognormvariate(7.4, 1.0), 2):.2f}",
    }
    for n, (vid, d) in enumerate(spend)
]

write_csv(pd.DataFrame(vendor_rows), "vendors")
write_csv(pd.DataFrame(spend_rows), "spend")
