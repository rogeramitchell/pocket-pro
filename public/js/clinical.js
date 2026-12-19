import { ageFromDob } from "./vitals.js";
import { groupVitals } from "./report.js";

/** Match a logged medication string (e.g. "Vyvanse (lisdexamfetamine)") to a catalog entry. */
export function findMedicationRecord(entry, bundle) {
  const meds = bundle?.medications || [];
  const raw = String(entry || "").trim();
  if (!raw || raw === "None") return null;
  const lower = raw.toLowerCase();

  // "Brand (generic)" -> extract generic inside parens, or "generic (brands)" -> prefix before parens
  const parenMatch = raw.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (parenMatch) {
    const left = parenMatch[1].trim().toLowerCase();
    const right = parenMatch[2].trim().toLowerCase();
    const byRight = meds.find((m) => m.generic.toLowerCase() === right);
    if (byRight) return byRight;
    const byLeft = meds.find((m) => m.generic.toLowerCase() === left);
    if (byLeft) return byLeft;
  }

  return meds.find((m) => {
    if (m.generic.toLowerCase() === lower) return true;
    if ((m.aliases || []).some((a) => a.toLowerCase() === lower)) return true;
    if ((m.brands || []).some((b) => b.toLowerCase() === lower)) return true;
    return false;
  }) || null;
}

/** Return linked conditions from logged home meds that are not yet in patient PMH. */
export function unaddedConditionsFromMeds(call, bundle) {
  const existing = new Set(
    (call.pmh || [])
      .filter((item) => item && item !== "None")
      .map((item) => item.toLowerCase())
  );
  const out = [];
  const seen = new Set();
  for (const entry of call.medications || []) {
    if (!entry || entry === "None") continue;
    const record = findMedicationRecord(entry, bundle);
    if (!record) continue;
    for (const cond of record.conditions || []) {
      const key = cond.toLowerCase();
      if (existing.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(cond);
    }
  }
  return out;
}

export function findConditionRecord(name, bundle) {
  const lower = String(name || "").trim().toLowerCase();
  if (!lower) return null;
  return (bundle?.conditions || []).find(
    (c) => c.canonical.toLowerCase() === lower || (c.synonyms || []).some((s) => s.toLowerCase() === lower)
  ) || null;
}

const CONDITION_PROTOCOL_MAP = [
  { match: ["asthma"], ids: ["2.4A", "2.4P-asthma"] },
  { match: ["copd", "emphysema", "chronic bronchitis"], ids: ["2.4A", "5.3"] },
  { match: ["heart failure", "chf", "pulmonary edema"], ids: ["3.3", "5.3", "3.0"] },
  { match: ["coronary", "angina", "stent", "acs"], ids: ["3.0", "3.3"] },
  { match: ["hypertension", "pulmonary hypertension"], ids: ["3.0", "2.23"] },
  { match: ["stroke", "tia", "cva"], ids: ["2.23"] },
  { match: ["seizure", "epilepsy"], ids: ["2.19A", "2.19P"] },
  { match: ["diabetes", "hypoglycemia", "hyperglycemia"], ids: ["2.8A", "2.7A"] },
  { match: ["anaphylaxis", "allergy"], ids: ["2.2A-ana", "2.2A"] },
  { match: ["opioid", "overdose", "poisoning"], ids: ["2.18A", "2.18P"] },
  { match: ["adrenal"], ids: ["2.1"] },
  { match: ["bleed", "anticoagulant"], ids: ["6.7"] },
  { match: ["bradycardia"], ids: ["3.1A", "3.1P"] },
  { match: ["tachycardia", "atrial fibrillation", "svt"], ids: ["3.5A", "3.5P"] },
];

export function protocolsForCondition(conditionName, bundle) {
  const lower = String(conditionName || "").toLowerCase();
  const ids = new Set();
  for (const rule of CONDITION_PROTOCOL_MAP) {
    if (rule.match.some((term) => lower.includes(term))) {
      for (const id of rule.ids) ids.add(id);
    }
  }
  const all = bundle?.protocols || [];
  return [...ids].map((id) => all.find((p) => p.id === id)).filter(Boolean);
}

/** Return the chronologically latest vital reading of the given kind. */
export function latestVital(call, kind) {
  const groups = groupVitals(call?.vitals || []);
  let latest = null;
  for (const group of groups) {
    for (const reading of group.readings) {
      if (reading.kind === kind) latest = reading;
    }
  }
  return latest;
}

function hasAnyTerm(list, terms) {
  return (list || []).some((item) => {
    if (!item || item === "None" || item === "NKDA") return false;
    const lower = item.toLowerCase();
    return terms.some((t) => lower.includes(t));
  });
}

function matchedHomeMeds(call, bundle, targetGenerics) {
  const matches = [];
  for (const entry of call?.medications || []) {
    if (!entry || entry === "None") continue;
    const rec = findMedicationRecord(entry, bundle);
    const generic = rec?.generic?.toLowerCase() || "";
    const lower = entry.toLowerCase();
    if (targetGenerics.some((g) => generic === g || lower.includes(g))) {
      matches.push({ entry, generic: rec?.generic || entry });
    }
  }
  return matches;
}

export function countInterventions(call, kind) {
  return (call?.interventions || []).filter((item) => item.kind === kind).length;
}

export const INTERVENTION_GROUPS = [
  { id: "airway", label: "Airway" },
  { id: "oxygen", label: "Oxygen" },
  { id: "med", label: "Medications" },
];

export const INTERVENTION_CATALOG = [
  {
    kind: "opa",
    group: "airway",
    label: "OPA",
    short: "OPA",
    presets: ["Placed (size measured)", "Removed (gag reflex)"],
  },
  {
    kind: "npa",
    group: "airway",
    label: "NPA",
    short: "NPA",
    presets: ["Right nostril", "Left nostril"],
  },
  {
    kind: "nc",
    group: "oxygen",
    label: "Nasal cannula",
    short: "NC",
    presets: ["2 L/min", "4 L/min", "6 L/min"],
  },
  {
    kind: "nrb",
    group: "oxygen",
    label: "NRB",
    short: "NRB",
    presets: ["12 L/min", "15 L/min"],
  },
  {
    kind: "cpap",
    group: "oxygen",
    label: "CPAP",
    short: "CPAP",
    presets: ["5 cm H2O", "7.5 cm H2O", "10 cm H2O"],
  },
  {
    kind: "bvm",
    group: "oxygen",
    label: "BVM",
    short: "BVM",
    presets: ["15 L/min (100% O2)", "With OPA/NPA"],
  },
  {
    kind: "trach",
    group: "oxygen",
    label: "Trach",
    short: "Trach",
    presets: ["High-flow O2", "BVM 100%", "Suctioned"],
  },
  {
    kind: "epinephrine",
    group: "med",
    label: "Epinephrine auto-injector",
    short: "Epi IM",
    presets: ["0.3 mg IM (Adult)", "0.15 mg IM (Peds 15-30 kg)", "0.3 mg IM (Peds >= 30 kg)"],
  },
  {
    kind: "glucose",
    group: "med",
    label: "Oral glucose",
    short: "Glucose",
    presets: ["1 tube PO", "2 tubes PO", "0.5 g/kg PO (Peds)"],
  },
  {
    kind: "aspirin",
    group: "med",
    label: "Aspirin",
    short: "Aspirin",
    presets: ["324 mg chewable (4x81 mg)", "243 mg remainder (81 mg prior)"],
  },
  {
    kind: "naloxone",
    group: "med",
    label: "Naloxone",
    short: "Naloxone",
    presets: ["4 mg IN (nasal spray)", "2 mg IN (1 mg/nostril atomizer)"],
  },
  {
    kind: "albuterol",
    group: "med",
    label: "Albuterol (neb)",
    short: "Albuterol",
    presets: ["2.5 mg nebulized"],
  },
  {
    kind: "mdi",
    group: "med",
    label: "Own MDI",
    short: "Own MDI",
    presets: ["Prescribed puffs assisted"],
  },
  {
    kind: "nitroglycerin",
    group: "med",
    label: "Own nitroglycerin",
    short: "Own NTG",
    presets: ["1 dose SL (0.4 mg)"],
  },
];

export function interventionDef(kind) {
  return INTERVENTION_CATALOG.find((item) => item.kind === kind) || null;
}

/**
 * Evaluate live call-aware readiness for a BLS medication or intervention.
 * status: "ok" (green) | "caution" (yellow) | "warn" (orange) | "hold" (red)
 */
export function evaluateInterventionReadiness(kind, call, bundle, band = "adult") {
  const bp = latestVital(call, "bp");
  const sbp = bp && bp.sbp != null ? Number(bp.sbp) : null;
  const dbp = bp && bp.dbp != null && bp.dbp !== "Palp" ? Number(bp.dbp) : null;
  const glucoseReading = latestVital(call, "glucose");
  const bg = glucoseReading && glucoseReading.value != null ? Number(glucoseReading.value) : null;
  const age = ageFromDob(call?.dob);
  const isPeds = age ? age.years < 13 : band === "peds";

  if (kind === "nitroglycerin") {
    const doses = countInterventions(call, "nitroglycerin");
    const remaining = Math.max(0, 3 - doses);
    const reasons = [];
    let status = "ok";

    const pde24 = matchedHomeMeds(call, bundle, ["sildenafil", "vardenafil"]);
    const pde48 = matchedHomeMeds(call, bundle, ["tadalafil"]);
    const prost = matchedHomeMeds(call, bundle, ["epoprostenol", "treprostinil", "iloprost", "selexipag"]);
    if (pde24.length) {
      status = "hold";
      reasons.push(`Hold if ${pde24[0].entry} used within 24h`);
    }
    if (pde48.length) {
      status = "hold";
      reasons.push(`Hold if ${pde48[0].entry} used within 48h`);
    }
    if (prost.length) {
      status = "hold";
      reasons.push(`Avoid: IV prostacyclin (${prost[0].entry})`);
    }
    if (doses >= 3) {
      status = "hold";
      reasons.push("Max 3 doses reached");
    }
    if (sbp == null) {
      if (status !== "hold") status = "warn";
      reasons.push("BP needed before assisting (SBP >= 100)");
    } else if (sbp < 100) {
      status = "hold";
      reasons.push(`Hold: SBP ${sbp} < 100`);
    }

    if (!reasons.length) {
      const remLabel = remaining === 1 ? "1 dose remaining" : `${remaining} of 3 doses left`;
      return { status: "ok", badge: "OK", message: `SBP ${sbp} >= 100 · ${remLabel}`, remaining, max: 3 };
    }
    const remNote = doses < 3 ? ` · ${remaining} of 3 left` : "";
    return { status, badge: status === "hold" ? "HOLD" : "BP NEEDED", message: `${reasons.join(" · ")}${remNote}`, remaining, max: 3 };
  }

  if (kind === "albuterol" || kind === "mdi") {
    const doses = countInterventions(call, "albuterol") + countInterventions(call, "mdi");
    const remaining = Math.max(0, 3 - doses);
    const reasons = [];
    let status = "ok";

    if (hasAnyTerm(call?.allergies, ["albuterol", "levalbuterol", "proair", "ventolin", "xopenex"])) {
      status = "hold";
      reasons.push("Albuterol allergy logged");
    }
    if (doses >= 3) {
      status = "hold";
      reasons.push("Max 3 doses reached — Medical Command");
    }
    if (dbp != null && dbp > 120) {
      status = "hold";
      reasons.push(`DBP ${dbp} > 120 — Medical Command required`);
    }
    if (hasAnyTerm(call?.pmh, ["chf", "heart failure", "pulmonary edema"])) {
      if (status === "ok") status = "warn";
      reasons.push("CHF in PMH — Medical Command caution");
    }
    if (dbp == null && status === "ok") {
      status = "caution";
      reasons.push("No DBP logged (hold if > 120)");
    }
    const remLabel = remaining === 1 ? "1 dose remaining" : `${remaining} of 3 doses left`;
    if (!reasons.length) {
      return { status: "ok", badge: "OK", message: `DBP ${dbp} <= 120 · ${remLabel}`, remaining, max: 3 };
    }
    return {
      status,
      badge: status === "hold" ? "HOLD / CMD" : status === "warn" ? "CAUTION" : "CHECK BP",
      message: `${reasons.join(" · ")} · ${remLabel}`,
      remaining,
      max: 3,
    };
  }

  if (kind === "aspirin") {
    const doses = countInterventions(call, "aspirin");
    if (hasAnyTerm(call?.allergies, ["aspirin", "asa", "nsaid", "ibuprofen", "naproxen", "salicylate"])) {
      return { status: "hold", badge: "HOLD", message: "ASA/NSAID allergy logged", remaining: 0, max: 1 };
    }
    if (doses >= 1) {
      return { status: "caution", badge: "GIVEN", message: "Aspirin already logged for this call", remaining: 0, max: 1 };
    }
    if (hasAnyTerm(call?.pmh, ["gi bleed", "bleeding", "ulcer", "hemophilia"])) {
      return { status: "warn", badge: "CAUTION", message: "Bleed risk in PMH — confirm no active bleeding", remaining: 1, max: 1 };
    }
    return { status: "ok", badge: "OK", message: "324 mg chewable (or 243 mg if 81 mg taken)", remaining: 1, max: 1 };
  }

  if (kind === "glucose") {
    if (bg == null) {
      return { status: "caution", badge: "CHECK BG", message: "Glucose not logged — verify alert & able to swallow" };
    }
    if (bg < 60) {
      return { status: "ok", badge: "BG < 60", message: `Glucose ${bg} mg/dL — confirm alert & able to swallow` };
    }
    return { status: "warn", badge: `BG ${bg}`, message: `Glucose ${bg} (>= 60) — confirm symptoms, alert & swallow` };
  }

  if (kind === "epinephrine") {
    const doses = countInterventions(call, "epinephrine");
    const doseGuide = isPeds
      ? "Peds: 15-30 kg = 0.15 mg · >= 30 kg = 0.3 mg (< 15 kg: Command)"
      : "Adult: 0.3 mg IM anterolateral thigh";
    if (doses >= 1) {
      return { status: "warn", badge: "REPEAT: CMD", message: `${doses} dose given — Repeat dose requires Medical Command` };
    }
    return { status: "ok", badge: isPeds ? "PEDS" : "ADULT", message: doseGuide };
  }

  if (kind === "naloxone") {
    const doses = countInterventions(call, "naloxone");
    const remaining = Math.max(0, 2 - doses);
    if (doses >= 2) {
      return { status: "warn", badge: "2 GIVEN", message: "Overdose max 2 doses reached — Ventilate & Medical Command", remaining: 0, max: 2 };
    }
    return { status: "caution", badge: `${remaining}/2 LEFT`, message: `Ventilate first & between doses · ${remaining} of 2 left`, remaining, max: 2 };
  }

  if (kind === "cpap") {
    if (sbp == null) {
      return { status: "caution", badge: "BP REQ", message: "BP required before CPAP (SBP >= 100)" };
    }
    if (sbp < 100) {
      return { status: "hold", badge: "HOLD", message: `Contraindicated: SBP ${sbp} < 100 mmHg` };
    }
    return { status: "ok", badge: "OK", message: `SBP ${sbp} >= 100 · Adjust 5-10 cm H2O` };
  }

  return { status: "ok", badge: "READY", message: "" };
}

/** Map a protocol's BLS med ID to loggable intervention kinds. */
export function interventionKindsForMed(medId) {
  if (medId === "albuterol") return ["albuterol", "mdi"];
  if (medId === "oxygen") return ["nc", "nrb", "cpap", "bvm"];
  if (["aspirin", "nitroglycerin", "epinephrine", "naloxone", "glucose"].includes(medId)) return [medId];
  return [];
}

/** Extra airway/O2 interventions surfaced on key respiratory/cardiac protocols. */
export function protocolExtraInterventions(protocolId) {
  if (protocolId === "5.3" || protocolId === "3.3") return ["cpap"];
  if (protocolId === "5.9") return ["trach", "bvm"];
  if (protocolId === "5.1A" || protocolId === "5.1P") return ["opa", "npa", "bvm", "nrb"];
  if (protocolId === "3.2A" || protocolId === "3.2P") return ["bvm", "opa", "npa"];
  return [];
}

/** Compute home-med cautions for the Home Medication Quick Reference view. */
export function homeMedCautions(record, call, bundle) {
  const cautions = [];
  if (!record) return cautions;
  const g = record.generic.toLowerCase();
  if (g === "sildenafil" || g === "vardenafil") {
    cautions.push({ status: "hold", text: "Contraindicates nitroglycerin if used within 24 hours." });
  } else if (g === "tadalafil") {
    cautions.push({ status: "hold", text: "Contraindicates nitroglycerin if used within 48 hours." });
  } else if (["epoprostenol", "treprostinil", "iloprost", "selexipag"].includes(g)) {
    cautions.push({ status: "hold", text: "Pulmonary hypertension prostacyclin — avoid nitroglycerin." });
  } else if (g === "albuterol" || g === "levalbuterol") {
    const alb = evaluateInterventionReadiness("albuterol", call, bundle);
    cautions.push({ status: alb.status, text: `BLS Albuterol status: ${alb.message}` });
  } else if (g === "nitroglycerin") {
    const ntg = evaluateInterventionReadiness("nitroglycerin", call, bundle);
    cautions.push({ status: ntg.status, text: `Own NTG status: ${ntg.message}` });
  } else if (g === "aspirin") {
    const asa = evaluateInterventionReadiness("aspirin", call, bundle);
    cautions.push({ status: asa.status, text: `BLS Aspirin status: ${asa.message}` });
  }
  return cautions;
}
