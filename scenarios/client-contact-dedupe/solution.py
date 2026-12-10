"""Reference solution: how many real clients the contact list holds, and its duplicates.

Emails are cleaned by removing every space and lower-casing. Rows with an @example.com
email are test records and are left out. Two rows are the same person when their cleaned
emails match; names are ignored.

NAIVE=<fact id> turns off that hidden fact's rule, to prove the fact changes the answer.
"""

import json
import re


def clean_email(value):
    return re.sub(r"\s+", "", value).lower()


contacts = load_csv("contacts")

df = contacts.copy()
df["clean_email"] = df["email"].map(clean_email)
df["clean_name"] = df["full_name"].str.strip().str.lower()
df["test"] = df["clean_email"].str.endswith("@example.com")

real = df if NAIVE == "test_records" else df[~df["test"]]
if NAIVE == "email_is_identity":
    keys = real["clean_name"] + "|" + real["clean_email"]
else:
    keys = real["clean_email"]
group_sizes = keys.value_counts()

unique_clients = int(len(group_sizes))
duplicate_groups = int((group_sizes > 1).sum())

facts = [
    {"name": "unique_client_count", "value": unique_clients, "unit": "count", "tolerance": 0},
    {"name": "duplicate_group_count", "value": duplicate_groups, "unit": "count", "tolerance": 0},
    {"name": "duplicate_rows_to_merge", "value": int(len(real)) - unique_clients, "unit": "count", "tolerance": 0},
    {"name": "contact_rows", "value": int(len(contacts)), "unit": "count", "tolerance": 0},
    {"name": "test_record_count", "value": int(df["test"].sum()), "unit": "count", "tolerance": 0},
    {"name": "distinct_raw_email_count", "value": int(contacts["email"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "distinct_clean_email_count", "value": int(df["clean_email"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "distinct_name_count", "value": int(df["clean_name"].nunique()), "unit": "count", "tolerance": 0},
    {"name": "blank_company_count", "value": int((contacts["company"].str.strip() == "").sum()), "unit": "count", "tolerance": 0},
]
print(json.dumps({"facts": facts}))
