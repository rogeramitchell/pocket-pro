#!/usr/bin/env python3
"""Refresh brand-name aliases from the NLM RxNorm API.

Reads content/source/medication-seed.json and writes content/source/medications.json.
RxNorm normalized names and RxCUIs are U.S. government public-domain data.
This product uses publicly available data courtesy of the U.S. National Library
of Medicine (NLM), National Institutes of Health, Department of Health and Human
Services; NLM is not responsible for the product and does not endorse or
recommend this or any other product.

Network is required for this refresh. The committed medications.json is what the
app build uses, so a normal content rebuild does not call the network.
"""

from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEED = ROOT / "content" / "source" / "medication-seed.json"
OUT = ROOT / "content" / "source" / "medications.json"
API = "https://rxnav.nlm.nih.gov/REST"


def get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "nj-emt-bls-content-build"})
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def rxcui_for(name: str) -> str | None:
    query = urllib.parse.urlencode({"name": name, "search": "2"})
    data = get_json(f"{API}/rxcui.json?{query}")
    ids = data.get("idGroup", {}).get("rxnormId") or []
    return ids[0] if ids else None


def brands_for(rxcui: str) -> list[str]:
    data = get_json(f"{API}/rxcui/{rxcui}/related.json?tty=BN")
    names = []
    for group in data.get("relatedGroup", {}).get("conceptGroup", []) or []:
        for concept in group.get("conceptProperties", []) or []:
            name = (concept.get("name") or "").strip()
            if name:
                names.append(name)
    return sorted(set(names), key=str.lower)


def main() -> None:
    seed = json.loads(SEED.read_text(encoding="utf-8"))
    medications = []
    missing = []
    for index, item in enumerate(seed["medications"], start=1):
        generic = item["generic"]
        aliases = list(item.get("aliases") or [])
        brands = list(item.get("brands") or [])
        rxcui = None
        try:
            rxcui = rxcui_for(item.get("rxnormName") or generic)
            time.sleep(0.06)
            if rxcui:
                for brand in brands_for(rxcui):
                    if brand.lower() not in {b.lower() for b in brands}:
                        brands.append(brand)
                time.sleep(0.06)
        except Exception as exc:  # noqa: BLE001 - keep going and report
            missing.append(f"{generic}: {exc}")
        if not rxcui:
            missing.append(f"{generic}: no RxCUI")
        medications.append(
            {
                "id": item["id"],
                "generic": generic,
                "rxcui": rxcui,
                "aliases": aliases,
                "brands": brands,
                "conditions": item.get("conditions") or [],
                "emsNote": item.get("emsNote"),
            }
        )
        if index % 25 == 0:
            print(f"resolved {index}/{len(seed['medications'])}")

    payload = {
        "source": {
            "name": "NLM RxNorm",
            "url": "https://www.nlm.nih.gov/research/umls/rxnorm/",
            "api": "https://rxnav.nlm.nih.gov/",
            "license": "RxNorm normalized names and RxCUIs are public domain (U.S. NLM). Brand names retrieved from the RxNorm API.",
            "attribution": "This product uses publicly available data courtesy of the U.S. National Library of Medicine (NLM), National Institutes of Health, Department of Health and Human Services; NLM is not responsible for the product and does not endorse or recommend this or any other product.",
            "conditionMapping": "Condition links are a curated EMS charting aid, not a complete FDA indication list. They are suggestions only and are never auto-added to the call.",
        },
        "medications": medications,
        "unresolved": missing,
    }
    OUT.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT} ({len(medications)} medications, {len(missing)} unresolved)")


if __name__ == "__main__":
    main()
