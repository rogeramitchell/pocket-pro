const SVG_START = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">`;

const PATHS = {
  // 9 dispatch categories
  cardiac: `<path d="M12 20.5s-7.5-4.7-9.2-9.2C1.6 8 3.6 4.5 7 4.5c2 0 3.7 1.1 5 2.8 1.3-1.7 3-2.8 5-2.8 3.4 0 5.4 3.5 4.2 6.8C19.5 15.8 12 20.5 12 20.5Z"/><path d="M6.5 11.5h2.2l1.3-2.5 2 5 1.5-2.5h4"/>`,
  respiratory: `<path d="M12 3v7"/><path d="M12 9c-2 0-3.5-1.5-5-1.5-2.8 0-4.5 3.3-4.5 7.5 0 3 1.4 4.5 3.5 4.5 2.2 0 3.5-1.2 4-3.5V10"/><path d="M12 9c2 0 3.5-1.5 5-1.5 2.8 0 4.5 3.3 4.5 7.5 0 3 1.4 4.5 3.5 4.5-2.2 0-3.5-1.2-4-3.5V10"/>`,
  allergic: `<path d="M12 3l7 3v5.5c0 4.5-3 8.1-7 9.5-4-1.4-7-5-7-9.5V6l7-3Z"/><path d="M12 8.5v4.5"/><circle cx="12" cy="16" r="0.6" fill="currentColor"/>`,
  altered: `<path d="M9.5 4.5A3.5 3.5 0 0 0 6 8a3 3 0 0 0-2 2.8 3 3 0 0 0 1.4 2.5A3.5 3.5 0 0 0 8.5 19H11V4.5h-1.5Z"/><path d="M14.5 4.5A3.5 3.5 0 0 1 18 8a3 3 0 0 1 2 2.8 3 3 0 0 1-1.4 2.5 3.5 3.5 0 0 1-3.1 5.7H13V4.5h1.5Z"/><path d="M12 4.5V19"/>`,
  psych: `<path d="M10.5 13.5l3-3"/><rect x="4.5" y="9" width="15" height="6" rx="3" transform="rotate(-45 12 12)"/><path d="M16.5 4.5l1.5 1.5"/>`,
  sick: `<path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z"/><circle cx="12" cy="17.5" r="1.4"/><path d="M12 9v7"/>`,
  trauma: `<rect x="4.5" y="9" width="15" height="6" rx="2.5" transform="rotate(-45 12 12)"/><path d="M10 10l4 4"/><path d="M14 10l-4 4"/>`,
  environmental: `<circle cx="12" cy="12" r="3.5"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>`,
  ob: `<circle cx="12" cy="7" r="3"/><path d="M6.5 20a5.5 5.5 0 0 1 11 0"/><path d="M12 14.5c-.8-1-2.5-.8-2.5.7 0 1.3 2.5 2.8 2.5 2.8s2.5-1.5 2.5-2.8c0-1.5-1.7-1.7-2.5-.7Z"/>`,

  // Navigation & actions
  back: `<path d="M15 18l-6-6 6-6"/>`,
  home: `<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/>`,
  protocols: `<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>`,
  call: `<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4"/><path d="M8 12h2l1.2-2.2 1.6 4.4 1.2-2.2H16"/>`,
  patient: `<circle cx="12" cy="8" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/>`,
  complaint: `<path d="M6 3.5h9l4 4V20.5H6z"/><path d="M15 3.5v4h4"/><path d="M9 12h6M9 16h4"/>`,
  vitals: `<path d="M3 12h4l2.5-6 3.5 12 2.5-6H21"/>`,
  pmh: `<path d="M4 6.5A2 2 0 0 1 6 4.5h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-11Z"/><path d="M12 10.5v5M9.5 13h5"/>`,
  meds: `<rect x="5" y="9" width="14" height="6" rx="3" transform="rotate(-45 12 12)"/><path d="M9.8 9.8l4.4 4.4"/>`,
  print: `<path d="M7 8V3.5h10V8"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/><circle cx="16.5" cy="11" r="0.7" fill="currentColor"/>`,
  share: `<path d="M12 3v12"/><path d="M7.5 7.5 12 3l4.5 4.5"/><path d="M5 13.5v5.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-5.5"/>`,
  copy: `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 4 2.5h9.5A1.5 1.5 0 0 1 15 4v1"/>`,
  clear: `<path d="M4 6.5h16"/><path d="M9 6.5V4h6v2.5"/><path d="M6.5 6.5l1 13.5h9l1-13.5"/>`,
  wake: `<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>`,
  als: `<path d="M12 6v4"/><path d="M5.5 18a7 7 0 0 1 13 0"/><path d="M4 20.5h16"/><path d="M5.5 7.5 4 6M18.5 7.5 20 6"/>`,
  sources: `<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r="0.6" fill="currentColor"/>`,
  interventions: `<path d="M9 12l2 2 4-4"/><rect x="4" y="4" width="16" height="16" rx="3"/>`,
  qr: `<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><path d="M6 6h2v2H6zM16 6h2v2h-2zM6 16h2v2H6z"/><path d="M14 14h2v2h-2zM18 14h2.5v2.5M14 18h2.5v2.5M18 18h2v2h-2z"/>`,
};

export function icon(name, cls = "") {
  const path = PATHS[name];
  if (!path) return "";
  return cls
    ? SVG_START.replace('class="icon"', `class="icon ${cls}"`) + path + "</svg>"
    : `${SVG_START}${path}</svg>`;
}
