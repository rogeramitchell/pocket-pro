import { clearCall, loadCall, saveCall } from "./storage.js";
import { ageFromDob, ageLabel, assessVital, formatDob, nowStamp, parseDob } from "./vitals.js";
import { copyText, groupVitals, plainText, printHtml, vitalLabel } from "./report.js";
import { reacquireWakeLock, startWakeLock, wakeStatus } from "./wakelock.js";

const state = {
  bundle: null,
  stack: [{ name: "home", page: 0 }],
  call: loadCall(),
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

function header(title, back) {
  const wake = wakeStatus();
  const wakeText = wake === "lock" ? "Awake" : wake === "video" ? "Awake*" : "Tap";
  return `<header class="top">
    ${back ? `<button class="icon-btn" data-act="back" aria-label="Back">Back</button>` : `<button class="icon-btn" data-act="call">Call</button>`}
    <h1>${esc(title)}</h1>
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

function homeView() {
  const tiles = state.bundle.tiles;
  const size = 8;
  const { slice, pages } = pageSlice(tiles, frame().page, size);
  const update = state.updateReady ? `<button class="primary" data-act="update">Update content</button>` : "";
  return `${header("NJ BLS protocols", false)}
    <div class="stage">
      ${update}
      <div class="grid">${slice.map((tile) => `<button class="tile" data-act="tile" data-id="${esc(tile.id)}">${esc(tile.label)}</button>`).join("")}</div>
      <div class="row">
        <button data-act="als">ALS criteria</button>
        <button data-act="sources">Sources</button>
      </div>
    </div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

function tileView() {
  const tile = state.bundle.tiles.find((item) => item.id === frame().tileId);
  const items = tile.protocols.map((id) => protocolById(id)).filter(Boolean);
  const size = 5;
  const { slice, pages } = pageSlice(items, frame().page, size);
  return `${header(tile.label, true)}
    <div class="stage">
      ${slice.map((protocol) => `<button class="step" data-act="protocol" data-id="${esc(protocol.id)}"><span class="kicker">${esc(protocol.section)}</span><br>${esc(protocol.title)}</button>`).join("")}
    </div>
    ${pager(frame().page, pages)}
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

function protocolView() {
  const protocol = protocolById(frame().protocolId);
  const tab = frame().tab || "bls";
  const items = protocolItems(protocol, tab);
  const size = tab === "bls" ? 3 : 4;
  const { slice, pages } = pageSlice(items, frame().page, size);
  const body = slice.map((item) => {
    if (item.kind === "flag") return `<div class="flag ${esc(protocol.als.request)}">${esc(item.text)} · p. ${item.page}</div>`;
    if (item.kind === "link") return `<button class="step" data-act="protocol" data-id="${esc(item.id)}">${esc(item.text)}<br><span class="kicker">See related · p. ${item.page}</span></button>`;
    if (item.kind === "med") return `<button class="step" data-act="med" data-id="${esc(item.id)}">${esc(item.text)}<br><span class="kicker">Indications, dose, contraindications</span></button>`;
    if (item.kind === "gap") return `<div class="card"><span class="kicker">Book gap</span><br>${esc(item.text)}</div>`;
    return `<div class="card">${esc(item.text)}<div class="kicker">p. ${item.page}</div></div>`;
  }).join("");
  return `${header(protocol.section, true)}
    <div class="stage">
      <div class="kicker">${esc(protocol.title)} · pp. ${protocol.pages[0]}-${protocol.pages[1]}</div>
      <div class="tabs">
        ${["bls", "als", "meds", "more"].map((name) => `<button data-act="tab" data-tab="${name}" aria-selected="${tab === name}">${name === "bls" ? "BLS" : name === "als" ? "ALS" : name === "meds" ? "Meds" : "More"}</button>`).join("")}
      </div>
      ${body}
    </div>
    ${pager(frame().page, pages)}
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

function callHub() {
  const age = ageLabel(ageFromDob(state.call.dob));
  return `${header("Call notes", true)}
    <div class="stage">
      <div class="card">${esc(`${state.call.firstName} ${state.call.lastName}`.trim() || "No name")} · ${esc(state.call.dob ? `${formatDob(state.call.dob)} · ${age}` : "No DOB")}<br>${esc(state.call.cc || "No chief complaint entered")}</div>
      <div class="grid">
        <button data-act="go" data-name="patient">Patient</button>
        <button data-act="go" data-name="complaint">CC + HPI</button>
        <button data-act="go" data-name="vitals">Vitals</button>
        <button data-act="go" data-name="lists">History</button>
        <button data-act="go" data-name="report">Print / copy</button>
        <button class="danger" data-act="clear">Clear call</button>
      </div>
    </div>
    ${pager(0, 1)}
    ${note()}`;
}

function patientView() {
  const age = state.call.dob ? ageLabel(ageFromDob(state.call.dob)) : "";
  const dobText = state.call.dob ? formatDob(state.call.dob) : (state.call.dobDraft ? "Continue date of birth" : "Enter date of birth");
  return `${header("Patient", true)}
    <div class="stage">
      <div class="field"><label>First name</label><input data-field="firstName" value="${esc(state.call.firstName)}" autocomplete="off"></div>
      <div class="field"><label>Last name</label><input data-field="lastName" value="${esc(state.call.lastName)}" autocomplete="off"></div>
      <div class="field">
        <label>Date of birth</label>
        <div class="dob-line">
          <button data-act="dob" aria-label="Date of birth">${esc(dobText)}</button>
          ${age ? `<span class="age">${esc(age)}</span>` : ""}
        </div>
      </div>
    </div>
    ${note()}`;
}

function emptyDobDraft() {
  return { m: "", d: "", y: "", part: "m", replace: true, error: "" };
}

function dobView() {
  const draft = state.call.dobDraft || emptyDobDraft();
  state.call.dobDraft = draft;
  const shown = (part, blank) => draft[part] || blank;
  return `${header("Date of birth", true)}
    <div class="stage">
      <div class="dob-segments">
        <button data-act="dobpart" data-part="m" aria-pressed="${draft.part === "m"}"><span>Month</span><strong>${esc(shown("m", "MM"))}</strong></button>
        <button data-act="dobpart" data-part="d" aria-pressed="${draft.part === "d"}"><span>Day</span><strong>${esc(shown("d", "DD"))}</strong></button>
        <button data-act="dobpart" data-part="y" aria-pressed="${draft.part === "y"}"><span>Year</span><strong>${esc(shown("y", "YYYY"))}</strong></button>
      </div>
      ${draft.error ? `<div class="card status-high">${esc(draft.error)}</div>` : ""}
      <div class="pad">
        ${["1","2","3","4","5","6","7","8","9","clr","0","ok"].map((key) => `<button data-act="dobkey" data-key="${key}">${key === "clr" ? "Clear" : key === "ok" ? "Save" : key}</button>`).join("")}
      </div>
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
        ${slice.map((group) => `<div class="card vital-group"><div class="kicker">${esc(group.time)}</div>${group.readings.map((reading) => `<div class="${flagClass(reading.flag)}">${esc(vitalLabel(reading))}${reading.flag ? ` · ${esc(reading.flag)}` : ""}</div>`).join("")}</div>`).join("") || `<div class="card">No vitals yet.</div>`}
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
    readout = `BP ${draft.sbp || "—"}/${draft.dbp || "—"}`;
    assessment = assessBp(draft.sbp, draft.dbp, age);
  } else {
    readout = `${label} ${draft.value || "—"}`;
    assessment = draft.value ? assessVital(draft.kind, draft.value, age, state.bundle.vitals) : null;
  }
  const action = draft.kind === "bp" && draft.part === "sbp" ? "next" : "ok";
  return `${header(label, true)}
    <div class="stage">
      <div class="vital-readout">${esc(readout)}</div>
      ${draft.kind === "bp" ? `<div class="row"><button data-act="bppart" data-part="sbp" aria-pressed="${draft.part === "sbp"}">SBP</button><button data-act="bppart" data-part="dbp" aria-pressed="${draft.part === "dbp"}">DBP</button></div>` : ""}
      ${assessment ? `<div class="card status-${assessment.status}"><strong>${esc(assessment.text)}</strong> · ${esc(assessment.range)}<br>${esc(assessment.note || "")}</div>` : `<div class="card">${esc(age ? ageLabel(age) : "Enter DOB to flag ranges")}</div>`}
      <div class="pad">
        ${["1","2","3","4","5","6","7","8","9","clr","0", action].map((key) => `<button data-act="vkey" data-key="${key}">${key === "clr" ? "Clear" : key === "next" ? "Next" : key === "ok" ? "Save" : key}</button>`).join("")}
      </div>
    </div>
    ${note()}`;
}

function listsView() {
  return `${header("History", true)}
    <div class="stage">
      <button data-act="list" data-list="pmh">PMH (${state.call.pmh.length})</button>
      <button data-act="list" data-list="medications">Medications (${state.call.medications.length})</button>
      <button data-act="list" data-list="allergies">Allergies (${state.call.allergies.length})</button>
    </div>
    ${pager(0, 1)}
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

function listView() {
  const list = frame().list;
  const query = (state.draft.query || "").trim().toLowerCase();
  const catalog = searchCatalog(list);
  const matches = query
    ? catalog.filter((item) => item.terms.some((term) => term.toLowerCase().includes(query))).slice(0, 4)
    : [];
  const noneLabel = list === "allergies" ? "NKDA" : "None";
  const chips = state.call[list];
  const chipPage = pageSlice(chips, frame().page, 4);
  const suggestion = state.draft.suggest || [];
  return `${header(list === "pmh" ? "PMH" : list === "medications" ? "Medications" : "Allergies", true)}
    <div class="stage">
      <div class="field"><label>Search or type a new item</label><input data-field="query" value="${esc(state.draft.query || "")}" autocomplete="off"></div>
      <div class="row"><button data-act="none">${noneLabel}</button><button data-act="addtyped">Add typed</button></div>
      <div class="suggest">${matches.map((item) => `<button data-act="pick" data-value="${esc(item.canonical)}">${esc(item.canonical)}</button>`).join("")}</div>
      ${suggestion.length ? `<div class="card">Suggested PMH, not added: ${suggestion.map((name) => `<button data-act="suggest" data-value="${esc(name)}">${esc(name)}</button>`).join(" ")}</div>` : ""}
      <div class="chips">${chipPage.slice.map((item) => `<button class="chip" data-act="drop" data-value="${esc(item)}">${esc(item)} ×</button>`).join("")}</div>
    </div>
    ${pager(frame().page, chipPage.pages)}
    ${note()}`;
}

function reportView() {
  return `${header("Print / copy", true)}
    <div class="stage">
      <button class="primary" data-act="print">Print / PDF</button>
      <button class="primary" data-act="copy">Copy</button>
      <div class="card" id="copy-status">${esc(state.toast || "Copy puts plain text on the clipboard.")}</div>
      <pre class="card" style="white-space:pre-wrap;margin:0;max-height:180px;overflow:hidden">${esc(plainText(state.call).split("\n").slice(0, 8).join("\n"))}</pre>
    </div>
    ${pager(0, 1)}
    ${note()}`;
}

function modalView() {
  if (!state.modal) return "";
  return `<div class="modal"><div class="card">
    <p>${esc(state.modal.text)}</p>
    <div class="row">
      <button data-act="modal-no">Cancel</button>
      <button class="danger" data-act="modal-yes">Clear</button>
    </div>
  </div></div>`;
}

function render() {
  if (!state.bundle) {
    app.innerHTML = `<div class="shell"><p>Loading protocols…</p></div>`;
    return;
  }
  const current = frame();
  const views = {
    home: homeView,
    tile: tileView,
    protocol: protocolView,
    med: medView,
    als: alsView,
    sources: sourcesView,
    call: callHub,
    patient: patientView,
    dob: dobView,
    complaint: complaintView,
    vitals: vitalsView,
    vitalpad: vitalPadView,
    lists: listsView,
    list: listView,
    report: reportView,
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
  const size = current.fitSize || 3;
  if (size <= 1) return;
  current.fitSize = size - 1;
  render();
}

function bind() {
  app.querySelectorAll("[data-field]").forEach((input) => {
    input.addEventListener("input", () => {
      const field = input.getAttribute("data-field");
      if (field === "query") {
        state.draft.query = input.value;
        render();
        const again = app.querySelector("[data-field=query]");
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
  if (act === "home") {
    state.stack = [{ name: "home", page: 0 }];
    return render();
  }
  if (act === "prev") { frame().page = Math.max(0, frame().page - 1); frame().fitSize = 0; return render(); }
  if (act === "next") { frame().page += 1; frame().fitSize = 0; return render(); }
  if (act === "tile") return push("tile", { tileId: button.dataset.id });
  if (act === "protocol") return push("protocol", { protocolId: button.dataset.id, tab: "bls" });
  if (act === "med") return push("med", { medId: button.dataset.id });
  if (act === "tab") { frame().tab = button.dataset.tab; frame().page = 0; frame().fitSize = 0; return render(); }
  if (act === "als") return push("als");
  if (act === "sources") return push("sources");
  if (act === "call") return push("call");
  if (act === "go") return push(button.dataset.name);
  if (act === "dob") {
    if (!state.call.dobDraft) {
      if (state.call.dob) {
        const [y, m, d] = state.call.dob.split("-");
        state.call.dobDraft = { m: String(Number(m)), d: String(Number(d)), y, part: "m", replace: true, error: "" };
      } else {
        state.call.dobDraft = emptyDobDraft();
      }
      persist();
    }
    return push("dob");
  }
  if (act === "dobpart") {
    const draft = state.call.dobDraft;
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
  if (act === "bppart") { state.draft.vital.part = button.dataset.part; return render(); }
  if (act === "vkey") return vitalKey(button.dataset.key);
  if (act === "list") {
    state.draft.query = "";
    state.draft.suggest = [];
    return push("list", { list: button.dataset.list });
  }
  if (act === "none") {
    const list = frame().list;
    state.call[list] = [list === "allergies" ? "NKDA" : "None"];
    persist();
    return render();
  }
  if (act === "addtyped") {
    const typed = (state.draft.query || "").trim();
    if (typed) addListValue(frame().list, typed, false);
    return render();
  }
  if (act === "pick") {
    addListValue(frame().list, button.dataset.value, true);
    return render();
  }
  if (act === "suggest") {
    addListValue("pmh", button.dataset.value, true);
    state.draft.suggest = state.draft.suggest.filter((name) => name !== button.dataset.value);
    return render();
  }
  if (act === "drop") {
    const list = frame().list;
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
    state.toast = result === "copied" ? "Copied plain text." : "Copy failed. Select the text and copy it.";
    return render();
  }
  if (act === "clear") {
    state.modal = { text: "Clear all call data? Cached protocols stay on this device." };
    return render();
  }
  if (act === "modal-no") { state.modal = null; return render(); }
  if (act === "modal-yes") {
    state.call = clearCall();
    state.modal = null;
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
  const draft = state.call.dobDraft || emptyDobDraft();
  state.call.dobDraft = draft;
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
    persist();
    return pop();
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

function saveVital() {
  const draft = state.draft.vital;
  const age = ageFromDob(state.call.dob);
  if (draft.kind === "bp") {
    if (!draft.sbp && !draft.dbp) return render();
    const assessment = assessBp(draft.sbp, draft.dbp, age);
    state.call.vitals.push({
      time: draft.time,
      kind: "bp",
      sbp: draft.sbp === "" ? null : Number(draft.sbp),
      dbp: draft.dbp === "" ? null : Number(draft.dbp),
      flag: assessment?.text || "",
      range: assessment?.range || "",
    });
  } else {
    if (!draft.value) return render();
    const assessment = assessVital(draft.kind, draft.value, age, state.bundle.vitals);
    state.call.vitals.push({
      time: draft.time,
      kind: draft.kind,
      value: Number(draft.value),
      flag: assessment.text,
      range: assessment.range,
    });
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
  state.draft.query = "";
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
