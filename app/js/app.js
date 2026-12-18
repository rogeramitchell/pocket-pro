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

function protocolItems(protocol, tab) {
  if (tab === "als") {
    return [
      { kind: "flag", text: alsLabel(protocol.als.request), page: protocol.als.page },
      ...protocol.als.criteria.map((text) => ({ kind: "text", text, page: protocol.als.page })),
    ];
  }
  if (tab === "meds") {
    if (!protocol.meds.length) return [{ kind: "text", text: "This protocol's EMT section does not list a BLS medication.", page: protocol.pages[0] }];
    return protocol.meds.map((id) => ({ kind: "med", id, text: medById(id)?.name || id, page: protocol.pages[0] }));
  }
  if (tab === "more") {
    const rows = [];
    for (const pearl of protocol.pearls) rows.push({ kind: "text", text: pearl.text, page: pearl.page });
    for (const gap of protocol.gaps) rows.push({ kind: "gap", text: gap, page: protocol.pages[0] });
    for (const rel of protocol.related) rows.push({ kind: "link", text: rel.label, id: rel.id, page: protocol.pages[0] });
    if (!rows.length) rows.push({ kind: "text", text: "No extra notes on this protocol.", page: protocol.pages[0] });
    return rows;
  }
  return protocol.bls.map((step) => ({ kind: step.link ? "link" : "text", text: step.text, id: step.link, page: step.page }));
}

function protocolBody(protocol, tab, emphasis) {
  const items = protocolItems(protocol, tab);
  const size = tab === "bls" ? 2 : 3;
  const { slice, pages } = pageSlice(items, frame().page, size);
  const body = slice.map((item) => {
    const hot = emphasis && item.text && item.text.includes(emphasis) ? " emphasis" : "";
    if (item.kind === "flag") return `<div class="flag ${esc(protocol.als.request)}">${esc(item.text)} · p. ${item.page}</div>`;
    if (item.kind === "link") return `<button class="step" data-act="related" data-id="${esc(item.id)}">${esc(item.text)}<br><span class="kicker">See related · p. ${item.page}</span></button>`;
    if (item.kind === "med") return `<button class="step" data-act="med" data-id="${esc(item.id)}">${esc(item.text)}<br><span class="kicker">Indications, dose, contraindications</span></button>`;
    if (item.kind === "gap") return `<div class="card"><span class="kicker">Book gap</span><br>${esc(item.text)}</div>`;
    return `<div class="card${hot}">${esc(item.text)}<div class="kicker">p. ${item.page}</div></div>`;
  }).join("");
  return {
    html: `<div class="kicker">${esc(protocol.section)} · ${esc(protocol.title)} · pp. ${protocol.pages[0]}-${protocol.pages[1]}</div>
      <div class="tabs">
        ${["bls", "als", "meds", "more"].map((name) => `<button data-act="tab" data-tab="${name}" aria-selected="${tab === name}">${name === "bls" ? "BLS" : name === "als" ? "ALS" : name === "meds" ? "Meds" : "More"}</button>`).join("")}
      </div>
      ${body}`,
    pages,
  };
}

function categoryView() {
  const category = categoryById(frame().categoryId);
  const variation = variationsOf(category).find((item) => item.id === frame().variationId) || selectedVariation(category);
  frame().variationId = variation.id;
  const resolved = resolveVariation(variation);
  const tab = frame().tab || "bls";
  const rows = category.rows.map((row) => `<div class="var-row" style="grid-template-columns:repeat(${row.length},1fr)">${row.map((item) => `<button data-act="variation" data-id="${esc(item.id)}" aria-pressed="${item.id === variation.id}">${esc(item.label)}</button>`).join("")}</div>`).join("");
  let body = "";
  let pages = 1;
  if (resolved.note) body += `<div class="banner">${esc(resolved.note)}</div>`;
  if (resolved.protocolId) {
    const protocol = protocolById(resolved.protocolId);
    const emphasis = effectiveBand() === "adult" ? variation.emphasis || "" : "";
    const rendered = protocolBody(protocol, tab, emphasis);
    body += rendered.html;
    pages = rendered.pages;
  } else {
    body += (resolved.related || []).map((rel) => `<button class="step" data-act="related" data-id="${esc(rel.id)}">${esc(rel.label)}<br><span class="kicker">See related</span></button>`).join("");
  }
  return `${header(category.label, true, bandSwitch())}
    <div class="stage category-stage">
      <div class="var-rows">${rows}</div>
      ${body}
    </div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

function protocolView() {
  const protocol = protocolById(frame().protocolId);
  const tab = frame().tab || "bls";
  const rendered = protocolBody(protocol, tab, "");
  return `${header(protocol.section, true)}
    <div class="stage">
      ${rendered.html}
    </div>
    ${pager(frame().page, rendered.pages)}
    ${note()}`;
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

function flagClass(flag) {
  if (flag === "LOW" || flag === "HIGH" || flag === "RACE > 5") return "status-high";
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

function vitalPadView() {
  const draft = state.draft.vital;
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

function matchesFor(list, query) {
  const text = (query || "").trim().toLowerCase();
  if (!text) return [];
  return searchCatalog(list).filter((item) => item.terms.some((term) => term.toLowerCase().includes(text))).slice(0, 3);
}

function pmhView() {
  const query = state.draft.query || "";
  const matches = matchesFor("pmh", query);
  const chips = state.call.pmh;
  const chipPage = pageSlice(chips, frame().page, 6);
  return `${header("PMH", true)}
    <div class="stage">
      <div class="field"><label>Search or type a condition</label><input data-field="query" value="${esc(query)}" autocomplete="off"></div>
      <div class="row"><button data-act="none" data-list="pmh">None</button><button data-act="addtyped" data-list="pmh">Add typed</button></div>
      <div class="suggest">${matches.map((item) => `<button data-act="pick" data-list="pmh" data-value="${esc(item.canonical)}">${esc(item.canonical)}</button>`).join("")}</div>
      <div class="chips">${chipPage.slice.map((item) => `<button class="chip" data-act="drop" data-list="pmh" data-value="${esc(item)}">${esc(item)} ×</button>`).join("")}</div>
    </div>
    ${pager(frame().page, chipPage.pages)}
    ${note()}`;
}

function medsView() {
  const medQuery = state.draft.medQuery || "";
  const allergyQuery = state.draft.allergyQuery || "";
  const medMatches = matchesFor("medications", medQuery);
  const allergyMatches = matchesFor("allergies", allergyQuery);
  const suggestion = state.draft.suggest || [];
  return `${header("Meds & Allergies", true)}
    <div class="stage meds-stage">
      <div class="list-block">
        <div class="field"><label>Medications</label><input data-field="medQuery" value="${esc(medQuery)}" autocomplete="off"></div>
        <div class="row"><button data-act="none" data-list="medications">None</button><button data-act="addtyped" data-list="medications">Add typed</button></div>
        <div class="suggest">${medMatches.map((item) => `<button data-act="pick" data-list="medications" data-value="${esc(item.canonical)}">${esc(item.canonical)}</button>`).join("")}</div>
        <div class="chips">${state.call.medications.slice(0, 4).map((item) => `<button class="chip" data-act="drop" data-list="medications" data-value="${esc(item)}">${esc(item)} ×</button>`).join("")}</div>
      </div>
      ${suggestion.length ? `<div class="card suggest-pmh">Suggested PMH: ${suggestion.map((name) => `<button data-act="suggest" data-value="${esc(name)}">${esc(name)}</button>`).join(" ")}</div>` : ""}
      <div class="list-block">
        <div class="field"><label>Allergies</label><input data-field="allergyQuery" value="${esc(allergyQuery)}" autocomplete="off"></div>
        <div class="row"><button data-act="none" data-list="allergies">NKDA</button><button data-act="addtyped" data-list="allergies">Add typed</button></div>
        <div class="suggest">${allergyMatches.map((item) => `<button data-act="pick" data-list="allergies" data-value="${esc(item.canonical)}">${esc(item.canonical)}</button>`).join("")}</div>
        <div class="chips">${state.call.allergies.slice(0, 4).map((item) => `<button class="chip" data-act="drop" data-list="allergies" data-value="${esc(item)}">${esc(item)} ×</button>`).join("")}</div>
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
    input.addEventListener("input", () => {
      const field = input.getAttribute("data-field");
      if (field === "query" || field === "medQuery" || field === "allergyQuery") {
        state.draft[field] = input.value;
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
    state.draft.vital = kind === "bp"
      ? { kind, time: nowStamp(), sbp: "", dbp: "", part: "sbp" }
      : { kind, time: nowStamp(), value: "" };
    return push("vitalpad");
  }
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
    state.call[list] = [list === "allergies" ? "NKDA" : "None"];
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
  if (act === "suggest") {
    addListValue("pmh", button.dataset.value, true);
    state.draft.suggest = state.draft.suggest.filter((name) => name !== button.dataset.value);
    return render();
  }
  if (act === "drop") {
    const list = button.dataset.list;
    state.call[list] = state.call[list].filter((item) => item !== button.dataset.value);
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

function vitalRecord(draft, age) {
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
  if (draft.kind === "bp") {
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
  const max = draft.kind === "race" ? 1 : 3;
  if (draft.kind === "race" && Number(next) > 9) return;
  draft.value = next.slice(0, max);
  return render();
}

function addListValue(list, value, canonical) {
  const current = state.call[list].filter((item) => item !== "None" && item !== "NKDA");
  if (!current.includes(value)) current.push(value);
  state.call[list] = current;
  if (list === "pmh") state.draft.query = "";
  if (list === "medications") state.draft.medQuery = "";
  if (list === "allergies") state.draft.allergyQuery = "";
  if (list === "medications" && canonical) {
    const med = state.bundle.medications.find((item) => item.generic === value);
    state.draft.suggest = (med?.conditions || []).filter((name) => !state.call.pmh.includes(name)).slice(0, 3);
  }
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

document.addEventListener("visibilitychange", () => { reacquireWakeLock(); });
window.addEventListener("resize", onViewportChange);
window.visualViewport?.addEventListener("resize", onViewportChange);
window.visualViewport?.addEventListener("scroll", syncViewport);
syncViewport();
boot().catch((error) => {
  app.innerHTML = `<div class="shell"><p>Could not load content. ${esc(error.message)}</p></div>`;
});
