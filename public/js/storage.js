const KEY = "pocket-pro-call-v1";
const UI_KEY = "pocket-pro-ui-v1";

export function emptyCall() {
  return {
    firstName: "",
    lastName: "",
    dob: "",
    dobDraft: null,
    cc: "",
    hpi: "",
    vitals: [],
    pmh: [],
    medications: [],
    allergies: [],
    interventions: [],
  };
}

function readingId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function withIds(readings) {
  return readings.map((reading) => (reading.id ? reading : { ...reading, id: readingId() }));
}

function migrateVitals(vitals) {
  if (!Array.isArray(vitals) || !vitals.length) return [];
  if (vitals[0] && vitals[0].kind) return withIds(vitals);
  const readings = [];
  for (const set of vitals) {
    const time = set.time || "";
    for (const kind of ["hr", "spo2", "rr", "glucose", "race"]) {
      if (set[kind] != null && set[kind] !== "") readings.push({ time, kind, value: Number(set[kind]) });
    }
    if (set.sbp != null || set.dbp != null) {
      readings.push({ time, kind: "bp", sbp: set.sbp ?? null, dbp: set.dbp ?? null });
    }
  }
  return withIds(readings);
}

export function emptyUi() {
  return { bandOverride: null, variations: {} };
}

export function loadUi() {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (!raw) return emptyUi();
    const saved = JSON.parse(raw);
    return { ...emptyUi(), ...saved, variations: { ...(saved.variations || {}) } };
  } catch {
    return emptyUi();
  }
}

export function saveUi(ui) {
  localStorage.setItem(UI_KEY, JSON.stringify(ui));
}

export function loadCall() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyCall();
    const saved = JSON.parse(raw);
    const call = { ...emptyCall(), ...saved };
    if (!call.hpi && saved.complaint) call.hpi = saved.complaint;
    call.vitals = migrateVitals(call.vitals);
    call.interventions = Array.isArray(call.interventions) ? call.interventions : [];
    return call;
  } catch {
    return emptyCall();
  }
}

export function saveCall(call) {
  localStorage.setItem(KEY, JSON.stringify(call));
}

export function clearCall() {
  localStorage.removeItem(KEY);
  return emptyCall();
}

export function newReadingId() {
  return readingId();
}
