"""Generates contacts.csv for the duplicate client contacts scenario.

The contacts are written by hand, mess included, so the traps are exact. A seeded RNG,
consumed in a fixed order, only picks how each source name is typed.
"""

import random

import pandas as pd

rng = random.Random(52409)

# (full_name, email as typed, company, source)
CONTACTS = [
    ("Dana Whitfield", "dana.whitfield@ridgelinebakery.com", "Ridgeline Bakery", "crm"),
    ("Robert Chen", "rchen@chenframing.com", "Chen Framing", "crm"),
    ("Priya Raman", "priya@ramanyoga.studio", "Raman Yoga Studio", "crm"),
    ("Sam Lee", "sam.lee@leeauto.com", "Lee Auto Repair", "crm"),
    ("Elena Petrova", "elena@petrovaflorals.com", "Petrova Florals", "crm"),
    ("Marcus Bell", "marcus@bellplumbing.co", "Bell Plumbing", "crm"),
    ("Grace Okonjo", "grace.okonjo@okonjolaw.com", "Okonjo Law", "crm"),
    ("Tomas Rivera", "tomas@riveracoffee.com", "Rivera Coffee", "crm"),
    ("Dana Whitfield", " Dana.Whitfield@RidgelineBakery.com", "Ridgeline Bakery", "web"),
    ("Hannah Fischer", "hannah@fischerpottery.com", "Fischer Pottery", "web"),
    ("Priya Raman-Iyer", "priya@ramanyoga.studio", "Raman Yoga", "web"),
    ("Oliver Grant", "oliver.grant@grantlandscaping.com", "Grant Landscaping", "web"),
    ("Nadia Haddad", "nadia@haddadcatering.com", "Haddad Catering", "web"),
    ("Bob Chen", "RChen@chenframing.com ", "Chen Framing", "web"),
    ("Sam Lee", "sam@samleedesign.net", "Sam Lee Design", "web"),
    ("Wei Zhang", "wei.zhang@zhangtutoring.com", "Zhang Tutoring", "web"),
    ("Elena Petrova", "elena@petrovaflorals.com", "Petrova Florals", "web"),
    ("Test Client", "test@example.com", "Test Co", "crm"),
    ("Tom Rivera", "Tomas@RiveraCoffee.com", "Rivera Coffee Roasters", "sheet"),
    ("P. Raman", "PRIYA@RAMANYOGA.STUDIO", "Raman Yoga Studio", "sheet"),
    ("Grace Okonjo", "grace.okonjo @okonjolaw.com", "Okonjo Law", "sheet"),
    ("Nadia Haddad", " nadia@haddadcatering.com", "Haddad Catering", "sheet"),
    ("Demo User", "TEST@example.com", "", "sheet"),
    ("Sample Contact", "sample@example.com", "Sample LLC", "crm"),
]

SOURCE_NAMES = {
    "crm": ["Old CRM", "Old CRM", "old crm"],
    "web": ["Web form", "Web form", "web form"],
    "sheet": ["Theo's sheet", "Theo's sheet"],
}

rows = []
for n, (name, email, company, source) in enumerate(CONTACTS, start=1):
    rows.append({
        "contact_id": f"C{n:02d}",
        "full_name": name,
        "email": email,
        "company": company,
        "source": rng.choice(SOURCE_NAMES[source]),
    })

write_csv(pd.DataFrame(rows), "contacts")
