// Canvas renderer. This is the ONLY place that draws. Everything here can be swapped
// for sprites later without touching game logic (see AGENT_GUIDE.md rule 4).

import { TAU } from '../core/engine.js';
import { drawDemon } from './demons.js';
import { drawHeroSprite } from './heroes.js';
import { ARENA_RADIUS } from '../game/world.js';

const BG = '#0d0b10';
const ARENA_R = ARENA_RADIUS;
const BRAZIER_COUNT = 8;
const INNER_PILLAR_R = 330;
const INNER_PILLARS = [
  { x: Math.cos(Math.PI / 4) * INNER_PILLAR_R, y: Math.sin(Math.PI / 4) * INNER_PILLAR_R },
  { x: Math.cos((3 * Math.PI) / 4) * INNER_PILLAR_R, y: Math.sin((3 * Math.PI) / 4) * INNER_PILLAR_R },
  { x: Math.cos((5 * Math.PI) / 4) * INNER_PILLAR_R, y: Math.sin((5 * Math.PI) / 4) * INNER_PILLAR_R },
  { x: Math.cos((7 * Math.PI) / 4) * INNER_PILLAR_R, y: Math.sin((7 * Math.PI) / 4) * INNER_PILLAR_R },
];
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

function toFaDigits(value) {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[d]);
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function roundRectPath(ctx, x, y, rw, rh, rr) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, rw, rh, rr);
  } else {
    ctx.rect(x, y, rw, rh);
  }
}

// Build an offscreen-cached Shahnameh stone arena tile (Damavand basalt & sandstone slabs).
function buildStonePattern(mainCtx) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  if (typeof mainCtx.createPattern !== 'function') return null;
  try {
    const size = 240;
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const tc = tile.getContext('2d');
    if (!tc) return null;

    tc.fillStyle = '#15111a';
    tc.fillRect(0, 0, size, size);

    // Alternating low-contrast basalt & weathered sandstone slabs.
    const slab = 60;
    const tones = ['#16121c', '#18141f', '#15121b', '#1a1521'];
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const hash = (gx * 7 + gy * 13 + gx * gy * 3) & 3;
        tc.fillStyle = tones[hash];
        tc.fillRect(gx * slab + 1, gy * slab + 1, slab - 2, slab - 2);
      }
    }

    // Subtle mortar seams (low warm ochre opacity so figure-ground stays razor sharp).
    tc.strokeStyle = 'rgba(229,180,112,0.065)';
    tc.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const p = i * slab + 0.5;
      tc.beginPath();
      tc.moveTo(p, 0);
      tc.lineTo(p, size);
      tc.moveTo(0, p);
      tc.lineTo(size, p);
      tc.stroke();
    }

    // Muted Persian diamond inlays at major intersections.
    tc.fillStyle = 'rgba(229,164,58,0.055)';
    tc.strokeStyle = 'rgba(229,164,58,0.07)';
    tc.lineWidth = 1;
    for (let y = 0; y <= size; y += 120) {
      for (let x = 0; x <= size; x += 120) {
        tc.beginPath();
        tc.moveTo(x, y - 9);
        tc.lineTo(x + 9, y);
        tc.lineTo(x, y + 9);
        tc.lineTo(x - 9, y);
        tc.closePath();
        tc.fill();
        tc.stroke();
      }
    }

    // Deterministic mineral grain speckles (zero per-frame noise cost).
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 220; i++) {
      const gx = nextRand() * size;
      const gy = nextRand() * size;
      const light = nextRand() > 0.45;
      tc.fillStyle = light ? 'rgba(239,230,213,0.025)' : 'rgba(0,0,0,0.08)';
      tc.fillRect(gx, gy, nextRand() > 0.7 ? 2 : 1, 1);
    }

    return mainCtx.createPattern(tile, 'repeat');
  } catch {
    return null;
  }
}

// Build a single cached radial contact shadow sprite (zero per-entity blur cost).
function buildShadowSprite() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  try {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 32;
    const sc = c.getContext('2d');
    if (!sc || typeof sc.createRadialGradient !== 'function') return null;
    const g = sc.createRadialGradient(32, 16, 2, 32, 16, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.48)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    sc.fillStyle = g;
    sc.save();
    sc.scale(1, 0.5);
    sc.beginPath();
    sc.arc(32, 32, 30, 0, TAU);
    sc.fill();
    sc.restore();
    return c;
  } catch {
    return null;
  }
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let dpr = 1;

  const stonePattern = buildStonePattern(ctx);
  const shadowSprite = buildShadowSprite();

  // Lightweight render-only interpolation state (never mutates simulation objects).
  let lastWorld = null;
  let lastWorldTime = -1;
  let prevPos = new WeakMap();
  let currPos = new WeakMap();

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  window.addEventListener('resize', resize);
  resize();

  function syncInterp(world) {
    if (world !== lastWorld) {
      lastWorld = world;
      lastWorldTime = world.time;
      prevPos = new WeakMap();
      currPos = new WeakMap();
      return;
    }
    if (world.time !== lastWorldTime) {
      const actors = [world.hero, ...(world.enemies || [])];
      for (const obj of actors) {
        if (!obj) continue;
        const c = currPos.get(obj);
        if (c) {
          const dx = obj.x - c.x;
          const dy = obj.y - c.y;
          if (dx * dx + dy * dy > 160 * 160) prevPos.set(obj, { x: obj.x, y: obj.y });
          else prevPos.set(obj, c);
        } else {
          prevPos.set(obj, { x: obj.x, y: obj.y });
        }
        currPos.set(obj, { x: obj.x, y: obj.y });
      }
      lastWorldTime = world.time;
    }
  }

  function interpPos(obj, a) {
    const p = prevPos.get(obj);
    if (!p || a >= 1) return { x: obj.x, y: obj.y };
    return { x: p.x + (obj.x - p.x) * a, y: p.y + (obj.y - p.y) * a };
  }

  function drawShadow(x, y, rx, ry, alpha = 1) {
    if (shadowSprite && typeof ctx.drawImage === 'function') {
      const prevA = ctx.globalAlpha;
      ctx.globalAlpha = prevA * alpha;
      ctx.drawImage(shadowSprite, x - rx, y - ry, rx * 2, ry * 2);
      ctx.globalAlpha = prevA;
    } else {
      ctx.save();
      ctx.globalAlpha *= 0.34 * alpha;
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 0.85, ry * 0.65, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function draw(world, alpha, camera, stick) {
    const a = clamp01(alpha);
    syncInterp(world);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    const zoom = camera.zoom || 1;
    const shakeX = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 14 : 0;
    const shakeY = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 14 : 0;
    const ox = w / 2 + shakeX;
    const oy = h / 2 + shakeY;

    const toScreenX = (wx) => ox + (wx - camera.x) * zoom;
    const toScreenY = (wy) => oy + (wy - camera.y) * zoom;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(zoom, zoom);
    ctx.translate(-camera.x, -camera.y);

    // Shahnameh stone arena ground + 4 inner courtyard sandstone pillars/braziers
    drawArenaGround(ctx, camera, w / zoom, h / zoom);
    drawArenaEdge(ctx, world.time);
    drawInnerPillars(ctx, world.time);

    // Pre-spawn boss summoning telegraph (shamseh rune ring at saved spawn point)
    if (world.bossWarning) {
      drawBossSummonRing(ctx, world.bossWarning, world.time);
    }

    // pickups with subtle contact shadows
    for (const p of world.pickups) {
      drawShadow(p.x, p.y + p.r * 0.8, p.r * 1.4, p.r * 0.65, 0.55);
      ctx.fillStyle = p.kind === 'xp' ? '#4da6ba' : p.kind === 'coin' ? '#f5c15d' : '#2ea06b';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(p.x - p.r * 0.25, p.y - p.r * 0.25, Math.max(1, p.r * 0.3), 0, TAU);
      ctx.fill();
    }

    // soft footstep dust puffs
    for (const d of world.dust || []) {
      const k = 1 - d.t / d.life;
      if (k <= 0) continue;
      ctx.globalAlpha = k * 0.45;
      ctx.fillStyle = d.color || '#d6c19d';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r * (0.7 + (1 - k) * 0.8), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // swings (tapered Shahnameh golden slash ribbon arcs)
    for (const s of [...(world.swings || []), ...(world.slashArcs || [])]) {
      drawSlashRibbon(ctx, s);
    }

    // enemies (with soft radial contact shadows + interpolated draw positions)
    for (const e of world.enemies) {
      const pos = interpPos(e, a);
      drawShadow(pos.x, pos.y + e.r * 0.82, e.r * 1.15, e.r * 0.48, e.boss ? 0.9 : 0.7);
      drawEnemy(ctx, e, pos, world.hero, world.time);
    }

    // bullets
    for (const b of world.bullets) drawBullet(ctx, b);

    const hPos = interpPos(world.hero, a);

    // simorgh: orbiting bird (body + wing triangles)
    for (const wp of world.hero.weapons) {
      if (wp.angle === undefined || !wp.orbit) continue;
      const s = wp.orbit;
      for (let i = 0; i < s.count; i++) {
        const ang = wp.angle + (i / s.count) * TAU;
        const bx = hPos.x + Math.cos(ang) * s.radius;
        const by = hPos.y + Math.sin(ang) * s.radius;
        drawShadow(bx, by + 12, 10, 4.5, 0.35);
        drawBird(ctx, bx, by, ang + Math.PI / 2, world.time);
      }
    }

    // hero
    drawHero(ctx, world, hPos);

    // particles (dots + sparks + kill rings)
    for (const p of world.particles) {
      const k = 1 - p.t / p.life;
      if (k <= 0) continue;
      if (p.ring) {
        ctx.globalAlpha = k * 0.75;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2 + 3 * k;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + (1 - k) * 26, 0, TAU);
        ctx.stroke();
        continue;
      }
      ctx.globalAlpha = k;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * k + 1, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // floaters (Persian digits)
    ctx.textAlign = 'center';
    for (const f of world.floaters) {
      ctx.globalAlpha = Math.min(1, 2 - f.t / 0.45);
      ctx.font = f.dmg ? 'bold 12px "Vazirmatn", system-ui, sans-serif' : 'bold 13px "Vazirmatn", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(13,11,16,0.65)';
      const txt = toFaDigits(f.text);
      ctx.fillText(txt, f.x + 1, f.y + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(txt, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // boss shockwave windup telegraph
    for (const e of world.enemies) {
      if (e.shockwave?.state === 'windup') {
        const s = e.shockwave;
        const pos = interpPos(e, a);
        ctx.strokeStyle = 'rgba(245,193,93,0.72)';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, s.radius, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // boss spawn warning: pulsing crimson ring for first 1.5s after boss spawns
    for (const e of world.enemies) {
      if (!e.boss || e.hp <= 0) continue;
      const at = (world.waves?.bosses || []).find((b) => b.boss === e.id)?.time;
      const since = at === undefined ? -1 : world.time - at;
      if (since < 0 || since > 1.5) continue;
      const pos = interpPos(e, a);
      const pulse = 0.5 + 0.5 * Math.sin(world.time * 16);
      ctx.strokeStyle = `rgba(217,72,72,${0.35 + 0.45 * pulse})`;
      ctx.lineWidth = 3 + 3 * pulse;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, e.r + 18 + 10 * (since / 1.5), 0, TAU);
      ctx.stroke();
    }

    // Braziers soft additive warm light pools (low alpha so zero glare washout).
    drawBrazierLights(ctx, world.time);

    ctx.restore();

    // Screen-space atmospheric miniature vignette
    drawVignette(ctx, w, h, !!world.hero.fury?.active, world.time);

    // Off-screen boss / pre-spawn warning directional arrows
    if (world.bossWarning) {
      drawEdgeArrow(ctx, toScreenX(world.bossWarning.x), toScreenY(world.bossWarning.y), w, h, '#d94848', world.time);
    }
    for (const e of world.enemies) {
      if (!e.boss || e.dead || e.hp <= 0) continue;
      const pos = interpPos(e, a);
      drawEdgeArrow(ctx, toScreenX(pos.x), toScreenY(pos.y), w, h, '#f5c15d', world.time);
    }

    // hero hurt: subtle white flash + crimson vignette (screen-space)
    const hurt = world.hero.hurt > 0 ? world.hero.hurt / 0.3 : 0;
    if (hurt > 0) {
      ctx.fillStyle = `rgba(255,245,230,${Math.min(0.28, hurt * 0.4)})`;
      ctx.fillRect(0, 0, w, h);
      if (typeof ctx.createRadialGradient === 'function') {
        const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
        g.addColorStop(0, 'rgba(217,72,72,0)');
        g.addColorStop(1, `rgba(217,72,72,${0.5 * hurt})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // thumbstick (screen-space): ring at the touch origin + knob under the finger
    if (stick && stick.active) {
      ctx.strokeStyle = 'rgba(239,230,213,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(stick.ox, stick.oy, 70, 0, TAU);
      ctx.stroke();
      const kx = stick.ox + stick.vx * 70;
      const ky = stick.oy + stick.vy * 70;
      ctx.fillStyle = 'rgba(245,193,93,0.45)';
      ctx.beginPath();
      ctx.arc(kx, ky, 22, 0, TAU);
      ctx.fill();
    }
  }

  function drawArenaGround(ctx, camera, viewW, viewH) {
    const x0 = camera.x - viewW / 2 - 60;
    const y0 = camera.y - viewH / 2 - 60;
    const gw = viewW + 120;
    const gh = viewH + 120;

    if (stonePattern) {
      ctx.fillStyle = stonePattern;
      ctx.fillRect(x0, y0, gw, gh);
    } else {
      ctx.fillStyle = '#16121c';
      ctx.fillRect(x0, y0, gw, gh);
      const step = 60;
      const sx = Math.floor(x0 / step) * step;
      const sy = Math.floor(y0 / step) * step;
      ctx.strokeStyle = 'rgba(229,180,112,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = sx; x <= x0 + gw; x += step) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + gh);
      }
      for (let y = sy; y <= y0 + gh; y += step) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + gw, y);
      }
      ctx.stroke();
    }

    // Subtle concentric sanctuary carpet/courtyard medallion at arena center (0,0)
    ctx.strokeStyle = 'rgba(229,164,58,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 120, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(229,164,58,0.07)';
    ctx.beginPath();
    ctx.arc(0, 0, 260, 0, TAU);
    ctx.stroke();
  }

  function drawArenaEdge(ctx, time) {
    // Deep carved shadow rim outside playable courtyard
    ctx.strokeStyle = 'rgba(7,5,10,0.75)';
    ctx.lineWidth = 44;
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R + 28, 0, TAU);
    ctx.stroke();

    // Persepolis-style stone masonry rim blocks
    ctx.strokeStyle = '#332939';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R + 8, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(229,164,58,0.34)';
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // 8 carved octagonal stone braziers along the perimeter
    for (let i = 0; i < BRAZIER_COUNT; i++) {
      const ang = (i / BRAZIER_COUNT) * TAU;
      const bx = Math.cos(ang) * ARENA_R;
      const by = Math.sin(ang) * ARENA_R;
      const flicker = 0.85 + 0.15 * Math.sin(time * 9 + i * 1.7) * Math.cos(time * 13 + i);

      drawShadow(bx, by + 10, 20, 9, 0.75);
      // Stone pedestal
      ctx.fillStyle = '#2e2536';
      ctx.strokeStyle = '#e5a43a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const ka = (k / 8) * TAU + Math.PI / 8;
        const px = bx + Math.cos(ka) * 14;
        const py = by + Math.sin(ka) * 14;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner fire bowl + flame tongues
      ctx.fillStyle = '#120d14';
      ctx.beginPath();
      ctx.arc(bx, by, 8.5, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#d94848';
      ctx.beginPath();
      ctx.arc(bx, by, 6.2 * flicker, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#f5c15d';
      ctx.beginPath();
      ctx.arc(bx, by - 1, 3.6 * flicker, 0, TAU);
      ctx.fill();
      drawBrazierEmbers(ctx, bx, by, time, i);
    }
  }

  function drawBrazierEmbers(ctx, bx, by, time, seed) {
    for (let k = 0; k < 3; k++) {
      const phase = (time * (0.65 + k * 0.12) + seed * 0.37 + k * 0.33) % 1;
      const ex = bx + Math.sin(time * 2.8 + seed * 2 + k * 2.1) * (4 + phase * 10);
      const ey = by - 4 - phase * 34;
      const a = (1 - phase) * 0.72;
      ctx.globalAlpha = a;
      ctx.fillStyle = k === 0 ? '#fff4d6' : '#f5c15d';
      ctx.beginPath();
      ctx.arc(ex, ey, 1.4 + (1 - phase) * 1.1, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawInnerPillars(ctx, time) {
    for (let i = 0; i < INNER_PILLARS.length; i++) {
      const { x: px, y: py } = INNER_PILLARS[i];
      const flicker = 0.86 + 0.14 * Math.sin(time * 8.5 + i * 2.2) * Math.cos(time * 12.1 + i);

      drawShadow(px + 2, py + 12, 26, 12, 0.8);

      // Stepped carved sandstone pedestal base
      ctx.fillStyle = '#251e2c';
      ctx.strokeStyle = 'rgba(229,164,58,0.45)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, px - 18, py - 18, 36, 36, 6);
      ctx.fill();
      ctx.stroke();

      // Inner octagonal carved pillar cap
      ctx.fillStyle = '#33293a';
      ctx.strokeStyle = '#e5a43a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const ka = (k / 8) * TAU + Math.PI / 8;
        const cx = px + Math.cos(ka) * 13;
        const cy = py + Math.sin(ka) * 13;
        if (k === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Corner fire bowl & live ember flame
      ctx.fillStyle = '#120d14';
      ctx.beginPath();
      ctx.arc(px, py, 8.2, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#d94848';
      ctx.beginPath();
      ctx.arc(px, py, 6.2 * flicker, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#f5c15d';
      ctx.beginPath();
      ctx.arc(px, py - 1, 3.8 * flicker, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#fff4d6';
      ctx.beginPath();
      ctx.arc(px, py - 1.5, 1.8 * flicker, 0, TAU);
      ctx.fill();

      drawBrazierEmbers(ctx, px, py, time, i + 10);
    }
  }

  function drawBrazierLights(ctx, time) {
    if (typeof ctx.createRadialGradient !== 'function') return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < INNER_PILLARS.length; i++) {
      const { x: bx, y: by } = INNER_PILLARS[i];
      const pulse = 0.88 + 0.12 * Math.sin(time * 7.5 + i * 1.9);
      const rad = 148 * pulse;
      const g = ctx.createRadialGradient(bx, by, 4, bx, by, rad);
      g.addColorStop(0, 'rgba(245,175,70,0.14)');
      g.addColorStop(0.45, 'rgba(229,120,40,0.055)');
      g.addColorStop(1, 'rgba(229,100,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, rad, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < BRAZIER_COUNT; i++) {
      const ang = (i / BRAZIER_COUNT) * TAU;
      const bx = Math.cos(ang) * ARENA_R;
      const by = Math.sin(ang) * ARENA_R;
      const pulse = 0.88 + 0.12 * Math.sin(time * 8 + i * 2.1);
      const rad = 118 * pulse;
      const g = ctx.createRadialGradient(bx, by, 4, bx, by, rad);
      g.addColorStop(0, 'rgba(245,165,60,0.11)');
      g.addColorStop(0.45, 'rgba(229,120,40,0.045)');
      g.addColorStop(1, 'rgba(229,100,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, rad, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  function drawBossSummonRing(ctx, bw, time) {
    const maxT = bw.maxTimer > 0 ? bw.maxTimer : 1.5;
    const progress = 1 - clamp01(bw.timer / maxT);
    const pulse = 0.5 + 0.5 * Math.sin(time * 18);
    ctx.save();
    ctx.translate(bw.x, bw.y);

    // Soft crimson floor wash
    ctx.globalAlpha = 0.18 + 0.2 * progress;
    ctx.fillStyle = '#d94848';
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, TAU);
    ctx.fill();

    // Rotating 8-point shamseh rune star
    ctx.globalAlpha = 0.65 + 0.3 * pulse;
    ctx.rotate(time * 1.6);
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 2;
    for (let s = 0; s < 2; s++) {
      ctx.beginPath();
      const rot = s * (Math.PI / 4);
      for (let i = 0; i < 4; i++) {
        const ang = rot + (i * TAU) / 4;
        const px = Math.cos(ang) * 44;
        const py = Math.sin(ang) * 44;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Shrinking countdown ring
    ctx.strokeStyle = '#d94848';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 48 + (1 - progress) * 44, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  function drawSlashRibbon(ctx, s) {
    const k = clamp01(s.t / (s.dur || 0.2));
    const head = s.base - s.arc / 2 + s.arc * (0.25 + k * 0.55);
    const tail = head - s.arc * (0.85 - k * 0.35);
    ctx.save();
    ctx.lineCap = 'round';
    // Outer warm ember halo
    ctx.strokeStyle = `rgba(229,164,58,${(1 - k) * 0.45})`;
    ctx.lineWidth = 16 * (1 - k) + 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.range, tail, head);
    ctx.stroke();
    // Crisp bright ivory-gold core blade arc
    ctx.strokeStyle = `rgba(255,244,214,${(1 - k) * 0.92})`;
    ctx.lineWidth = 5.5 * (1 - k) + 1;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.range + 2, tail + s.arc * 0.12, head);
    ctx.stroke();
    ctx.restore();
  }

  function drawVignette(ctx, vw, vh, furyActive, time) {
    if (typeof ctx.createRadialGradient === 'function') {
      const g = ctx.createRadialGradient(
        vw / 2,
        vh / 2,
        Math.min(vw, vh) * 0.36,
        vw / 2,
        vh / 2,
        Math.max(vw, vh) * 0.72
      );
      g.addColorStop(0, 'rgba(13,11,16,0)');
      g.addColorStop(1, 'rgba(10,7,13,0.52)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
    }

    // Faint gold-leaf corner L-brackets while Fury is active.
    if (furyActive) {
      const pulse = 0.45 + 0.25 * Math.sin(time * 8);
      const pad = 12;
      const len = 26;
      ctx.save();
      ctx.strokeStyle = `rgba(245,193,93,${pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(pad, pad + len);
      ctx.lineTo(pad, pad);
      ctx.lineTo(pad + len, pad);
      // Top-right
      ctx.moveTo(vw - pad - len, pad);
      ctx.lineTo(vw - pad, pad);
      ctx.lineTo(vw - pad, pad + len);
      // Bottom-left
      ctx.moveTo(pad, vh - pad - len);
      ctx.lineTo(pad, vh - pad);
      ctx.lineTo(pad + len, vh - pad);
      // Bottom-right
      ctx.moveTo(vw - pad - len, vh - pad);
      ctx.lineTo(vw - pad, vh - pad);
      ctx.lineTo(vw - pad, vh - pad - len);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEdgeArrow(ctx, sx, sy, vw, vh, color, time) {
    const margin = 34;
    if (sx >= margin && sx <= vw - margin && sy >= margin && sy <= vh - margin) return;
    const cx = vw / 2;
    const cy = vh / 2;
    const dx = sx - cx;
    const dy = sy - cy;
    const ang = Math.atan2(dy, dx);
    const halfW = Math.max(20, vw / 2 - margin);
    const halfH = Math.max(20, vh / 2 - margin);
    const tx = dx !== 0 ? halfW / Math.abs(dx) : Infinity;
    const ty = dy !== 0 ? halfH / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty);
    const ax = cx + dx * t;
    const ay = cy + dy * t;
    const pulse = 0.72 + 0.28 * Math.sin(time * 12);

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0d0b10';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-8, 9);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-8, -9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawHero(ctx, world, pos) {
    const h = world.hero;
    const blink = h.invuln > 0 && Math.floor(h.invuln * 20) % 2 === 0;

    // Soft radial contact shadow directly beneath feet
    drawShadow(pos.x, pos.y + h.r * 0.85, h.r * 1.45, h.r * 0.58, 0.85);

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.globalAlpha = blink ? 0.45 : 1;

    // fury aura (Rostam)
    if (h.fury?.active) {
      ctx.strokeStyle = 'rgba(245,193,93,0.85)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, h.r + 10 + Math.sin(world.time * 12) * 3, 0, TAU);
      ctx.stroke();
    }
    // whirl ring (Gordafarid)
    if (h.whirl?.active) {
      ctx.save();
      ctx.rotate(world.time * 8);
      ctx.strokeStyle = 'rgba(236,72,153,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, h.r + 12, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, h.r + 16, (i / 3) * TAU, (i / 3) * TAU + 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Sohrab dash: after-images + speed lines
    if (h.charge?.active) {
      const k = Math.max(0, h.charge.timer / (h.charge.duration || 0.25));
      ctx.save();
      ctx.scale(h.moveX < 0 ? -1 : 1, 1);
      for (let i = 1; i <= 4; i++) {
        ctx.globalAlpha = 0.28 * k * (1 - i / 5);
        ctx.fillStyle = '#4da6ba';
        ctx.beginPath();
        ctx.moveTo(-i * 9, 0);
        ctx.lineTo(-i * 9 - 8, -5);
        ctx.lineTo(-i * 9 - 8, 5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 0.5 * k;
      ctx.strokeStyle = '#efe6d5';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-14, -3);
      ctx.lineTo(-34, -3);
      ctx.moveTo(-14, 3);
      ctx.lineTo(-34, 3);
      ctx.stroke();
      ctx.restore();
    }
    // front-shield arc (Gordafarid): faint, in the facing direction
    if (h.shieldFront && !h.whirl?.active) {
      const fx = h.moveX;
      const fy = h.moveY;
      const ang = Math.atan2(fy, fx);
      ctx.strokeStyle = 'rgba(245,193,93,0.34)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, h.r + 9, ang - 1.05, ang + 1.05);
      ctx.stroke();
    }

    ctx.globalAlpha = blink ? 0.45 : 1;
    drawHeroSprite(ctx, world);
    ctx.restore();

    // Sleek compact HP bar tucked cleanly beneath hero's contact shadow
    const bw = 42;
    const bh = 5;
    const bx = pos.x - bw / 2;
    const by = pos.y + h.r + 12;
    const ratio = clamp01(h.hp / Math.max(1, h.maxHp));
    const low = ratio < 0.3;

    ctx.fillStyle = 'rgba(13,11,16,0.88)';
    roundRectPath(ctx, bx - 1, by - 1, bw + 2, bh + 2, 3);
    ctx.fill();

    ctx.strokeStyle = low ? `rgba(217,72,72,${0.65 + 0.35 * Math.sin(world.time * 12)})` : 'rgba(229,164,58,0.45)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, bx - 1, by - 1, bw + 2, bh + 2, 3);
    ctx.stroke();

    if (ratio > 0) {
      ctx.fillStyle = low ? '#d94848' : ratio < 0.6 ? '#e5a43a' : '#2ea06b';
      roundRectPath(ctx, bx, by, bw * ratio, bh, 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawEnemyBody(ctx, e, hero, time, r, fill, stroke) {
    drawDemon(ctx, e, hero, time, r, fill, stroke);
  }

  function drawEnemy(ctx, e, pos, hero, time) {
    ctx.save();
    ctx.translate(pos.x, pos.y);
    const flash = e.flash > 0;
    const fill = flash ? '#ffffff' : e.def.color;
    const stroke = flash ? '#9ca3af' : e.def.stroke || (e.id === 'div_light' ? '#1f2937' : 'rgba(0,0,0,0.5)');
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    const r = e.r;
    drawEnemyBody(ctx, e, hero, time, r, fill, stroke);
    if (e.exploder?.fuse >= 0) {
      const k = 1 - e.exploder.fuse / 0.6;
      ctx.strokeStyle = `rgba(217,72,72,${0.5 + k * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6 + k * 6, 0, TAU);
      ctx.stroke();
    }
    if (e.charge?.state === 'windup') {
      ctx.strokeStyle = 'rgba(217,72,72,0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    if (e.boss) {
      // Phase 2 (<50% HP) crimson-gold escalating rune halo & orbiting embers
      if (e.hp > 0 && e.hp < e.maxHp * 0.5) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 14);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.strokeStyle = `rgba(217,72,72,${0.48 + 0.4 * pulse})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, e.r + 12 + pulse * 4, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(245,193,93,0.65)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, e.r + 19, time * 2.6, time * 2.6 + TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let k = 0; k < 6; k++) {
          const ang = time * 3.8 + (k / 6) * TAU;
          const ox = Math.cos(ang) * (e.r + 16);
          const oy = Math.sin(ang) * (e.r + 16);
          ctx.fillStyle = k % 2 === 0 ? '#f5c15d' : '#d94848';
          ctx.beginPath();
          ctx.arc(ox, oy, 2.8, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
      const bw = 92;
      const ratio = clamp01(e.hp / Math.max(1, e.maxHp));
      ctx.fillStyle = '#0d0b10';
      roundRectPath(ctx, pos.x - bw / 2 - 1, pos.y - e.r - 19, bw + 2, 9, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(229,164,58,0.65)';
      ctx.lineWidth = 1;
      roundRectPath(ctx, pos.x - bw / 2 - 1, pos.y - e.r - 19, bw + 2, 9, 3);
      ctx.stroke();
      ctx.fillStyle = '#d94848';
      roundRectPath(ctx, pos.x - bw / 2, pos.y - e.r - 18, bw * ratio, 7, 2);
      ctx.fill();
    }
  }

  function drawBird(ctx, x, y, dir, time = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir);
    ctx.fillStyle = '#4da6ba';
    ctx.strokeStyle = '#efe6d5';
    ctx.lineWidth = 1.5;
    // body
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, 5);
    ctx.lineTo(-6, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // wings (flap)
    const flap = Math.sin(time * 18) * 5;
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(-8, -9 - flap);
    ctx.lineTo(-10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(-8, 9 + flap);
    ctx.lineTo(-10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawBullet(ctx, b) {
    ctx.fillStyle = b.color;
    if (b.shape === 'spear') {
      const len = Number(b.len) > 0 ? Number(b.len) : 28;
      const hw = Math.max(3, (Number(b.r) || 5) * 0.72);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      // Wooden shaft
      ctx.strokeStyle = '#9a6b38';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-len * 0.65, 0);
      ctx.lineTo(len * 0.25, 0);
      ctx.stroke();
      // Leaf-shaped steel spearhead tinted by hero weapon color
      ctx.fillStyle = b.color || '#cbd5e1';
      ctx.strokeStyle = '#efe6d5';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(len * 0.6, 0);
      ctx.lineTo(len * 0.12, hw);
      ctx.lineTo(len * 0.22, 0);
      ctx.lineTo(len * 0.12, -hw);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'arrow' || b.shape === 'knife') {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, 4);
      ctx.lineTo(-6, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
    }
  }

  return { draw, resize };
}
