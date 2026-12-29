// Vector demons. Every enemy is a flat 2D character (thick dark outline, 2–3
// colours, horned head with glowing eyes) instead of a geometric shape.
// Rendering only: reads enemy state, never mutates it. Each drawer paints around
// (0,0) where the caller has translated to the enemy; r is the enemy's hit radius,
// so the same code serves the small runners and the bosses.

const TAU = Math.PI * 2;
const INK = '#1f2937'; // family outline colour

// Accent colours per demon. Body colour and outline come from the enemy def.
const LOOKS = {
  div_light: { shade: '#7f1d1d', horn: '#450a0a', eye: '#fde047' },
  div_heavy: { shade: '#5b21b6', horn: '#3b0764', eye: '#fde047' },
  div_archer: { shade: '#15803d', horn: '#14532d', eye: '#fde047', bow: '#fef3c7' },
  div_bomber: { shade: '#9a3412', horn: '#7c2d12', eye: '#fde047', belly: '#fed7aa', spark: '#fef08a' },
  div_shield: { shade: '#0369a1', horn: '#0c4a6e', eye: '#fde047', plate: '#cbd5e1' },
  div_stalker: { shade: '#6d28d9', horn: '#4c1d95', eye: '#f0abfc' },
  div_sepid: { shade: '#9ca3af', horn: '#6b7280', eye: '#ef4444', cape: '#7f1d1d' },
  akvan: { shade: '#374151', horn: '#fbbf24', eye: '#fbbf24' },
  div_forest: { shade: '#14532d', horn: '#78350f', eye: '#a3e635', leaf: '#22c55e' },
  spider_black: { shade: '#111827', horn: '#030712', eye: '#ef4444', fang: '#a7f3d0' },
  kolah_khod: { shade: '#065f46', horn: '#e5a43a', eye: '#fde047', helm: '#64748b' },
  arzhang_div: { shade: '#042f2e', horn: '#f59e0b', eye: '#34d399', mane: '#134e4a' },
  mirage_div: { shade: '#b45309', horn: '#78350f', eye: '#fef08a' },
  camel_div: { shade: '#78350f', horn: '#451a03', eye: '#fde047' },
  ice_div: { shade: '#0369a1', horn: '#e0f2fe', eye: '#bae6fd', bow: '#e0f2fe' },
  stone_thrower: { shade: '#334155', horn: '#1e293b', eye: '#cbd5e1', bow: '#94a3b8' },
  snake_mage: { shade: '#4c1d95', horn: '#22c55e', eye: '#86efac', bow: '#c4b5fd' },
  chain_guard: { shade: '#1e293b', horn: '#94a3b8', eye: '#f87171', plate: '#94a3b8' },
  ifrit_mirage: { shade: '#92400e', horn: '#fde047', eye: '#fef08a', helm: '#b45309' },
  desert_dragon: { shade: '#7f1d1d', horn: '#f59e0b', eye: '#fde047', mane: '#b45309' },
  avalanche_maker: { shade: '#0c4a6e', horn: '#bae6fd', eye: '#e0f2fe' },
  div_sepid_reborn: { shade: '#0284c7', horn: '#e0f2fe', eye: '#38bdf8', cape: '#1e3a8a' },
  arnavaz_guard: { shade: '#3b0764', horn: '#e5a43a', eye: '#f87171', helm: '#64748b' },
  zahhak: { shade: '#450a0a', horn: '#f59e0b', eye: '#fde047', serpent: '#14532d' },
};

// A hit paints the whole demon crisp warm-white with a gold rim and dark eyes.
const FLASHED = {
  body: '#fffdf7', ink: '#fde68a', shade: '#fef3c7', horn: '#ffffff', eye: '#1c1002',
  bow: '#ffffff', belly: '#fffdf7', spark: '#fef08a', plate: '#ffffff', cape: '#fef3c7',
  leaf: '#fef3c7', fang: '#ffffff', helm: '#ffffff', mane: '#fef3c7', serpent: '#fef3c7',
};

const DRAW = {
  div_light: drawLight,
  div_heavy: drawHeavy,
  div_archer: drawArcher,
  div_bomber: drawBomber,
  div_shield: drawShield,
  div_stalker: drawStalker,
  div_sepid: drawSepid,
  akvan: drawAkvan,
  div_forest: drawForest,
  spider_black: drawSpider,
  kolah_khod: drawKolahKhod,
  arzhang_div: drawArzhang,
  mirage_div: drawStalker,
  camel_div: drawHeavy,
  ice_div: drawArcher,
  stone_thrower: drawHeavy,
  snake_mage: drawArcher,
  chain_guard: drawShield,
  ifrit_mirage: drawKolahKhod,
  desert_dragon: drawArzhang,
  avalanche_maker: drawAkvan,
  div_sepid_reborn: drawSepid,
  arnavaz_guard: drawKolahKhod,
  zahhak: drawZahhak,
};

// fill / stroke (body colour and outline) are optional; they default to the def.
export function drawDemon(ctx, e, hero, time, r, fill, stroke) {
  const p = e.flash > 0
    ? FLASHED
    : { body: fill || e.def.color, ink: stroke || INK, ...LOOKS[e.id] };
  const lw = Math.max(2, r * 0.13); // ~2px on small demons, thicker on bosses

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = lw;
  const f = pose(ctx, e, hero, time, r);
  (DRAW[e.id] || drawLight)(ctx, e, time, r, p, f, lw);
  ctx.restore();
}

// Turns the character toward the hero (mirror on x), leans into it, adds the
// body bob and returns the gait phase the legs shuffle with.
function pose(ctx, e, hero, time, r) {
  const side = (!hero || hero.x >= e.x) ? 1 : -1;
  const wob = Math.sin(time * TAU * 2.5 + e.x * 0.1); // body bob, 2.5 Hz
  const windup = e.charge?.state === 'windup' || e.shockwave?.state === 'windup';
  const lean = (e.flank?.state === 'dash' ? 0.34 : windup ? 0.16 : 0.1) + wob * 0.03;
  ctx.scale(side, 1);
  ctx.rotate(lean);
  ctx.translate(0, wob * r * 0.06);
  return { step: Math.sin(time * 14 + e.x * 0.05), wob };
}

function limb(ctx, x1, y1, x2, y2, w, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// Two stubby legs with a walk shuffle.
function legs(ctx, r, f, w, color, spread, footY) {
  limb(ctx, -r * spread, r * 0.4, -r * spread - f.step * r * 0.22, footY, w, color);
  limb(ctx, r * spread, r * 0.4, r * spread + f.step * r * 0.22, footY, w, color);
}

function body(ctx, x, y, rx, ry, p, lw) {
  ctx.fillStyle = p.body;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
}

// Glowing eye pair: one soft halo fill, one solid fill.
function eyes(ctx, x, y, dx, er, color, halo) {
  ctx.fillStyle = color;
  if (halo) {
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(x - dx, y, er * 2, 0, TAU);
    ctx.moveTo(x + dx + er * 2, y);
    ctx.arc(x + dx, y, er * 2, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  ctx.arc(x - dx, y, er, 0, TAU);
  ctx.moveTo(x + dx + er, y);
  ctx.arc(x + dx, y, er, 0, TAU);
  ctx.fill();
}

// Hunched horned skull. opts.horns scales the horns (0 = none).
function head(ctx, x, y, h, p, lw, opts = {}) {
  body(ctx, x, y, h, h * 0.9, p, lw);
  const k = opts.horns ?? 1;
  if (k > 0) {
    ctx.fillStyle = p.horn;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      ctx.moveTo(x + s * h * 0.5, y - h * 0.65);
      ctx.quadraticCurveTo(x + s * h * 1.15 * k, y - h * 1.3 * k, x + s * h * 0.85 * k, y - h * 1.95 * k);
      ctx.lineTo(x + s * h * 1.0, y - h * 0.5);
      ctx.closePath();
    }
    ctx.fill();
  }
  eyes(ctx, x, y - h * 0.05, h * 0.42, h * 0.15, p.eye, true);
}

// دیو سبک: small lean runner, long arms reaching for the hero.
function drawLight(ctx, e, time, r, p, f, lw) {
  legs(ctx, r, f, r * 0.3, p.shade, 0.16, r);
  limb(ctx, -r * 0.05, -r * 0.35, -r * 0.35 - f.step * r * 0.4, r * 0.7, r * 0.24, p.shade);
  limb(ctx, r * 0.3, -r * 0.4, r * 0.7 + f.step * r * 0.4, r * 0.55, r * 0.24, p.shade);
  body(ctx, r * 0.05, -r * 0.05, r * 0.48, r * 0.62, p, lw);
  head(ctx, r * 0.42, -r * 0.8, r * 0.42, p, lw);
}

// دیو سنگین: broad brute, huge fists, small head sunk between the shoulders.
function drawHeavy(ctx, e, time, r, p, f, lw) {
  legs(ctx, r, f, r * 0.36, p.shade, 0.4, r * 0.95);
  limb(ctx, -r * 0.75, -r * 0.3, -r * 1.1, r * 0.25, r * 0.32, p.shade);
  limb(ctx, r * 0.75, -r * 0.3, r * 1.1, r * 0.25, r * 0.32, p.shade);
  ctx.fillStyle = p.body;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(-r * 1.15, r * 0.3 - f.step * r * 0.08, r * 0.34, 0, TAU);
  ctx.moveTo(r * 1.15 + r * 0.34, r * 0.3 + f.step * r * 0.08);
  ctx.arc(r * 1.15, r * 0.3 + f.step * r * 0.08, r * 0.34, 0, TAU);
  ctx.fill();
  ctx.stroke();
  body(ctx, 0, -r * 0.08, r * 0.92, r * 0.7, p, lw);
  head(ctx, r * 0.18, -r * 0.78, r * 0.32, p, lw);
}

// دیو تیرانداز: thin, bow arm extended; the bow arc opens toward the hero.
function drawArcher(ctx, e, time, r, p, f, lw) {
  legs(ctx, r, f, r * 0.22, p.shade, 0.2, r);
  limb(ctx, -r * 0.1, -r * 0.35, -r * 0.35 - f.step * r * 0.25, r * 0.45, r * 0.2, p.shade);
  body(ctx, 0, -r * 0.1, r * 0.38, r * 0.6, p, lw);
  head(ctx, r * 0.22, -r * 0.82, r * 0.4, p, lw);
  limb(ctx, r * 0.15, -r * 0.35, r * 0.9, -r * 0.05, r * 0.2, p.shade);
  const bx = r * 0.35, by = -r * 0.05, br = r * 0.75, a = 1.1;
  ctx.strokeStyle = p.bow;
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.beginPath();
  ctx.arc(bx, by, br, -a, a);
  ctx.stroke();
  const tx = bx + Math.cos(a) * br, ty = Math.sin(a) * br;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tx, by - ty);
  ctx.lineTo(tx, by + ty);
  ctx.stroke();
}

// دیو منفجرشونده: round belly, a fuse out of the skull whose spark pulses
// fast once e.exploder.fuse is lit.
function drawBomber(ctx, e, time, r, p, f, lw) {
  legs(ctx, r, f, r * 0.3, p.shade, 0.35, r * 0.95);
  limb(ctx, -r * 0.55, -r * 0.1, -r * 0.9, r * 0.45 + f.step * r * 0.08, r * 0.24, p.shade);
  limb(ctx, r * 0.55, -r * 0.1, r * 0.9, r * 0.45 - f.step * r * 0.08, r * 0.24, p.shade);
  body(ctx, 0, r * 0.05, r * 0.9, r * 0.85, p, lw);
  ctx.fillStyle = p.belly;
  ctx.beginPath();
  ctx.ellipse(r * 0.15, r * 0.3, r * 0.5, r * 0.35, 0, 0, TAU);
  ctx.fill();
  head(ctx, r * 0.3, -r * 0.75, r * 0.36, p, lw);
  const lit = (e.exploder?.fuse ?? -1) >= 0;
  const spark = lit ? 0.9 + Math.abs(Math.sin(time * 30)) * 0.8 : 0.55 + Math.sin(time * 6) * 0.12;
  limb(ctx, r * 0.35, -r * 1.1, r * 0.6, -r * 1.45, r * 0.12, p.horn);
  ctx.fillStyle = p.spark;
  ctx.beginPath();
  ctx.arc(r * 0.62, -r * 1.5, r * 0.2 * spark, 0, TAU);
  ctx.fill();
}

// دیو سپردار: sturdy, tall rectangular shield held toward the hero.
function drawShield(ctx, e, time, r, p, f, lw) {
  legs(ctx, r, f, r * 0.32, p.shade, 0.35, r * 0.95);
  limb(ctx, -r * 0.5, -r * 0.3, -r * 0.85, r * 0.4, r * 0.26, p.shade);
  body(ctx, 0, -r * 0.05, r * 0.68, r * 0.7, p, lw);
  head(ctx, r * 0.12, -r * 0.8, r * 0.4, p, lw);
  limb(ctx, r * 0.5, -r * 0.2, r * 0.95, r * 0.05, r * 0.28, p.shade);
  const sx = r * 0.8, sw = r * 0.38, sy = -r * 1.05, sh = r * 1.95;
  ctx.fillStyle = p.plate;
  ctx.fillRect(sx, sy, sw, sh);
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.fillStyle = p.body;
  ctx.fillRect(sx + sw * 0.25, sy + sh * 0.42, sw * 0.5, sh * 0.16);
}

// دیو ناشناس: crouched flanker with a long tail; leans hard into its dash.
function drawStalker(ctx, e, time, r, p, f, lw) {
  const dash = e.flank?.state === 'dash';
  ctx.strokeStyle = p.shade;
  ctx.lineWidth = r * 0.22;
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, r * 0.15);
  ctx.quadraticCurveTo(-r * 1.1, r * 0.75, -r * 1.7, r * 0.2 + f.wob * r * (dash ? 0.35 : 0.15));
  ctx.stroke();
  ctx.beginPath(); // bent legs, knees forward
  for (const s of [-1, 1]) {
    const k = f.step * r * 0.18 * s;
    ctx.moveTo(s * r * 0.15, r * 0.35);
    ctx.lineTo(r * 0.45 + k, r * 0.7);
    ctx.lineTo(r * 0.1 + k, r * 0.95);
  }
  ctx.lineWidth = r * 0.24;
  ctx.stroke();
  limb(ctx, r * 0.45, -r * 0.25, r * 1.05, r * 0.35, r * 0.2, p.shade);
  body(ctx, r * 0.1, -r * 0.05, r * 0.75, r * 0.42, p, lw);
  head(ctx, r * 0.72, -r * 0.4, r * 0.42, p, lw);
}

// دیو سپید: tall pale boss, cape, crown of horns; rears back before a charge.
function drawSepid(ctx, e, time, r, p, f, lw) {
  if (e.charge?.state === 'windup') ctx.scale(1.07, 0.91);
  ctx.fillStyle = p.cape;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, -r * 0.75);
  ctx.quadraticCurveTo(-r * 0.95, r * 0.1, -r * 0.8 + f.wob * r * 0.08, r * 1.0);
  ctx.lineTo(r * 0.1, r * 0.85);
  ctx.lineTo(r * 0.3, -r * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  legs(ctx, r, f, r * 0.3, p.shade, 0.28, r);
  limb(ctx, -r * 0.45, -r * 0.6, -r * 0.95, r * 0.3 + f.step * r * 0.1, r * 0.24, p.shade);
  limb(ctx, r * 0.45, -r * 0.6, r * 0.95, r * 0.3 - f.step * r * 0.1, r * 0.24, p.shade);
  body(ctx, 0, -r * 0.12, r * 0.58, r * 0.82, p, lw);
  const hx = r * 0.1, hy = -r * 0.9, h = r * 0.36;
  head(ctx, hx, hy, h, p, lw, { horns: 0 });
  ctx.fillStyle = p.horn; // crown: three horns, the middle one tallest
  ctx.beginPath();
  ctx.moveTo(hx - h * 0.55, hy - h * 0.5);
  ctx.lineTo(hx - h * 0.6, hy - h * 1.35);
  ctx.lineTo(hx - h * 0.2, hy - h * 0.8);
  ctx.lineTo(hx, hy - h * 1.65);
  ctx.lineTo(hx + h * 0.2, hy - h * 0.8);
  ctx.lineTo(hx + h * 0.6, hy - h * 1.35);
  ctx.lineTo(hx + h * 0.55, hy - h * 0.5);
  ctx.closePath();
  ctx.fill();
}

// اکوان دیو: massive dark boss, amber horns and trim, a second eye pair, fists
// raised while a dashed ring telegraphs the shockwave radius.
function drawAkvan(ctx, e, time, r, p, f, lw) {
  const s = e.shockwave;
  const wind = s?.state === 'windup';
  if (wind) {
    const windup = Number(s.windup) > 0 ? Number(s.windup) : 1;
    const timer = Number.isFinite(s.timer) ? s.timer : 0;
    const radius = Number.isFinite(s.radius) ? s.radius : r + 120;
    const k = Math.max(0, Math.min(1, 1 - timer / windup));
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.35 + 0.55 * k;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r + (radius - r) * k, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  const fy = wind ? -r * 0.95 : r * 0.35;
  legs(ctx, r, f, r * 0.36, p.shade, 0.42, r * 0.95);
  limb(ctx, -r * 0.8, -r * 0.45, -r * 1.15, fy, r * 0.34, p.shade);
  limb(ctx, r * 0.8, -r * 0.45, r * 1.15, fy, r * 0.34, p.shade);
  ctx.fillStyle = p.shade;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(-r * 1.18, fy, r * 0.3, 0, TAU);
  ctx.moveTo(r * 1.18 + r * 0.3, fy);
  ctx.arc(r * 1.18, fy, r * 0.3, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = p.body; // torso + hunched shoulders in one path
  ctx.beginPath();
  ctx.ellipse(0, -r * 0.1, r * 0.8, r * 0.75, 0, 0, TAU);
  ctx.moveTo(r * 1.18, -r * 0.5);
  ctx.arc(r * 0.8, -r * 0.5, r * 0.38, 0, TAU);
  ctx.moveTo(-r * 0.42, -r * 0.5);
  ctx.arc(-r * 0.8, -r * 0.5, r * 0.38, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = p.shade; // chest plate
  ctx.beginPath();
  ctx.ellipse(r * 0.12, -r * 0.05, r * 0.42, r * 0.45, 0, 0, TAU);
  ctx.fill();
  const hx = r * 0.15, hy = -r * 0.82, h = r * 0.3;
  head(ctx, hx, hy, h, p, lw, { horns: 1 });
  eyes(ctx, hx, hy + h * 0.45, h * 0.24, h * 0.11, p.eye, false); // lower eye pair
}

// دیو جنگل: mossy bark-bodied brute with branch antlers and leafy shoulders.
function drawForest(ctx, e, time, r, p, f, lw) {
  legs(ctx, r, f, r * 0.34, p.horn, 0.38, r * 0.96);
  limb(ctx, -r * 0.65, -r * 0.3, -r * 1.05, r * 0.35 + f.step * r * 0.1, r * 0.28, p.horn);
  limb(ctx, r * 0.65, -r * 0.3, r * 1.05, r * 0.35 - f.step * r * 0.1, r * 0.28, p.horn);
  body(ctx, 0, -r * 0.08, r * 0.82, r * 0.72, p, lw);
  // Mossy leaf canopy shoulders
  ctx.fillStyle = p.leaf;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw * 0.8;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * r * 0.56, -r * 0.45, r * 0.32, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  const hx = r * 0.15;
  const hy = -r * 0.82;
  const h = r * 0.36;
  head(ctx, hx, hy, h, p, lw, { horns: 0 });
  // Branch antlers
  for (const s of [-1, 1]) {
    limb(ctx, hx + s * h * 0.45, hy - h * 0.7, hx + s * h * 1.1, hy - h * 1.75, Math.max(2, r * 0.12), p.horn);
    limb(ctx, hx + s * h * 0.8, hy - h * 1.2, hx + s * h * 1.35, hy - h * 1.35, Math.max(1.5, r * 0.08), p.leaf);
  }
}

// عنکبوت سیاه: 8 jointed legs, bulbous abdomen, crimson eyes, pale web fangs.
function drawSpider(ctx, e, time, r, p, f, lw) {
  const wiggle = f.step * r * 0.16;
  for (let i = 0; i < 4; i++) {
    const oy = -r * 0.3 + i * r * 0.25;
    const alt = i % 2 === 0 ? wiggle : -wiggle;
    for (const s of [-1, 1]) {
      const mx = s * r * (0.95 + (i === 1 || i === 2 ? 0.22 : 0.05));
      const my = oy - r * 0.32 + alt * 0.5;
      const fx = s * r * (1.28 + (i === 1 || i === 2 ? 0.15 : 0));
      const fy = oy + r * 0.45 + alt;
      limb(ctx, s * r * 0.3, oy, mx, my, Math.max(1.8, r * 0.16), p.shade);
      limb(ctx, mx, my, fx, fy, Math.max(1.6, r * 0.14), p.ink);
    }
  }
  body(ctx, -r * 0.25, r * 0.12, r * 0.68, r * 0.58, p, lw);
  body(ctx, r * 0.35, -r * 0.08, r * 0.42, r * 0.38, p, lw);
  eyes(ctx, r * 0.46, -r * 0.14, r * 0.18, r * 0.1, p.eye, true);
  // Web fangs
  ctx.fillStyle = p.fang;
  ctx.beginPath();
  ctx.moveTo(r * 0.66, r * 0.12);
  ctx.lineTo(r * 0.92, r * 0.24);
  ctx.lineTo(r * 0.72, r * 0.3);
  ctx.closePath();
  ctx.fill();
}

// کلاه‌خود دیو: armored Mazandaran boss with domed steel Persian helmet.
function drawKolahKhod(ctx, e, time, r, p, f, lw) {
  if (e.charge?.state === 'windup') ctx.scale(1.08, 0.9);
  legs(ctx, r, f, r * 0.34, p.shade, 0.34, r);
  limb(ctx, -r * 0.58, -r * 0.5, -r * 1.05, r * 0.25 + f.step * r * 0.1, r * 0.28, p.shade);
  limb(ctx, r * 0.58, -r * 0.5, r * 1.05, r * 0.25 - f.step * r * 0.1, r * 0.28, p.shade);
  body(ctx, 0, -r * 0.1, r * 0.72, r * 0.78, p, lw);
  // Gold breast trim
  ctx.strokeStyle = p.horn;
  ctx.lineWidth = Math.max(2, r * 0.1);
  ctx.beginPath();
  ctx.moveTo(-r * 0.42, -r * 0.15);
  ctx.lineTo(r * 0.42, -r * 0.15);
  ctx.stroke();
  const hx = r * 0.1;
  const hy = -r * 0.86;
  const h = r * 0.38;
  body(ctx, hx, hy, h, h * 0.88, p, lw);
  // Domed steel kolah khod helmet with spike
  ctx.fillStyle = p.helm;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(hx, hy - h * 0.15, h * 1.06, Math.PI, 0, false);
  ctx.lineTo(hx + h * 1.06, hy + h * 0.08);
  ctx.lineTo(hx - h * 1.06, hy + h * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  limb(ctx, hx, hy - h * 1.2, hx, hy - h * 1.75, Math.max(2, r * 0.1), p.horn);
  eyes(ctx, hx, hy + h * 0.12, h * 0.38, h * 0.14, p.eye, true);
}

// ارژنگ دیو: towering emerald-obsidian forest lord with shockwave windup ring.
function drawArzhang(ctx, e, time, r, p, f, lw) {
  const s = e.shockwave;
  const wind = s?.state === 'windup';
  if (wind) {
    const windup = Number(s.windup) > 0 ? Number(s.windup) : 1;
    const timer = Number.isFinite(s.timer) ? s.timer : 0;
    const radius = Number.isFinite(s.radius) ? s.radius : r + 120;
    const k = Math.max(0, Math.min(1, 1 - timer / windup));
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.35 + 0.55 * k;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r + (radius - r) * k, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  const fy = wind ? -r * 0.92 : r * 0.35;
  legs(ctx, r, f, r * 0.36, p.shade, 0.42, r * 0.96);
  limb(ctx, -r * 0.78, -r * 0.45, -r * 1.18, fy, r * 0.34, p.shade);
  limb(ctx, r * 0.78, -r * 0.45, r * 1.18, fy, r * 0.34, p.shade);
  // Jagged emerald mane behind shoulders
  ctx.fillStyle = p.mane;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(-r * 0.95, -r * 0.55);
  ctx.lineTo(-r * 0.55, -r * 1.12);
  ctx.lineTo(0, -r * 0.92);
  ctx.lineTo(r * 0.55, -r * 1.15);
  ctx.lineTo(r * 0.95, -r * 0.55);
  ctx.lineTo(r * 0.7, r * 0.2);
  ctx.lineTo(-r * 0.7, r * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  body(ctx, 0, -r * 0.08, r * 0.82, r * 0.76, p, lw);
  const hx = r * 0.14;
  const hy = -r * 0.86;
  const h = r * 0.33;
  head(ctx, hx, hy, h, p, lw, { horns: 1.15 });
  eyes(ctx, hx, hy + h * 0.44, h * 0.26, h * 0.11, p.eye, false);
}

// ضحاک ماردوش: final peak boss with two rearing shoulder serpents & ember ring.
function drawZahhak(ctx, e, time, r, p, f, lw) {
  const s = e.shockwave;
  if (s?.state === 'windup') {
    const k = Math.max(0, Math.min(1, 1 - (Number(s.timer) || 0) / (Number(s.windup) > 0 ? s.windup : 1)));
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 3.5;
    ctx.globalAlpha = 0.4 + 0.5 * k;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r + ((Number(s.radius) || r + 140) - r) * k, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  const sway = Math.sin(time * 5.2) * r * 0.12;
  legs(ctx, r, f, r * 0.36, p.shade, 0.4, r * 0.96);
  limb(ctx, -r * 0.72, -r * 0.42, -r * 1.12, r * 0.3, r * 0.32, p.shade);
  limb(ctx, r * 0.72, -r * 0.42, r * 1.12, r * 0.3, r * 0.32, p.shade);
  body(ctx, 0, -r * 0.1, r * 0.84, r * 0.82, p, lw);
  // Two rearing shoulder serpents
  for (const side of [-1, 1]) {
    const sx = side * r * 0.56;
    const hy = -r * 1.28 + (side > 0 ? sway : -sway);
    const hx = side * r * 0.95;
    ctx.strokeStyle = p.serpent || '#14532d';
    ctx.lineWidth = Math.max(4, r * 0.2);
    ctx.beginPath();
    ctx.moveTo(sx, -r * 0.45);
    ctx.quadraticCurveTo(side * r * 1.15, -r * 0.95, hx, hy);
    ctx.stroke();
    ctx.fillStyle = p.serpent || '#14532d';
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = Math.max(1.5, lw * 0.7);
    ctx.beginPath();
    ctx.ellipse(hx, hy, r * 0.22, r * 0.16, side * 0.35, 0, TAU);
    ctx.fill();
    ctx.stroke();
    eyes(ctx, hx, hy - r * 0.02, r * 0.08, r * 0.055, p.eye, false);
  }
  const hx = r * 0.08;
  const hy = -r * 0.86;
  const h = r * 0.34;
  head(ctx, hx, hy, h, p, lw, { horns: 1.25 });
  eyes(ctx, hx, hy + h * 0.42, h * 0.24, h * 0.11, p.eye, false);
}
