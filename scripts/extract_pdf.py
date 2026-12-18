#!/usr/bin/env python3
"""Extract page-numbered text from the NJ EMS protocol PDF.

The curated protocol JSON is written by hand from this extract. This script
does not publish clinical text. Re-run it when a new protocol PDF is added,
then review the extract before editing content/source/protocols.json.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PDF = ROOT / "content" / "source" / "nj-ems-protocols-2025-08-21.pdf"
OUT_DIR = ROOT / "content" / "extracted"


def extract(pdf_path: Path) -> dict:
    try:
        import pymupdf
    except ImportError as exc:
        raise SystemExit("Install PyMuPDF first: python3 -m pip install pymupdf") from exc

    doc = pymupdf.open(pdf_path)
    pages = []
    for index, page in enumerate(doc, start=1):
        text = page.get_text("text")
        pages.append({"pdfPage": index, "text": text})
    digest = hashlib.sha256(pdf_path.read_bytes()).hexdigest()
    return {
        "sourcePdf": pdf_path.name,
        "sha256": digest,
        "pageCount": doc.page_count,
        "pages": pages,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", type=Path, default=DEFAULT_PDF)
    args = parser.parse_args()
    if not args.pdf.exists():
        raise SystemExit(f"PDF not found: {args.pdf}")

    payload = extract(args.pdf)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    json_path = OUT_DIR / "protocol-pages.json"
    text_path = OUT_DIR / "protocol-pages.txt"
    json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    chunks = []
    for page in payload["pages"]:
        chunks.append(f"\n\n===== PDF PAGE {page['pdfPage']} =====\n")
        chunks.append(page["text"])
    text_path.write_text("".join(chunks), encoding="utf-8")
    print(f"Wrote {json_path}")
    print(f"Wrote {text_path}")
    print(f"Pages: {payload['pageCount']}  sha256: {payload['sha256']}")
    print("Review the extract, then update content/source/*.json. Do not ship raw extract.")


if __name__ == "__main__":
    main()
