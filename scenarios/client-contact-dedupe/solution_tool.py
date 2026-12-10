"""Reference implementation of the Part 2 tool: dedupe_contacts.

Same rules as solution.py. Emails are cleaned by removing every space and lower-casing.
Rows with an @example.com email are test records and are left out. Two rows are the same
person when their cleaned emails match; names are ignored.
"""

import re


def clean_email(value):
    return re.sub(r"\s+", "", value).lower()


def dedupe_contacts(contacts):
    people = {}
    for row in contacts:
        email = clean_email(row["email"])
        if email.endswith("@example.com"):
            continue
        people.setdefault(email, []).append(row["contact_id"].strip())
    groups = sorted(sorted(ids) for ids in people.values() if len(ids) > 1)
    return {"unique_clients": len(people), "duplicate_groups": groups}
