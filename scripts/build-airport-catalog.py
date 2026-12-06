"""Build a deterministic, compact public-domain OurAirports snapshot offline.
No external requests here; the CI workflow downloads one pinned source.
"""
import csv
import hashlib
import json
import math
import re
import sys
import unicodedata
from pathlib import Path

SOURCE_COMMIT = "21987acd95a115b5eed0238bf2a7efc07dbfd767"
SOURCE = f"https://raw.githubusercontent.com/davidmegginson/ourairports-data/{SOURCE_COMMIT}/airports.csv"
KINDS = {"large_airport": 0, "medium_airport": 1, "small_airport": 2, "seaplane_base": 3, "heliport": 4}

def clean(value, limit):
    return (value and len(value) <= limit and
            not any(unicodedata.category(c) in {"Cc", "Cs"} for c in value))

def build(source):
    rows = []
    seen_ids = set()
    csv.field_size_limit(200_000)
    with source.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        required = {"id", "type", "name", "latitude_deg", "longitude_deg", "iso_country", "municipality", "scheduled_service", "iata_code"}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError("unexpected OurAirports schema")
        for row in reader:
            kind = KINDS.get(row["type"])
            code = row["iata_code"]
            country = row["iso_country"].lower()
            if kind is None or not re.fullmatch(r"[A-Z]{3}", code) or not re.fullmatch(r"[a-z]{2}", country):
                continue
            # Include commercial land airports regardless of service flag.
            # Other airport types only if marked as having scheduled service.
            scheduled = row["scheduled_service"] == "yes"
            if kind >= 3 and not scheduled:
                continue
            name = row["name"].strip()
            city = row["municipality"].strip()
            if not clean(name, 200) or (city and not clean(city, 120)):
                raise ValueError("invalid airport name or municipality")
            ident = int(row["id"])
            if ident <= 0 or ident in seen_ids:
                raise ValueError("invalid or duplicate source identifier")
            seen_ids.add(ident)
            lat, lon = float(row["latitude_deg"]), float(row["longitude_deg"])
            if not (math.isfinite(lat) and math.isfinite(lon) and abs(lat) <= 90 and abs(lon) <= 180 and (lat != 0 or lon != 0)):
                raise ValueError("invalid airport coordinates")
            rows.append([ident, code, name, city, country, round(lat, 6), round(lon, 6), kind, int(scheduled)])
    rows.sort(key=lambda r: (r[1], r[0]))
    countries = {r[4] for r in rows}
    if not (4000 <= len(rows) <= 15000 and len(countries) >= 150):
        raise ValueError("unexpected global coverage")
    required_codes = {"LHR": "gb", "BKK": "th", "HND": "jp", "JFK": "us", "CPT": "za", "GVA": "ch", "AYT": "tr", "CUZ": "pe", "KTM": "np", "OOL": "au", "TLV": "il"}
    for code, country in required_codes.items():
        if not any(r[1] == code and r[4] == country for r in rows):
            raise ValueError("required benchmark airport absent: " + code)
    return {"version": 1, "source": SOURCE, "sourceCommit": SOURCE_COMMIT, "license": "Public Domain",
            "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(), "rows": rows}

if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: build-airport-catalog.py INPUT.csv OUTPUT.json")
    source, output = map(Path, sys.argv[1:])
    if source.stat().st_size > 25_000_000:
        raise ValueError("source size exceeded")
    data = build(source)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    rows = data["rows"]
    print("AIRPORT_CATALOG", json.dumps({"records": len(rows), "countries": len({r[4] for r in rows}),
        "scheduled": sum(r[8] for r in rows), "uniqueIata": len({r[1] for r in rows}),
        "bytes": output.stat().st_size, "sourceSha256": data["sourceSha256"]}))
