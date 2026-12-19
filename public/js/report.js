import { ageFromDob, ageLabel, formatDob, nowStamp } from "./vitals.js";

function line(label, value) {
  return `${label}: ${value || "—"}`;
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

export function vitalLabel(reading) {
  if (reading.kind === "bp") return `BP ${reading.sbp ?? "—"}/${reading.dbp ?? "—"}`;
  if (reading.kind === "lungs") {
    if (reading.left === "Normal / Clear" && reading.right === "Normal / Clear") return "Lungs Clear B/L";
    return `Lungs L: ${reading.left || "—"} · R: ${reading.right || "—"}`;
  }
  const names = { hr: "HR", spo2: "SpO2", rr: "RR", glucose: "Glucose", race: "RACE" };
  const value = reading.value ?? "—";
  if (reading.kind === "spo2") return `SpO2 ${value}%`;
  return `${names[reading.kind] || reading.kind} ${value}`;
}

function timeToMinutes(stamp) {
  const m = String(stamp || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function hasOvernightSpan(items) {
  let hasLate = false;
  let hasEarly = false;
  for (const item of items || []) {
    const mins = timeToMinutes(item.time);
    if (mins == null) continue;
    if (mins >= 18 * 60) hasLate = true;
    if (mins < 6 * 60) hasEarly = true;
  }
  return hasLate && hasEarly;
}

function chronoKey(item, overnight) {
  if (typeof item?.ts === "number") return item.ts;
  const mins = timeToMinutes(item?.time);
  if (mins == null) return Number.MAX_SAFE_INTEGER;
  return overnight && mins < 12 * 60 ? mins + 24 * 60 : mins;
}

export function sortChronological(items) {
  const list = (items || []).slice();
  const overnight = hasOvernightSpan(list);
  return list.sort((a, b) => {
    const ka = chronoKey(a, overnight);
    const kb = chronoKey(b, overnight);
    if (ka !== kb) return ka - kb;
    return String(a?.time || "").localeCompare(String(b?.time || ""));
  });
}

export function groupVitals(vitals) {
  const sorted = sortChronological(vitals);
  const groups = [];
  const byTime = new Map();
  for (const reading of sorted) {
    const time = reading.time || "";
    if (!byTime.has(time)) {
      const group = { time, readings: [] };
      byTime.set(time, group);
      groups.push(group);
    }
    byTime.get(time).readings.push(reading);
  }
  return groups;
}

function vitalLines(call) {
  const groups = groupVitals(call.vitals);
  if (!groups.length) return ["—"];
  const lines = [];
  for (const group of groups) {
    lines.push(group.time || "—");
    for (const reading of group.readings) {
      const flag = reading.flag ? `  [${shortFlag(reading.flag)}]` : "";
      lines.push(`  ${vitalLabel(reading)}${flag}`);
    }
  }
  return lines;
}

function interventionLines(call) {
  const items = sortChronological(call.interventions);
  if (!items.length) return ["—"];
  return items.map((item) => {
    const detail = item.detail ? ` — ${item.detail}` : "";
    const warn = item.warning ? ` [${item.warning}]` : "";
    return `${item.time || "—"}  ${item.label}${detail}${warn}`;
  });
}

export function plainText(call) {
  const age = ageLabel(ageFromDob(call.dob));
  return [
    "POCKET PRO CALL NOTES",
    "Reference aid only. Local agency SOP and medical command govern.",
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
    "INTERVENTIONS",
    ...interventionLines(call),
    "",
    "ALLERGIES",
    (call.allergies || []).join(", ") || "—",
    "",
    "MEDICATIONS",
    (call.medications || []).join(", ") || "—",
    "",
    "PAST MEDICAL HISTORY",
    (call.pmh || []).join(", ") || "—",
    "",
  ].join("\n");
}

export function shortFlag(flag) {
  if (!flag) return "";
  if (flag === "NOT AN NJ EMERGENCY THRESHOLD" || flag === "AT OR ABOVE MINIMUM" || flag === "NOT HIGH") return "NORMAL";
  if (flag === "Possible LVO") return "LVO ALERT";
  return flag;
}

function vitalRowsHtml(groups, flagClassFn) {
  if (!groups.length) return `<p class="muted">No vitals recorded.</p>`;
  const rows = [];
  for (const group of groups) {
    for (let i = 0; i < group.readings.length; i += 1) {
      const reading = group.readings[i];
      const cls = flagClassFn ? flagClassFn(reading) : "";
      const label = shortFlag(reading.flag);
      const flagHtml = label
        ? `<span class="vital-flag-pill ${cls}">${escapeHtml(label)}</span>`
        : "—";
      rows.push(`<tr>
        <td class="num">${i === 0 ? escapeHtml(group.time || "—") : ""}</td>
        <td class="num"><strong>${escapeHtml(vitalLabel(reading))}</strong></td>
        <td>${flagHtml}</td>
      </tr>`);
    }
  }
  return `<table class="handoff-table">
    <thead><tr><th>Time</th><th>Reading</th><th>Status</th></tr></thead>
    <tbody>${rows.join("")}</tbody>
  </table>`;
}

function interventionRowsHtml(call) {
  const items = sortChronological(call.interventions);
  if (!items.length) return `<p class="muted">None recorded.</p>`;
  const rows = items.map((item) => `<tr>
    <td class="num">${escapeHtml(item.time || "—")}</td>
    <td><strong>${escapeHtml(item.label)}</strong></td>
    <td>${escapeHtml(item.detail || "—")}</td>
  </tr>`).join("");
  return `<table class="handoff-table">
    <thead><tr><th>Time</th><th>Intervention</th><th>Detail</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

export function handoffHtml(call, flagClassFn) {
  const name = `${call.firstName} ${call.lastName}`.trim() || "Unknown patient";
  const dob = formatDob(call.dob) || "DOB unknown";
  const age = call.dob ? ageLabel(ageFromDob(call.dob)) : "Age unknown";
  const groups = groupVitals(call.vitals);
  const allergies = (call.allergies || []).join(", ") || "None recorded";
  const isNkda = call.allergies?.length === 1 && call.allergies[0] === "NKDA";
  const hasAllergy = Boolean(call.allergies?.length && !isNkda);
  const allergyClass = hasAllergy ? "handoff-allergy-alert" : isNkda ? "handoff-allergy-ok" : "";

  return `<div class="handoff-doc">
    <div class="card handoff-section">
      <div class="handoff-header">
        <h2>Patient &amp; Complaint</h2>
        <span class="kicker num">${escapeHtml(nowStamp())}</span>
      </div>
      <div class="handoff-patient" style="margin-top:6px;">
        <strong>${escapeHtml(name)}</strong>
        <span class="age">${escapeHtml(age)} · ${escapeHtml(dob)}</span>
      </div>
      <p class="handoff-cc">CC: ${escapeHtml(call.cc || "Not entered")}</p>
    </div>

    <div class="card handoff-section">
      <h3>History of Present Illness</h3>
      <p>${escapeHtml(call.hpi || "—")}</p>
    </div>

    <div class="card handoff-section">
      <h3>Vital Signs</h3>
      ${vitalRowsHtml(groups, flagClassFn)}
    </div>

    <div class="card handoff-section">
      <h3>Interventions</h3>
      ${interventionRowsHtml(call)}
    </div>

    <div class="card handoff-section ${allergyClass}">
      <h3>Allergies</h3>
      <p><strong>${escapeHtml(allergies)}</strong></p>
    </div>

    <div class="card handoff-section">
      <h3>Home Medications</h3>
      <p>${escapeHtml((call.medications || []).join(", ") || "None recorded")}</p>
    </div>

    <div class="card handoff-section">
      <h3>Past Medical History</h3>
      <p>${escapeHtml((call.pmh || []).join(", ") || "None recorded")}</p>
    </div>
  </div>`;
}

export function printHtml(call) {
  const name = `${call.firstName} ${call.lastName}`.trim() || "—";
  const age = call.dob ? ageLabel(ageFromDob(call.dob)) : "—";
  const dob = formatDob(call.dob) || "—";
  const groups = groupVitals(call.vitals);
  const vitalHtml = groups.length
    ? `<table class="print-table"><thead><tr><th class="col-time">Time</th><th>Vital</th></tr></thead><tbody>${groups.flatMap((group) =>
      group.readings.map((reading, i) => `<tr><td class="col-time">${i === 0 ? escapeHtml(group.time || "—") : ""}</td><td><strong>${escapeHtml(vitalLabel(reading))}</strong></td></tr>`)
    ).join("")}</tbody></table>`
    : "<p>None recorded</p>";
  const interventions = sortChronological(call.interventions);
  const intHtml = interventions.length
    ? `<table class="print-table"><thead><tr><th class="col-time">Time</th><th>Intervention</th><th>Detail</th></tr></thead><tbody>${interventions.map((item) => `<tr><td class="col-time">${escapeHtml(item.time || "—")}</td><td><strong>${escapeHtml(item.label)}</strong></td><td>${escapeHtml(item.detail || "—")}</td></tr>`).join("")}</tbody></table>`
    : "<p>None recorded</p>";
  return `
    <h1>Call Handoff Notes @ ${escapeHtml(nowStamp())}</h1>
    <p class="print-sub">Reference aid only. Local agency SOP and medical command govern. Patient data stayed on this device.</p>
    <h2>Patient &amp; Chief Complaint</h2>
    <p><strong>${escapeHtml(name)}</strong> · DOB: ${escapeHtml(dob)} · Age: ${escapeHtml(age)}</p>
    <p><strong>Chief complaint:</strong> ${escapeHtml(call.cc || "—")}</p>
    <p><strong>HPI:</strong> ${escapeHtml(call.hpi || "—")}</p>
    <p><strong>Allergies:</strong> ${escapeHtml((call.allergies || []).join(", ") || "—")}</p>
    <p><strong>Medications:</strong> ${escapeHtml((call.medications || []).join(", ") || "—")}</p>
    <p><strong>Past Medical History:</strong> ${escapeHtml((call.pmh || []).join(", ") || "—")}</p>
    <div class="print-split">
      <div class="print-col">
        <h2>Vital Signs</h2>
        ${vitalHtml}
      </div>
      <div class="print-col">
        <h2>Interventions</h2>
        ${intHtml}
      </div>
    </div>
  `;
}

export function printDocumentHtml(call) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Call Handoff Notes</title>
  <style>
    body { margin: 18px; color: #000000; background: #ffffff; font: 11pt/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; }
    h1 { font-size: 15pt; margin: 0 0 2px; }
    .print-sub { font-size: 9pt; color: #333; margin: 0 0 10px; }
    h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.04em; margin: 10px 0 4px; padding-bottom: 2px; border-bottom: 1.5px solid #111; }
    p { margin: 2px 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; font-variant-numeric: tabular-nums; }
    td, th { border: 1px solid #888; padding: 3px 6px; text-align: left; font-size: 9.5pt; vertical-align: top; }
    th { background: #f1f5f9; }
    .print-split { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; margin-top: 6px; }
    .print-col { min-width: 0; }
    .print-col h2 { margin-top: 4px; }
    .col-time { width: 46px; white-space: nowrap; }
    @page { size: letter; margin: 0.45in; }
  </style>
</head>
<body>${printHtml(call)}</body>
</html>`;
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

export async function shareCallNotes(call) {
  const text = plainText(call);
  const titleName = `${call.firstName} ${call.lastName}`.trim();
  const title = titleName ? `Pocket Pro Handoff — ${titleName}` : "Pocket Pro Call Handoff";
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch (err) {
      if (err && err.name === "AbortError") return "cancelled";
    }
  }
  return copyText(text);
}
