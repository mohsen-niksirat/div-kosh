// Shared inline SVG icons (pure string exports, DOM-free for Node tests).
// Cohesive Shahnameh-inspired line/glyph set: uniform 16x16 viewBox, crisp weight,
// zero Unicode emoji fallback / tofu issues on Windows or Telegram WebViews.

/** Gold dinar coin with inner tazhib diamond. */
export function coinSvg() {
  return '<svg class="ico ico-coin" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.5" fill="#f5c15d" stroke="#7d4f0a" stroke-width="1.3"/><circle cx="8" cy="8" r="4.1" fill="none" stroke="#9f6712" stroke-width="0.9"/><path d="M8 5.2L10 8l-2 2.8L6 8z" fill="#7d4f0a"/></svg>';
}

/** Speaker icon for sound toggle button. */
export function soundSvg(on) {
  const waves = on
    ? '<path d="M10.5 5.2a4 4 0 010 5.6M12.6 3.2a6.8 6.8 0 010 9.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'
    : '<path d="M10.2 6l4 4m0-4l-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>';
  return `<svg class="ico ico-sound" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false"><path d="M2.5 6h2.6L8.5 3.3v9.4L5.1 10H2.5z" fill="currentColor"/>${waves}</svg>`;
}

/** Flame icon for Rostam's active fury (khashm). */
export function flameSvg(size = 28) {
  return `<svg class="ico ico-flame" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M8.6 1.5c.6 2.2-.8 3.6-1.4 4.8-.6-1.1-.9-1.7-1.1-2.6C4.2 5.4 3 7.6 3 9.7 3 12.6 5.2 14.8 8 14.8s5-2.2 5-5.1c0-3-2.1-5.8-4.4-8.2z" fill="currentColor"/><path d="M8.2 7.2c.2 1-.3 1.7-.7 2.3-.3-.5-.5-.9-.6-1.3-.9.9-1.4 2-1.4 3.1 0 1.3 1.1 2.4 2.5 2.4s2.5-1.1 2.5-2.4c0-1.6-1-3-2.3-4.1z" fill="#f5c15d"/></svg>`;
}

/** Crossed blades icon for ready fury state. */
export function swordsSvg(size = 26) {
  return `<svg class="ico ico-swords" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M2.5 2.5l2.1.3 7.4 7.4-1.8 1.8-7.4-7.4zM13.5 2.5l-2.1.3-7.4 7.4 1.8 1.8 7.4-7.4z" fill="currentColor"/><path d="M9.6 11.4l1.8-1.8 2.1 2.1-1.8 1.8zM6.4 11.4L4.6 9.6 2.5 11.7l1.8 1.8z" fill="currentColor" opacity="0.72"/><path d="M8.8 12.2l1.4-1.4M7.2 12.2l-1.4-1.4" stroke="#f5c15d" stroke-width="1.2" stroke-linecap="round"/></svg>`;
}

/** Round Persian shield icon for Gordafarid's whirl. */
export function shieldSvg(size = 26) {
  return `<svg class="ico ico-shield" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M8 1.5l5.5 2v4.3c0 3.3-2.2 5.6-5.5 6.8-3.3-1.2-5.5-3.5-5.5-6.8V3.5z" fill="currentColor"/><path d="M8 3.2l3.8 1.4v3.2c0 2.3-1.5 4-3.8 4.9-2.3-.9-3.8-2.6-3.8-4.9V4.6z" fill="none" stroke="#f5c15d" stroke-width="1"/><path d="M8 5.4L9.7 8 8 10.6 6.3 8z" fill="#f5c15d"/></svg>`;
}

/** Stylized charging horse crest for Sohrab's yal-tazan dash. */
export function horseSvg(size = 26) {
  return `<svg class="ico ico-horse" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M4.2 13.5l1.1-4.8L3.4 7l2.5-3.8L8.4 2l1.2 1.8 2.9 1.6-.9 2.2-2.2.2-.8 1.4 2.1 4.3H4.2z" fill="currentColor"/><path d="M5.6 4.4L4.2 6.8M7.5 3.4l.7 1.3" stroke="#f5c15d" stroke-width="1" stroke-linecap="round"/><circle cx="9.6" cy="5.1" r="0.7" fill="#f5c15d"/></svg>`;
}

/** Flanged mace (gurz) icon. */
export function maceSvg(size = 16) {
  return `<svg class="ico ico-mace" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M2.6 13.4l6.2-6.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M10.8 2.2l1.1 1.6 1.9.3-.8 1.8.8 1.8-1.9.3-1.1 1.6-1.1-1.6-1.9-.3.8-1.8-.8-1.8 1.9-.3z" fill="#f5c15d" stroke="#7d4f0a" stroke-width="0.9" stroke-linejoin="round"/></svg>`;
}

/** Horned div skull icon for kill counters. */
export function skullSvg(size = 14) {
  return `<svg class="ico ico-skull" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M4.3 4.5C2.8 3.6 2.5 2.4 2.8 1.5c1.1.5 2 1.3 2.5 2.2M11.7 4.5c1.5-.9 1.8-2.1 1.5-3-1.1.5-2 1.3-2.5 2.2" fill="none" stroke="#b8ad9b" stroke-width="1.2" stroke-linecap="round"/><path d="M8 3.2c-2.6 0-4.6 1.9-4.6 4.4 0 1.6.8 2.9 2.1 3.7v1.9c0 .5.4.8.8.8h3.4c.4 0 .8-.3.8-.8v-1.9c1.3-.8 2.1-2.1 2.1-3.7 0-2.5-2-4.4-4.6-4.4z" fill="#efe6d5"/><circle cx="6.3" cy="7.6" r="1.05" fill="#17131d"/><circle cx="9.7" cy="7.6" r="1.05" fill="#17131d"/></svg>`;
}

/** Eight-point Persian shamseh star for score counters. */
export function starSvg(size = 14) {
  return `<svg class="ico ico-star" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M8 1.4l1.7 2.8 3.2-.5-.5 3.2L15 8l-2.6 1.7.5 3.2-3.2-.5L8 15l-1.7-2.6-3.2.5.5-3.2L1 8l2.6-1.1-.5-3.2 3.2.5z" fill="#f5c15d" stroke="#7d4f0a" stroke-width="0.9" stroke-linejoin="round"/></svg>`;
}

/** Shahnameh crown icon for victory / new record badge. */
export function crownSvg(size = 16) {
  return `<svg class="ico ico-crown" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M2 12.2l1-6.7 3.2 2.9L8 3.2l1.8 5.2L13 5.5l1 6.7z" fill="#f5c15d" stroke="#7d4f0a" stroke-width="1" stroke-linejoin="round"/><rect x="2.3" y="12.2" width="11.4" height="1.8" rx="0.6" fill="#e5a43a"/></svg>`;
}

/** Warning emblem for boss pre-spawn banner. */
export function warningSvg(size = 16) {
  return `<svg class="ico ico-warning" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M8 1.8L14.4 13.2H1.6z" fill="#d94848" stroke="#f5c15d" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 5.8v3.8" stroke="#efe6d5" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.4" r="0.9" fill="#efe6d5"/></svg>`;
}

/** Gold-bound Shahnameh treasure chest icon. */
export function chestSvg(size = 18) {
  return `<svg class="ico ico-chest" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M2 7c0-2.1 1.4-3.6 3.2-3.6h5.6C12.6 3.4 14 4.9 14 7v5.2c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V7z" fill="#6b3e1b" stroke="#f5c15d" stroke-width="1.2" stroke-linejoin="round"/><path d="M2 7.2h12" stroke="#f5c15d" stroke-width="1.2"/><path d="M5 3.6v9.6M11 3.6v9.6" stroke="#c98a2e" stroke-width="1"/><path d="M8 5.8L9.6 7.4 8 9 6.4 7.4z" fill="#f5c15d" stroke="#1a1103" stroke-width="0.7"/></svg>`;
}

/** Open illuminated manuscript icon for the weapon/evolution codex. */
export function bookSvg(size = 16) {
  return `<svg class="ico ico-book" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M8 3.6C6.7 2.8 4.9 2.5 2.4 2.8v9.9c2.5-.3 4.3 0 5.6.9 1.3-.9 3.1-1.2 5.6-.9V2.8c-2.5-.3-4.3 0-5.6.8z" fill="#221c29" stroke="#f5c15d" stroke-width="1.15" stroke-linejoin="round"/><path d="M8 3.6v10" stroke="#e5a43a" stroke-width="1"/><path d="M4.1 6h2.4M4.1 8.4h2.2M9.5 6h2.4M9.5 8.4h2.2" stroke="#b8ad9b" stroke-width="0.95" stroke-linecap="round"/></svg>`;
}

/** Circular return arrow icon for full meta refund button. */
export function refundSvg(size = 15) {
  return `<svg class="ico ico-refund" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M3.2 7.2A4.8 4.8 0 118 12.8a4.7 4.7 0 01-3.5-1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M2.2 4.6l.9 2.8 2.8-.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.4" fill="#f5c15d"/></svg>`;
}

/** Persian cypress (sarv) emblem for the Mazandaran forest stage. */
export function treeSvg(size = 16) {
  return `<svg class="ico ico-tree" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M8 1.4c1.3 1.8 3.2 4.2 3.2 7.4 0 2-1.4 3.4-3.2 3.4S4.8 10.8 4.8 8.8c0-3.2 1.9-5.6 3.2-7.4z" fill="#2ea06b" stroke="#f5c15d" stroke-width="0.85" stroke-linejoin="round"/><path d="M8 4v10.2" stroke="#1a1103" stroke-width="1.15" stroke-linecap="round"/><path d="M6.4 14.2h3.2" stroke="#9f6712" stroke-width="1.3" stroke-linecap="round"/></svg>`;
}

/** Chalice trophy emblem for achievements. */
export function trophySvg(size = 16) {
  return `<svg class="ico ico-trophy" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M4.2 2.2h7.6v4.1c0 2.2-1.6 3.9-3.8 3.9S4.2 8.5 4.2 6.3z" fill="#f5c15d" stroke="#7d4f0a" stroke-width="0.95" stroke-linejoin="round"/><path d="M4.2 3.4H2.6c0 2 .6 3.1 1.8 3.3M11.8 3.4h1.6c0 2-.6 3.1-1.8 3.3" fill="none" stroke="#e5a43a" stroke-width="1.1" stroke-linecap="round"/><path d="M8 10.2v2.4M5.4 13.6h5.2" stroke="#e5a43a" stroke-width="1.4" stroke-linecap="round"/></svg>`;
}

/** Illuminated Shahnameh scroll emblem for Arcana cards. */
export function scrollSvg(size = 16) {
  return `<svg class="ico ico-scroll" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M4 2.5h8.2c.8 0 1.3.6 1.3 1.4v7.6c0 .8-.5 1.4-1.3 1.4H4.2" fill="#221c29" stroke="#f5c15d" stroke-width="1.1" stroke-linejoin="round"/><path d="M3.2 2.5c-.7 0-1.2.6-1.2 1.3v8.4c0 .8.6 1.4 1.3 1.4s1.3-.6 1.3-1.4V3.8c0-.7-.6-1.3-1.4-1.3z" fill="#e5a43a" stroke="#7d4f0a" stroke-width="0.9"/><path d="M6.4 5.6h5M6.4 8h4.6M6.4 10.4h3.2" stroke="#efe6d5" stroke-width="0.95" stroke-linecap="round"/></svg>`;
}

/** Stylized peak emblem for glacier and volcanic mountain stages. */
export function mountainSvg(size = 16) {
  return `<svg class="ico ico-mountain" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M1.4 13.4L6.3 4.2l2.6 4.4 1.6-2.4 4.1 7.2z" fill="currentColor" stroke="#f5c15d" stroke-width="0.9" stroke-linejoin="round"/><path d="M4.8 7l1.5-2.8L7.8 7l-1.5-.8z" fill="#efe6d5" opacity="0.85"/></svg>`;
}
