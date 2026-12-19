import { clearCall, loadCall, loadUi, newReadingId, saveCall, saveUi } from "./storage.js";
import { ageFromDob, ageLabel, assessLungs, assessVital, formatDob, LUNG_SOUNDS, nowStamp, parseDob } from "./vitals.js";
import { copyText, groupVitals, handoffHtml, plainText, printDocumentHtml, printHtml, shareCallNotes, shortFlag, vitalLabel } from "./report.js";
import { reacquireWakeLock, startWakeLock, wakeStatus } from "./wakelock.js";
import { icon } from "./icons.js";
import {
  decodeCallQrPayload,
  decodeImageDataQr,
  decodeQrFromImageFile,
  encodeCallQrPayload,
  isCallEmpty,
  qrSvg,
} from "./handoff_qr.js";
import {
  evaluateInterventionReadiness,
  findConditionRecord,
  findMedicationRecord,
  homeMedCautions,
  INTERVENTION_CATALOG,
  interventionDef,
  interventionKindsForMed,
  medicationProfile,
  protocolExtraInterventions,
  protocolsForCondition,
  unaddedConditionsFromMeds,
} from "./clinical.js";

const state = {
  bundle: null,
  workspace: "ref",
  stacks: {
    ref: [{ name: "home", page: 0 }],
    call: [{ name: "call", page: 0 }],
  },
  call: loadCall(),
  ui: loadUi(),
  updateReady: false,
  waitingWorker: null,
  modal: null,
  draft: {},
  toast: "",
};

const app = document.getElementById("app");
const CALL_VIEWS = new Set([
  "call", "patient", "complaint", "vitals", "vitalpad",
  "pmh", "meds", "handoff", "interventions", "homemed", "condition",
  "qrshare", "scanqr", "importqr",
]);

let renderScopeWs = null;

function isSplitLayout() {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 720px)").matches;
}

function activeWs() {
  return renderScopeWs || state.workspace;
}

function withWs(ws, fn) {
  const prev = renderScopeWs;
  renderScopeWs = ws;
  try {
    return fn();
  } finally {
    renderScopeWs = prev;
  }
}

function activeStack(ws = activeWs()) {
  return state.stacks[ws];
}

function frame(ws = activeWs()) {
  const stack = activeStack(ws);
  return stack[stack.length - 1];
}

function push(name, data = {}) {
  const split = isSplitLayout();
  const ws = CALL_VIEWS.has(name) || (split && name === "logint")
    ? "call"
    : name === "logint"
      ? activeWs()
      : "ref";
  state.workspace = ws;
  const stack = state.stacks[ws];
  if (split && name === "logint" && stack[stack.length - 1]?.name === "logint") {
    stack[stack.length - 1] = { name, page: 0, ...data };
  } else {
    stack.push({ name, page: 0, ...data });
  }
  render();
}

function pop(ws = activeWs()) {
  stopQrCamera();
  if (frame(ws).name === "qrshare") delete state.draft.qr;
  const stack = activeStack(ws);
  if (stack.length > 1) stack.pop();
  render();
}

function switchWorkspace(ws) {
  stopQrCamera();
  delete state.draft.qr;
  if (state.workspace === ws) {
    const stack = state.stacks[ws];
    if (stack.length > 1) state.stacks[ws] = [stack[0]];
  } else {
    state.workspace = ws;
  }
  render();
}

function protocolById(id) {
  return state.bundle.protocols.find((item) => item.id === id);
}

function medById(id) {
  return state.bundle.blsMedications.find((item) => item.id === id);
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

function persist() {
  saveCall(state.call);
}

function persistUi() {
  saveUi(state.ui);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function frameShortLabel(item) {
  if (!item) return "Back";
  if (item.name === "home") return "Home";
  if (item.name === "call") return "Call";
  if (item.name === "vitals") return "Vitals";
  if (item.name === "meds") return "Meds";
  if (item.name === "homemed") return "Med Info";
  if (item.name === "interventions") return "Actions";
  if (item.name === "als") return "ALS";
  if (item.name === "sources") return "Sources";
  if (item.name === "med") return medById(item.medId)?.name || "Med";
  if (item.name === "protocol") return item.protocolId || "Protocol";
  if (item.name === "category") {
    const cat = categoryById(item.categoryId);
    const v = variationsOf(cat).find((x) => x.id === item.variationId);
    return v?.label || cat?.label || "Back";
  }
  return "Back";
}

function backButtonHtml() {
  const stack = activeStack();
  if (stack.length <= 1) return "";
  const prev = stack[stack.length - 2];
  const label = frameShortLabel(prev);
  return `<button class="back-btn" data-act="back" aria-label="Back to ${esc(label)}">${icon("back")}<span>${esc(label)}</span></button>`;
}

function header(title, back, extra = "") {
  const wake = wakeStatus();
  const wakeText = wake === "off" ? "Wake" : "No Sleep";
  const ws = activeWs();
  const stack = activeStack(ws);
  const homeBtn = back && ws === "ref" && stack.length > 2
    ? `<button class="icon-only-btn" data-act="gohome" aria-label="Protocols home">${icon("home")}</button>`
    : "";
  const wakeBtn = isSplitLayout() && ws === "ref"
    ? ""
    : `<button class="wake ${wake === "off" ? "off" : "on"}" data-act="wake" aria-label="Screen wake status">${icon("wake")}<span>${wakeText}</span></button>`;
  const logo = !back && ws === "ref"
    ? `<img class="brand-logo" src="./media/icon.svg" alt="" aria-hidden="true">`
    : "";
  return `<header class="top">
    ${back ? backButtonHtml() : ""}
    ${homeBtn}
    ${logo}
    <h1>${esc(title)}</h1>
    ${extra}
    ${wakeBtn}
  </header>`;
}

function callCountHint() {
  let count = (state.call.vitals?.length || 0) + (state.call.interventions?.length || 0);
  if (state.call.firstName || state.call.lastName || state.call.dob) count += 1;
  if (state.call.cc) count += 1;
  return count;
}

function bottomNav() {
  if (isSplitLayout()) return "";
  const count = callCountHint();
  const badge = count > 0 ? `<span class="nav-badge num" aria-hidden="true">${count}</span>` : "";
  return `<nav class="bottom-nav" aria-label="Workspace">
    <button class="nav-tab" data-act="workspace" data-ws="ref" ${state.workspace === "ref" ? 'aria-current="page"' : ""}>
      ${icon("protocols")}<span>Protocols</span>
    </button>
    <button class="nav-tab" data-act="workspace" data-ws="call" ${state.workspace === "call" ? 'aria-current="page"' : ""}>
      ${icon("call")}<span>Call</span>${badge}
    </button>
  </nav>`;
}

function pager(page, pages) {
  if (pages <= 1) return "";
  return `<div class="pager">
    <button data-act="prev" ${page <= 0 ? "disabled" : ""}>Prev</button>
    <button disabled class="num">${page + 1} / ${pages}</button>
    <button data-act="next" ${page >= pages - 1 ? "disabled" : ""}>Next</button>
  </div>`;
}

function note() {
  return `<p class="note">Reference aid only. Local agency SOP and medical command govern. Patient data stays on this device.</p>`;
}

function pageSlice(items, page, size) {
  const fitted = frame().fitSize ? Math.min(size, frame().fitSize) : size;
  const start = page * fitted;
  return { slice: items.slice(start, start + fitted), pages: Math.max(1, Math.ceil(items.length / fitted)), size: fitted };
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
    return push("category", { categoryId: category.id, variationId: variation.id });
  }
  return push("protocol", { protocolId });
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
  return `${header("Pocket Pro · NJ BLS", false)}
    <div class="stage">
      ${update}
      <div class="grid home-grid">
        ${state.bundle.categories.map((category) => `<button class="tile cat-tile" data-act="category" data-id="${esc(category.id)}" aria-label="${esc(category.label)}">${icon(category.id)}<span>${esc(category.label)}</span></button>`).join("")}
      </div>
      <div class="ref-links-bar">
        <a href="#als" class="ref-link" data-act="als">${icon("als")}ALS dispatch criteria</a>
        <a href="#sources" class="ref-link" data-act="sources">${icon("sources")}Clinical sources</a>
      </div>
    </div>
    ${note()}
    ${bottomNav()}`;
}

function fieldStep(text) {
  return String(text)
    .replace(/^The book says:\s*/i, "")
    .replace(/^The printed line says\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const EMD_FOR_CATEGORY = {
  cardiac: "Chest pain / heart problems",
  respiratory: "Breathing problems",
  allergic: "Allergies / stings",
  altered: "Stroke / CVA",
  psych: "Overdose / poisoning",
  sick: "Abdominal pain",
  trauma: "Bleeding",
  environmental: "Burns",
  ob: "Pregnancy / childbirth",
};

const EMD_FOR_VARIATION = {
  arrest: "Cardiac arrest / DOA",
  choking: "Choking",
  seizure: "Seizures",
  stroke: "Stroke / CVA",
  hypoglycemia: "Diabetic problems",
  hyperglycemia: "Diabetic problems",
  overdose: "Overdose / poisoning",
  behavioral: "Psychiatric / behavioral",
  abdominal: "Abdominal pain",
  burns: "Burns",
  bleeding: "Bleeding",
};

function alsSummary(protocol) {
  const req = protocol.als?.request || "not-stated";
  const badgeMap = {
    yes: "ALS: Request",
    conditional: "ALS: Conditional",
    consider: "ALS: Consider",
    "not-stated": "ALS: Not stated",
  };
  const raw = (protocol.als?.criteria || []).join(" ").replace(/\s+/g, " ").trim();
  let text = raw;
  if (req === "not-stated") {
    const cleaned = raw
      .replace(/The EMT section does not print (a general |an )?ALS-intercept line\.\s*/gi, "")
      .replace(/This protocol does not print an ALS-intercept line\.\s*/gi, "")
      .replace(/(Pediatric )?(antidote|analgesic|pain medicine).*?(Paramedic|MICN|ALS)\.\s*/gi, "")
      .trim();
    text = cleaned || "No ALS intercept trigger printed in EMT steps.";
  } else if (!text) {
    text = "See dispatch criteria.";
  }
  return { req, badge: badgeMap[req] || "ALS Criteria", text };
}

const MED_FACTS = {
  aspirin: "324 mg chew (or 243 mg if 81 mg taken).",
  nitroglycerin: "Own NTG q3–5m (max 3), SBP ≥ 100.",
  albuterol: "2.5 mg neb q5m (max 3) or own MDI.",
  epinephrine: "IM thigh. Adult 0.3 mg · Peds 0.15/0.3 mg.",
  naloxone: "4 mg IN (or 1 mg/nostril). Ventilate first.",
  glucose: "PO only if alert & swallowing.",
  "alcohol-wipe": "Inhale vapor 3× q15m.",
  oxygen: "Titrate to target (≥ 94%; COPD ≥ 90%).",
};

function sheetHtml(protocol, emphasis, banner, emdCard = "") {
  const steps = (protocol.bls || []).map((step) => {
    const text = fieldStep(step.text);
    const hot = emphasis && step.text.includes(emphasis) ? " hot" : "";
    const cite = `<span class="cite">p.${step.page}</span>`;
    if (step.link) {
      const target = protocolById(step.link);
      const linkLabel = target ? `${target.section}` : step.link;
      return `<p class="bullet${hot}"><span class="bullet-dot">•</span>${esc(text)} <a href="#ref" class="ref-link" data-act="related" data-id="${esc(step.link)}">See ${esc(linkLabel)}</a> ${cite}</p>`;
    }
    return `<p class="bullet${hot}"><span class="bullet-dot">•</span>${esc(text)} ${cite}</p>`;
  }).join("");

  const band = effectiveBand();
  const medIds = (protocol.meds || []).filter((id) => id !== "oxygen" || (protocol.meds || []).length === 1);
  const medsHtml = medIds.length
    ? `<div class="meds-panel">${medIds.map((id) => {
        const med = medById(id);
        const name = med?.name || id;
        const summary = MED_FACTS[id] || "";
        const kinds = interventionKindsForMed(id);
        const primaryKind = kinds[0];
        const readiness = primaryKind && id !== "oxygen"
          ? evaluateInterventionReadiness(primaryKind, state.call, state.bundle, band)
          : null;
        const pill = readiness
          ? `<span class="readiness-pill ${esc(readiness.status)}" title="${esc(readiness.message)}">${esc(readiness.badge)}</span>`
          : "";
        const actionBtn = primaryKind
          ? `<button class="med-log-btn" data-act="logint" data-kind="${esc(primaryKind)}">${id === "oxygen" ? "Log O2" : "Log"}</button>`
          : "";
        return `<div class="med-row">
          <div class="med-info">
            ${pill}<a href="#med" class="ref-link" data-act="med" data-id="${esc(id)}">${esc(name)}</a>
            <span class="med-summary">${esc(summary)}</span>
          </div>
          <div class="med-action-slot" data-med-slot="${esc(id)}">${actionBtn}</div>
        </div>`;
      }).join("")}</div>`
    : "";

  const extras = protocolExtraInterventions(protocol.id);
  const extraBar = extras.length
    ? `<div class="proto-int-bar">
        <div class="med-info">
          ${extras[0] === "cpap"
            ? (() => {
                const r = evaluateInterventionReadiness("cpap", state.call, state.bundle, band);
                return `<span class="readiness-pill ${esc(r.status)}">${esc(r.badge)}</span><span class="med-summary">${esc(r.message)}</span>`;
              })()
            : `<span class="kicker">BLS Airway / O2</span>`}
        </div>
        <div class="med-action-slot">
          ${extras.map((k) => {
            const def = interventionDef(k);
            return `<button class="med-log-btn" data-act="logint" data-kind="${esc(k)}">Log ${esc(def?.short || k)}</button>`;
          }).join("")}
        </div>
      </div>`
    : "";

  const seen = new Set((protocol.bls || []).map((step) => step.link).filter(Boolean));
  const extra = (protocol.related || []).filter((rel) => !seen.has(rel.id));
  const see = extra.length
    ? `<div class="see-row"><span class="kicker">Related:</span>${extra.map((rel) => `<a href="#ref" class="ref-link" data-act="related" data-id="${esc(rel.id)}">${esc(rel.label)}</a>`).join("")}</div>`
    : "";

  const als = alsSummary(protocol);
  const emdLink = emdCard
    ? `<a href="#als" class="ref-link" data-act="als" data-card="${esc(emdCard)}">EMD card</a>`
    : "";

  const bannerCls = banner && /no pediatric|no adult|90%|caution/i.test(banner) ? "banner warn" : "banner";
  const toast = state.toast ? `<p class="banner ok" id="proto-toast">${esc(state.toast)}</p>` : "";

  return `<div class="sheet">
    <div class="sheet-head">
      <div class="sheet-title-group">
        <span class="section-pill">${esc(protocol.section)}</span>
        <p class="sheet-title">${esc(protocol.title)}</p>
      </div>
      <span class="sheet-pages num">pp. ${protocol.pages[0]}–${protocol.pages[1]}</span>
    </div>
    ${toast}
    ${banner ? `<p class="${bannerCls}">${esc(banner)}</p>` : ""}
    <div class="als-strip als-${esc(als.req)}">
      <span class="als-badge">${esc(als.badge)}</span>
      <span class="als-text">${esc(als.text)}</span>
      ${emdLink}
    </div>
    <div class="card bls-card">
      <div class="bls-list">${steps}</div>
    </div>
    ${medsHtml}
    ${extraBar}
    ${see}
  </div>`;
}

function categoryView() {
  const category = categoryById(frame().categoryId);
  const variation = variationsOf(category).find((item) => item.id === frame().variationId) || selectedVariation(category);
  frame().variationId = variation.id;
  const resolved = resolveVariation(variation);
  const rows = category.rows.map((row) => `<div class="var-row" style="grid-template-columns:repeat(${row.length},1fr)">${row.map((item) => `<button data-act="variation" data-id="${esc(item.id)}" aria-pressed="${item.id === variation.id}">${esc(item.label)}</button>`).join("")}</div>`).join("");
  const emdCard = EMD_FOR_VARIATION[variation.id] || EMD_FOR_CATEGORY[category.id] || "";
  let body = "";
  if (resolved.protocolId) {
    const protocol = protocolById(resolved.protocolId);
    const emphasis = effectiveBand() === "adult" ? variation.emphasis || "" : "";
    body = sheetHtml(protocol, emphasis, resolved.note, emdCard);
  } else {
    body = `<div class="sheet">
      ${resolved.note ? `<p class="banner warn">${esc(resolved.note)}</p>` : ""}
      <div class="card bls-card">
        <p class="kicker">Related pediatric airway protocols</p>
        <div class="bls-list">${(resolved.related || []).map((rel) => `<p class="bullet"><a href="#ref" class="ref-link" data-act="related" data-id="${esc(rel.id)}">${esc(rel.label)}</a></p>`).join("")}</div>
      </div>
    </div>`;
  }
  return `${header(category.label, true, bandSwitch())}
    <div class="stage category-stage">
      <div class="var-rows">${rows}</div>
      ${body}
    </div>
    ${bottomNav()}`;
}

function protocolView() {
  const protocol = protocolById(frame().protocolId);
  return `${header(`Protocol ${protocol.section}`, true)}
    <div class="stage category-stage">
      ${sheetHtml(protocol, "", "")}
    </div>
    ${bottomNav()}`;
}

function medView() {
  const med = medById(frame().medId);
  const sectionCard = (title, items, cls = "") => {
    if (!items || !items.length) return "";
    return `<div class="card med-detail-card ${cls}">
      <span class="kicker">${esc(title)}</span>
      ${items.map((item) => `<p>${esc(item.text)}${item.page ? ` <span class="cite">p.${item.page}</span>` : ""}</p>`).join("")}
    </div>`;
  };
  const notes = (med.notes || []).map((text) => ({ text, page: "" }));
  const kinds = interventionKindsForMed(med.id);
  const r = kinds[0] && med.id !== "oxygen"
    ? evaluateInterventionReadiness(kinds[0], state.call, state.bundle, effectiveBand())
    : null;
  const liveCard = r
    ? `<div class="card readiness-card ${esc(r.status)}">
        <span class="kicker">Current Call Readiness · ${esc(r.badge)}</span>
        <p style="margin:3px 0 0;font-size:13.5px;">${esc(r.message)}</p>
      </div>`
    : "";
  const logBtn = kinds[0]
    ? `<button class="primary" data-act="logint" data-kind="${esc(kinds[0])}">Log ${esc(med.name)}</button>`
    : "";

  return `${header(med.name, true)}
    <div class="stage scrollable">
      ${liveCard}
      ${sectionCard("Indications", med.indications, "")}
      ${sectionCard("BLS Dose", med.dose, "dose")}
      ${sectionCard("Contraindications / Hold", med.contraindications, "contra")}
      ${sectionCard("Clinical Notes", notes, "note-card")}
      ${logBtn}
    </div>
    ${bottomNav()}`;
}

function alsFilterCards() {
  const data = state.bundle.alsDispatch;
  const query = (state.draft.alsQuery || "").trim().toLowerCase();
  const cards = query
    ? data.emdCards.filter((c) => c.card.toLowerCase().includes(query) || c.als.some((a) => a.toLowerCase().includes(query)))
    : data.emdCards;
  const selectedName = frame("ref").card || state.draft.alsCard || cards[0]?.card || data.emdCards[0]?.card;
  const activeCard = cards.find((c) => c.card === selectedName) || cards[0];
  return { cards, activeCard };
}

function alsResultsHtml() {
  const { cards, activeCard } = alsFilterCards();
  return `<div class="als-chips">
      ${cards.map((c) => `<button class="als-chip" data-act="alscard" data-card="${esc(c.card)}" aria-pressed="${activeCard?.card === c.card}">${esc(c.card)}</button>`).join("")}
    </div>
    ${activeCard ? `<div class="card">
      <span class="kicker">NJ EMD Card · ${esc(activeCard.card)}</span>
      <ul class="als-detail-list">${activeCard.als.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
    </div>` : `<div class="card"><p class="muted">No matching EMD guidecards.</p></div>`}`;
}

function alsView() {
  return `${header("ALS Dispatch Criteria", true)}
    <div class="stage scrollable">
      <div class="als-strip als-conditional">
        <span class="als-badge">Rule 1.0 + Waiver</span>
        <span class="als-text">Request ALS for unstable vitals, respiratory distress, altered mental status, diabetic emergency w/ AMS, or life-threatening illness. Never delay hospital transport if closer than intercept.</span>
      </div>
      <div class="als-filter-row">
        <input type="search" data-field="alsQuery" value="${esc(state.draft.alsQuery || "")}" placeholder="Filter EMD guidecards..." autocomplete="off">
      </div>
      <div id="als-results">${alsResultsHtml()}</div>
    </div>
    ${bottomNav()}`;
}

function sourcesView() {
  const vitals = state.bundle.vitals;
  const als = state.bundle.alsDispatch;
  const items = [
    { title: "Protocol Reference", text: `${state.bundle.meta.protocolEdition}. ${state.bundle.protocolSource.scope}` },
    { title: "Vital Signs & Pulse Ox", text: `${vitals.sources.pediatric.name} (p.${vitals.sources.pediatric.page}). ${vitals.notes.join(" ")}` },
    { title: "Adult Reference Ranges", text: `${vitals.sources.adultHeartRate.name}; ${vitals.sources.adultBloodPressure.name}; ${vitals.sources.adultRespiratoryRate.name}` },
    { title: "ALS Dispatch Sources", text: als.sources.map((s) => s.citation).join(" · ") },
    { title: "Source Gaps", text: als.notFound.join(" ") },
    { title: "Medications & Conditions", text: `${state.bundle.medicationSource?.attribution || "Medication names: NLM RxNorm."} ${state.bundle.conditionSource?.note || ""}` },
  ];
  return `${header("Clinical Sources", true)}
    <div class="stage scrollable">
      ${items.map((item) => `<div class="card"><span class="kicker">${esc(item.title)}</span><p style="margin:4px 0 0;font-size:13px;line-height:1.3;">${esc(item.text)}</p></div>`).join("")}
    </div>
    ${bottomNav()}`;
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
  const empty = isCallEmpty(state.call);
  const lastVital = state.call.vitals.length ? state.call.vitals[state.call.vitals.length - 1] : null;
  const vitalHint = lastVital ? `${state.call.vitals.length} · ${lastVital.time}` : "HR, BP, SpO2, RR...";
  const ccHint = state.call.cc ? state.call.cc : (state.call.hpi ? "HPI entered" : "Complaint & onset");
  const hasMedOrAllergy = Boolean((state.call.medications || []).length || (state.call.allergies || []).length);
  const medHint = hasMedOrAllergy
    ? `${listHint("medications", "No meds")} · ${listHint("allergies", "No allergies")}`
    : "Meds & allergies";
  const ints = state.call.interventions || [];
  const lastInt = ints.length ? ints[ints.length - 1] : null;
  const intHint = lastInt ? `${ints.length} · ${lastInt.time} ${lastInt.label}` : "Airway, O2, BLS meds";
  const toast = state.toast ? `<div class="banner ok" id="copy-status">${esc(state.toast)}</div>` : "";
  const patientBtn = `<button class="patient-card" data-act="go" data-name="patient" aria-label="Patient">
    ${icon("patient")}
    <span class="patient-copy">
      <strong>${esc(summary.line1)}</strong>
      <span>${esc(summary.line2)}</span>
    </span>
    <span class="chevron" aria-hidden="true">›</span>
  </button>`;
  const patientArea = empty
    ? `<div class="patient-row">
        ${patientBtn}
        <button class="scan-qr-btn" data-act="scanqr" aria-label="Scan QR">
          ${icon("qr")}<span>Scan QR</span>
        </button>
      </div>`
    : patientBtn;
  return `${header("Call Notes", false)}
    <div class="stage call-stage">
      ${patientArea}
      ${toast}
      <div class="grid call-grid">
        <button class="tile" data-act="go" data-name="complaint"><span class="call-tile-head">${icon("complaint")}<span>CC + HPI</span></span><span class="hint">${esc(ccHint)}</span></button>
        <button class="tile" data-act="go" data-name="vitals"><span class="call-tile-head">${icon("vitals")}<span>Vitals</span></span><span class="hint">${esc(vitalHint)}</span></button>
        <button class="tile" data-act="go" data-name="pmh"><span class="call-tile-head">${icon("pmh")}<span>PMH</span></span><span class="hint">${esc(listHint("pmh", "Medical history"))}</span></button>
        <button class="tile" data-act="go" data-name="meds"><span class="call-tile-head">${icon("meds")}<span>Meds &amp; Allergies</span></span><span class="hint">${esc(medHint)}</span></button>
      </div>
      <button class="call-int-btn" data-act="go" data-name="interventions">
        <span class="call-tile-head">${icon("interventions")}<span>Interventions</span></span>
        <span class="hint">${esc(intHint)}</span>
      </button>
      <div class="call-actions">
        <button data-act="print">${icon("print")}<span>Handoff</span></button>
        <button data-act="copy">${icon("copy")}<span>Copy</span></button>
        <button class="danger" data-act="clear">${icon("clear")}<span>Clear</span></button>
      </div>
    </div>
    ${note()}
    ${bottomNav()}`;
}

function qrShareView() {
  const qr = state.draft.qr;
  if (!qr) return handoffView();
  const name = `${state.call.firstName} ${state.call.lastName}`.trim() || "Unknown patient";
  const expStamp = nowStamp(new Date(qr.exp));
  const vCount = state.call.vitals?.length || 0;
  const iCount = state.call.interventions?.length || 0;
  return `${header("Share Call QR", true)}
    <div class="stage qr-stage">
      <div class="qr-frame">${qr.svg}</div>
      <div class="qr-meta">
        <div><strong>${esc(name)}</strong> · ${vCount} vital${vCount === 1 ? "" : "s"} · ${iCount} intervention${iCount === 1 ? "" : "s"}</div>
        <div class="muted" style="font-size:12px;margin-top:2px;">Contains PHI · Expires ${esc(expStamp)} (15 min) · Not stored after closing</div>
      </div>
      <div class="row" style="width:100%;flex:none;">
        <button data-act="shareos">${icon("share")}<span>Share Text</span></button>
        <button class="primary" data-act="back">Done</button>
      </div>
    </div>`;
}

function scanQrView() {
  const err = state.draft.scanError || "";
  const status = state.draft.scanStatus || "Point camera at partner's Share QR code";
  const pasteOn = Boolean(state.draft.showPasteQr);
  return `${header("Scan Call QR", true)}
    <div class="stage">
      ${err ? `<div id="qr-scan-banner" class="banner warn">${esc(err)}</div>` : `<div id="qr-scan-banner" class="banner">${esc(status)}</div>`}
      <div class="scan-box">
        <video id="qr-video" playsinline muted autoplay></video>
        <div class="scan-reticle" aria-hidden="true"></div>
      </div>
      ${pasteOn ? `<div class="field" style="flex:none;">
        <div class="search-row">
          <input id="qrPaste" data-field="qrPaste" value="${esc(state.draft.qrPaste || "")}" placeholder="Paste handoff URL or code" autocomplete="off">
          <button class="primary" style="flex:none;" data-act="decodepaste">Load</button>
        </div>
      </div>` : ""}
      <div class="row" style="flex:none;">
        <label class="scan-file-label">
          <span>Photo / Image</span>
          <input id="qr-file" type="file" accept="image/*" capture="environment">
        </label>
        <button data-act="togglepaste">${pasteOn ? "Hide Paste" : "Paste Code"}</button>
      </div>
    </div>`;
}

function importQrView() {
  const preview = state.draft.importPreview;
  if (!preview) return callHub();
  const c = preview.call;
  const name = `${c.firstName} ${c.lastName}`.trim() || "Unknown patient";
  const dob = formatDob(c.dob) || "DOB unknown";
  const age = c.dob ? ageLabel(ageFromDob(c.dob)) : "Age unknown";
  return `${header("Load Handoff", true)}
    <div class="stage scrollable">
      <div class="banner">Scanned call data ready to load locally on this device.</div>
      <div class="card">
        <span class="kicker">Patient &amp; Complaint</span>
        <p style="margin:4px 0 2px;font-weight:800;font-size:16px;">${esc(name)}</p>
        <p class="muted" style="margin:0 0 4px;font-size:13px;">${esc(age)} · ${esc(dob)}</p>
        <p style="margin:0;font-weight:700;">CC: ${esc(c.cc || "—")}</p>
        ${c.hpi ? `<p style="margin:4px 0 0;font-size:13px;">HPI: ${esc(c.hpi)}</p>` : ""}
      </div>
      <div class="card">
        <span class="kicker">Summary</span>
        <p style="margin:4px 0 0;font-size:13.5px;">Vitals: <strong>${c.vitals.length}</strong> · Interventions: <strong>${c.interventions.length}</strong></p>
        <p style="margin:4px 0 0;font-size:13.5px;">Allergies: <strong>${esc(c.allergies.join(", ") || "—")}</strong></p>
        <p style="margin:4px 0 0;font-size:13.5px;">Medications: ${esc(c.medications.join(", ") || "—")}</p>
        <p style="margin:4px 0 0;font-size:13.5px;">PMH: ${esc(c.pmh.join(", ") || "—")}</p>
      </div>
      <div class="row">
        <button data-act="cancelimport">Cancel</button>
        <button class="primary" data-act="confirmimport">Load Call Data</button>
      </div>
    </div>`;
}

function handoffView() {
  const toast = state.toast ? `<div class="banner ok" id="handoff-status">${esc(state.toast)}</div>` : "";
  return `${header("Handoff & Print", true)}
    <div class="handoff-bar">
      <button class="primary" data-act="share">${icon("share")}<span>Share QR</span></button>
      <button data-act="printnow">${icon("print")}<span>Print</span></button>
      <button data-act="copy">${icon("copy")}<span>Copy</span></button>
    </div>
    ${toast}
    <div class="stage scrollable">
      ${handoffHtml(state.call, (reading) => readingStatusClass(reading))}
    </div>
    ${note()}
    ${bottomNav()}`;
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
      ${["1","2","3","4","5","6","7","8","9","clr","0","ok"].map((key) => `<button class="${key === "ok" ? "primary" : ""}" data-act="dobkey" data-key="${key}"${key === "clr" ? ' aria-label="Erase digit"' : ""}>${key === "clr" ? "⌫" : key === "ok" ? "Save" : key}</button>`).join("")}
    </div>
  </div>`;
}

function patientView() {
  const age = state.call.dob ? ageLabel(ageFromDob(state.call.dob)) : "";
  const dobText = state.call.dob ? formatDob(state.call.dob) : "Date of birth";
  return `${header("Patient", true)}
    <div class="stage patient-stage">
      <div class="field"><label for="firstName">First name</label><input id="firstName" data-field="firstName" value="${esc(state.call.firstName)}" autocomplete="off"></div>
      <div class="field"><label for="lastName">Last name</label><input id="lastName" data-field="lastName" value="${esc(state.call.lastName)}" autocomplete="off"></div>
      <div class="dob-line">
        <div class="dob-readout num" aria-label="Date of birth">${esc(dobText)}</div>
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
  ["hr", "HR", ""],
  ["spo2", "SpO2", ""],
  ["bp", "BP", ""],
  ["rr", "RR", ""],
  ["glucose", "Glucose", ""],
  ["race", "RACE", ""],
  ["lungs", "Lung Sounds", "vital-wide"],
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
  if (flag === "MILD LOW" || flag === "ELEVATED") return "status-caution";
  if (flag === "ABNORMAL") return "status-warn";
  if (flag === "LOW" || flag === "HIGH" || flag === "RACE > 5" || flag === "Possible LVO") return "status-high";
  if (flag === "NORMAL" || flag === "CLEAR" || flag === "AT OR ABOVE MINIMUM" || flag === "NOT HIGH" || flag === "NOT AN NJ EMERGENCY THRESHOLD" || flag === "Score") return "status-normal";
  return "status-unknown";
}

function readingStatusClass(reading) {
  if (reading.status) return `status-${reading.status}`;
  return flagClass(reading.flag);
}

function vitalsView() {
  const groups = groupVitals(state.call.vitals);
  const { slice, pages } = pageSlice(groups, frame().page, 3);
  return `${header("Vitals", true)}
    <div class="stage">
      <div class="vital-pick">
        ${VITAL_BUTTONS.map(([id, name, cls]) => `<button class="${cls}" data-act="vital" data-kind="${id}">${name}</button>`).join("")}
      </div>
      <div class="vital-log">
        ${slice.map((group) => `<div class="card vital-group"><div class="kicker num">${esc(group.time)}</div>${group.readings.map((reading) => {
          const cls = readingStatusClass(reading);
          const flag = shortFlag(reading.flag);
          return `<button class="vital-row" data-act="editvital" data-id="${esc(reading.id)}"><span class="num">${esc(vitalLabel(reading))}</span>${flag ? `<span class="vital-flag-pill ${cls}">${esc(flag)}</span>` : ""}</button>`;
        }).join("")}</div>`).join("") || `<div class="card"><span class="muted">No vitals yet.</span></div>`}
      </div>
    </div>
    ${pager(frame().page, pages)}
    ${bottomNav()}`;
}

function assessBp(sbp, dbp, age) {
  const sys = sbp ? assessVital("sbp", sbp, age, state.bundle.vitals) : null;
  const dia = dbp && dbp !== "Palp" ? assessVital("dbp", dbp, age, state.bundle.vitals) : null;
  const parts = [sys, dia].filter(Boolean);
  if (!parts.length) {
    if (dbp === "Palp") {
      return { status: "unknown", level: -1, text: "PALP", range: "Enter SBP for palpated pressure.", note: "" };
    }
    return null;
  }
  const chosen = parts.reduce((worst, cur) => ((cur.level ?? -1) > (worst.level ?? -1) ? cur : worst), parts[0]);
  let range = chosen.range;
  if (sys && dia && age && age.years >= 13) {
    if (chosen.level === 0) range = "CDC normal BP: < 120/80 mmHg";
    else if (chosen.level === 1) range = "CDC elevated BP: 120–129 / < 80 mmHg";
    else if (chosen.level === 2) range = "CDC Stage 1: 130–139 or 80–89 mmHg";
    else if (sys.status === "low") range = "Hypotension: SBP < 90 mmHg";
    else range = "CDC Stage 2: >= 140 or >= 90 mmHg";
  }
  return {
    status: chosen.status,
    level: chosen.level,
    text: chosen.text,
    range,
    note: dbp === "Palp" ? "DBP palpated." : "",
  };
}

function rangeMeterHtml(level) {
  if (level == null || level < 0) return "";
  return `<div class="range-meter" aria-hidden="true">
    <span class="range-seg g${level === 0 ? " active" : ""}"></span>
    <span class="range-seg y${level === 1 ? " active" : ""}"></span>
    <span class="range-seg o${level === 2 ? " active" : ""}"></span>
    <span class="range-seg r${level >= 3 ? " active" : ""}"></span>
  </div>`;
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
  const flag = assessment?.status === "high" ? `<span class="vital-flag-pill status-high">Possible LVO</span>` : "";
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

function lungSeverityClass(sound) {
  if (sound === "Normal / Clear") return "sev-normal";
  if (sound === "Diminished" || sound === "Absent") return "sev-high";
  return "sev-warn";
}

function lungsView() {
  const draft = state.draft.vital;
  const canSave = Boolean(draft.left || draft.right);
  const assessment = assessLungs(draft.left, draft.right);
  const colButtons = (side) => LUNG_SOUNDS.map((sound) => {
    const pressed = draft[side] === sound;
    const sideLabel = side === "left" ? "Patient Left" : "Patient Right";
    return `<button class="lung-btn ${lungSeverityClass(sound)}" data-act="lungpick" data-side="${side}" data-sound="${esc(sound)}" aria-label="${sideLabel}, ${esc(sound)}" aria-pressed="${pressed}">${esc(sound)}</button>`;
  }).join("");
  const summaryText = canSave
    ? `L: ${draft.left || "—"} · R: ${draft.right || "—"}`
    : "Select left and/or right lung sounds";

  return `${header(draft.editingId ? "Edit Lung Sounds" : "Lung Sounds", true)}
    <div class="stage race-stage">
      <div class="lungs-grid">
        <div class="lungs-col-head">Patient Left</div>
        ${colButtons("left")}
        <div class="lungs-col-head">Patient Right</div>
        ${colButtons("right")}
      </div>
      <div class="race-bar">
        <div class="race-total" aria-live="polite">
          <span style="font-size:13px;font-weight:700;">${esc(summaryText)}</span>
          ${assessment ? `<span class="vital-flag-pill status-${esc(assessment.status)}" style="align-self:flex-start;margin-top:2px;">${esc(assessment.text)}</span>` : ""}
        </div>
        <button class="primary" data-act="lungssave" ${canSave ? "" : "disabled"}>Save</button>
        ${draft.editingId ? `<button class="danger" data-act="deletevital">Delete</button>` : ""}
      </div>
    </div>
    ${note()}`;
}

function vitalPadView() {
  const draft = state.draft.vital;
  if (draft.kind === "race") return raceView();
  if (draft.kind === "lungs") return lungsView();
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
    const mult = draft.kind === "hr" ? 4 : draft.kind === "rr" ? 2 : 0;
    const multBtn = mult
      ? `<button class="mult-btn" data-act="vmult" data-factor="${mult}" ${draft.value ? "" : "disabled"}>× ${mult}</button>`
      : "";
    readout = `<div class="vital-readout">${esc(label)} ${esc(shown)}</div>${multBtn}`;
    assessment = draft.value ? assessVital(draft.kind, draft.value, age, state.bundle.vitals) : null;
  }
  const action = draft.kind === "bp" && draft.part === "sbp" ? "next" : "ok";
  const showPalp = draft.kind === "bp" && draft.part === "dbp" && !draft.dbp;
  const zeroKey = showPalp ? "palp" : "0";
  const status = assessment
    ? `${rangeMeterHtml(assessment.level)}<div class="pad-status-copy"><strong>${esc(assessment.text)}</strong> · ${esc(assessment.range)} ${esc(assessment.note || "")}</div>`
    : `<div class="pad-status-copy">${esc(age ? ageLabel(age) : "Enter DOB to flag ranges")}</div>`;
  const statusClass = assessment ? `status-${assessment.status}` : "status-unknown";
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
          ${["1","2","3","4","5","6","7","8","9","clr", zeroKey, action].map((key) => {
            const cls = key === "ok" || key === "next" ? "primary" : key === "palp" ? "palp-key" : "";
            const txt = key === "clr" ? "⌫" : key === "next" ? "Next" : key === "ok" ? "Save" : key === "palp" ? "Palp" : key;
            return `<button class="${cls}" data-act="vkey" data-key="${key}"${key === "clr" ? ' aria-label="Erase digit"' : ""}>${txt}</button>`;
          }).join("")}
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
      const label = generic;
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
  if (list === "medications") {
    return `<span class="med-chip-group">
      <button class="chip-main" data-act="homemed" data-value="${esc(value)}">${esc(value)}</button>
      <button class="chip-drop" data-act="arm-drop" data-list="medications" data-value="${esc(value)}" aria-label="Remove ${esc(value)}">×</button>
    </span>`;
  }
  if (list === "pmh") {
    return `<span class="med-chip-group">
      <button class="chip-main" data-act="condition" data-name="${esc(value)}">${esc(value)}</button>
      <button class="chip-drop" data-act="arm-drop" data-list="pmh" data-value="${esc(value)}" aria-label="Remove ${esc(value)}">×</button>
    </span>`;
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
    </div>`;
}

function suggestHtml(list, query) {
  const matches = isNoneList(list) ? [] : matchesFor(list, query);
  const trimmed = String(query || "").trim();
  const hasExact = trimmed && matches.some((item) => item.label.toLowerCase() === trimmed.toLowerCase());
  const addRow = trimmed && !hasExact
    ? `<button class="suggest-add" data-act="addtyped" data-list="${esc(list)}">+ Add “${esc(trimmed)}”</button>`
    : "";
  return {
    matches,
    html: `${matches.map((item) => `<button data-act="pick" data-list="${esc(list)}" data-value="${esc(item.value)}">${esc(item.label)}</button>`).join("")}${addRow}`,
  };
}

function medPmhPromptHtml(hasMatches) {
  if (hasMatches) return "";
  const implied = unaddedConditionsFromMeds(state.call, state.bundle).slice(0, 4);
  if (!implied.length) return "";
  return `<div class="med-pmh-prompt">
    <span class="kicker">Possible PMH from meds</span>
    <div class="chips">${implied.map((cond) => `<button class="chip suggest-chip" data-act="add-pmh-chip" data-value="${esc(cond)}">+ ${esc(cond)}</button>`).join("")}</div>
  </div>`;
}

function pmhView() {
  const query = state.draft.query || "";
  const sugg = suggestHtml("pmh", query);
  const chips = realChips("pmh");
  const chipPage = pageSlice(chips, frame().page, 6);
  return `${header("PMH", true)}
    <div class="stage">
      ${searchRow("pmh", "query", "Search or type a condition", query)}
      <div class="suggest" id="suggest-pmh">${sugg.html}</div>
      <div class="chips">${chipPage.slice.map((item) => chipButton("pmh", item)).join("")}</div>
    </div>
    ${pager(frame().page, chipPage.pages)}
    ${note()}`;
}

function medsView() {
  const activeTab = state.draft.medsTab === "allergies" ? "allergies" : "medications";
  const medQuery = state.draft.medQuery || "";
  const allergyQuery = state.draft.allergyQuery || "";
  const medChips = realChips("medications");
  const allergyChips = realChips("allergies");
  const medBadge = isNoneList("medications") ? "None" : String(medChips.length);
  const allergyBadge = isNoneList("allergies") ? "NKDA" : String(allergyChips.length);

  const chipPage = activeTab === "medications"
    ? pageSlice(medChips, frame().page, 6)
    : pageSlice(allergyChips, frame().page, 6);

  const tabBody = activeTab === "medications"
    ? (() => {
        const sugg = suggestHtml("medications", medQuery);
        return `<div class="list-block">
            ${searchRow("medications", "medQuery", "Search medications", medQuery)}
            <div class="suggest" id="suggest-medications">${sugg.html}</div>
            <div class="chips">${chipPage.slice.map((item) => chipButton("medications", item)).join("")}</div>
          </div>
          <div id="med-pmh-slot">${medPmhPromptHtml(sugg.matches.length > 0 || Boolean(medQuery.trim()))}</div>`;
      })()
    : (() => {
        const sugg = suggestHtml("allergies", allergyQuery);
        return `<div class="list-block">
            ${searchRow("allergies", "allergyQuery", "Search allergies", allergyQuery)}
            <div class="suggest" id="suggest-allergies">${sugg.html}</div>
            <div class="chips">${chipPage.slice.map((item) => chipButton("allergies", item)).join("")}</div>
          </div>`;
      })();

  return `${header("Meds & Allergies", true)}
    <div class="stage meds-stage">
      <div class="meds-tabs" role="tablist" aria-label="Medications or Allergies">
        <button class="meds-tab" role="tab" data-act="medstab" data-tab="medications" aria-selected="${activeTab === "medications"}">
          <span>Medications</span><span class="meds-tab-count num">${esc(medBadge)}</span>
        </button>
        <button class="meds-tab" role="tab" data-act="medstab" data-tab="allergies" aria-selected="${activeTab === "allergies"}">
          <span>Allergies</span><span class="meds-tab-count num">${esc(allergyBadge)}</span>
        </button>
      </div>
      ${tabBody}
    </div>
    ${pager(frame().page, chipPage.pages)}
    ${note()}`;
}

function homemedView() {
  const entry = frame().value;
  const record = findMedicationRecord(entry, state.bundle);
  const profile = medicationProfile(record, state.bundle);
  const cautions = homeMedCautions(record, state.call, state.bundle);
  const existingPmh = new Set((state.call.pmh || []).map((c) => c.toLowerCase()));

  const identityCard = record
    ? `<div class="card">
        <span class="kicker">Medication Details</span>
        <p style="margin:4px 0 2px;font-weight:800;font-size:16px;">${esc(entry)}</p>
        <p class="muted" style="margin:0;font-size:13px;">
          Generic: <strong>${esc(record.generic)}</strong>${record.brands?.length ? ` · Brands: ${esc(record.brands.join(", "))}` : ""}${record.aliases?.length ? ` · Also: ${esc(record.aliases.join(", "))}` : ""}${record.rxcui ? ` · RxNorm CUI ${esc(record.rxcui)}` : ""}
        </p>
      </div>`
    : `<div class="card">
        <span class="kicker">Logged Entry</span>
        <p style="margin:4px 0 0;font-weight:700;">${esc(entry)}</p>
        <p style="margin:4px 0 0;font-size:13px;" class="muted">Custom entry — no RxNorm match in offline catalog.</p>
      </div>`;

  const classCard = profile
    ? `<div class="card med-detail-card dose">
        <span class="kicker">${esc(profile.className)}</span>
        ${profile.vitals ? `<p><strong>Vitals / Effects:</strong> ${esc(profile.vitals)}</p>` : ""}
        ${profile.missed ? `<p><strong>Missed / Excess:</strong> ${esc(profile.missed)}</p>` : ""}
      </div>`
    : "";

  const condBlock = record?.conditions?.length
    ? `<div class="card med-detail-card">
        <span class="kicker">Linked Conditions</span>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:4px;">
          ${record.conditions.map((cond) => {
            const added = existingPmh.has(cond.toLowerCase());
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <a href="#cond" class="ref-link" data-act="condition" data-name="${esc(cond)}">${esc(cond)}</a>
              ${added
                ? `<span class="readiness-pill ok">In PMH</span>`
                : `<button class="chip suggest-chip" data-act="add-pmh-chip" data-value="${esc(cond)}">+ Add PMH</button>`}
            </div>`;
          }).join("")}
        </div>
      </div>`
    : "";

  const protoBlock = profile?.protocols?.length
    ? `<div class="card med-detail-card">
        <span class="kicker">Related NJ BLS Protocols</span>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:4px;">
          ${profile.protocols.map((p) => `<a href="#ref" class="ref-link" data-act="related" data-id="${esc(p.id)}">${esc(p.section)} · ${esc(p.title)}</a>`).join("")}
        </div>
      </div>`
    : "";

  const emsCard = record?.emsNote
    ? `<div class="card med-detail-card note-card">
        <span class="kicker">EMS Reference Note</span>
        <p>${esc(record.emsNote)}</p>
      </div>`
    : "";

  const cautionsHtml = cautions.map((c) => `<div class="card readiness-card ${esc(c.status)}">
    <span class="kicker">BLS Caution</span>
    <p style="margin:3px 0 0;font-size:13.5px;font-weight:700;">${esc(c.text)}</p>
  </div>`).join("");

  const armed = state.draft.armedChip && state.draft.armedChip.list === "medications" && state.draft.armedChip.value === entry;
  const dropBtn = armed
    ? `<button class="danger" data-act="confirm-drop" data-list="medications" data-value="${esc(entry)}" data-pop="1">Confirm Remove ${esc(entry)}?</button>`
    : `<button class="danger" data-act="arm-drop" data-list="medications" data-value="${esc(entry)}">Remove from patient meds</button>`;

  return `${header(record ? record.generic : entry, true)}
    <div class="stage scrollable">
      ${identityCard}
      ${cautionsHtml}
      ${emsCard}
      ${classCard}
      ${condBlock}
      ${protoBlock}
      ${dropBtn}
    </div>
    ${bottomNav()}`;
}

function conditionView() {
  const name = frame().nameArg;
  const cond = findConditionRecord(name, state.bundle);
  const canonical = cond?.canonical || name;
  const inPmh = (state.call.pmh || []).some((c) => c.toLowerCase() === canonical.toLowerCase());
  const protos = protocolsForCondition(canonical, state.bundle);
  const meds = state.bundle.conditionMedications?.[canonical] || [];

  return `${header(canonical, true)}
    <div class="stage scrollable">
      <div class="card">
        <span class="kicker">Condition</span>
        <p style="margin:4px 0 6px;font-weight:800;font-size:16px;">${esc(canonical)}</p>
        ${cond?.synonyms?.length ? `<p class="muted" style="margin:0 0 8px;font-size:13px;">Also: ${esc(cond.synonyms.join(", "))}</p>` : !cond ? `<p class="muted" style="margin:0 0 8px;font-size:13px;">Custom condition entry — no matching catalog entry.</p>` : ""}
        ${inPmh
          ? `<span class="readiness-pill ok">In Patient PMH</span>`
          : `<button class="primary" data-act="add-pmh-chip" data-value="${esc(canonical)}">+ Add to Patient PMH</button>`}
      </div>
      ${protos.length ? `<div class="card med-detail-card">
        <span class="kicker">Related NJ BLS Protocols</span>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:4px;">
          ${protos.map((p) => `<a href="#ref" class="ref-link" data-act="related" data-id="${esc(p.id)}">${esc(p.section)} · ${esc(p.title)}</a>`).join("")}
        </div>
      </div>` : ""}
      ${meds.length ? `<div class="card">
        <span class="kicker">Commonly Prescribed Medications</span>
        <p style="margin:4px 0 0;font-size:13px;line-height:1.35;">${esc(meds.slice(0, 12).join(", "))}${meds.length > 12 ? ` (+${meds.length - 12} more)` : ""}</p>
      </div>` : ""}
    </div>
    ${bottomNav()}`;
}

function interventionsView() {
  const band = effectiveBand();
  const logged = (state.call.interventions || []).slice();
  const groups = groupVitals(logged); // Reuses chronological minute grouping!
  const { slice, pages } = pageSlice(groups, frame().page, 2);
  const armed = state.draft.armedChip;
  const toast = state.toast ? `<div class="banner ok">${esc(state.toast)}</div>` : "";

  const pickBtn = (kind, label, cls = "") => {
    const r = evaluateInterventionReadiness(kind, state.call, state.bundle, band);
    return `<button class="int-grid-btn ${cls}" data-act="logint" data-kind="${esc(kind)}">
      <span class="dot ${esc(r.status)}" aria-hidden="true"></span>
      <span>${esc(label)}</span>
    </button>`;
  };

  return `${header("Interventions", true)}
    <div class="stage">
      ${toast}
      <div class="int-section-label">Airway &amp; Oxygen</div>
      <div class="int-pick-group">
        <div class="int-pick cols-4">
          ${pickBtn("nc", "Nasal")}
          ${pickBtn("nrb", "NRB")}
          ${pickBtn("cpap", "CPAP")}
          ${pickBtn("bvm", "BVM")}
        </div>
        <div class="int-pick cols-3">
          ${pickBtn("opa", "OPA")}
          ${pickBtn("npa", "NPA")}
          ${pickBtn("trach", "Trach")}
        </div>
      </div>
      <div class="int-section-label">Medications</div>
      <div class="int-pick-group">
        <div class="int-pick cols-3">
          ${pickBtn("aspirin", "Aspirin")}
          ${pickBtn("albuterol", "Albuterol")}
          ${pickBtn("epinephrine", "Epipen")}
        </div>
        <div class="int-pick cols-4">
          ${pickBtn("glucose", "Glucose")}
          ${pickBtn("naloxone", "Naloxone")}
          ${pickBtn("mdi", "Own MDI")}
          ${pickBtn("nitroglycerin", "Own Nitro")}
        </div>
      </div>
      <div class="vital-log">
        ${slice.map((group) => `<div class="card vital-group"><div class="kicker num">${esc(group.time)}</div>${group.readings.map((item) => {
          const on = armed && armed.list === "interventions" && armed.value === item.id;
          if (on) {
            return `<button class="vital-row armed-row" data-act="confirm-drop-int" data-id="${esc(item.id)}">Remove ${esc(item.short || item.label)}?</button>`;
          }
          return `<button class="vital-row" data-act="arm-drop" data-list="interventions" data-value="${esc(item.id)}"><span><strong>${esc(item.label)}</strong>${item.detail ? ` · ${esc(item.detail)}` : ""}</span></button>`;
        }).join("")}</div>`).join("") || `<div class="card"><span class="muted">No interventions yet.</span></div>`}
      </div>
    </div>
    ${pager(frame().page, pages)}
    ${bottomNav()}`;
}

const OXYGEN_KINDS = ["nc", "nrb", "cpap", "bvm", "trach"];
const BRONCH_KINDS = ["albuterol", "mdi"];

function logInterventionView() {
  const draft = state.draft.intervention;
  const def = interventionDef(draft.kind);
  const band = effectiveBand();
  const readiness = evaluateInterventionReadiness(draft.kind, state.call, state.bundle, band);
  const siblings = BRONCH_KINDS.includes(draft.kind)
    ? BRONCH_KINDS
    : OXYGEN_KINDS.includes(draft.kind)
      ? OXYGEN_KINDS
      : [];

  const siblingTabs = siblings.length
    ? `<div class="als-chips">
        ${siblings.map((k) => {
          const d = interventionDef(k);
          return `<button class="als-chip" data-act="intswitch" data-kind="${esc(k)}" aria-pressed="${draft.kind === k}">${esc(d?.label || k)}</button>`;
        }).join("")}
      </div>`
    : "";

  const presets = def?.presets || [];
  const btnCls = readiness.status === "hold" ? "danger" : "primary";
  const btnLabel = readiness.status === "hold"
    ? `Log Anyway (${readiness.badge})`
    : `Log ${def?.short || def?.label || "Intervention"}`;

  return `${header(`Log ${def?.short || def?.label || "Intervention"}`, true)}
    <div class="stage">
      ${siblingTabs}
      <div class="card readiness-card ${esc(readiness.status)}">
        <span class="kicker">Live Readiness · ${esc(readiness.badge)}</span>
        <p style="margin:4px 0 0;font-size:14px;font-weight:700;">${esc(readiness.message || "Ready to log.")}</p>
      </div>
      <div class="int-section-label">Delivery / Dose</div>
      <div class="int-choice-list">
        ${presets.map((p) => `<button class="int-choice-btn" data-act="intpreset" data-value="${esc(p)}" aria-pressed="${draft.detail === p}">${esc(p)}</button>`).join("")}
      </div>
      <button class="${btnCls} int-save-btn" data-act="saveint">${esc(btnLabel)}</button>
    </div>
    ${bottomNav()}`;
}

function modalView() {
  if (!state.modal) return "";
  if (state.modal.kind === "clear1") {
    return `<div class="modal"><div class="card">
      <p style="margin:0 0 12px;font-weight:700;">Clear all call data?</p>
      <div class="row">
        <button data-act="modal-no">Cancel</button>
        <button class="primary" data-act="clear-continue">Continue</button>
      </div>
    </div></div>`;
  }
  if (state.modal.kind === "clear2") {
    return `<div class="modal modal-clear2"><div class="card">
      <p style="margin:0;font-weight:600;">This removes the patient, complaint, vitals, and history from this device.</p>
      <button class="danger clear-yes" data-act="clear-yes">Yes, clear everything</button>
      <button data-act="modal-no">Cancel</button>
    </div></div>`;
  }
  if (state.modal.kind === "delete") {
    return `<div class="modal"><div class="card">
      <p style="margin:0 0 12px;font-weight:700;">Delete this vital?</p>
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
    handoff: handoffView,
    patient: patientView,
    complaint: complaintView,
    vitals: vitalsView,
    vitalpad: vitalPadView,
    pmh: pmhView,
    meds: medsView,
    homemed: homemedView,
    condition: conditionView,
    interventions: interventionsView,
    logint: logInterventionView,
    qrshare: qrShareView,
    scanqr: scanQrView,
    importqr: importQrView,
  };
  const split = isSplitLayout();
  const updateBanner = state.updateReady && (split || current.name !== "home")
    ? `<button class="primary" style="min-height:36px;font-size:13px;flex:none;" data-act="update">Update available · Tap to reload</button>`
    : "";
  const bodyHtml = split
    ? `<div class="split-panes">
        <section class="pane pane-ref" data-pane="ref" aria-label="Protocols">${withWs("ref", () => views[frame("ref").name]())}</section>
        <section class="pane pane-call" data-pane="call" aria-label="Call Notes">${withWs("call", () => views[frame("call").name]())}</section>
      </div>`
    : withWs(state.workspace, () => views[current.name]());
  app.innerHTML = `<div class="shell${split ? " is-split" : ""}">${updateBanner}${bodyHtml}</div>${modalView()}`;
  bind();
  fitStage();
  if ((split ? frame("call").name : current.name) === "scanqr") startQrCamera();
}

function fitStage() {
  const targets = isSplitLayout()
    ? [
        { ws: "ref", stage: app.querySelector('[data-pane="ref"] .stage') },
        { ws: "call", stage: app.querySelector('[data-pane="call"] .stage') },
      ]
    : [{ ws: state.workspace, stage: app.querySelector(".stage") }];
  let changed = false;
  for (const { ws, stage } of targets) {
    if (!stage || stage.classList.contains("scrollable")) continue;
    const current = frame(ws);
    if (stage.scrollHeight <= stage.clientHeight + 1) continue;
    const size = current.fitSize || 2;
    if (size <= 1) continue;
    current.fitSize = size - 1;
    changed = true;
  }
  if (changed) render();
}

const searchTimers = {};

function clearSearchTimers() {
  for (const key of Object.keys(searchTimers)) {
    clearTimeout(searchTimers[key]);
    delete searchTimers[key];
  }
}

function bindActScope(root) {
  if (!root) return;
  root.querySelectorAll("[data-act]").forEach((el) => {
    el.addEventListener("click", (event) => {
      if (el.tagName === "A") event.preventDefault();
      const paneWs = el.closest("[data-pane]")?.getAttribute("data-pane") || null;
      onAct(el, paneWs);
    });
  });
}

function refreshSearchUi(field) {
  if (field === "alsQuery") {
    const target = document.getElementById("als-results");
    if (!target) return;
    target.innerHTML = alsResultsHtml();
    bindActScope(target);
    return;
  }
  const list = listForField(field);
  if (!list) return;
  const target = document.getElementById(`suggest-${list}`);
  if (!target) return;
  const query = state.draft[field] || "";
  const sugg = suggestHtml(list, query);
  target.innerHTML = sugg.html;
  bindActScope(target);
  if (list === "medications") {
    const slot = document.getElementById("med-pmh-slot");
    if (slot) {
      slot.innerHTML = medPmhPromptHtml(sugg.matches.length > 0 || Boolean(query.trim()));
      bindActScope(slot);
    }
  }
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
      if (field === "qrPaste") {
        state.draft.qrPaste = input.value;
        return;
      }
      if (field === "query" || field === "medQuery" || field === "allergyQuery" || field === "alsQuery") {
        const list = listForField(field);
        if (list && isNoneList(list)) {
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
        }
        state.draft[field] = input.value;
        clearTimeout(searchTimers[field]);
        if (!input.value.trim()) {
          refreshSearchUi(field);
          return;
        }
        searchTimers[field] = setTimeout(() => {
          delete searchTimers[field];
          refreshSearchUi(field);
        }, 160);
        return;
      }
      state.call[field] = input.value;
      persist();
    });
  });
  const fileInput = document.getElementById("qr-file");
  if (fileInput) {
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const raw = await decodeQrFromImageFile(file);
        await handleScannedText(raw);
      } catch (err) {
        state.draft.scanError = err.message || "Could not read QR code.";
        render();
      }
    });
  }
  bindActScope(app);
}

let qrStream = null;
let qrTimer = null;

function stopQrCamera() {
  if (qrTimer) {
    clearTimeout(qrTimer);
    qrTimer = null;
  }
  if (qrStream) {
    for (const track of qrStream.getTracks()) track.stop();
    qrStream = null;
  }
}

async function handleScannedText(raw) {
  stopQrCamera();
  const preview = await decodeCallQrPayload(raw, state.bundle?.vitals);
  state.draft.importPreview = preview;
  state.draft.scanError = "";
  state.draft.qrPaste = "";
  return push("importqr");
}

async function startQrCamera() {
  stopQrCamera();
  const video = document.getElementById("qr-video");
  if (!video || !navigator.mediaDevices?.getUserMedia) {
    state.draft.scanStatus = "Camera unavailable — use Photo / Image or Paste Code.";
    const banner = document.getElementById("qr-scan-banner") || app.querySelector(".stage .banner");
    if (banner) banner.textContent = state.draft.scanStatus;
    return;
  }
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    if (frame("call").name !== "scanqr") {
      stopQrCamera();
      return;
    }
    video.srcObject = qrStream;
    await video.play();
    const detector = "BarcodeDetector" in window
      ? new window.BarcodeDetector({ formats: ["qr_code"] })
      : null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const tick = async () => {
      if (frame("call").name !== "scanqr" || !qrStream) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        try {
          if (detector) {
            const hits = await detector.detect(video);
            if (hits && hits.length && hits[0].rawValue) {
              await handleScannedText(hits[0].rawValue);
              return;
            }
          }
          const maxDim = 640;
          const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
          const w = Math.max(1, Math.round(video.videoWidth * scale));
          const h = Math.max(1, Math.round(video.videoHeight * scale));
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          const raw = decodeImageDataQr(ctx.getImageData(0, 0, w, h));
          if (raw) {
            await handleScannedText(raw);
            return;
          }
        } catch {
          // Continue scanning until valid QR is found.
        }
      }
      qrTimer = setTimeout(tick, 180);
    };
    qrTimer = setTimeout(tick, 220);
  } catch {
    state.draft.scanStatus = "Camera permission blocked — use Photo / Image or Paste Code.";
    const banner = document.getElementById("qr-scan-banner") || app.querySelector(".stage .banner");
    if (banner) banner.textContent = state.draft.scanStatus;
  }
}

function openVitalDraft(reading) {
  if (reading.kind === "race") {
    state.draft.vital = {
      kind: "race",
      time: reading.time,
      ts: reading.ts,
      editingId: reading.id,
      items: raceItemsFrom(reading.items),
    };
    return;
  }
  if (reading.kind === "lungs") {
    state.draft.vital = {
      kind: "lungs",
      time: reading.time,
      ts: reading.ts,
      editingId: reading.id,
      left: reading.left || "",
      right: reading.right || "",
    };
    return;
  }
  if (reading.kind === "bp") {
    state.draft.vital = {
      kind: "bp",
      time: reading.time,
      ts: reading.ts,
      editingId: reading.id,
      sbp: reading.sbp == null ? "" : String(reading.sbp),
      dbp: reading.dbp == null ? "" : String(reading.dbp),
      part: "sbp",
      replace: true,
    };
  } else {
    state.draft.vital = {
      kind: reading.kind,
      time: reading.time,
      ts: reading.ts,
      editingId: reading.id,
      value: reading.value == null ? "" : String(reading.value),
      replace: true,
    };
  }
}

function setToast(msg) {
  state.toast = msg;
  render();
  if (msg) {
    setTimeout(() => {
      if (state.toast === msg) {
        state.toast = "";
        render();
      }
    }, 1800);
  }
}

function openLogIntervention(kind) {
  const def = interventionDef(kind);
  state.draft.intervention = {
    kind,
    detail: def?.presets?.[0] || "",
  };
  return push("logint");
}

async function onAct(button, paneWs = null) {
  const ws = paneWs || state.workspace;
  if (paneWs) state.workspace = paneWs;
  const act = button.getAttribute("data-act");
  if (act !== "confirm-drop" && act !== "confirm-drop-int" && act !== "arm-drop" && act !== "confirm-none" && clearArmedChip()) {
    // A tap away from the armed chip cancels removal. The tapped action still runs.
  }
  startWakeLock().then(() => {
    const wake = wakeStatus();
    app.querySelectorAll(".wake").forEach((badge) => {
      const span = badge.querySelector("span");
      if (span) span.textContent = wake === "off" ? "Wake" : "No Sleep";
      badge.classList.toggle("on", wake !== "off");
      badge.classList.toggle("off", wake === "off");
    });
  });
  if (act === "back") return pop(ws);
  if (act === "gohome") {
    state.workspace = "ref";
    state.stacks.ref = [{ name: "home", page: 0 }];
    return render();
  }
  if (act === "workspace") return switchWorkspace(button.dataset.ws);
  if (act === "prev") { frame(ws).page = Math.max(0, frame(ws).page - 1); frame(ws).fitSize = 0; return render(); }
  if (act === "next") { frame(ws).page += 1; frame(ws).fitSize = 0; return render(); }
  if (act === "category") {
    const category = categoryById(button.dataset.id);
    const variation = selectedVariation(category);
    return push("category", { categoryId: category.id, variationId: variation.id });
  }
  if (act === "variation") {
    const cur = frame(ws);
    cur.variationId = button.dataset.id;
    cur.page = 0;
    cur.fitSize = 0;
    state.ui.variations[cur.categoryId] = button.dataset.id;
    persistUi();
    return render();
  }
  if (act === "band") {
    state.ui.bandOverride = button.dataset.band;
    persistUi();
    frame(ws).page = 0;
    frame(ws).fitSize = 0;
    return render();
  }
  if (act === "related") return withWs(ws, () => openRelated(button.dataset.id));
  if (act === "protocol") return push("protocol", { protocolId: button.dataset.id });
  if (act === "med") return push("med", { medId: button.dataset.id });
  if (act === "homemed") return push("homemed", { value: button.dataset.value });
  if (act === "condition") return push("condition", { nameArg: button.dataset.name });
  if (act === "als") {
    state.draft.alsQuery = "";
    const card = button.dataset.card || "";
    if (card) state.draft.alsCard = card;
    return push("als", card ? { card } : {});
  }
  if (act === "alscard") {
    frame(ws).card = button.dataset.card;
    state.draft.alsCard = button.dataset.card;
    return render();
  }
  if (act === "sources") return push("sources");
  if (act === "call") return push("call");
  if (act === "go") {
    clearSearchTimers();
    if (button.dataset.name === "pmh" || button.dataset.name === "meds") {
      state.draft.query = "";
      state.draft.medQuery = "";
      state.draft.allergyQuery = "";
      if (button.dataset.name === "meds") state.draft.medsTab = "medications";
    }
    return push(button.dataset.name);
  }
  if (act === "medstab") {
    clearSearchTimers();
    frame(ws).page = 0;
    state.draft.medsTab = button.dataset.tab === "allergies" ? "allergies" : "medications";
    return render();
  }
  if (act === "logint") return withWs(ws, () => openLogIntervention(button.dataset.kind));
  if (act === "intswitch") {
    const def = interventionDef(button.dataset.kind);
    state.draft.intervention = { kind: button.dataset.kind, detail: def?.presets?.[0] || "" };
    return render();
  }
  if (act === "intpreset") {
    state.draft.intervention.detail = button.dataset.value;
    return render();
  }
  if (act === "saveint") {
    const draft = state.draft.intervention;
    const def = interventionDef(draft.kind);
    const r = evaluateInterventionReadiness(draft.kind, state.call, state.bundle, effectiveBand());
    const rec = {
      id: newReadingId(),
      time: nowStamp(),
      ts: Date.now(),
      group: def.group,
      kind: def.kind,
      label: def.label,
      short: def.short,
      detail: (draft.detail || "").trim(),
      status: r.status,
      warning: r.status === "hold" ? r.message : "",
    };
    state.call.interventions.push(rec);
    persist();
    pop(ws);
    setToast(`Logged ${def.short || def.label} at ${rec.time}`);
    return;
  }
  if (act === "confirm-drop-int") {
    const id = button.dataset.id;
    const armed = state.draft.armedChip;
    if (!armed || armed.list !== "interventions" || armed.value !== id) return render();
    clearArmedChip();
    state.call.interventions = state.call.interventions.filter((item) => item.id !== id);
    persist();
    return render();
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
    else if (kind === "lungs") state.draft.vital = { kind, time: nowStamp(), left: "", right: "" };
    else if (kind === "bp") state.draft.vital = { kind, time: nowStamp(), sbp: "", dbp: "", part: "sbp" };
    else state.draft.vital = { kind, time: nowStamp(), value: "" };
    return push("vitalpad");
  }
  if (act === "race") return racePick(button.dataset.item, Number(button.dataset.score));
  if (act === "racesave") return saveVital();
  if (act === "lungpick") {
    const draft = state.draft.vital;
    if (!draft || draft.kind !== "lungs") return;
    const side = button.dataset.side;
    const sound = button.dataset.sound;
    draft[side] = draft[side] === sound ? "" : sound;
    return render();
  }
  if (act === "lungssave") return saveVital();
  if (act === "editvital") {
    const reading = state.call.vitals.find((item) => item.id === button.dataset.id);
    if (!reading) return;
    openVitalDraft(reading);
    return push("vitalpad");
  }
  if (act === "bppart") { state.draft.vital.part = button.dataset.part; state.draft.vital.replace = true; return render(); }
  if (act === "vkey") return vitalKey(button.dataset.key);
  if (act === "vmult") {
    const draft = state.draft.vital;
    const factor = Number(button.dataset.factor);
    if (!draft || !draft.value || !factor) return;
    draft.value = String(Math.min(999, Number(draft.value) * factor));
    return render();
  }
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
    clearSearchTimers();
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
    clearSearchTimers();
    const list = button.dataset.list;
    const field = list === "medications" ? "medQuery" : list === "allergies" ? "allergyQuery" : "query";
    const typed = (state.draft[field] || "").trim();
    if (typed) addListValue(list, typed);
    return render();
  }
  if (act === "add-pmh-chip") {
    addListValue("pmh", button.dataset.value);
    return render();
  }
  if (act === "pick") {
    clearSearchTimers();
    addListValue(button.dataset.list, button.dataset.value);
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
    if (button.dataset.pop) return pop();
    return render();
  }
  if (act === "print") {
    return push("handoff");
  }
  if (act === "printnow") {
    const iosStandalone = (/iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
      && (window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches);
    if (iosStandalone) {
      const blob = new Blob([printDocumentHtml(state.call)], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (win) {
        setToast("Opened printable sheet — tap Share → Print");
        return;
      }
      setToast("Tap Share Text or Copy for printing");
      return;
    }
    document.getElementById("print-root").innerHTML = printHtml(state.call);
    document.getElementById("print-root").hidden = false;
    window.print();
    return;
  }
  if (act === "share") {
    const payload = await encodeCallQrPayload(state.call);
    state.draft.qr = { ...payload, svg: qrSvg(payload.text) };
    return push("qrshare");
  }
  if (act === "shareos") {
    const res = await shareCallNotes(state.call);
    if (res === "shared") setToast("Shared");
    else if (res === "copied") setToast("Copied for sharing");
    else if (res === "failed") setToast("Share unavailable. Copy the text instead.");
    return;
  }
  if (act === "scanqr") {
    state.draft.scanError = "";
    state.draft.scanStatus = "";
    state.draft.showPasteQr = false;
    state.draft.qrPaste = "";
    return push("scanqr");
  }
  if (act === "togglepaste") {
    state.draft.showPasteQr = !state.draft.showPasteQr;
    state.draft.scanError = "";
    return render();
  }
  if (act === "decodepaste") {
    try {
      await handleScannedText(state.draft.qrPaste || "");
    } catch (err) {
      state.draft.scanError = err.message || "Invalid QR code.";
      render();
    }
    return;
  }
  if (act === "confirmimport") {
    const preview = state.draft.importPreview;
    if (!preview) return pop();
    state.call = preview.call;
    state.ui.bandOverride = null;
    persist();
    persistUi();
    delete state.draft.importPreview;
    state.workspace = "call";
    state.stacks.call = [{ name: "call", page: 0 }];
    setToast("Call data loaded");
    return;
  }
  if (act === "cancelimport") {
    delete state.draft.importPreview;
    return pop();
  }
  if (act === "copy") {
    const result = await copyText(plainText(state.call));
    setToast(result === "copied" ? "Copied" : "Copy failed. Select the text and copy it.");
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
    const val = String(draft[draft.part] || "");
    draft[draft.part] = val.slice(0, -1);
    draft.replace = false;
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
  const ts = typeof draft.ts === "number" ? draft.ts : Date.now();
  if (draft.kind === "race") {
    const { total, any } = raceTotal(draft.items);
    const assessment = any ? assessVital("race", total, age, state.bundle.vitals) : null;
    return {
      id: draft.editingId || newReadingId(),
      time: draft.time,
      ts,
      kind: "race",
      value: total,
      items: { ...draft.items },
      flag: assessment?.text || "",
      status: assessment?.status || "",
      range: assessment?.range || "",
    };
  }
  if (draft.kind === "lungs") {
    const assessment = assessLungs(draft.left, draft.right);
    return {
      id: draft.editingId || newReadingId(),
      time: draft.time,
      ts,
      kind: "lungs",
      left: draft.left || "",
      right: draft.right || "",
      flag: assessment?.text || "",
      status: assessment?.status || "",
      range: assessment?.range || "",
    };
  }
  if (draft.kind === "bp") {
    const assessment = assessBp(draft.sbp, draft.dbp, age);
    return {
      id: draft.editingId || newReadingId(),
      time: draft.time,
      ts,
      kind: "bp",
      sbp: draft.sbp === "" ? null : Number(draft.sbp),
      dbp: draft.dbp === "" ? null : draft.dbp === "Palp" ? "Palp" : Number(draft.dbp),
      flag: assessment?.text || "",
      status: assessment?.status || "",
      range: assessment?.range || "",
    };
  }
  const assessment = assessVital(draft.kind, draft.value, age, state.bundle.vitals);
  return {
    id: draft.editingId || newReadingId(),
    time: draft.time,
    ts,
    kind: draft.kind,
    value: Number(draft.value),
    flag: assessment.text,
    status: assessment.status,
    range: assessment.range,
  };
}

function saveVital() {
  const draft = state.draft.vital;
  const age = ageFromDob(state.call.dob);
  if (draft.kind === "race") {
    if (!raceTotal(draft.items).any) return render();
  } else if (draft.kind === "lungs") {
    if (!draft.left && !draft.right) return render();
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
    if (draft.kind === "bp") {
      const val = String(draft[draft.part] || "");
      draft[draft.part] = val === "Palp" ? "" : val.slice(0, -1);
      draft.replace = false;
    } else {
      draft.value = String(draft.value || "").slice(0, -1);
    }
    return render();
  }
  if (key === "next") {
    draft.part = "dbp";
    draft.replace = true;
    return render();
  }
  if (key === "ok") return saveVital();
  if (key === "palp") {
    if (draft.kind === "bp" && draft.part === "dbp") {
      draft.dbp = "Palp";
      draft.replace = true;
    }
    return render();
  }
  if (draft.kind === "bp") {
    const cur = (draft.replace || draft[draft.part] === "Palp") ? "" : (draft[draft.part] || "");
    draft.replace = false;
    const next = `${cur}${key}`.slice(0, 3);
    draft[draft.part] = next;
    if (draft.part === "sbp" && next.length === 3) {
      draft.part = "dbp";
      draft.replace = true;
    }
    return render();
  }
  const cur = draft.replace ? "" : (draft.value || "");
  draft.replace = false;
  const next = `${cur}${key}`;
  draft.value = next.slice(0, 3);
  return render();
}

function addListValue(list, value) {
  const current = state.call[list].filter((item) => item !== "None" && item !== "NKDA");
  if (!current.includes(value)) current.push(value);
  state.call[list] = current;
  if (list === "pmh") state.draft.query = "";
  if (list === "medications") state.draft.medQuery = "";
  if (list === "allergies") state.draft.allergyQuery = "";
  persist();
}

async function handleHandoffHash() {
  if (!window.location.hash || !window.location.hash.includes("handoff=")) return false;
  const rawHash = window.location.hash;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  try {
    state.draft.importPreview = await decodeCallQrPayload(rawHash, state.bundle?.vitals);
    state.workspace = "call";
    state.stacks.call = [{ name: "call", page: 0 }, { name: "importqr", page: 0 }];
  } catch (err) {
    state.workspace = "call";
    state.stacks.call = [{ name: "call", page: 0 }];
    state.toast = err.message || "Could not load handoff QR.";
  }
  return true;
}

async function boot() {
  const response = await fetch("./content/bundle.json");
  state.bundle = await response.json();
  await handleHandoffHash();
  render();
  if ("serviceWorker" in navigator) {
    const reg = await navigator.serviceWorker.register("./sw.js");
    reg.update().catch(() => {});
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
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && navigator.onLine) reg.update().catch(() => {});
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
  if (state.bundle) {
    frame("ref").fitSize = 0;
    frame("call").fitSize = 0;
    render();
  }
}

document.addEventListener("pointerdown", (event) => {
  if (!state.draft.armedChip) return;
  if (event.target.closest && event.target.closest("[data-act]")) return;
  if (clearArmedChip()) render();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") stopQrCamera();
  reacquireWakeLock();
});
window.addEventListener("hashchange", () => {
  if (state.bundle) handleHandoffHash().then((handled) => { if (handled) render(); });
});
window.addEventListener("resize", onViewportChange);
window.visualViewport?.addEventListener("resize", onViewportChange);
window.visualViewport?.addEventListener("scroll", syncViewport);
syncViewport();
boot().catch((error) => {
  app.innerHTML = `<div class="shell"><p>Could not load content. ${esc(error.message)}</p></div>`;
});
