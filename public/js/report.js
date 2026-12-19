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
      const flag = reading.flag ? `  [${shortFlag(reading.flag)}]` : "";
      lines.push(`  ${vitalLabel(reading)}${flag}`);
    }
  }
  return lines;
}

function interventionLines(call) {
  const items = (call.interventions || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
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
  const items = (call.interventions || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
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
      <h3>Past Medical History</h3>
      <p>${escapeHtml((call.pmh || []).join(", ") || "None recorded")}</p>
    </div>

    <div class="card handoff-section">
      <h3>Home Medications</h3>
      <p>${escapeHtml((call.medications || []).join(", ") || "None recorded")}</p>
    </div>
  </div>`;
}

export function printHtml(call) {
  const name = `${call.firstName} ${call.lastName}`.trim() || "—";
  const age = call.dob ? ageLabel(ageFromDob(call.dob)) : "—";
  const dob = formatDob(call.dob) || "—";
  const groups = groupVitals(call.vitals);
  const vitalHtml = groups.length
    ? `<table><thead><tr><th>Time</th><th>Vital</th><th>Status</th><th>Reference</th></tr></thead><tbody>${groups.flatMap((group) =>
      group.readings.map((reading, i) => `<tr><td>${i === 0 ? escapeHtml(group.time || "—") : ""}</td><td><strong>${escapeHtml(vitalLabel(reading))}</strong></td><td>${escapeHtml(shortFlag(reading.flag) || "—")}</td><td>${escapeHtml(reading.range || "")}</td></tr>`)
    ).join("")}</tbody></table>`
    : "<p>None recorded</p>";
  const interventions = (call.interventions || []).slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const intHtml = interventions.length
    ? `<table><thead><tr><th>Time</th><th>Intervention</th><th>Detail</th></tr></thead><tbody>${interventions.map((item) => `<tr><td>${escapeHtml(item.time || "—")}</td><td><strong>${escapeHtml(item.label)}</strong></td><td>${escapeHtml(item.detail || "—")}</td></tr>`).join("")}</tbody></table>`
    : "<p>None recorded</p>";
  return `
    <h1>Pocket Pro — Call Handoff Notes</h1>
    <p class="print-sub">Generated ${escapeHtml(nowStamp())} · Reference aid only. Local agency SOP and medical command govern. Patient data stayed on this device.</p>
    <h2>Patient &amp; Chief Complaint</h2>
    <p><strong>${escapeHtml(name)}</strong> · DOB: ${escapeHtml(dob)} · Age: ${escapeHtml(age)}</p>
    <p><strong>Chief complaint:</strong> ${escapeHtml(call.cc || "—")}</p>
    <h2>HPI</h2>
    <p>${escapeHtml(call.hpi || "—")}</p>
    <h2>Vital Signs</h2>
    ${vitalHtml}
    <h2>Interventions</h2>
    ${intHtml}
    <h2>Allergies</h2>
    <p><strong>${escapeHtml((call.allergies || []).join(", ") || "—")}</strong></p>
    <h2>Past Medical History</h2>
    <p>${escapeHtml((call.pmh || []).join(", ") || "—")}</p>
    <h2>Medications</h2>
    <p>${escapeHtml((call.medications || []).join(", ") || "—")}</p>
  `;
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
