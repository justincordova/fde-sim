"""Reference implementation of the Part 2 tool: find_meal_overages.

Same rules as solution.py. Meal lines are any category starting with 'MEAL' (after
trimming and upper-casing). Toronto amounts are CAD and are converted at the flat 0.73
policy rate. Shared meals are divided by attendee_count (blank means 1). Per employee per
day, the meal total is compared with the cap: $150 for job level 8 and up, $75 otherwise.
"""

import re
from datetime import datetime

BASE_LIMIT = 75.0
EXEC_LIMIT = 150.0
EXEC_LEVEL = 8
CAD_RATE = 0.73


def parse_amount(value):
    s = value.replace("$", "").replace(",", "").strip()
    return float(s) if s else None


def parse_date(value):
    v = value.strip()
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(v, fmt).date()
        except ValueError:
            pass
    raise ValueError(v)


def first_int(value, default):
    m = re.search(r"\d+", value)
    return int(m.group()) if m else default


def find_meal_overages(expense_lines, employees):
    info = {}
    for row in employees:
        info[row["employee_id"].strip().upper()] = {
            "toronto": row["office"].strip().upper() == "TORONTO",
            "level": first_int(row["job_level"], 0),
        }
    daily = {}
    for row in expense_lines:
        if not row["category"].strip().upper().startswith("MEAL"):
            continue
        amount = parse_amount(row["amount"])
        if amount is None:
            continue
        eid = row["employee_id"].strip().upper()
        person = info.get(eid, {"toronto": False, "level": 0})
        usd = amount * CAD_RATE if person["toronto"] else amount
        usd = usd / max(first_int(row["attendee_count"], 1), 1)
        key = (eid, parse_date(row["expense_date"]).isoformat())
        daily[key] = daily.get(key, 0.0) + usd

    overages = []
    for (eid, day), usd in sorted(daily.items()):
        level = info.get(eid, {"level": 0})["level"]
        cap = EXEC_LIMIT if level >= EXEC_LEVEL else BASE_LIMIT
        total = round(usd, 2)
        if total > cap:
            overages.append({"employee_id": eid, "date": day, "excess_usd": round(total - cap, 2)})
    return {
        "overages": overages,
        "total_excess_usd": round(sum(o["excess_usd"] for o in overages), 2),
    }
