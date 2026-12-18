# Pocket Pro

## Purpose and requirements

### Why this exists

On a call, an EMT-B needs two things fast: the right NJ BLS protocol at a glance, and a clean place to capture the patient's info before the hand-off and the chart. Pocket Pro is built for that minute.

### Who it's for

New Jersey EMT-Bs, including Princeton First Aid & Rescue Squad, using a phone on a call. The clinical source is the EMT/BLS portion of the NJ EMS Clinical Practice Protocols & Guidelines v1, 8/21/2025.

### Design rules

- One tap from home to the full protocol for a presentation, with no scrolling, tabs, or paging. If it doesn't fit, tighten the wording. Do not lengthen the screen.
- BLS scope only. ALS is context for what the medic will do.
- Do not invent a drug, skill, dose, or criterion the book does not give. If a page is a graphic and the text cannot be read, say so.
- Works with no signal, including a basement or the back of the rig.
- Every control shows its state. Nothing destructive happens on a single tap.
- Patient data never leaves the phone. No analytics, and no send of call data.

### Functional requirements

#### Home and categories

- Home is one page of nine dispatch tiles in a 3×3 grid. Nothing else competes with the tiles. Call stays the header control.
- Tile order: Cardiac, Respiratory, Allergic; Altered, Psych & OD, Sick; Trauma, Environmental, OB & Newborn.
- A category page shows rows of variation buttons at the top. One is active. Tapping a button shows that protocol below without leaving the page. The first button is the default. The last variation chosen in a category is remembered.
- Cardiac: ACS, Brady, Tachy, CHF; Arrest, ROSC, DNR, TOR, VAD.
- Respiratory: Asthma, COPD, CPAP; CHF, Choking, Trach.
- Allergic: Allergic Reaction, Anaphylaxis.
- Altered: AMS, Stroke, Seizure; Hypoglycemia, Hyperglycemia.
- Psych & OD: Overdose, Behavioral; Restraints, Nerve agent.
- Sick: Abdominal, Nausea, Sepsis; Shock, Pain, Adrenal.
- Trauma: Bleeding, Head, Chest, Extremity, Spine; Eye, Dental, Triage, MCI.
- Environmental: Heat, Cold, Drowning; Burns, Smoke, Hazmat.
- OB & Newborn: Labor, OB emerg., Newborn; NB resus, BRUE, Safe Haven.
- Adult | Peds sits in the category header. With no date of birth, the band is adult. Before the 13th birthday, including neonates, use the pediatric protocol. On and after the 13th birthday, use the adult protocol. A manual switch is allowed. Saving a date of birth clears that override.
- A protocol that covers both populations is shown once. If only one population has a protocol, show that protocol and say so.
- Asthma and COPD share adult protocol 2.4A. The oxygen line is emphasized: at least 94% in general, 90% in COPD. There is no pediatric COPD protocol. The pediatric COPD view says so and offers the related pediatric airway buttons.
- A see-related link opens a new screen. If that protocol is a category variation, open that category. Back returns to the screen that was left. Policies that have no tile stay reachable from those links.
- Page citations and the ALS-request flag stay on the protocol.

#### Protocol page

- A variation opens one page with the whole protocol. There is no BLS | ALS | Meds | More tab row and no Prev | n/n | Next paging.
- The page fits at 360×640, 390×844, and 430×932 with no vertical or horizontal scroll, for every variation, adult and pediatric.
- BLS actions come first. Then a compact “Medic will:” ALS strip, then BLS-scope medication notes, with short page citations. Typography is dense. A shared-protocol banner is one short line.
- Wording may be tightened. Clinical facts stay. If a protocol still cannot fit, report the overflow. Do not add scrolling or paging.

#### Call hub

- The summary card is the Patient entry. It shows name, date of birth, and age, plus the chief complaint. When empty it says “Tap to add patient” and “Name, date of birth, and age.”
- Under the card, a 2×2 of tiles: CC + HPI and Vitals; PMH and Meds & Allergies. Each tile shows a short status hint.
- The bottom row is three smaller buttons: Print, Copy, and Clear.
- The hub fits without scrolling at the three phone sizes.

#### Patient

- Fields are first name, last name, and date of birth. Age sits beside the date of birth once it is entered.
- Month, Day, and Year, and the number pad, sit directly under the date of birth on the same screen. The active segment, partial entry, and auto-advance stay put across navigation and reload.
- Dates display as M/d/yyyy. A two-digit year from 00 through the current two-digit year is 20xx. A higher two-digit year is 19xx. Four digits are kept as typed. Future dates and impossible dates are rejected.
- Save stays on the Patient screen. The pad does not move while the date is entered.

#### CC + HPI

- Chief complaint and HPI share one screen. The chief complaint is half the height of the HPI. Both stay visible with the keyboard open.

#### Vitals, including RACE

- Each vital is logged on its own and grouped by the minute it was taken. The log paginates. It does not scroll.
- Tapping a logged vital reopens that pad with the value filled in. Save replaces the value and rechecks the flag, and keeps the original time. Delete asks for one confirmation.
- The number pad stays in the same place from the first tap through Save, on every vital pad and on the date-of-birth pad.
- Blood pressure uses SBP and DBP segments. The active segment is filled, shows its value, and matches the highlighted half of the readout. SBP is active when the pad opens. Next moves to DBP. Three SBP digits also move to DBP. The date segments use the same selected state.
- SpO2 shows a % after the number on the pad, in the log, in print, and in copied text. The stored value stays a number.
- RACE is a tap grid, not a number pad. The score is 0–9.
  - Facial palsy: Absent, Mild, Mod/Severe.
  - Arm motor: Normal/Mild, Moderate, Severe.
  - Leg motor: Normal/Mild, Moderate, Severe.
  - Head/gaze deviation: Absent, Present. The third cell is N/A and cannot be selected.
  - Aphasia, for right hemiparesis: both tasks, 1 task, neither. Cues: close eyes, make a fist.
  - Agnosia, for left hemiparesis: recognizes both, misses arm or deficit, misses both. Cues: whose arm, lift and clap.
- A tap selects a descriptor. A second tap on the same descriptor clears it. Aphasia and agnosia clear each other so the total stays within 0–9. The live total sits by Save. Save stays off until the grid has a score. An explicit zero counts.
- NJ 2.23 flags a score over 5 as possible LVO. The selections are stored with the reading, so reopening shows the same choices and keeps the original time.

#### PMH

- Search or type a condition, then add it. Added items show as chips.
- None sits on the same row as the search box. The search box flexes. None is a compact button at the right end. Add typed stays on its own row below.
- None is a toggle. When it is on, the button is lit and the search box looks unavailable, with the placeholder “None recorded.” The box stays tappable. A tap or typing clears None and restores normal entry. Adding a chip also clears None.
- Choosing None while chips are present takes the same second tap used to remove a chip. The confirm clears if the user taps elsewhere or waits about 4 seconds.
- Removing a chip takes a first tap to arm it and a second tap to remove it. A single tap does not remove it.
- None is stored across reload and appears in print and copy.

#### Meds and allergies

- Medications and allergies are on one screen, each with its own search, None or NKDA, Add typed, and chips. The None and NKDA rules match PMH. NKDA is the allergies toggle.
- A brand match reads Brand (generic), for example Vyvanse (lisdexamfetamine). The chip keeps that label. A generic match shows the generic and its brands. Each matching brand is its own suggestion. Brand data comes from the RxNorm names already stored in the repo.
- The screen does not show suggested PMH, suggested medications, or any other medication-to-condition prompt.

#### Print, copy, and clear

- Print opens the print dialog. Copy copies the plain-text call and shows a short Copied confirmation. Both include the current patient, complaint, vitals, PMH, medications, and allergies, including None and NKDA, edited vitals, and SpO2 with %.
- Clear asks twice. The first step asks “Clear all call data?” with Cancel and Continue. The second step is a separate Yes, clear everything button, so two taps in the same place cannot clear the call. Cancel leaves the data.

### Platform requirements

- The app is a static page. After the first online load it works offline. It does not reload itself when the network drops or returns. A new version waits until Update content is tapped.
- Call data, the date-of-birth draft, and the last category variation persist across reload on the device.
- The screen wake lock starts after a tap. If the Wake Lock API is missing, a muted looping video is used.
- Content is rebuilt in this repo from the reviewed source files. The steps are under Build and Update content.
- Phone checks use 360×640, 390×844, and 430×932.

### What it isn't

Pocket Pro is not a patient care report. emsCharts is the chart. It is not medical direction, and it is not a replacement for PFARS SOP or online medical command.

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

## Out of scope / future ideas

These are intentionally not built yet. The content model should stay able to support them.

- Tablet and unfolded-foldable layouts that show more than one pane of detail at a time.
- Intervention tracking: medications given, oxygen device and flow, splints, and similar call actions.
- Showing what a home medication does to vital signs when it is taken or missed.
- ICD-10 codes on a medication or condition screen. For a medication, show the codes of the conditions it is commonly prescribed for. For a condition, show that condition's own code. Canonical conditions may carry an optional `icd10` field now. Leave it empty until a code has been checked against a public ICD-10 source.
- A bidirectional cross-check. From the medication list, show the conditions those medications imply and ask "Do you have any of these conditions?" with a Yes/No choice for each condition. From the PMH list, show medications commonly prescribed for those conditions and ask "Are you taking any of these meds?" with a Yes/No choice for each medication. Yes adds the item to the matching list. The medication-to-condition links and the reverse index in the content bundle are there for that screen. The shipped app does not show suggested conditions, suggested medications, or any other med-to-condition prompt.
- Share a call to another provider's phone: e.g. show a QR code that encodes the current call data (patient, CC/HPI, vitals, PMH, meds, allergies) so a partner with the app open can scan it and load the call locally, offline, with no server.
  Contains PHI. Needs a design for consent, data minimization, an expiry, and no persistence of the code beyond the handoff before it is built; check PFARS/HIPAA policy.

## Open items

1. Roger has a third feature request he hasn't given yet.
2. RACE LVO threshold follows NJ 2.23 text ('> 5'); confirm against PFARS practice, since the RACE reference card uses >= 5.

## Tests

```bash
npx playwright test
```

Tests expect `dist/` from `npm run build`.
