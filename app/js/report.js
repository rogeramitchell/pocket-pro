import { ageFromDob, ageLabel, formatDob } from "./vitals.js";

function line(label, value) {
  return `${label}: ${value || "—"}`;
}

export function vitalLabel(reading) {
  if (reading.kind === "bp") return `BP ${reading.sbp ?? "—"}/${reading.dbp ?? "—"}`;
  const names = { hr: "HR", spo2: "SpO2", rr: "RR", glucose: "Glucose", race: "RACE" };
  const value = reading.value ?? "—";
  if (reading.kind === "spo2") return `SpO2 ${value}%`;
  return `${names[reading.kind] || reading.kind} ${value}`;
}

export function groupVitals(vitals) {
  const groups = [];
  const byTime = new Map();
  for (const reading of vitals || []) {
    const time = reading.time || "";
    if (!byTime.has(time)) {
      const group = { time, readings: [] };
      byTime.set(time, group);
      groups.push(group);
    }
    byTime.get(time).readings.push(reading);
  }
  groups.sort((a, b) => a.time.localeCompare(b.time));
  return groups;
}

function vitalLines(call) {
  const groups = groupVitals(call.vitals);
  if (!groups.length) return ["—"];
  const lines = [];
  for (const group of groups) {
    lines.push(group.time || "—");
    for (const reading of group.readings) {
      const flag = reading.flag ? `  ${reading.flag}` : "";
      lines.push(`  ${vitalLabel(reading)}${flag}`);
    }
  }
  return lines;
}

export function plainText(call) {
  const age = ageLabel(ageFromDob(call.dob));
  return [
    "PFARS CALL NOTES",
    "Reference aid only. PFARS SOP and medical command govern.",
    "",
    "PATIENT",
    line("Name", `${call.firstName} ${call.lastName}`.trim()),
    line("Date of birth", formatDob(call.dob)),
    line("Age", call.dob ? age : ""),
    "",
    "CHIEF COMPLAINT",
    call.cc || "—",
    "",
    "HPI",
    call.hpi || "—",
    "",
    "VITAL SIGNS",
    ...vitalLines(call),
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
  const groups = groupVitals(call.vitals);
  const vitalHtml = groups.length
    ? groups.map((group) => {
      const rows = group.readings.map((reading) => `<tr><td>${escapeHtml(vitalLabel(reading))}</td><td>${escapeHtml(reading.flag || "")}</td><td>${escapeHtml(reading.range || "")}</td></tr>`).join("");
      return `<h3>${escapeHtml(group.time || "—")}</h3><table><thead><tr><th>Vital</th><th>Flag</th><th>Range</th></tr></thead><tbody>${rows}</tbody></table>`;
    }).join("")
    : "<p>None recorded</p>";
  return `
    <h1>PFARS call notes</h1>
    <p>Reference aid only. PFARS SOP and medical command govern. Patient data stayed on this device.</p>
    <h2>Patient</h2>
    <p>${escapeHtml(`${call.firstName} ${call.lastName}`.trim() || "—")}<br>DOB ${escapeHtml(formatDob(call.dob) || "—")} · Age ${escapeHtml(age)}</p>
    <h2>Chief complaint</h2>
    <p>${escapeHtml(call.cc || "—")}</p>
    <h2>HPI</h2>
    <p>${escapeHtml(call.hpi || "—")}</p>
    <h2>Vital signs</h2>
    ${vitalHtml}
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
