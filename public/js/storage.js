const KEY = "pfars-call-v1";

export function emptyCall() {
  return {
    firstName: "",
    lastName: "",
    dob: "",
    complaint: "",
    vitals: [],
    pmh: [],
    medications: [],
    allergies: [],
  };
}

export function loadCall() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyCall();
    return { ...emptyCall(), ...JSON.parse(raw) };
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
