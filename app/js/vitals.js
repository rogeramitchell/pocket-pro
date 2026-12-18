export function ageFromDob(dob, now = new Date()) {
  if (!dob) return null;
  const birth = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || birth > now) return null;
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  let days = now.getDate() - birth.getDate();
  if (days < 0) {
    months -= 1;
    const prev = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    days += prev;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalDays = Math.floor((now - birth) / 86400000);
  return { years, months, days, totalDays, totalMonths: years * 12 + months };
}

export function formatDob(iso) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "";
  return `${month}/${day}/${year}`;
}

export function expandYear(raw, now = new Date()) {
  const text = String(raw || "");
  if (text.length === 4) return Number(text);
  if (text.length !== 2) return null;
  const yy = Number(text);
  if (!Number.isInteger(yy)) return null;
  const current = now.getFullYear() % 100;
  return yy <= current ? 2000 + yy : 1900 + yy;
}

export function parseDob(monthRaw, dayRaw, yearRaw, now = new Date()) {
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const year = expandYear(yearRaw, now);
  if (!monthRaw || !dayRaw || year == null) return { error: "Enter month, day, and year." };
  if (month < 1 || month > 12 || day < 1 || day > 31) return { error: "That date is not valid." };
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { error: "That date is not valid." };
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date > today) return { error: "Date of birth cannot be in the future." };
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { iso };
}

export function ageLabel(age) {
  if (!age) return "Age unknown";
  if (age.years >= 1) return age.years === 1 ? "1 year" : `${age.years} years`;
  if (age.totalMonths >= 1) return `${age.totalMonths} mo ${age.days} d`;
  return `${age.totalDays} days`;
}

function bandFor(age, vitals) {
  if (!age) return { kind: "unknown", label: "Enter date of birth to flag ranges" };
  // NJ pediatric definition: day 29 until, not including, the 13th birthday.
  const thirteenth = age.years > 13 || (age.years === 13);
  if (age.years >= 13) {
    return { kind: "adult", label: "Adult reference, age 13 or older", adult: vitals.adult };
  }
  const bands = vitals.pediatricBands;
  const band = bands.find((item) => age.totalDays >= item.minDays && age.totalDays <= item.maxDays) || bands[bands.length - 1];
  return { kind: "pediatric", label: band.label, band, gapNote: band.gapNote || "" };
}

function mark(value, low, high, rangeText) {
  if (value == null || value === "") return { status: "unknown", text: "Not entered", range: rangeText };
  const n = Number(value);
  if (low != null && n < low) return { status: "low", text: "LOW", range: rangeText };
  if (high != null && n > high) return { status: "high", text: "HIGH", range: rangeText };
  return { status: "normal", text: "NORMAL", range: rangeText };
}

export function assessVital(kind, value, age, vitals, extra = {}) {
  const group = bandFor(age, vitals);
  if (kind === "race") {
    const n = Number(value);
    const lvo = n > vitals.race.lvoAbove;
    return {
      status: lvo ? "high" : "normal",
      text: lvo ? "RACE > 5" : "Score",
      range: "RACE 0 to 9. No age range.",
      note: lvo
        ? "Book: RACE > 5, consider a Comprehensive Stroke Center based on local protocol."
        : "Book: if stroke screen is positive, perform RACE. Score > 5: consider a Comprehensive Stroke Center.",
    };
  }
  if (kind === "spo2") {
    const n = Number(value);
    if (n >= vitals.spo2.normalMin) return { status: "normal", text: "NORMAL", range: "NJ table: 94% or higher", note: "COPD and some pediatric cardiac patients have a lower book oxygen target." };
    if (n >= vitals.spo2.mildLowMin) return { status: "low", text: "LOW", range: "NJ table: 90-93% mild hypoxia", note: "" };
    return { status: "low", text: "LOW", range: "NJ table: under 90% moderate to severe hypoxia", note: "" };
  }
  if (kind === "glucose") {
    const n = Number(value);
    if (n < vitals.glucose.njLowBelow) return { status: "low", text: "LOW", range: "NJ hypoglycemic emergency: under 60", note: "The book has no normal glucose range." };
    if (n >= vitals.glucose.njHighAtOrAbove) return { status: "high", text: "HIGH", range: "NJ hyperglycemic emergency threshold: 250 or higher, with symptoms", note: "The book has no normal glucose range. Symptoms are also required for the emergency definition." };
    return { status: "normal", text: "NOT AN NJ EMERGENCY THRESHOLD", range: "60 to 249. Book has no normal range.", note: "" };
  }
  if (group.kind === "unknown") {
    return { status: "unknown", text: "NO AGE", range: group.label, note: "" };
  }
  if (group.kind === "pediatric") {
    const band = group.band;
    if (kind === "hr") return { ...mark(value, band.hr[0], band.hr[1], `${band.label}: HR ${band.hr[0]}-${band.hr[1]}`), note: group.gapNote };
    if (kind === "rr") return { ...mark(value, band.rr[0], band.rr[1], `${band.label}: RR ${band.rr[0]}-${band.rr[1]}`), note: group.gapNote };
    if (kind === "sbp") {
      const n = Number(value);
      if (n < band.sbpMin) return { status: "low", text: "LOW", range: `${band.label}: SBP above ${band.sbpMin}`, note: "NJ table gives a systolic minimum only. No pediatric high limit is printed." };
      return { status: "normal", text: "AT OR ABOVE MINIMUM", range: `${band.label}: SBP above ${band.sbpMin}`, note: "NJ table gives a systolic minimum only. No pediatric high limit is printed." };
    }
    if (kind === "dbp") return { status: "unknown", text: "NO RANGE", range: "NJ book has no pediatric diastolic range", note: "" };
  }
  const adult = vitals.adult;
  if (kind === "hr") return mark(value, adult.hr[0], adult.hr[1], "Adult reference HR 60-100. NJ book has no adult table.");
  if (kind === "rr") return mark(value, adult.rr[0], adult.rr[1], "Adult reference RR 12-20. NJ book has no adult RR table.");
  if (kind === "sbp") {
    const n = Number(value);
    if (n < adult.sbpHypotensionBelow) return { status: "low", text: "LOW", range: "NJ protocols use SBP under 90 as hypotension. CDC normal is under 120.", note: "" };
    if (n >= adult.sbpNormalMaxExclusive) return { status: "high", text: "HIGH", range: "CDC normal systolic is under 120. A single reading is not a diagnosis.", note: "" };
    return { status: "normal", text: "NORMAL", range: "CDC normal systolic is under 120.", note: "" };
  }
  if (kind === "dbp") {
    const n = Number(value);
    if (n >= adult.dbpNormalMaxExclusive) return { status: "high", text: "HIGH", range: "CDC normal diastolic is under 80.", note: "NJ book has no adult diastolic low threshold." };
    return { status: "normal", text: "NOT HIGH", range: "CDC normal diastolic is under 80. NJ book has no adult diastolic low threshold.", note: "" };
  }
  return { status: "unknown", text: "", range: "", note: "" };
}

export function nowStamp(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}
