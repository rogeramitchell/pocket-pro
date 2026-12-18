#!/usr/bin/env python3
"""Build the offline content bundle and copy the static app into dist/.

Usage:
  python3 scripts/write_protocols.py   # optional; regenerates protocols.json from the curation script
  python3 scripts/build_content.py

npm run build runs the content build. It does not call the network.
"""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "content" / "source"
APP = ROOT / "app"
DIST = ROOT / "dist"


def load(name: str):
    path = SOURCE / name
    if not path.exists():
        raise SystemExit(f"Missing {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> None:
    protocols = load("protocols.json")
    categories = load("categories.json")
    meds = load("bls-medications.json")
    medications = load("medications.json")
    conditions = load("conditions.json")
    allergies = load("allergies.json")
    vitals = load("vitals.json")
    als = load("als-dispatch.json")

    protocol_ids = {item["id"] for item in protocols["protocols"]}
    med_ids = {item["id"] for item in meds["medications"]}
    errors = []
    if len(categories["categories"]) != 9:
        errors.append("Home must have exactly 9 categories")
    for category in categories["categories"]:
        if not category.get("rows"):
            errors.append(f"Category {category['id']} has no variation rows")
        for row in category.get("rows") or []:
            for variation in row:
                ids = [variation.get(key) for key in ("both", "adult", "peds") if variation.get(key)]
                if not ids and not variation.get("missingPeds"):
                    errors.append(f"Category {category['id']} variation {variation.get('id')} has no protocol")
                for pid in ids:
                    if pid not in protocol_ids:
                        errors.append(f"Category {category['id']} references missing protocol {pid}")
                for rel in variation.get("pedsRelated") or []:
                    if rel["id"] not in protocol_ids:
                        errors.append(f"Category {category['id']} related link missing: {rel['id']}")
    for protocol in protocols["protocols"]:
        for rel in protocol.get("related") or []:
            if rel["id"] not in protocol_ids:
                errors.append(f"{protocol['id']} related link missing: {rel['id']}")
        for step in protocol.get("bls") or []:
            link = step.get("link")
            if link and link not in protocol_ids:
                errors.append(f"{protocol['id']} step link missing: {link}")
        for mid in protocol.get("meds") or []:
            if mid not in med_ids:
                errors.append(f"{protocol['id']} medication missing: {mid}")
    condition_names = {item["canonical"] for item in conditions["conditions"]}
    for condition in conditions["conditions"]:
        code = condition.get("icd10")
        if code is not None and not isinstance(code, str):
            errors.append(f"Condition {condition['canonical']} icd10 must be a string or omitted")
    for med in medications["medications"]:
        for condition in med.get("conditions") or []:
            if condition not in condition_names:
                errors.append(f"Medication {med['id']} condition not in PMH list: {condition}")
    if errors:
        raise SystemExit("Content build failed:\n- " + "\n- ".join(errors))

    reverse = {item["canonical"]: [] for item in conditions["conditions"]}
    for med in medications["medications"]:
        for condition in med.get("conditions") or []:
            reverse[condition].append(med["generic"])

    bundle = {
        "meta": {
            "app": "PFARS BLS field reference",
            "protocolEdition": "NJ EMS Clinical Practice Protocols & Guidelines v1, 8/21/2025",
            "builtFrom": "content/source",
        },
        "categories": categories["categories"],
        "protocols": protocols["protocols"],
        "protocolSource": protocols["source"],
        "blsMedications": meds["medications"],
        "medications": medications["medications"],
        "medicationSource": medications.get("source"),
        "conditions": conditions["conditions"],
        "conditionSource": conditions.get("source"),
        "conditionMedications": reverse,
        "allergies": allergies["allergies"],
        "allergySource": allergies.get("source"),
        "vitals": vitals,
        "alsDispatch": als,
    }
    raw = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    bundle["meta"]["contentHash"] = digest

    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(APP, DIST)
    content_dir = DIST / "content"
    content_dir.mkdir(parents=True, exist_ok=True)
    bundle_path = content_dir / "bundle.json"
    bundle_path.write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")

    assets = []
    tree = hashlib.sha256()
    for path in sorted(DIST.rglob("*")):
        if path.is_file() and path.name != "sw.js":
            rel = "./" + path.relative_to(DIST).as_posix()
            assets.append(rel)
            tree.update(rel.encode())
            tree.update(path.read_bytes())
    release = tree.hexdigest()[:12]
    sw = (APP / "sw.js").read_text(encoding="utf-8")
    sw = sw.replace("__CACHE_NAME__", f"pfars-bls-{release}")
    sw = sw.replace("__PRECACHE__", json.dumps(assets, indent=2))
    (DIST / "sw.js").write_text(sw, encoding="utf-8")
    # Keep the source app content in sync for local preview from app/.
    app_content = APP / "content"
    app_content.mkdir(parents=True, exist_ok=True)
    shutil.copy2(bundle_path, app_content / "bundle.json")
    public = ROOT / "public"
    if public.exists():
        shutil.rmtree(public)
    shutil.copytree(DIST, public)
    print(f"Built {DIST} content {digest} ({len(assets)} files)")


if __name__ == "__main__":
    main()
