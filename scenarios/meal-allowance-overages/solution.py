"""Reference solution: employee-days over the daily meal cap.

Meal lines are any category starting with 'MEAL' (after trimming and upper-casing).
Toronto amounts are CAD and are converted at the flat 0.73 policy rate. Shared meals
are divided by attendee_count (blank means 1). Per employee per day, the meal total is
compared with the cap: $150 for job level 8 and up, $75 for everyone else.

NAIVE=<fact id> turns off that hidden fact's rule, to prove the fact changes the answer.
"""

import json
import re
from datetime import datetime

import pandas as pd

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


def blank(series):
    return int((series.str.strip() == "").sum())


lines = load_csv("expense_lines")
employees = load_csv("employees")

emp = employees.copy()
emp["eid"] = emp["employee_id"].str.strip().str.upper()
emp["toronto"] = emp["office"].str.strip().str.upper() == "TORONTO"
emp["level"] = emp["job_level"].map(lambda v: first_int(v, 0))
info = emp.set_index("eid")[["toronto", "level"]].to_dict("index")

df = lines.copy()
df["eid"] = df["employee_id"].str.strip().str.upper()
df["is_meal"] = df["category"].str.strip().str.upper().str.startswith("MEAL")
df["amt"] = df["amount"].map(parse_amount)

meal_rows = []
for rec in df[df["is_meal"]].to_dict("records"):
    amt = rec["amt"]
    if amt is None or pd.isna(amt):
        continue
    person = info.get(rec["eid"], {"toronto": False, "level": 0})
    usd = float(amt)
    if NAIVE != "cad_office" and person["toronto"]:
        usd = usd * CAD_RATE
    if NAIVE != "team_meals":
        usd = usd / max(first_int(rec["attendee_count"], 1), 1)
    meal_rows.append({"employee_id": rec["eid"], "expense_date": parse_date(rec["expense_date"]).isoformat(), "usd": usd})

meals = pd.DataFrame(meal_rows)
daily = meals.groupby(["employee_id", "expense_date"], as_index=False)["usd"].sum()


def cap_for(eid):
    level = info.get(eid, {"level": 0})["level"]
    if NAIVE != "exec_limit" and level >= EXEC_LEVEL:
        return EXEC_LIMIT
    return BASE_LIMIT


daily["cap"] = daily["employee_id"].map(cap_for)
daily["total"] = daily["usd"].map(lambda v: round(v, 2))
flagged = daily[daily["total"] > daily["cap"]].copy()
flagged["excess_usd"] = (flagged["total"] - flagged["cap"]).map(lambda v: round(v, 2))
result = flagged.sort_values(["employee_id", "expense_date"])[["employee_id", "expense_date", "excess_usd"]].reset_index(drop=True)
write_csv(result, "result", target="output")

# Every expense line in USD: Toronto's CAD amounts converted at the policy rate.
toronto_line = df["eid"].map(lambda e: info.get(e, {"toronto": False})["toronto"])
amount_total_usd = float((df["amt"].fillna(0) * toronto_line.map(lambda t: CAD_RATE if t else 1.0)).sum())
facts = [
    {"name": "flagged_day_count", "value": int(len(result)), "unit": "count", "tolerance": 0},
    {"name": "total_excess_usd", "value": round(float(result["excess_usd"].sum()), 2), "unit": "usd", "tolerance": 0.05},
    {"name": "flagged_employee_count", "value": int(result["employee_id"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "expense_line_rows", "value": int(len(lines)), "unit": "count", "tolerance": 0},
    {"name": "employee_rows", "value": int(len(employees)), "unit": "count", "tolerance": 0},
    {"name": "distinct_employee_ids_in_lines", "value": int(df["eid"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "meal_line_count", "value": int(df["is_meal"].sum()), "unit": "count", "tolerance": 0},
    {"name": "employee_meal_days", "value": int(len(daily)), "unit": "count", "tolerance": 0},
    {"name": "blank_amount_count", "value": blank(lines["amount"]), "unit": "count", "tolerance": 0},
    {"name": "team_meal_line_count", "value": int((df["is_meal"] & (df["attendee_count"].map(lambda v: first_int(v, 1)) > 1)).sum()), "unit": "count", "tolerance": 0},
    {"name": "toronto_employee_count", "value": int(emp["toronto"].sum()), "unit": "count", "tolerance": 0},
    {"name": "level_8_plus_employee_count", "value": int((emp["level"] >= EXEC_LEVEL).sum()), "unit": "count", "tolerance": 0},
    {"name": "amount_total_usd", "value": round(amount_total_usd, 2), "unit": "usd", "tolerance": 0.01},
]
print(json.dumps({"facts": facts}))
