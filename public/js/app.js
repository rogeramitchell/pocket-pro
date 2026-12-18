import { clearCall, loadCall, saveCall } from "./storage.js";
import { ageFromDob, ageLabel, assessVital, nowStamp } from "./vitals.js";
import { copyText, plainText, printHtml } from "./report.js";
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
      <div class="card">${esc(`${state.call.firstName} ${state.call.lastName}`.trim() || "No name")} · ${esc(state.call.dob ? age : "No DOB")}<br>${esc(state.call.complaint || "No complaint entered")}</div>
      <div class="grid">
        <button data-act="go" data-name="patient">Patient</button>
        <button data-act="go" data-name="complaint">Complaint</button>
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
  const age = state.call.dob ? ageLabel(ageFromDob(state.call.dob)) : "Enter DOB";
  return `${header("Patient", true)}
    <div class="stage">
      <div class="field"><label>First name</label><input data-field="firstName" value="${esc(state.call.firstName)}" autocomplete="off"></div>
      <div class="field"><label>Last name</label><input data-field="lastName" value="${esc(state.call.lastName)}" autocomplete="off"></div>
      <button data-act="dob">Date of birth: ${esc(state.call.dob || "not set")}</button>
      <div class="card">Age: ${esc(age)}</div>
    </div>
    ${pager(0, 1)}
    ${note()}`;
}

function dobView() {
  const draft = state.draft.dob || { y: "1990", m: "01", d: "01", part: "y" };
  state.draft.dob = draft;
  return `${header("Date of birth", true)}
    <div class="stage">
      <div class="vital-readout">${esc(draft.y)}-${esc(draft.m)}-${esc(draft.d)}</div>
      <div class="row">
        <button data-act="dobpart" data-part="y">Year</button>
        <button data-act="dobpart" data-part="m">Month</button>
        <button data-act="dobpart" data-part="d">Day</button>
      </div>
      <div class="pad">
        ${["1","2","3","4","5","6","7","8","9","clr","0","ok"].map((key) => `<button data-act="dobkey" data-key="${key}">${key === "clr" ? "Clear" : key === "ok" ? "Save" : key}</button>`).join("")}
      </div>
    </div>
    ${pager(0, 1)}
    ${note()}`;
}

function complaintView() {
  return `${header("Complaint / HPI", true)}
    <div class="stage">
      <div class="field"><label>Chief complaint and history</label><textarea data-field="complaint" rows="6">${esc(state.call.complaint)}</textarea></div>
    </div>
    ${pager(0, 1)}
    ${note()}`;
}

function vitalsView() {
  const sets = state.call.vitals;
  const { slice, pages } = pageSlice(sets, frame().page, 2);
  return `${header("Vitals", true)}
    <div class="stage">
      <button class="primary" data-act="addvital">Add vitals set</button>
      ${slice.map((set, index) => `<button class="step" data-act="editvital" data-index="${frame().page * 2 + index}">${esc(set.time)} · HR ${esc(set.hr ?? "—")} · BP ${esc(set.sbp ?? "—")}/${esc(set.dbp ?? "—")}<br>SpO2 ${esc(set.spo2 ?? "—")} · RR ${esc(set.rr ?? "—")} · Glu ${esc(set.glucose ?? "—")} · RACE ${esc(set.race ?? "—")}</button>`).join("") || `<div class="card">No vitals yet.</div>`}
    </div>
    ${pager(frame().page, pages)}
    ${note()}`;
}

const VITAL_FIELDS = [
  ["hr", "HR"], ["spo2", "SpO2"], ["sbp", "SBP"], ["dbp", "DBP"], ["rr", "RR"], ["glucose", "Glucose"], ["race", "RACE"],
];

function vitalPadView() {
  const draft = state.draft.vital;
  const field = draft.field;
  const age = ageFromDob(state.call.dob);
  const assessment = draft[field] ? assessVital(field === "sbp" || field === "dbp" ? field : field, draft[field], age, state.bundle.vitals) : null;
  const label = VITAL_FIELDS.find((item) => item[0] === field)?.[1] || field;
  return `${header("Vitals pad", true)}
    <div class="stage">
      <div class="vital-fields">${VITAL_FIELDS.map(([id, name]) => `<button data-act="vfield" data-field="${id}">${name}</button>`).join("")}</div>
      <div class="vital-readout">${esc(label)} ${esc(draft[field] || "—")}</div>
      ${assessment ? `<div class="card status-${assessment.status}"><strong>${esc(assessment.text)}</strong> · ${esc(assessment.range)}<br>${esc(assessment.note || "")}</div>` : `<div class="card">${esc(age ? ageLabel(age) : "Enter DOB to flag ranges")}</div>`}
      <div class="pad">
        ${["1","2","3","4","5","6","7","8","9","clr","0","next"].map((key) => `<button data-act="vkey" data-key="${key}">${key === "clr" ? "Clear" : key === "next" ? "Next" : key}</button>`).join("")}
      </div>
      <button class="primary" data-act="savevital">Save set ${esc(draft.time)}</button>
    </div>
    ${pager(0, 1)}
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
    const [y, m, d] = (state.call.dob || "1990-01-01").split("-");
    state.draft.dob = { y, m, d, part: "y", buf: "" };
    return push("dob");
  }
  if (act === "dobpart") { state.draft.dob.part = button.dataset.part; state.draft.dob.buf = ""; return render(); }
  if (act === "dobkey") return dobKey(button.dataset.key);
  if (act === "addvital") {
    state.draft.vital = { time: nowStamp(), field: "hr", hr: "", spo2: "", sbp: "", dbp: "", rr: "", glucose: "", race: "" };
    return push("vitalpad");
  }
  if (act === "vfield") { state.draft.vital.field = button.dataset.field; return render(); }
  if (act === "vkey") return vitalKey(button.dataset.key);
  if (act === "savevital") {
    const draft = state.draft.vital;
    const set = { time: draft.time };
    for (const [id] of VITAL_FIELDS) set[id] = draft[id] === "" ? null : Number(draft[id]);
    state.call.vitals.push(set);
    persist();
    return pop();
  }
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

function dobKey(key) {
  const draft = state.draft.dob;
  if (key === "clr") {
    draft[draft.part] = "";
    draft.buf = "";
    return render();
  }
  if (key === "ok") {
    const y = draft.y.padStart(4, "0");
    const m = draft.m.padStart(2, "0");
    const d = draft.d.padStart(2, "0");
    state.call.dob = `${y}-${m}-${d}`;
    persist();
    return pop();
  }
  draft.buf = `${draft.buf || ""}${key}`.slice(0, draft.part === "y" ? 4 : 2);
  draft[draft.part] = draft.buf;
  return render();
}

function vitalKey(key) {
  const draft = state.draft.vital;
  const field = draft.field;
  if (key === "clr") { draft[field] = ""; return render(); }
  if (key === "next") {
    const index = VITAL_FIELDS.findIndex((item) => item[0] === field);
    draft.field = VITAL_FIELDS[(index + 1) % VITAL_FIELDS.length][0];
    return render();
  }
  const next = `${draft[field] || ""}${key}`;
  const max = field === "race" ? 1 : field === "spo2" ? 3 : 3;
  if (field === "race" && Number(next) > 9) return;
  draft[field] = next.slice(0, max);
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

document.addEventListener("visibilitychange", () => { reacquireWakeLock(); });
window.addEventListener("resize", () => render());
boot().catch((error) => {
  app.innerHTML = `<div class="shell"><p>Could not load content. ${esc(error.message)}</p></div>`;
});
