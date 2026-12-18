import { ageFromDob, ageLabel } from "./vitals.js";

function line(label, value) {
  return `${label}: ${value || "—"}`;
}

export function plainText(call) {
  const age = ageLabel(ageFromDob(call.dob));
  const vitals = (call.vitals || []).map((set) => {
    return `${set.time}  HR ${set.hr ?? "—"}  SpO2 ${set.spo2 ?? "—"}  BP ${set.sbp ?? "—"}/${set.dbp ?? "—"}  RR ${set.rr ?? "—"}  Glucose ${set.glucose ?? "—"}  RACE ${set.race ?? "—"}`;
  });
  return [
    "PFARS CALL NOTES",
    "Reference aid only. PFARS SOP and medical command govern.",
    "",
    "PATIENT",
    line("Name", `${call.firstName} ${call.lastName}`.trim()),
    line("Date of birth", call.dob),
    line("Age", call.dob ? age : ""),
    "",
    "CHIEF COMPLAINT / HPI",
    call.complaint || "—",
    "",
    "VITAL SIGNS",
    ...(vitals.length ? vitals : ["—"]),
    "",
    "PAST MEDICAL HISTORY",
    (call.pmh || []).join(", ") || "—",
    "",
    "MEDICATIONS",
    (call.medications || []).join(", ") || "—",
    "",
    "ALLERGIES",
    (call.allergies || []).join(", ") || "—",
    "",
  ].join("\n");
}

export function printHtml(call) {
  const age = call.dob ? ageLabel(ageFromDob(call.dob)) : "—";
  const rows = (call.vitals || []).map((set) => `<tr><td>${set.time}</td><td>${set.hr ?? ""}</td><td>${set.spo2 ?? ""}</td><td>${set.sbp ?? ""}/${set.dbp ?? ""}</td><td>${set.rr ?? ""}</td><td>${set.glucose ?? ""}</td><td>${set.race ?? ""}</td></tr>`).join("");
  return `
    <h1>PFARS call notes</h1>
    <p>Reference aid only. PFARS SOP and medical command govern. Patient data stayed on this device.</p>
    <h2>Patient</h2>
    <p>${escapeHtml(`${call.firstName} ${call.lastName}`.trim() || "—")}<br>DOB ${escapeHtml(call.dob || "—")} · Age ${escapeHtml(age)}</p>
    <h2>Chief complaint / HPI</h2>
    <p>${escapeHtml(call.complaint || "—")}</p>
    <h2>Vital signs</h2>
    <table><thead><tr><th>Time</th><th>HR</th><th>SpO2</th><th>BP</th><th>RR</th><th>Glucose</th><th>RACE</th></tr></thead><tbody>${rows || "<tr><td colspan='7'>None recorded</td></tr>"}</tbody></table>
    <h2>Past medical history</h2>
    <p>${escapeHtml((call.pmh || []).join(", ") || "—")}</p>
    <h2>Medications</h2>
    <p>${escapeHtml((call.medications || []).join(", ") || "—")}</p>
    <h2>Allergies</h2>
    <p>${escapeHtml((call.allergies || []).join(", ") || "—")}</p>
  `;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

export async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return "copied";
    } catch {
      // Fall through to the textarea method.
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok ? "copied" : "failed";
}
