const KEY = "pfars-call-v1";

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
  };
}

function migrateVitals(vitals) {
  if (!Array.isArray(vitals) || !vitals.length) return [];
  if (vitals[0] && vitals[0].kind) return vitals;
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
  return readings;
}

export function loadCall() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyCall();
    const saved = JSON.parse(raw);
    const call = { ...emptyCall(), ...saved };
    if (!call.hpi && saved.complaint) call.hpi = saved.complaint;
    call.vitals = migrateVitals(call.vitals);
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
