# PFARS BLS field reference

Static, offline single-page app for a New Jersey EMT-B. Clinical text is the EMT/BLS portion of the NJ EMS Clinical Practice Protocols & Guidelines v1, 8/21/2025. This is a reference aid. PFARS SOP and medical command govern.

Patient call data stays in the browser on the device. The app makes no analytics calls and does not send call data anywhere.

## Build

```bash
npm install
npm run build
```

`npm run build` runs `python3 scripts/build_content.py`. That script validates the curated JSON, writes `app/content/bundle.json`, and copies the static site to `dist/` and `public/`. Serve `dist/` or `public/` with any static host. Paths are relative, so GitHub Pages works.

Preview:

```bash
python3 -m http.server 4173 --directory dist
```

## Update content when NJ publishes a new protocol

1. Replace `content/source/nj-ems-protocols-2025-08-21.pdf` with the new PDF. Keep the dated filename in `scripts/extract_pdf.py` or pass `--pdf`.
2. Extract review text. This does not publish clinical wording:

   ```bash
   python3 -m pip install pymupdf
   python3 scripts/extract_pdf.py
   ```

3. Read `content/extracted/protocol-pages.txt`. Edit the hand-reviewed source:
   - `content/source/protocols.json` (or `scripts/write_protocols.py`, then run that script)
   - `content/source/bls-medications.json`
   - `content/source/vitals.json`
   - `content/source/als-dispatch.json`
   - `content/source/categories.json`
4. Optional medication brand refresh, which needs the network:

   ```bash
   python3 scripts/fetch_rxnorm.py
   ```

   The committed `content/source/medications.json` is what the offline build uses.
5. Rebuild:

   ```bash
   npm run build
   ```

Do not ship raw PDF extraction. If a page is a graphic and the text cannot be read, say so in the protocol entry.

## App behavior

- Home is nine category tiles. A category shows variation buttons and the matching BLS steps, with an Adult | Peds switch. Before the 13th birthday the switch uses pediatric protocols.
- See-related links push a screen. Back returns to the screen you left.
- Call notes persist in `localStorage`. Dates show as M/d/yyyy. Each vital is logged on its own and grouped by the minute it was taken. A logged vital can be corrected or deleted. SpO2 values show with a % sign. RACE is scored on the item grid; NJ 2.23 flags a score over 5 as possible large-vessel occlusion.
- Clear call asks twice. The second step is a separate Yes, clear everything button.
- Removing a PMH, medication, or allergy chip asks for a second tap. The confirm state clears after about 4 seconds or if you tap somewhere else.
- None and NKDA sit on the search row. Choosing one while chips are present asks for a second tap before it clears them. The choice is stored and copied with the call.
- A medication picked from a brand shows as Brand (generic). A generic match shows the generic and its known brands. The chip keeps that label.
- The service worker caches the app on first online load. It does not reload when the network drops or returns. A new version waits until **Update content** is tapped.
- Screen wake lock starts after a tap. If the Wake Lock API is missing, a muted looping video is used.

## Out of scope / future ideas

These are intentionally not built yet. The content model should stay able to support them.

- Tablet and unfolded-foldable layouts that show more than one pane of detail at a time.
- Intervention tracking: medications given, oxygen device and flow, splints, and similar call actions.
- Showing what a home medication does to vital signs when it is taken or missed.
- ICD-10 codes on a medication or condition screen. For a medication, show the codes of the conditions it is commonly prescribed for. For a condition, show that condition's own code. Canonical conditions may carry an optional `icd10` field now. Leave it empty until a code has been checked against a public ICD-10 source.
- A bidirectional cross-check. From the medication list, show the conditions those medications imply and ask "Do you have any of these conditions?" with a Yes/No choice for each condition. From the PMH list, show medications commonly prescribed for those conditions and ask "Are you taking any of these meds?" with a Yes/No choice for each medication. Yes adds the item to the matching list. The medication-to-condition links and the reverse index in the content bundle are there for that screen. The shipped app does not show suggested conditions, suggested medications, or any other med-to-condition prompt.
- Share a call to another provider's phone: e.g. show a QR code that encodes the current call data (patient, CC/HPI, vitals, PMH, meds, allergies) so a partner with the app open can scan it and load the call locally, offline, with no server.
  Contains PHI. Needs a design for consent, data minimization, an expiry, and no persistence of the code beyond the handoff before it is built; check PFARS/HIPAA policy.

## Tests

```bash
npx playwright test
```

Tests expect `dist/` from `npm run build`.
