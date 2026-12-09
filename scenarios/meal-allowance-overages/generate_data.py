"""Generates expense_lines.csv and employees.csv for the meal cap overage scenario.

Deterministic: one seeded RNG, consumed in a fixed order. Amounts are written as
formatted strings, so the output is the same on every machine.
"""

import random
from datetime import date, timedelta

import pandas as pd

rng = random.Random(58213)

FIRST = ["Aisha", "Ben", "Carla", "Devon", "Elena", "Farid", "Grace", "Hector", "Imani", "Jonah",
         "Keiko", "Liam", "Maya", "Nikhil", "Olivia", "Pablo", "Quinn", "Rosa", "Samir", "Tessa",
         "Umar", "Vera", "Wes", "Ximena", "Yusuf", "Zoe", "Marta", "Colin", "Ines", "Raj"]
LAST = ["Abernathy", "Brooks", "Castillo", "Dubois", "Eriksen", "Fong", "Gallagher", "Haddad", "Ibarra",
        "Jensen", "Kowalski", "Lindqvist", "Moreau", "Nakamura", "Osei", "Petrov", "Quintero", "Rahman",
        "Sorensen", "Tran", "Underwood", "Varga", "Whitlock", "Xu", "Yamada", "Zielinski", "Mbeki",
        "Calloway", "Hartigan", "Novak"]
US_OFFICES = ["Chicago", "Boston", "Denver", "Atlanta"]
DEPARTMENTS = ["Sales", "Field Services", "Implementation", "Account Management", "Marketing"]
MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
START = date(2026, 7, 1)
NUM_DAYS = 92
CAD_SCALE = 1.37

LABELS = {
    "breakfast": ["Meals - Breakfast", "Meals-Breakfast", "meals - breakfast", "Meals", "MEALS "],
    "lunch": ["Meals - Lunch", "Meals-Lunch", "meals - lunch", "Meals", " Meal"],
    "dinner": ["Meals - Dinner", "Meals-Dinner", "MEALS - DINNER", "Meals", "Meals & Entertainment"],
    "lodging": ["Lodging", "Hotel", "hotel "],
    "ground": ["Ground Transport", "Taxi/Rideshare", "taxi"],
}
MERCHANTS = {
    "breakfast": ["Corner Bakery", "Starbucks", "Tim Hortons", "Hotel Cafe", "Panera Bread"],
    "lunch": ["Chipotle", "Sweetgreen", "Jimmy John's", "Local Deli", "Airport Grill"],
    "dinner": ["The Capital Grille", "Olive Garden", "Harbor Fish House", "Joe's Steakhouse", "Pho Saigon", "Blue Door Bistro"],
    "lodging": ["Marriott", "Hilton Garden Inn", "Hyatt Place", "Holiday Inn Express"],
    "ground": ["Uber", "Lyft", "Yellow Cab", "Beck Taxi"],
}

employees = []
used_names = set()
for i in range(64):
    while True:
        name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
        if name not in used_names:
            break
    used_names.add(name)
    office = "Toronto" if i % 4 == 1 else rng.choice(US_OFFICES)
    level = rng.choice([8, 9, 10]) if i % 5 == 0 else rng.choice([3, 4, 4, 5, 5, 5, 6, 6, 7])
    employees.append({
        "employee_id": f"E{2040 + i * 3}",
        "name": name,
        "office": office,
        "level": level,
        "department": rng.choice(DEPARTMENTS),
    })

records = []


def add(emp, day, kind, low, high, scale, attendees):
    amount = round(rng.uniform(low, high) * scale, 2)
    records.append({
        "eid": emp["employee_id"],
        "day": day,
        "category": rng.choice(LABELS[kind]),
        "merchant": rng.choice(MERCHANTS[kind]),
        "amount": amount,
        "attendees": attendees,
    })


def single_attendee():
    return "" if rng.random() < 0.85 else "1"


for emp in employees:
    scale = CAD_SCALE if emp["office"] == "Toronto" else 1.0
    is_exec = emp["level"] >= 8
    splurge_cut = 0.4 if is_exec else 0.2
    for k in sorted(rng.sample(range(NUM_DAYS), rng.randint(6, 16))):
        d = START + timedelta(days=k)
        if rng.random() < 0.5:
            add(emp, d, "breakfast", 6, 18, scale, single_attendee())
        if rng.random() < 0.7:
            add(emp, d, "lunch", 10, 28, scale, single_attendee())
        if rng.random() < 0.9:
            r = rng.random()
            if r < 0.12:
                n = rng.randint(2, 6)
                att = rng.choice([str(n), f"{n} ", f"{n} ppl"])
                add(emp, d, "dinner", 28 * n, 65 * n, scale, att)
            elif r < splurge_cut:
                add(emp, d, "dinner", 70, 140, scale, single_attendee())
            else:
                add(emp, d, "dinner", 18, 55, scale, single_attendee())
        add(emp, d, "lodging", 140, 320, scale, "")
        if rng.random() < 0.5:
            add(emp, d, "ground", 12, 60, scale, "")

order = sorted(range(len(records)), key=lambda i: (records[i]["day"], records[i]["eid"], i))
sorted_records = [records[i] for i in order]
blank_positions = set(rng.sample(range(len(sorted_records)), 6))


def render_date(d):
    r = rng.random()
    if r < 0.6:
        return d.isoformat()
    if r < 0.9:
        return f"{d.month:02d}/{d.day:02d}/{d.year}"
    return f"{d.day:02d}-{MONTH_ABBR[d.month - 1]}-{d.year}"


def render_amount(v):
    r = rng.random()
    if r < 0.6:
        return f"{v:.2f}"
    if r < 0.85:
        return f"${v:,.2f}"
    return f"{v:,.2f} "


def render_eid(eid):
    r = rng.random()
    if r < 0.8:
        return eid
    if r < 0.9:
        return eid.lower()
    return eid + " "


rows = []
for pos, rec in enumerate(sorted_records):
    rows.append({
        "line_id": f"XL{pos + 1:05d}",
        "report_id": f"R{rec['eid'][1:]}-{rec['day'].month:02d}",
        "employee_id": render_eid(rec["eid"]),
        "expense_date": render_date(rec["day"]),
        "category": rec["category"],
        "merchant": rec["merchant"],
        "amount": "" if pos in blank_positions else render_amount(rec["amount"]),
        "attendee_count": rec["attendees"],
    })


def render_level(level):
    return rng.choice([f"L{level}", f"L{level:02d}", str(level), f"Level {level}"])


def render_office(office):
    return rng.choice([office, office, office.upper(), office.lower() + " ", " " + office])


emp_rows = []
for emp in employees:
    emp_rows.append({
        "employee_id": emp["employee_id"],
        "employee_name": emp["name"],
        "department": emp["department"],
        "office": render_office(emp["office"]),
        "job_level": render_level(emp["level"]),
    })

write_csv(pd.DataFrame(emp_rows), "employees")
write_csv(pd.DataFrame(rows), "expense_lines")
