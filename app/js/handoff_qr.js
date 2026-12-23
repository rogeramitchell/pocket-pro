import { qrcode } from "./vendor/qrcode.js";
import jsQR from "./vendor/jsqr.js";
import { emptyCall, newReadingId } from "./storage.js";
import { assessLungs, assessVital } from "./vitals.js";

const EXPIRY_MS = 15 * 60 * 1000;

export function isCallEmpty(call) {
  if (!call) return true;
  if (String(call.firstName || "").trim()) return false;
  if (String(call.lastName || "").trim()) return false;
  if (String(call.dob || "").trim()) return false;
  if (call.dobDraft && (call.dobDraft.m || call.dobDraft.d || call.dobDraft.y)) return false;
  if (String(call.cc || "").trim()) return false;
  if (String(call.hpi || "").trim()) return false;
  if ((call.vitals || []).length > 0) return false;
  if ((call.interventions || []).length > 0) return false;
  if ((call.pmh || []).length > 0) return false;
  if ((call.medications || []).length > 0) return false;
  if ((call.allergies || []).length > 0) return false;
  return true;
}

function toBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function compressString(text) {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === "function") {
    try {
      const cs = new CompressionStream("deflate-raw");
      const writer = cs.writable.getWriter();
      writer.write(raw);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      const compressed = new Uint8Array(buf);
      if (compressed.length < raw.length) {
        return `z.${toBase64Url(compressed)}`;
      }
    } catch {
      // Fall through to uncompressed encoding.
    }
  }
  return `u.${toBase64Url(raw)}`;
}

async function decompressToken(token) {
  const rawToken = String(token || "").trim();
  if (rawToken.startsWith("z.")) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("Compressed QR requires a modern browser.");
    }
    const bytes = fromBase64Url(rawToken.slice(2));
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder().decode(buf);
  }
  if (rawToken.startsWith("u.")) {
    return new TextDecoder().decode(fromBase64Url(rawToken.slice(2)));
  }
  throw new Error("Unrecognized QR format.");
}

function compactVital(r) {
  const ts = typeof r.ts === "number" ? Math.round(r.ts / 1000) : undefined;
  if (r.kind === "bp") return ["bp", r.time || "", r.sbp ?? null, r.dbp ?? null, r.flag || "", r.status || "", ts];
  if (r.kind === "lungs") return ["lungs", r.time || "", r.left || "", r.right || "", r.flag || "", r.status || "", ts];
  if (r.kind === "race") return ["race", r.time || "", r.value ?? 0, r.items || {}, r.flag || "", r.status || "", ts];
  return [r.kind, r.time || "", r.value ?? null, r.flag || "", r.status || "", ts];
}

function expandVital(arr) {
  if (!Array.isArray(arr) || !arr.length) return null;
  const [kind, time] = arr;
  if (kind === "bp") {
    const [, , sbp, dbp, flag, status, tsSec] = arr;
    return {
      id: newReadingId(),
      time: time || "",
      ts: typeof tsSec === "number" ? tsSec * 1000 : undefined,
      kind: "bp",
      sbp,
      dbp,
      flag: flag || "",
      status: status || "",
      range: "",
    };
  }
  if (kind === "lungs") {
    const [, , left, right, flag, status, tsSec] = arr;
    const assessed = assessLungs(left, right);
    return {
      id: newReadingId(),
      time: time || "",
      ts: typeof tsSec === "number" ? tsSec * 1000 : undefined,
      kind: "lungs",
      left: left || "",
      right: right || "",
      flag: flag || assessed?.text || "",
      status: status || assessed?.status || "",
      range: assessed?.range || "",
    };
  }
  if (kind === "race") {
    const [, , value, items, flag, status, tsSec] = arr;
    return {
      id: newReadingId(),
      time: time || "",
      ts: typeof tsSec === "number" ? tsSec * 1000 : undefined,
      kind: "race",
      value: Number(value || 0),
      items: items || {},
      flag: flag || "",
      status: status || "",
      range: "",
    };
  }
  const [, , value, flag, status, tsSec] = arr;
  return {
    id: newReadingId(),
    time: time || "",
    ts: typeof tsSec === "number" ? tsSec * 1000 : undefined,
    kind,
    value,
    flag: flag || "",
    status: status || "",
    range: "",
  };
}

function compactIntervention(item) {
  const ts = typeof item.ts === "number" ? Math.round(item.ts / 1000) : undefined;
  return [item.time || "", item.group || "", item.kind || "", item.label || "", item.short || "", item.detail || "", item.status || "", item.warning || "", ts];
}

function expandIntervention(arr) {
  if (!Array.isArray(arr) || arr.length < 4) return null;
  const [time, group, kind, label, short, detail, status, warning, tsSec] = arr;
  return {
    id: newReadingId(),
    time: time || "",
    ts: typeof tsSec === "number" ? tsSec * 1000 : undefined,
    group: group || "",
    kind: kind || "",
    label: label || "",
    short: short || "",
    detail: detail || "",
    status: status || "ok",
    warning: warning || "",
  };
}

/** Build an ephemeral, expiring handoff QR payload URL for the current call. */
export async function encodeCallQrPayload(call) {
  const exp = Date.now() + EXPIRY_MS;
  const payload = {
    v: 1,
    exp,
    ...(call.firstName ? { f: call.firstName } : {}),
    ...(call.lastName ? { l: call.lastName } : {}),
    ...(call.dob ? { d: call.dob } : {}),
    ...(call.cc ? { c: call.cc } : {}),
    ...(call.hpi ? { h: call.hpi } : {}),
    ...(call.vitals?.length ? { vt: call.vitals.map(compactVital) } : {}),
    ...(call.interventions?.length ? { iv: call.interventions.map(compactIntervention) } : {}),
    ...(call.pmh?.length ? { p: call.pmh } : {}),
    ...(call.medications?.length ? { m: call.medications } : {}),
    ...(call.allergies?.length ? { a: call.allergies } : {}),
  };
  const token = await compressString(JSON.stringify(payload));
  const base = window.location.origin && window.location.origin !== "null"
    ? `${window.location.origin}${window.location.pathname}`
    : "PP1:";
  const text = base === "PP1:" ? `PP1:${token}` : `${base}#handoff=${token}`;
  return { text, token, exp };
}

/** Extract token from a full URL (#handoff=...), PP1:..., or bare token. */
export function extractHandoffToken(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const hashIdx = text.indexOf("#handoff=");
  if (hashIdx >= 0) return text.slice(hashIdx + 9).split("&")[0].trim();
  if (text.startsWith("PP1:")) return text.slice(4).trim();
  if (text.startsWith("z.") || text.startsWith("u.")) return text;
  return "";
}

/** Decode and validate a handoff token into a fresh local call object. */
export async function decodeCallQrPayload(raw, vitalsRef) {
  const token = extractHandoffToken(raw);
  if (!token) throw new Error("Not a Pocket Pro handoff QR code.");
  const json = await decompressToken(token);
  const data = JSON.parse(json);
  if (!data || data.v !== 1) throw new Error("Unsupported handoff version.");
  if (typeof data.exp === "number" && Date.now() > data.exp) {
    throw new Error("This handoff QR code expired (15-minute limit).");
  }
  const call = emptyCall();
  call.firstName = String(data.f || "");
  call.lastName = String(data.l || "");
  call.dob = String(data.d || "");
  call.cc = String(data.c || "");
  call.hpi = String(data.h || "");
  call.pmh = Array.isArray(data.p) ? data.p.map(String) : [];
  call.medications = Array.isArray(data.m)
    ? data.m.map(String).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    : [];
  call.allergies = Array.isArray(data.a) ? data.a.map(String) : [];
  call.vitals = (Array.isArray(data.vt) ? data.vt.map(expandVital).filter(Boolean) : []).map((r) => {
    if (vitalsRef && !r.range && r.kind !== "lungs") {
      if (r.kind === "bp") {
        const s = r.sbp != null ? assessVital("sbp", r.sbp, null, vitalsRef) : null;
        r.range = s?.range || "";
      } else if (r.value != null) {
        r.range = assessVital(r.kind, r.value, null, vitalsRef).range || "";
      }
    }
    return r;
  });
  call.interventions = Array.isArray(data.iv) ? data.iv.map(expandIntervention).filter(Boolean) : [];
  return { call, exp: data.exp || null };
}

/** Generate a crisp black-on-white SVG QR code with a 4-module quiet zone. */
export function qrSvg(text) {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  const size = count + quiet * 2;
  const parts = [];
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.isDark(r, c)) {
        parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="qr-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Call handoff QR code" shape-rendering="crispEdges">
    <rect width="${size}" height="${size}" fill="#ffffff"/>
    <path d="${parts.join("")}" fill="#000000"/>
  </svg>`;
}

/** Decode a QR code from an ImageData buffer using jsQR. */
export function decodeImageDataQr(imageData) {
  const hit = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "attemptBoth" });
  return hit ? hit.data : null;
}

/** Decode a QR code from an uploaded image File/Blob. */
export async function decodeQrFromImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image."));
      el.src = url;
    });
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    const data = decodeImageDataQr(ctx.getImageData(0, 0, w, h));
    if (!data) throw new Error("No QR code found in image.");
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}
