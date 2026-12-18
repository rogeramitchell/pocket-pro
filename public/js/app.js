import { clearCall, loadCall, loadUi, newReadingId, saveCall, saveUi } from "./storage.js";
import { ageFromDob, ageLabel, assessVital, formatDob, nowStamp, parseDob } from "./vitals.js";
import { copyText, groupVitals, plainText, printHtml, vitalLabel } from "./report.js";
import { reacquireWakeLock, startWakeLock, wakeStatus } from "./wakelock.js";

const state = {
  bundle: null,
  stack: [{ name: "home", page: 0 }],
  call: loadCall(),
  ui: loadUi(),
  updateReady: false,
  waitingWorker: null,
  modal: null,
  draft: {},
  toast: "",
};

const app = document.getElementById("app");

function frame() {
  return state.stack[state.stack.length - 1];
}

function push(name, data = {}) {
  state.stack.push({ name, page: 0, ...data });
  render();
}

function pop() {
  if (state.stack.length > 1) state.stack.pop();
  render();
}

function protocolById(id) {
  return state.bundle.protocols.find((item) => item.id === id);
}

function medById(id) {
  return state.bundle.blsMedications.find((item) => item.id === id);
}

function persist() {
  saveCall(state.call);
}

function persistUi() {
  saveUi(state.ui);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function alsLabel(request) {
  if (request === "yes") return "Request ALS";
  if (request === "conditional") return "Request ALS if criteria are met";
  if (request === "consider") return "Consider ALS";
  return "ALS request not stated in the EMT section";
}

function pageSlice(items, page, size) {
  const fitted = frame().fitSize ? Math.min(size, frame().fitSize) : size;
  const start = page * fitted;
  return { slice: items.slice(start, start + fitted), pages: Math.max(1, Math.ceil(items.length / fitted)), size: fitted };
}

function header(title, back, extra = "") {
  const wake = wakeStatus();
  const wakeText = wake === "lock" ? "Awake" : wake === "video" ? "Awake*" : "Tap";
  return `<header class="top">
    ${back ? `<button class="icon-btn" data-act="back" aria-label="Back">Back</button>` : `<button class="icon-btn" data-act="call">Call</button>`}
    <h1>${esc(title)}</h1>
    ${extra}
    <button class="wake ${wake === "off" ? "off" : "on"}" data-act="wake" aria-label="Screen wake status">${wakeText}</button>
  </header>`;
}

function pager(page, pages) {
  if (pages <= 1) return "";
  return `<div class="pager">
    <button data-act="prev" ${page <= 0 ? "disabled" : ""}>Prev</button>
    <button disabled>${page + 1} / ${pages}</button>
    <button data-act="next" ${page >= pages - 1 ? "disabled" : ""}>Next</button>
  </div>`;
}

function note() {
  return `<p class="note">Reference aid only. PFARS SOP and medical command govern. Patient data stays on this device.</p>`;
}

function categoryById(id) {
  return state.bundle.categories.find((item) => item.id === id);
}

function variationsOf(category) {
  return (category?.rows || []).flat();
}

function variationIds(variation) {
  return [variation.both, variation.adult, variation.peds].filter(Boolean);
}

function dobBand() {
  const age = ageFromDob(state.call.dob);
  if (!age) return "adult";
  return age.years >= 13 ? "adult" : "peds";
}

function effectiveBand() {
  return state.ui.bandOverride || dobBand();
}

function resolveVariation(variation, band = effectiveBand()) {
  if (!variation) return { protocolId: null, note: "", related: [] };
  if (variation.both) return { protocolId: variation.both, note: variation.note || "", related: [] };
  if (band === "peds") {
    if (variation.peds) return { protocolId: variation.peds, note: variation.pedsNote || "", related: [] };
    if (variation.adult) {
      return {
        protocolId: variation.adult,
        note: variation.missingPeds || "No pediatric protocol. Showing the adult protocol.",
        related: [],
      };
    }
    return { protocolId: null, note: variation.missingPeds || "No protocol for this age.", related: variation.pedsRelated || [] };
  }
  if (variation.adult) {
    return { protocolId: variation.adult, note: variation.adultNote || "", related: [] };
  }
  if (variation.peds) {
    return {
      protocolId: variation.peds,
      note: variation.missingAdult || "No adult protocol. Showing the pediatric protocol.",
      related: [],
    };
  }
  return { protocolId: null, note: variation.missingAdult || "", related: [] };
}

function selectedVariation(category) {
  const list = variationsOf(category);
  const remembered = state.ui.variations[category.id];
  return list.find((item) => item.id === remembered) || list[0];
}

function findCategoryForProtocol(protocolId, preferCategoryId) {
  const preferred = preferCategoryId ? categoryById(preferCategoryId) : null;
  if (preferred && variationsOf(preferred).some((item) => variationIds(item).includes(protocolId))) return preferred;
  return state.bundle.categories.find((category) => variationsOf(category).some((item) => variationIds(item).includes(protocolId))) || null;
}

function variationForProtocol(category, protocolId) {
  const list = variationsOf(category);
  const current = frame().name === "category" && frame().categoryId === category.id ? selectedVariation(category) : null;
  if (current && variationIds(current).includes(protocolId)) return current;
  return list.find((item) => variationIds(item).includes(protocolId)) || list[0];
}

function openRelated(protocolId) {
  const prefer = frame().name === "category" ? frame().categoryId : null;
  const category = findCategoryForProtocol(protocolId, prefer);
  if (category) {
    const variation = variationForProtocol(category, protocolId);
    state.ui.variations[category.id] = variation.id;
    persistUi();
    return push("category", { categoryId: category.id, variationId: variation.id, tab: "bls" });
  }
  return push("protocol", { protocolId, tab: "bls" });
}

function bandSwitch() {
  const band = effectiveBand();
  return `<div class="band-switch" role="group" aria-label="Adult or pediatric">
    <button data-act="band" data-band="adult" aria-pressed="${band === "adult"}">Adult</button>
    <button data-act="band" data-band="peds" aria-pressed="${band === "peds"}">Peds</button>
  </div>`;
}

function homeView() {
  const update = state.updateReady ? `<button class="primary" data-act="update">Update content</button>` : "";
  return `${header("NJ BLS protocols", false)}
    <div class="stage">
      ${update}
      <div class="grid home-grid">${state.bundle.categories.map((category) => `<button class="tile" data-act="category" data-id="${esc(category.id)}">${esc(category.label)}</button>`).join("")}</div>
      <div class="row slim-links">
        <button data-act="als">ALS criteria</button>
        <button data-act="sources">Sources</button>
      </div>
    </div>
    ${note()}`;
}

function fieldStep(text) {
  return String(text)
    .replace(/^The book says:\s*/i, "")
    .replace(/^The printed line says\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function medicLine(protocol) {
  const text = (protocol.als?.criteria || []).join(" ").replace(/\s+/g, " ").trim();
  if (!text) return "No ALS line is printed in the EMT section.";
  return text;
}

const MED_FACTS = {
  aspirin: "ASA 324 mg chew. Hold for anaphylaxis to ASA/NSAIDs or active bleeding.",
  nitroglycerin: "Own NTG only, q3–5 min, SBP ≥100, max 3. Hold sildenafil/vardenafil 24h, tadalafil 48h, IV prostacyclin. Caution inferior/RV.",
  albuterol: "Albuterol 2.5 mg neb q5 min, max 3, if approved. Or own MDI. Hold if allergic or DBP >120 unless command.",
  epinephrine: "Epi auto-injector IM, anterolateral thigh. Adult 0.3 mg. Peds 15–30 kg 0.15 mg; ≥30 kg 0.3 mg; <15 kg command. Repeat: command.",
  naloxone: "Naloxone per the protocol in use. Ventilate first and between doses. Transport after a dose.",
  glucose: "Oral glucose only if the patient can swallow and protect the airway. Adult 1–2 tubes. Peds 0.5 g/kg.",
  "alcohol-wipe": "Alcohol wipe: inhale the vapor 3 times every 15 min. Ondansetron is not an EMT drug.",
  oxygen: "O2 to the target in the steps. Poor breathing: BVM with 100%.",
};

function medLine(protocol) {
  const ids = (protocol.meds || []).filter((id) => id !== "oxygen" || (protocol.meds || []).length === 1);
  if (!ids.length) return "";
  const bits = ids.map((id) => MED_FACTS[id] || medById(id)?.name || id);
  return bits.join(" ");
}

function sheetHtml(protocol, emphasis, banner) {
  const steps = (protocol.bls || []).map((step) => {
    const text = fieldStep(step.text);
    const hot = emphasis && step.text.includes(emphasis) ? " hot" : "";
    const cite = `<span class="cite">p.${step.page}</span>`;
    if (step.link) {
      return `<button class="bullet${hot}" data-act="related" data-id="${esc(step.link)}">${esc(text)} ${cite}</button>`;
    }
    return `<p class="bullet${hot}">${esc(text)} ${cite}</p>`;
  }).join("");
  const meds = medLine(protocol);
  const seen = new Set((protocol.bls || []).map((step) => step.link).filter(Boolean));
  const extra = (protocol.related || []).filter((rel) => !seen.has(rel.id));
  const see = extra.length
    ? `<div class="see-row">${extra.map((rel) => `<button data-act="related" data-id="${esc(rel.id)}">See ${esc(rel.label)}</button>`).join("")}</div>`
    : "";
  return `<div class="sheet">
    <p class="sheet-title">${esc(protocol.section)} · ${esc(protocol.title)} · pp. ${protocol.pages[0]}–${protocol.pages[1]}</p>
    ${banner ? `<p class="banner">${esc(banner)}</p>` : ""}
    <div class="bls-list">${steps}</div>
    <p class="medic"><span class="label">Medic will:</span> ${esc(medicLine(protocol))}</p>
    ${meds ? `<p class="medline"><span class="label">Meds:</span> ${esc(meds)}</p>` : ""}
    ${see}
  </div>`;
}

function categoryView() {
  const category = categoryById(frame().categoryId);
  const variation = variationsOf(category).find((item) => item.id === frame().variationId) || selectedVariation(category);
  frame().variationId = variation.id;
  const resolved = resolveVariation(variation);
  const rows = category.rows.map((row) => `<div class="var-row" style="grid-template-columns:repeat(${row.length},1fr)">${row.map((item) => `<button data-act="variation" data-id="${esc(item.id)}" aria-pressed="${item.id === variation.id}">${esc(item.label)}</button>`).join("")}</div>`).join("");
  let body = "";
  if (resolved.protocolId) {
    const protocol = protocolById(resolved.protocolId);
    const emphasis = effectiveBand() === "adult" ? variation.emphasis || "" : "";
    body = sheetHtml(protocol, emphasis, resolved.note);
  } else {
    body = `<div class="sheet">${resolved.note ? `<p class="banner">${esc(resolved.note)}</p>` : ""}${(resolved.related || []).map((rel) => `<button class="bullet" data-act="related" data-id="${esc(rel.id)}">${esc(rel.label)}</button>`).join("")}</div>`;
  }
  return `${header(category.label, true, bandSwitch())}
    <div class="stage category-stage">
      <div class="var-rows">${rows}</div>
      ${body}
    </div>`;
}

function protocolView() {
  const protocol = protocolById(frame().protocolId);
  return `${header(protocol.section, true)}
    <div class="stage category-stage">
      ${sheetHtml(protocol, "", "")}
    </div>`;
}

function medView() {
  const med = medById(frame().medId);
  const rows = [
    ...med.indications.map((item) => ({ label: "Indication", ...item })),
    ...med.dose.map((item) => ({ label: "Dose", ...item })),
    ...med.contraindications.map((item) => ({ label: "Contraindication", ...item })),
    ...(med.notes || []).map((text) => ({ label: "Note", text, page: med.dose[0]?.page || "" })),
  ];
  const { slice, pages } = pageSlice(rows, frame().page, 3);
  return `${header(med.name, true)}
    <div class="stage">
      ${slice.map((item) => `<div class="card"><span class="kicker">${esc(item.label)} · p. ${item.page}</span><br>${esc(item.text)}</div>`).join("")}
    </div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

function alsView() {
  const data = state.bundle.alsDispatch;
  const rows = [
    { text: data.intro },
    ...data.sources.map((item) => ({ text: `${item.citation}: ${item.text}` })),
    ...data.emdCards.map((card) => ({ text: `${card.card}: ${card.als.join("; ")}` })),
    ...data.notFound.map((text) => ({ text: `Not found: ${text}` })),
  ];
  const { slice, pages } = pageSlice(rows, frame().page, 2);
  return `${header("ALS criteria", true)}
    <div class="stage">${slice.map((item) => `<div class="card">${esc(item.text)}</div>`).join("")}</div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

function sourcesView() {
  const vitals = state.bundle.vitals;
  const rows = [
    ...vitals.notes,
    vitals.sources.pediatric.name,
    vitals.sources.adultHeartRate.name,
    vitals.sources.adultBloodPressure.name,
    vitals.sources.adultRespiratoryRate.name,
    state.bundle.medicationSource?.attribution || "Medication names: NLM RxNorm.",
    state.bundle.conditionSource?.note || "",
  ];
  const { slice, pages } = pageSlice(rows, frame().page, 3);
  return `${header("Sources", true)}
    <div class="stage">${slice.map((text) => `<div class="card">${esc(text)}</div>`).join("")}</div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

function patientSummary() {
  const name = `${state.call.firstName} ${state.call.lastName}`.trim();
  const age = state.call.dob ? ageLabel(ageFromDob(state.call.dob)) : "";
  const empty = !name && !state.call.dob && !state.call.cc;
  if (empty) {
    return { line1: "Tap to add patient", line2: "Name, date of birth, and age" };
  }
  const bits = [name || "No name"];
  if (state.call.dob) bits.push(formatDob(state.call.dob), age);
  else bits.push("No DOB");
  return { line1: bits.join(" · "), line2: state.call.cc || "No chief complaint entered" };
}

function listHint(list, emptyLabel) {
  const items = state.call[list] || [];
  if (!items.length) return emptyLabel;
  if (items.length === 1 && (items[0] === "None" || items[0] === "NKDA")) return items[0];
  if (list === "pmh") return `${items.length} PMH`;
  if (list === "medications") return `${items.length} med${items.length === 1 ? "" : "s"}`;
  return `${items.length} allerg${items.length === 1 ? "y" : "ies"}`;
}

function callHub() {
  const summary = patientSummary();
  const lastVital = state.call.vitals.length ? state.call.vitals[state.call.vitals.length - 1] : null;
  const vitalHint = lastVital ? `${state.call.vitals.length} · ${lastVital.time}` : "None";
  const ccHint = state.call.cc ? state.call.cc : (state.call.hpi ? "HPI entered" : "Empty");
  const medHint = `${listHint("medications", "No meds")} · ${listHint("allergies", "No allergies")}`;
  const toast = state.toast ? `<div class="banner" id="copy-status">${esc(state.toast)}</div>` : "";
  return `${header("Call notes", true)}
    <div class="stage call-stage">
      <button class="patient-card" data-act="go" data-name="patient" aria-label="Patient">
        <span class="patient-copy">
          <strong>${esc(summary.line1)}</strong>
          <span>${esc(summary.line2)}</span>
        </span>
        <span class="chevron" aria-hidden="true">›</span>
      </button>
      ${toast}
      <div class="grid call-grid">
        <button class="tile" data-act="go" data-name="complaint"><span>CC + HPI</span><span class="hint">${esc(ccHint)}</span></button>
        <button class="tile" data-act="go" data-name="vitals"><span>Vitals</span><span class="hint">${esc(vitalHint)}</span></button>
        <button class="tile" data-act="go" data-name="pmh"><span>PMH</span><span class="hint">${esc(listHint("pmh", "Empty"))}</span></button>
        <button class="tile" data-act="go" data-name="meds"><span>Meds &amp; Allergies</span><span class="hint">${esc(medHint)}</span></button>
      </div>
      <div class="call-actions">
        <button data-act="print">Print</button>
        <button data-act="copy">Copy</button>
        <button class="danger" data-act="clear">Clear</button>
      </div>
    </div>
    ${note()}`;
}

function emptyDobDraft() {
  return { m: "", d: "", y: "", part: "m", replace: true, error: "" };
}

function ensureDobDraft() {
  if (state.call.dobDraft) return state.call.dobDraft;
  if (state.call.dob) {
    const [y, m, d] = state.call.dob.split("-");
    state.call.dobDraft = { m: String(Number(m)), d: String(Number(d)), y, part: "m", replace: true, error: "" };
  } else {
    state.call.dobDraft = emptyDobDraft();
  }
  return state.call.dobDraft;
}

function dobPadHtml() {
  const draft = ensureDobDraft();
  const shown = (part, blank) => draft[part] || blank;
  return `<div class="pad-layout">
    <div class="dob-segments">
      <button data-act="dobpart" data-part="m" aria-pressed="${draft.part === "m"}"><span>Month</span><strong>${esc(shown("m", "MM"))}</strong></button>
      <button data-act="dobpart" data-part="d" aria-pressed="${draft.part === "d"}"><span>Day</span><strong>${esc(shown("d", "DD"))}</strong></button>
      <button data-act="dobpart" data-part="y" aria-pressed="${draft.part === "y"}"><span>Year</span><strong>${esc(shown("y", "YYYY"))}</strong></button>
    </div>
    <div class="pad-status-slot ${draft.error ? "status-high" : ""}">${draft.error ? esc(draft.error) : ""}</div>
    <div class="pad">
      ${["1","2","3","4","5","6","7","8","9","clr","0","ok"].map((key) => `<button data-act="dobkey" data-key="${key}">${key === "clr" ? "Clear" : key === "ok" ? "Save" : key}</button>`).join("")}
    </div>
  </div>`;
}

function patientView() {
  const age = state.call.dob ? ageLabel(ageFromDob(state.call.dob)) : "";
  const dobText = state.call.dob ? formatDob(state.call.dob) : "Date of birth";
  return `${header("Patient", true)}
    <div class="stage patient-stage">
      <div class="field"><label>First name</label><input data-field="firstName" value="${esc(state.call.firstName)}" autocomplete="off"></div>
      <div class="field"><label>Last name</label><input data-field="lastName" value="${esc(state.call.lastName)}" autocomplete="off"></div>
      <div class="dob-line">
        <div class="dob-readout" aria-label="Date of birth">${esc(dobText)}</div>
        ${age ? `<span class="age">${esc(age)}</span>` : ""}
      </div>
      ${dobPadHtml()}
    </div>
    ${note()}`;
}

function complaintView() {
  return `${header("CC + HPI", true)}
    <div class="stage complaint-stage">
      <div class="field cc"><label for="cc">Chief complaint</label><textarea id="cc" data-field="cc">${esc(state.call.cc)}</textarea></div>
      <div class="field hpi"><label for="hpi">HPI</label><textarea id="hpi" data-field="hpi">${esc(state.call.hpi)}</textarea></div>
    </div>
    ${note()}`;
}

const VITAL_BUTTONS = [
  ["hr", "HR"], ["spo2", "SpO2"], ["bp", "BP"], ["rr", "RR"], ["glucose", "Glucose"], ["race", "RACE"],
];

const RACE_ITEMS = [
  { id: "face", name: "Facial Palsy", cells: [["0", "Absent"], ["1", "Mild"], ["2", "Mod/Severe"]] },
  { id: "arm", name: "Arm Motor", cells: [["0", "Normal/Mild"], ["1", "Moderate"], ["2", "Severe"]] },
  { id: "leg", name: "Leg Motor", cells: [["0", "Normal/Mild"], ["1", "Moderate"], ["2", "Severe"]] },
  { id: "gaze", name: "Head/Gaze Dev.", cells: [["0", "Absent"], ["1", "Present"], ["2", "N/A"]] },
  { id: "aphasia", name: "Aphasia*", hint: "R hemiparesis", cells: [["0", "Both tasks"], ["1", "1 task"], ["2", "Neither"]] },
  { id: "agnosia", name: "Agnosia+", hint: "L hemiparesis", cells: [["0", "Recognizes both"], ["1", "Misses arm or deficit"], ["2", "Misses both"]] },
];

function emptyRaceItems() {
  return { face: null, arm: null, leg: null, gaze: null, aphasia: null, agnosia: null };
}

function raceItemsFrom(saved) {
  const items = emptyRaceItems();
  if (!saved) return items;
  for (const item of RACE_ITEMS) {
    const value = saved[item.id];
    if (value == null || value === "") continue;
    const score = Number(value);
    if (!Number.isInteger(score) || score < 0 || score > 2) continue;
    if (item.id === "gaze" && score === 2) continue;
    items[item.id] = score;
  }
  if (items.aphasia != null && items.agnosia != null) items.agnosia = null;
  return items;
}

function raceTotal(items) {
  let total = 0;
  let any = false;
  for (const item of RACE_ITEMS) {
    const score = items?.[item.id];
    if (score == null) continue;
    any = true;
    total += score;
  }
  return { total, any };
}

function flagClass(flag) {
  if (flag === "LOW" || flag === "HIGH" || flag === "RACE > 5" || flag === "Possible LVO") return "status-high";
  if (flag === "NORMAL" || flag === "AT OR ABOVE MINIMUM" || flag === "NOT HIGH" || flag === "NOT AN NJ EMERGENCY THRESHOLD" || flag === "Score") return "status-normal";
  return "status-unknown";
}

function vitalsView() {
  const groups = groupVitals(state.call.vitals);
  const { slice, pages } = pageSlice(groups, frame().page, 3);
  return `${header("Vitals", true)}
    <div class="stage">
      <div class="vital-pick">
        ${VITAL_BUTTONS.map(([id, name]) => `<button data-act="vital" data-kind="${id}">${name}</button>`).join("")}
      </div>
      <div class="vital-log">
        ${slice.map((group) => `<div class="card vital-group"><div class="kicker">${esc(group.time)}</div>${group.readings.map((reading) => `<button class="vital-row ${flagClass(reading.flag)}" data-act="editvital" data-id="${esc(reading.id)}">${esc(vitalLabel(reading))}${reading.flag ? ` · ${esc(reading.flag)}` : ""}</button>`).join("")}</div>`).join("") || `<div class="card">No vitals yet.</div>`}
      </div>
    </div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

function assessBp(sbp, dbp, age) {
  const sys = sbp ? assessVital("sbp", sbp, age, state.bundle.vitals) : null;
  const dia = dbp ? assessVital("dbp", dbp, age, state.bundle.vitals) : null;
  const parts = [sys, dia].filter(Boolean);
  const bad = parts.find((item) => item.status === "low" || item.status === "high");
  const chosen = bad || parts[0];
  if (!chosen) return null;
  return {
    status: bad ? bad.status : chosen.status,
    text: bad ? bad.text : chosen.text,
    range: parts.map((item) => item.range).join(" "),
    note: parts.map((item) => item.note).filter(Boolean).join(" "),
  };
}

function raceView() {
  const draft = state.draft.vital;
  const { total, any } = raceTotal(draft.items);
  const assessment = any ? assessVital("race", total, null, state.bundle.vitals) : null;
  const rows = RACE_ITEMS.map((item) => {
    const name = `<div class="race-name"><strong>${esc(item.name)}</strong>${item.hint ? `<small>${esc(item.hint)}</small>` : ""}</div>`;
    const cells = item.cells.map(([score, label]) => {
      const disabled = item.id === "gaze" && score === "2";
      const pressed = !disabled && draft.items[item.id] === Number(score);
      return `<button class="race-cell" data-act="race" data-item="${item.id}" data-score="${score}" aria-label="${esc(item.name)}, ${score}, ${label}" aria-pressed="${pressed}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
    }).join("");
    return name + cells;
  }).join("");
  const totalText = any ? String(total) : "—";
  const flag = assessment?.status === "high" ? `<span class="status-high">Possible LVO</span>` : "";
  return `${header(draft.editingId ? "Edit RACE" : "RACE", true)}
    <div class="stage race-stage">
      <div class="race-grid">
        <div class="race-head">Item</div>
        <div class="race-head">0</div>
        <div class="race-head">1</div>
        <div class="race-head">2</div>
        ${rows}
      </div>
      <p class="race-cues"><span>* “Close eyes” + “Make a fist”</span><span>+ “Whose arm?” + “Lift &amp; clap”</span></p>
      <div class="race-bar">
        <div class="race-total" aria-live="polite"><strong>RACE ${esc(totalText)}</strong>${flag}</div>
        <button class="primary" data-act="racesave" ${any ? "" : "disabled"}>Save</button>
        ${draft.editingId ? `<button class="danger" data-act="deletevital">Delete</button>` : ""}
      </div>
    </div>
    ${note()}`;
}

function vitalPadView() {
  const draft = state.draft.vital;
  if (draft.kind === "race") return raceView();
  const age = ageFromDob(state.call.dob);
  const label = VITAL_BUTTONS.find((item) => item[0] === draft.kind)?.[1] || draft.kind;
  let assessment = null;
  let readout = "";
  if (draft.kind === "bp") {
    assessment = assessBp(draft.sbp, draft.dbp, age);
    readout = `<div class="vital-readout bp-readout"><span>BP </span><span class="bp-half ${draft.part === "sbp" ? "on" : ""}">${esc(draft.sbp || "—")}</span><span>/</span><span class="bp-half ${draft.part === "dbp" ? "on" : ""}">${esc(draft.dbp || "—")}</span></div>`;
  } else {
    const value = draft.value || "—";
    const shown = draft.kind === "spo2" && draft.value ? `${draft.value}%` : value;
    readout = `<div class="vital-readout">${esc(label)} ${esc(shown)}</div>`;
    assessment = draft.value ? assessVital(draft.kind, draft.value, age, state.bundle.vitals) : null;
  }
  const action = draft.kind === "bp" && draft.part === "sbp" ? "next" : "ok";
  const status = assessment
    ? `<strong>${esc(assessment.text)}</strong> · ${esc(assessment.range)} ${esc(assessment.note || "")}`
    : esc(age ? ageLabel(age) : "Enter DOB to flag ranges");
  const statusClass = assessment ? `status-${assessment.status}` : "";
  return `${header(draft.editingId ? `Edit ${label}` : label, true)}
    <div class="stage pad-stage">
      <div class="pad-layout">
        <div class="pad-readout-slot">${readout}</div>
        ${draft.kind === "bp" ? `<div class="seg-row">
          <button data-act="bppart" data-part="sbp" aria-pressed="${draft.part === "sbp"}">SBP ${esc(draft.sbp || "—")}</button>
          <button data-act="bppart" data-part="dbp" aria-pressed="${draft.part === "dbp"}">DBP ${esc(draft.dbp || "—")}</button>
        </div>` : ""}
        <div class="pad-status-slot ${statusClass}">${status}</div>
        ${draft.editingId ? `<button class="danger delete-vital" data-act="deletevital">Delete</button>` : `<div class="delete-slot" aria-hidden="true"></div>`}
        <div class="pad">
          ${["1","2","3","4","5","6","7","8","9","clr","0", action].map((key) => `<button data-act="vkey" data-key="${key}">${key === "clr" ? "Clear" : key === "next" ? "Next" : key === "ok" ? "Save" : key}</button>`).join("")}
        </div>
      </div>
    </div>
    ${note()}`;
}

function searchCatalog(list) {
  if (list === "pmh") {
    return state.bundle.conditions.map((item) => ({ canonical: item.canonical, terms: [item.canonical, ...(item.synonyms || [])] }));
  }
  if (list === "allergies") {
    return state.bundle.allergies.map((item) => ({ canonical: item.canonical, terms: [item.canonical, ...(item.synonyms || [])] }));
  }
  return state.bundle.medications.map((item) => ({
    canonical: item.generic,
    terms: [item.generic, ...(item.aliases || []), ...(item.brands || [])],
    conditions: item.conditions || [],
  }));
}

function medicationSuggestions(text) {
  const rows = [];
  for (const med of state.bundle.medications) {
    const generic = med.generic || "";
    const brands = med.brands || [];
    const genericHit = generic.toLowerCase().includes(text)
      || (med.aliases || []).some((alias) => alias.toLowerCase().includes(text));
    for (const brand of brands) {
      const lower = brand.toLowerCase();
      if (!lower.includes(text)) continue;
      const label = `${brand} (${generic})`;
      rows.push({ label, value: label, rank: lower.startsWith(text) ? 0 : 2 });
    }
    if (genericHit) {
      const note = brands.length ? ` (${brands.join(", ")})` : "";
      const label = `${generic}${note}`;
      rows.push({ label, value: label, rank: generic.toLowerCase().startsWith(text) ? 1 : 3 });
    }
  }
  rows.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = row.label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
    if (out.length === 4) break;
  }
  return out;
}

function matchesFor(list, query) {
  const text = (query || "").trim().toLowerCase();
  if (!text) return [];
  if (list === "medications") return medicationSuggestions(text);
  return searchCatalog(list)
    .filter((item) => item.terms.some((term) => term.toLowerCase().includes(text)))
    .slice(0, 3)
    .map((item) => ({ label: item.canonical, value: item.canonical }));
}

function chipButton(list, value) {
  const armed = state.draft.armedChip;
  const on = armed && armed.list === list && armed.value === value;
  if (on) {
    return `<button class="chip armed" data-act="confirm-drop" data-list="${esc(list)}" data-value="${esc(value)}">Remove ${esc(value)}?</button>`;
  }
  return `<button class="chip" data-act="arm-drop" data-list="${esc(list)}" data-value="${esc(value)}">${esc(value)}</button>`;
}

let chipTimer = null;

function clearArmedChip() {
  if (!state.draft.armedChip) return false;
  state.draft.armedChip = null;
  clearTimeout(chipTimer);
  chipTimer = null;
  return true;
}

function armChip(list, value) {
  clearArmedChip();
  state.draft.armedChip = { list, value };
  chipTimer = setTimeout(() => {
    if (state.draft.armedChip && state.draft.armedChip.list === list && state.draft.armedChip.value === value) {
      state.draft.armedChip = null;
      chipTimer = null;
      render();
    }
  }, 4000);
}

function noneToken(list) {
  return list === "allergies" ? "NKDA" : "None";
}

function isNoneList(list) {
  const items = state.call[list] || [];
  return items.length === 1 && (items[0] === "None" || items[0] === "NKDA");
}

function realChips(list) {
  return (state.call[list] || []).filter((item) => item !== "None" && item !== "NKDA");
}

function listForField(field) {
  if (field === "medQuery") return "medications";
  if (field === "allergyQuery") return "allergies";
  if (field === "query") return "pmh";
  return null;
}

function searchRow(list, field, label, value) {
  const token = noneToken(list);
  const on = isNoneList(list);
  const armed = state.draft.armedChip && state.draft.armedChip.list === list && state.draft.armedChip.value === "__none__";
  const text = armed ? `Clear for ${token}?` : token;
  return `<div class="field">
      <label for="${field}">${label}</label>
      <div class="search-row">
        <input id="${field}" data-field="${field}" value="${esc(on ? "" : value)}" placeholder="${on ? "None recorded" : "Search"}" class="${on ? "none-on" : ""}" autocomplete="off">
        <button class="none-btn${on ? " on" : ""}${armed ? " armed" : ""}" data-act="${armed ? "confirm-none" : "none"}" data-list="${list}" aria-pressed="${on ? "true" : "false"}">${text}</button>
      </div>
    </div>
    <div class="row add-row"><button data-act="addtyped" data-list="${list}">Add typed</button></div>`;
}

function pmhView() {
  const query = state.draft.query || "";
  const matches = isNoneList("pmh") ? [] : matchesFor("pmh", query);
  const chips = realChips("pmh");
  const chipPage = pageSlice(chips, frame().page, 6);
  return `${header("PMH", true)}
    <div class="stage">
      ${searchRow("pmh", "query", "Search or type a condition", query)}
      <div class="suggest">${matches.map((item) => `<button data-act="pick" data-list="pmh" data-value="${esc(item.value)}">${esc(item.label)}</button>`).join("")}</div>
      <div class="chips">${chipPage.slice.map((item) => chipButton("pmh", item)).join("")}</div>
    </div>
    ${pager(frame().page, chipPage.pages)}
    ${note()}`;
}

function medsView() {
  const medQuery = state.draft.medQuery || "";
  const allergyQuery = state.draft.allergyQuery || "";
  const medMatches = isNoneList("medications") ? [] : matchesFor("medications", medQuery);
  const allergyMatches = isNoneList("allergies") ? [] : matchesFor("allergies", allergyQuery);
  return `${header("Meds & Allergies", true)}
    <div class="stage meds-stage">
      <div class="list-block">
        ${searchRow("medications", "medQuery", "Medications", medQuery)}
        <div class="suggest">${medMatches.map((item) => `<button data-act="pick" data-list="medications" data-value="${esc(item.value)}">${esc(item.label)}</button>`).join("")}</div>
        <div class="chips">${realChips("medications").slice(0, 4).map((item) => chipButton("medications", item)).join("")}</div>
      </div>
      <div class="list-block">
        ${searchRow("allergies", "allergyQuery", "Allergies", allergyQuery)}
        <div class="suggest">${allergyMatches.map((item) => `<button data-act="pick" data-list="allergies" data-value="${esc(item.value)}">${esc(item.label)}</button>`).join("")}</div>
        <div class="chips">${realChips("allergies").slice(0, 4).map((item) => chipButton("allergies", item)).join("")}</div>
      </div>
    </div>
    ${note()}`;
}

function modalView() {
  if (!state.modal) return "";
  if (state.modal.kind === "clear1") {
    return `<div class="modal"><div class="card">
      <p>Clear all call data?</p>
      <div class="row">
        <button data-act="modal-no">Cancel</button>
        <button data-act="clear-continue">Continue</button>
      </div>
    </div></div>`;
  }
  if (state.modal.kind === "clear2") {
    return `<div class="modal modal-clear2"><div class="card">
      <p>This removes the patient, complaint, vitals, and history from this device.</p>
      <button class="danger clear-yes" data-act="clear-yes">Yes, clear everything</button>
      <button data-act="modal-no">Cancel</button>
    </div></div>`;
  }
  if (state.modal.kind === "delete") {
    return `<div class="modal"><div class="card">
      <p>Delete this vital?</p>
      <div class="row">
        <button data-act="modal-no">Cancel</button>
        <button class="danger" data-act="delete-yes">Delete</button>
      </div>
    </div></div>`;
  }
  return "";
}

function render() {
  if (!state.bundle) {
    app.innerHTML = `<div class="shell"><p>Loading protocols…</p></div>`;
    return;
  }
  const current = frame();
  const views = {
    home: homeView,
    category: categoryView,
    protocol: protocolView,
    med: medView,
    als: alsView,
    sources: sourcesView,
    call: callHub,
    patient: patientView,
    complaint: complaintView,
    vitals: vitalsView,
    vitalpad: vitalPadView,
    pmh: pmhView,
    meds: medsView,
  };
  app.innerHTML = `<div class="shell">${views[current.name]()}</div>${modalView()}`;
  bind();
  fitStage();
}

function fitStage() {
  const stage = app.querySelector(".stage");
  if (!stage) return;
  const current = frame();
  if (stage.scrollHeight <= stage.clientHeight + 1) return;
  const size = current.fitSize || 2;
  if (size <= 1) return;
  current.fitSize = size - 1;
  render();
}

function bind() {
  app.querySelectorAll("[data-field]").forEach((input) => {
    input.addEventListener("focus", () => {
      const list = listForField(input.getAttribute("data-field"));
      if (!list || !isNoneList(list)) return;
      state.call[list] = [];
      persist();
      input.classList.remove("none-on");
      input.placeholder = "Search";
      const button = input.parentElement?.querySelector(".none-btn");
      if (button) {
        button.classList.remove("on");
        button.setAttribute("aria-pressed", "false");
        button.textContent = noneToken(list);
      }
    });
    input.addEventListener("input", () => {
      const field = input.getAttribute("data-field");
      if (field === "query" || field === "medQuery" || field === "allergyQuery") {
        const list = listForField(field);
        if (list && isNoneList(list)) state.call[list] = [];
        state.draft[field] = input.value;
        persist();
        render();
        const again = app.querySelector(`[data-field=${field}]`);
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
        return;
      }
      state.call[field] = input.value;
      persist();
    });
  });
  app.querySelectorAll("[data-act]").forEach((button) => {
    button.addEventListener("click", () => onAct(button));
  });
}

function openVitalDraft(reading) {
  if (reading.kind === "race") {
    state.draft.vital = {
      kind: "race",
      time: reading.time,
      editingId: reading.id,
      items: raceItemsFrom(reading.items),
    };
    return;
  }
  if (reading.kind === "bp") {
    state.draft.vital = {
      kind: "bp",
      time: reading.time,
      editingId: reading.id,
      sbp: reading.sbp == null ? "" : String(reading.sbp),
      dbp: reading.dbp == null ? "" : String(reading.dbp),
      part: "sbp",
    };
  } else {
    state.draft.vital = {
      kind: reading.kind,
      time: reading.time,
      editingId: reading.id,
      value: reading.value == null ? "" : String(reading.value),
    };
  }
}

async function onAct(button) {
  const act = button.getAttribute("data-act");
  if (act !== "confirm-drop" && act !== "arm-drop" && act !== "confirm-none" && clearArmedChip()) {
    // A tap away from the armed chip cancels removal. The tapped action still runs.
  }
  startWakeLock().then(() => {
    const badge = app.querySelector(".wake");
    if (!badge) return;
    const wake = wakeStatus();
    badge.textContent = wake === "lock" ? "Awake" : wake === "video" ? "Awake*" : "Tap";
    badge.classList.toggle("on", wake !== "off");
    badge.classList.toggle("off", wake === "off");
  });
  if (act === "back") return pop();
  if (act === "prev") { frame().page = Math.max(0, frame().page - 1); frame().fitSize = 0; return render(); }
  if (act === "next") { frame().page += 1; frame().fitSize = 0; return render(); }
  if (act === "category") {
    const category = categoryById(button.dataset.id);
    const variation = selectedVariation(category);
    return push("category", { categoryId: category.id, variationId: variation.id, tab: "bls" });
  }
  if (act === "variation") {
    frame().variationId = button.dataset.id;
    frame().tab = "bls";
    frame().page = 0;
    frame().fitSize = 0;
    state.ui.variations[frame().categoryId] = button.dataset.id;
    persistUi();
    return render();
  }
  if (act === "band") {
    state.ui.bandOverride = button.dataset.band;
    persistUi();
    frame().page = 0;
    frame().fitSize = 0;
    return render();
  }
  if (act === "related") return openRelated(button.dataset.id);
  if (act === "protocol") return push("protocol", { protocolId: button.dataset.id, tab: "bls" });
  if (act === "med") return push("med", { medId: button.dataset.id });
  if (act === "tab") { frame().tab = button.dataset.tab; frame().page = 0; frame().fitSize = 0; return render(); }
  if (act === "als") return push("als");
  if (act === "sources") return push("sources");
  if (act === "call") return push("call");
  if (act === "go") {
    if (button.dataset.name === "pmh" || button.dataset.name === "meds") {
      state.draft.query = "";
      state.draft.medQuery = "";
      state.draft.allergyQuery = "";
    }
    return push(button.dataset.name);
  }
  if (act === "dobpart") {
    const draft = ensureDobDraft();
    draft.part = button.dataset.part;
    draft.replace = true;
    draft.error = "";
    persist();
    return render();
  }
  if (act === "dobkey") return dobKey(button.dataset.key);
  if (act === "vital") {
    const kind = button.dataset.kind;
    if (kind === "race") state.draft.vital = { kind, time: nowStamp(), items: emptyRaceItems() };
    else if (kind === "bp") state.draft.vital = { kind, time: nowStamp(), sbp: "", dbp: "", part: "sbp" };
    else state.draft.vital = { kind, time: nowStamp(), value: "" };
    return push("vitalpad");
  }
  if (act === "race") return racePick(button.dataset.item, Number(button.dataset.score));
  if (act === "racesave") return saveVital();
  if (act === "editvital") {
    const reading = state.call.vitals.find((item) => item.id === button.dataset.id);
    if (!reading) return;
    openVitalDraft(reading);
    return push("vitalpad");
  }
  if (act === "bppart") { state.draft.vital.part = button.dataset.part; return render(); }
  if (act === "vkey") return vitalKey(button.dataset.key);
  if (act === "deletevital") {
    state.modal = { kind: "delete" };
    return render();
  }
  if (act === "delete-yes") {
    const id = state.draft.vital?.editingId;
    state.call.vitals = state.call.vitals.filter((item) => item.id !== id);
    state.modal = null;
    persist();
    return pop();
  }
  if (act === "none") {
    const list = button.dataset.list;
    const token = noneToken(list);
    if (isNoneList(list)) {
      state.call[list] = [];
      persist();
      return render();
    }
    if (realChips(list).length) {
      armChip(list, "__none__");
      return render();
    }
    state.call[list] = [token];
    if (list === "pmh") state.draft.query = "";
    if (list === "medications") state.draft.medQuery = "";
    if (list === "allergies") state.draft.allergyQuery = "";
    persist();
    return render();
  }
  if (act === "confirm-none") {
    const list = button.dataset.list;
    const armed = state.draft.armedChip;
    if (!armed || armed.list !== list || armed.value !== "__none__") return render();
    clearArmedChip();
    state.call[list] = [noneToken(list)];
    if (list === "pmh") state.draft.query = "";
    if (list === "medications") state.draft.medQuery = "";
    if (list === "allergies") state.draft.allergyQuery = "";
    persist();
    return render();
  }
  if (act === "addtyped") {
    const list = button.dataset.list;
    const field = list === "medications" ? "medQuery" : list === "allergies" ? "allergyQuery" : "query";
    const typed = (state.draft[field] || "").trim();
    if (typed) addListValue(list, typed, false);
    return render();
  }
  if (act === "pick") {
    addListValue(button.dataset.list, button.dataset.value, true);
    return render();
  }
  if (act === "arm-drop") {
    armChip(button.dataset.list, button.dataset.value);
    return render();
  }
  if (act === "confirm-drop") {
    const list = button.dataset.list;
    const value = button.dataset.value;
    const armed = state.draft.armedChip;
    if (!armed || armed.list !== list || armed.value !== value) return render();
    clearArmedChip();
    state.call[list] = state.call[list].filter((item) => item !== value);
    persist();
    return render();
  }
  if (act === "print") {
    document.getElementById("print-root").innerHTML = printHtml(state.call);
    document.getElementById("print-root").hidden = false;
    window.print();
    return;
  }
  if (act === "copy") {
    const result = await copyText(plainText(state.call));
    state.toast = result === "copied" ? "Copied" : "Copy failed. Select the text and copy it.";
    render();
    if (result === "copied") {
      setTimeout(() => {
        if (state.toast === "Copied") {
          state.toast = "";
          if (frame().name === "call") render();
        }
      }, 1600);
    }
    return;
  }
  if (act === "clear") {
    state.modal = { kind: "clear1" };
    return render();
  }
  if (act === "clear-continue") {
    state.modal = { kind: "clear2" };
    return render();
  }
  if (act === "modal-no") { state.modal = null; return render(); }
  if (act === "clear-yes") {
    state.call = clearCall();
    state.ui.bandOverride = null;
    persistUi();
    state.modal = null;
    state.toast = "";
    return render();
  }
  if (act === "wake") {
    await startWakeLock();
    return render();
  }
  if (act === "update") {
    const worker = state.waitingWorker;
    if (!worker) return;
    worker.postMessage("SKIP_WAITING");
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
  }
}

function dobSegmentDone(part, value) {
  if (part === "m") return value.length === 2 || (value.length === 1 && Number(value) >= 2);
  if (part === "d") return value.length === 2 || (value.length === 1 && Number(value) >= 4);
  return value.length === 4;
}

function dobKey(key) {
  const draft = ensureDobDraft();
  draft.error = "";
  if (key === "clr") {
    draft[draft.part] = "";
    draft.replace = true;
    persist();
    return render();
  }
  if (key === "ok") {
    const parsed = parseDob(draft.m, draft.d, draft.y);
    if (parsed.error) {
      draft.error = parsed.error;
      persist();
      return render();
    }
    state.call.dob = parsed.iso;
    state.call.dobDraft = null;
    state.ui.bandOverride = null;
    persist();
    persistUi();
    return render();
  }
  const limit = draft.part === "y" ? 4 : 2;
  const current = draft.replace ? "" : (draft[draft.part] || "");
  draft.replace = false;
  draft[draft.part] = `${current}${key}`.slice(0, limit);
  if (draft.part === "m" && dobSegmentDone("m", draft[draft.part])) {
    draft.part = "d";
    draft.replace = true;
  } else if (draft.part === "d" && dobSegmentDone("d", draft[draft.part])) {
    draft.part = "y";
    draft.replace = true;
  }
  persist();
  return render();
}

function racePick(item, score) {
  const draft = state.draft.vital;
  if (!draft || draft.kind !== "race") return;
  if (item === "gaze" && score === 2) return;
  const items = draft.items;
  if (items[item] === score) items[item] = null;
  else {
    items[item] = score;
    if (item === "aphasia") items.agnosia = null;
    if (item === "agnosia") items.aphasia = null;
  }
  return render();
}

function vitalRecord(draft, age) {
  if (draft.kind === "race") {
    const { total, any } = raceTotal(draft.items);
    const assessment = any ? assessVital("race", total, age, state.bundle.vitals) : null;
    return {
      id: draft.editingId || newReadingId(),
      time: draft.time,
      kind: "race",
      value: total,
      items: { ...draft.items },
      flag: assessment?.text || "",
      range: assessment?.range || "",
    };
  }
  if (draft.kind === "bp") {
    const assessment = assessBp(draft.sbp, draft.dbp, age);
    return {
      id: draft.editingId || newReadingId(),
      time: draft.time,
      kind: "bp",
      sbp: draft.sbp === "" ? null : Number(draft.sbp),
      dbp: draft.dbp === "" ? null : Number(draft.dbp),
      flag: assessment?.text || "",
      range: assessment?.range || "",
    };
  }
  const assessment = assessVital(draft.kind, draft.value, age, state.bundle.vitals);
  return {
    id: draft.editingId || newReadingId(),
    time: draft.time,
    kind: draft.kind,
    value: Number(draft.value),
    flag: assessment.text,
    range: assessment.range,
  };
}

function saveVital() {
  const draft = state.draft.vital;
  const age = ageFromDob(state.call.dob);
  if (draft.kind === "race") {
    if (!raceTotal(draft.items).any) return render();
  } else if (draft.kind === "bp") {
    if (!draft.sbp && !draft.dbp) return render();
  } else if (!draft.value) {
    return render();
  }
  const record = vitalRecord(draft, age);
  if (draft.editingId) {
    const index = state.call.vitals.findIndex((item) => item.id === draft.editingId);
    if (index >= 0) state.call.vitals[index] = record;
    else state.call.vitals.push(record);
  } else {
    state.call.vitals.push(record);
  }
  persist();
  return pop();
}

function vitalKey(key) {
  const draft = state.draft.vital;
  if (key === "clr") {
    if (draft.kind === "bp") draft[draft.part] = "";
    else draft.value = "";
    return render();
  }
  if (key === "next") {
    draft.part = "dbp";
    return render();
  }
  if (key === "ok") return saveVital();
  if (draft.kind === "bp") {
    const next = `${draft[draft.part] || ""}${key}`.slice(0, 3);
    draft[draft.part] = next;
    if (draft.part === "sbp" && next.length === 3) draft.part = "dbp";
    return render();
  }
  const next = `${draft.value || ""}${key}`;
  draft.value = next.slice(0, 3);
  return render();
}

function addListValue(list, value, canonical) {
  const current = state.call[list].filter((item) => item !== "None" && item !== "NKDA");
  if (!current.includes(value)) current.push(value);
  state.call[list] = current;
  if (list === "pmh") state.draft.query = "";
  if (list === "medications") state.draft.medQuery = "";
  if (list === "allergies") state.draft.allergyQuery = "";
  persist();
}

async function boot() {
  const response = await fetch("./content/bundle.json");
  state.bundle = await response.json();
  render();
  if ("serviceWorker" in navigator) {
    const reg = await navigator.serviceWorker.register("./sw.js");
    if (reg.waiting) {
      state.updateReady = true;
      state.waitingWorker = reg.waiting;
      render();
    }
    reg.addEventListener("updatefound", () => {
      const worker = reg.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          state.updateReady = true;
          state.waitingWorker = worker;
          render();
        }
      });
    });
  }
}

function syncViewport() {
  const viewport = window.visualViewport;
  const visualHeight = viewport?.height || window.innerHeight;
  const height = Math.round(Math.min(window.innerHeight, visualHeight));
  const top = Math.round(viewport?.offsetTop || 0);
  document.documentElement.style.setProperty("--app-height", `${height}px`);
  document.documentElement.style.setProperty("--app-top", `${top}px`);
  document.documentElement.classList.toggle("short-viewport", height < 520);
}

function onViewportChange() {
  syncViewport();
  const active = document.activeElement;
  if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) return;
  if (state.bundle) render();
}

document.addEventListener("pointerdown", (event) => {
  if (!state.draft.armedChip) return;
  if (event.target.closest && event.target.closest("[data-act]")) return;
  if (clearArmedChip()) render();
});
document.addEventListener("visibilitychange", () => { reacquireWakeLock(); });
window.addEventListener("resize", onViewportChange);
window.visualViewport?.addEventListener("resize", onViewportChange);
window.visualViewport?.addEventListener("scroll", syncViewport);
syncViewport();
boot().catch((error) => {
  app.innerHTML = `<div class="shell"><p>Could not load content. ${esc(error.message)}</p></div>`;
});
