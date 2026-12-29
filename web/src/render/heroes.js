// heroes.js: the three Shahnameh heroes as rigged vector characters.
// Each hero is drawn from the shared 2D skeleton (rig.js) with its own colours,
// head-gear, weapon and silhouette. Rendering only; reads world state.

import { SKELETON, walkCycle, attackPose, lungePose, guardPose, limb, jointDot, blob } from './rig.js';
import { heroVisualTier } from '../game/world.js';

const TAU = Math.PI * 2;
const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;
const INK = '#1c1002';

const LOOKS = {
  rostam: {
    skin: '#f4c58a', cloth: '#d97706', cloth2: '#92400e', hair: '#3b2a1a', metal: '#9ca3af',
    stripes: '#451a03', // tiger-skin
  },
  sohrab: {
    skin: '#f7d7b0', cloth: '#0ea5e9', cloth2: '#0c4a6e', hair: '#1f2937', metal: '#cbd5e1',
    cape: '#fbbf24',
  },
  gordafarid: {
    skin: '#f9d9c4', cloth: '#ec4899', cloth2: '#831843', hair: '#7c2d12', metal: '#fcd34d',
    shield: '#fde68a',
  },
  siavash: {
    skin: '#f6d5b2', cloth: '#f5efe6', cloth2: '#c9bfb1', hair: '#1e1b22', metal: '#f5c15d',
    sash: '#f97316',
  },
  zal: {
    skin: '#f5d6ba', cloth: '#e7e5e4', cloth2: '#a8a29e', hair: '#f8fafc', metal: '#f5c15d',
    sash: '#38bdf8',
  },
  arash: {
    skin: '#f3c69f', cloth: '#0284c7', cloth2: '#0c4a6e', hair: '#1e293b', metal: '#e2e8f0',
    cape: '#38bdf8',
  },
  kaveh: {
    skin: '#eab689', cloth: '#b45309', cloth2: '#78350f', hair: '#292524', metal: '#d6d3d1',
    apron: '#7c2d12', banner: '#dc2626',
  },
  esfandiyar: {
    skin: '#f4c58a', cloth: '#f59e0b', cloth2: '#92400e', hair: '#1c1917', metal: '#fde68a',
    cape: '#b45309',
  },
  tahmineh: {
    skin: '#fae3d2', cloth: '#a78bfa', cloth2: '#5b21b6', hair: '#1f2937', metal: '#e2e8f0',
    sash: '#f5c15d',
  },
  bijan: {
    skin: '#f3c69f', cloth: '#22c55e', cloth2: '#14532d', hair: '#292524', metal: '#cbd5e1',
    sash: '#f5c15d',
  },
  faramarz: {
    skin: '#f5c89e', cloth: '#fb7185', cloth2: '#881337', hair: '#3b2a1a', metal: '#f5c15d',
    cape: '#e11d48',
  },
  bahram: {
    skin: '#f2c191', cloth: '#eab308', cloth2: '#713f12', hair: '#1c1917', metal: '#fef08a',
    sash: '#dc2626',
  },
};

const KNOWN_HEROES = new Set(['rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh', 'esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram']);

/** Which hero is playing: explicit id first, falling back to color only for legacy callers. */
function heroKind(h) {
  if (KNOWN_HEROES.has(h.id)) return h.id;
  const c = (h.color || '').toLowerCase();
  if (c === '#0ea5e9') return 'sohrab';
  if (c === '#ec4899') return 'gordafarid';
  if (c === '#f97316') return 'siavash';
  if (c === '#d6d3d1') return 'zal';
  if (c === '#38bdf8') return 'arash';
  if (c === '#b45309') return 'kaveh';
  return 'rostam';
}

/** Whether the hero is currently attacking (mace swing just started / dash). */
function attacking(world) {
  const s = world.swings || [];
  return (s.length > 0 && s[s.length - 1].t / s[s.length - 1].dur < 0.6) || !!world.hero.charge?.active;
}

/** Draw a weapon at (x,y) with absolute angle a. */
function drawWeapon(ctx, kind, x, y, a, look, tier = 1) {
  const rim = tier >= 2 ? '#f5c15d' : INK;
  if (kind === 'mace' || kind === 'dezh_rooyin') {
    // handle
    limb(ctx, x, y, a, 12, 2.5, '#5b3a1e', INK, 1);
    const hx = x + Math.cos(a) * 12;
    const hy = y + Math.sin(a) * 12;
    // flanged head
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(a);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU;
      const rr = i % 2 === 0 ? 5 : 3;
      ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = tier >= 3 ? '#ffd460' : look.metal;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = tier >= 2 ? 1.6 : 1.5;
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'spear' || kind === 'lanceshield' || kind === 'tir_arash_kamangir') {
    // long shaft + leaf-shaped head
    limb(ctx, x, y, a, 22, 2.2, '#8b5a2b', INK, 1);
    const hx = x + Math.cos(a) * 26;
    const hy = y + Math.sin(a) * 26;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-3, 3);
    ctx.lineTo(-3, -3);
    ctx.closePath();
    ctx.fillStyle = tier >= 3 ? '#ffd460' : look.metal;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = tier >= 2 ? 1.4 : 1.2;
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'firebrand' || kind === 'angha_atashin') {
    // Sacred torch shaft + blazing saffron-gold and vermilion flame crown
    limb(ctx, x, y, a, 14, 2.3, '#5b3a1e', INK, 1);
    const fx = x + Math.cos(a) * 16;
    const fy = y + Math.sin(a) * 16;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(a);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.quadraticCurveTo(2, -5.5, -3.5, -3);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-3.5, 3);
    ctx.quadraticCurveTo(2, 5.5, 8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#f5c15d';
    ctx.beginPath();
    ctx.arc(1.5, 0, 2.7, 0, TAU);
    ctx.fill();
    ctx.restore();
  } else if (kind === 'kaveh_axe' || kind === 'derafsh_atashin') {
    limb(ctx, x, y, a, 16, 2.4, '#5b3a1e', INK, 1);
    const hx = x + Math.cos(a) * 14;
    const hy = y + Math.sin(a) * 14;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(a);
    ctx.fillStyle = tier >= 3 ? '#ffd460' : look.metal;
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.quadraticCurveTo(6, -7, 2, -9.5);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-3, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'kamand' || kind === 'kamand_ezhdahaband') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.strokeStyle = tier >= 3 ? '#ffd460' : '#d6b47c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(7, 0, 5.5, 0, TAU);
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'wind_whip' || kind === 'tondbad_shomal') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.strokeStyle = tier >= 3 ? '#f5c15d' : '#7dd3fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(7, -6, 14, 0);
    ctx.quadraticCurveTo(18, 4, 21, -2);
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'mirror_shield' || kind === 'ayeneh_eskandar') {
    ctx.save();
    ctx.translate(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
    ctx.fillStyle = tier >= 3 ? '#fef08a' : '#bae6fd';
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'moon_ring' || kind === 'helal_jamshid') {
    ctx.save();
    ctx.translate(x + Math.cos(a) * 7, y + Math.sin(a) * 7);
    ctx.rotate(a);
    ctx.strokeStyle = tier >= 3 ? '#ffd460' : '#a78bfa';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, -1.2, 1.2);
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'twin_javelins' || kind === 'dopeykan_tahamtan') {
    limb(ctx, x, y, a, 18, 2.0, '#fb7185', INK, 0.9);
  } else if (kind === 'whirlpool' || kind === 'chah_bijan' || kind === 'damavand_rain' || kind === 'atashfeshan_sepand' || kind === 'war_drum' || kind === 'koos_shahi') {
    ctx.save();
    ctx.translate(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
    ctx.fillStyle = kind.includes('drum') || kind.includes('koos') ? '#eab308' : kind.includes('rain') || kind.includes('atash') ? '#f97316' : '#38bdf8';
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawHead(ctx, j, kind, look, t, tier = 1) {
  const hx = j.head.x;
  const hy = j.head.y;
  // Tier 3 animated golden Shahnameh Farr arch halo behind head
  if (tier >= 3) {
    const pulse = 0.72 + 0.22 * Math.sin(t * 4);
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hx, hy - 1, 7.6, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.fillStyle = '#fff4d6';
    ctx.beginPath();
    ctx.arc(hx, hy - 8.6, 1.1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // head
  blob(ctx, hx, hy, 4.2, 4.6, look.skin, INK, 1.5);
  // hair / helmet
  if (kind === 'rostam') {
    // tall helmet with a crest
    blob(ctx, hx, hy - 3.2, 4.4, 2.6, look.metal, INK, 1.2);
    ctx.beginPath();
    ctx.moveTo(hx - 1, hy - 5.4);
    ctx.lineTo(hx, hy - 9);
    ctx.lineTo(hx + 1, hy - 5.4);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    // beard
    ctx.beginPath();
    ctx.arc(hx + 1.5, hy + 2.6, 2.6, 0, Math.PI);
    ctx.fillStyle = look.hair;
    ctx.fill();
  } else if (kind === 'sohrab') {
    // short hair, headband
    blob(ctx, hx, hy - 2.6, 4.2, 2.2, look.hair, INK, 1.2);
    ctx.strokeStyle = look.cape;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(hx - 4, hy - 1.4);
    ctx.lineTo(hx + 4, hy - 1.4);
    ctx.stroke();
  } else if (kind === 'siavash') {
    // Dark royal hair + golden Shahnameh prince diadem with ember gem
    blob(ctx, hx, hy - 2.6, 4.3, 2.3, look.hair, INK, 1.2);
    ctx.fillStyle = look.metal;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(hx - 4.2, hy - 1.5);
    ctx.lineTo(hx - 2.8, hy - 5.2);
    ctx.lineTo(hx, hy - 6.6);
    ctx.lineTo(hx + 2.8, hy - 5.2);
    ctx.lineTo(hx + 4.2, hy - 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = look.sash;
    ctx.beginPath();
    ctx.arc(hx, hy - 3.6, 1.15, 0, TAU);
    ctx.fill();
  } else if (kind === 'zal') {
    // Silver hair, long white sage beard, and Simorgh golden feather crest
    blob(ctx, hx, hy - 2.6, 4.3, 2.4, look.hair, INK, 1.2);
    ctx.beginPath();
    ctx.arc(hx + 1.4, hy + 2.8, 2.7, 0, Math.PI);
    ctx.fillStyle = look.hair;
    ctx.fill();
    ctx.strokeStyle = look.metal;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(hx - 1.5, hy - 4.8);
    ctx.quadraticCurveTo(hx + 1, hy - 9.5, hx + 4.2, hy - 7.8);
    ctx.stroke();
  } else if (kind === 'arash') {
    // Dark swept hair + sky-blue archer headband & plume
    blob(ctx, hx, hy - 2.6, 4.2, 2.3, look.hair, INK, 1.2);
    ctx.strokeStyle = look.cape;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(hx - 4.1, hy - 1.4);
    ctx.lineTo(hx + 4.1, hy - 1.4);
    ctx.stroke();
    ctx.fillStyle = '#f5c15d';
    ctx.beginPath();
    ctx.moveTo(hx - 2.8, hy - 2.2);
    ctx.lineTo(hx - 6.8, hy - 5.2);
    ctx.lineTo(hx - 4.5, hy - 1.6);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'kaveh') {
    // Blacksmith crimson headband + thick beard
    blob(ctx, hx, hy - 2.8, 4.4, 2.2, look.hair, INK, 1.2);
    ctx.strokeStyle = look.banner;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx - 4.2, hy - 1.6);
    ctx.lineTo(hx + 4.2, hy - 1.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hx + 1.5, hy + 2.8, 2.8, 0, Math.PI);
    ctx.fillStyle = look.hair;
    ctx.fill();
  } else {
    // long braid
    blob(ctx, hx, hy - 2.8, 4.3, 2.4, look.hair, INK, 1.2);
    limb(ctx, hx - 3.5, hy, -UP + 0.3, 9, 2.4, look.hair, INK, 1);
  }
  // Tier 2+ subtle gold tazhib trim band on headgear
  if (tier >= 2) {
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(hx - 4, hy - 1.7);
    ctx.lineTo(hx + 4, hy - 1.7);
    ctx.stroke();
  }
  // eye
  ctx.fillStyle = INK;
  ctx.fillRect(hx + 1.6, hy - 0.6, 1.2, 1.2);
}

/** Shared body draw; `kind` picks the silhouette details, `tier` picks visual evolution 1..3. */
function drawBody(ctx, world, h, kind, look, tier = 1) {
  const t = world.time;
  const speed = h.vel || 0;
  const moving = speed > 4;
  const atk = attacking(world);
  const whirl = !!h.whirl?.active;
  const fury = !!h.fury?.active;

  // --- pose ---
  let pose = {
    chest: [0, 1],
    kneeL: [0.15, 1],
    kneeR: [-0.15, 1],
    // arms hang down from the shoulders (chest points up, so down = PI ± tilt)
    shoulderL: [Math.PI + 0.35, 1],
    elbowL: [0.5, 1],
    shoulderR: [Math.PI - 0.35, 1],
    elbowR: [-0.5, 1],
  };
  if (moving) {
    const w = walkCycle(t, Math.min(1, speed / 145));
    Object.assign(pose, {
      kneeL: [w.kneeL[0], 1],
      kneeR: [w.kneeR[0], 1],
      footL: [w.footL[0], 1],
      footR: [w.footR[0], 1],
      elbowL: [0.5 - Math.max(0, w.elbowL[0]) * 0.5, 1],
      elbowR: [-0.5 - Math.max(0, w.elbowR[0]) * 0.5, 1],
    });
  } else {
    // idle breathing
    const br = Math.sin(t * 2 * Math.PI * 1.1) * 0.03;
    pose.chest = [0, 1 + br];
  }
  if (atk) {
    const s = world.swings?.[world.swings.length - 1];
    const p = h.charge?.active ? 0.5 : s ? s.t / s.dur : 0.5;
    const a = attackPose(p);
    // weapon arm swings from up-back (wind-up) to forward-down (strike)
    pose.shoulderR = [a.shoulderR[0], 1];
    pose.elbowR = [a.elbowR[0], 1];
    pose.chest = [0 + (a.chest?.[0] || 0) * 0.3, 1];
  }
  if (h.charge?.active) Object.assign(pose, lungePose(), { chest: [0.35, 1] });
  if (whirl) pose = { ...pose, ...guardPose() };
  if (fury) pose.chest = [-0.08, 1];
  const kick = Math.max(0, Math.min(1, Number(h.recoilKick) || 0));
  if (kick > 0.01) {
    pose.shoulderR = [(pose.shoulderR?.[0] || 0) - kick * 0.42, 1];
    pose.chest = [(pose.chest?.[0] || 0) - kick * 0.16, 1];
  }

  const j = SKELETON.solve(pose);
  const hipX = 0;
  const hipY = 0;

  // --- back leg / back arm (darker) ---
  // Tier 3 compact secondary weapon silhouette on back when >=2 weapons carried.
  if (tier >= 3 && Array.isArray(h.weapons) && h.weapons.length >= 2) {
    ctx.save();
    ctx.translate(j.chest.x - 1.5, j.chest.y + 3);
    ctx.rotate(-0.85);
    ctx.strokeStyle = '#8b5a2b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(0, -10);
    ctx.stroke();
    ctx.fillStyle = '#f5c15d';
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(2.4, -8.5);
    ctx.lineTo(-2.4, -8.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Tier 3 longer 2-segment swaying royal sash / cape behind torso.
  if (tier >= 3) {
    const sway = Math.sin(t * 5) * 1.8;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(j.chest.x - 2, j.chest.y + 1);
    ctx.lineTo(j.chest.x - 7.5 + sway * 0.5, j.chest.y + 6);
    ctx.lineTo(j.chest.x - 9.5 + sway, j.chest.y + 12.5);
    ctx.lineTo(j.chest.x - 3.5 + sway * 0.6, j.chest.y + 11.5);
    ctx.lineTo(j.chest.x - 1.5, j.chest.y + 6.5);
    ctx.closePath();
    ctx.fillStyle = look.cape || look.sash || look.cloth2;
    ctx.fill();
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 1.0;
    ctx.stroke();
    ctx.restore();
  }
  limb(ctx, j.kneeL.x, j.kneeL.y, j.kneeL.a, j.kneeL.len, 3.2, look.cloth2, INK, 1.5);
  limb(ctx, j.footL.x, j.footL.y, j.footL.a, j.footL.len, 2.8, '#4b2e14', INK, 1.5);
  limb(ctx, j.shoulderL.x, j.shoulderL.y, j.shoulderL.a, j.shoulderL.len + j.elbowL.len, 3, look.cloth2, INK, 1.5);

  // --- torso: from the hips (0,0) up to the shoulders (top of chest) ---
  const cx = j.shoulderL.x / 2;
  const cy = j.shoulderL.y / 2;
  blob(ctx, cx, cy, 5.2, 6.0, look.cloth, INK, 1.5, j.chest.a - UP);
  if (kind === 'rostam') {
    // tiger stripes
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(j.chest.a - UP);
    ctx.strokeStyle = look.stripes;
    ctx.lineWidth = 1.3;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(-4, i * 3);
      ctx.lineTo(4, i * 3 + 1.2);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (kind === 'sohrab') {
    // cape behind
    ctx.beginPath();
    ctx.moveTo(j.chest.x - 2, j.chest.y + 1);
    ctx.lineTo(j.chest.x - 7, j.chest.y + 8);
    ctx.lineTo(j.chest.x - 1, j.chest.y + 7);
    ctx.closePath();
    ctx.fillStyle = look.cape;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  if (kind === 'siavash') {
    // Diagonal ember-vermilion sash across ivory ceremonial cloak
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(j.chest.a - UP);
    ctx.strokeStyle = look.sash;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-4, -3.5);
    ctx.lineTo(4.2, 3.8);
    ctx.stroke();
    ctx.strokeStyle = look.metal;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-4.2, -1.8);
    ctx.lineTo(3.8, 5.2);
    ctx.stroke();
    ctx.restore();
  }
  if (kind === 'kaveh') {
    // Leather blacksmith apron over chest
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(j.chest.a - UP);
    ctx.fillStyle = look.apron;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.0;
    ctx.fillRect(-3.6, -2.5, 7.2, 8.2);
    ctx.strokeRect(-3.6, -2.5, 7.2, 8.2);
    ctx.restore();
  }
  if (kind === 'zal') {
    // Sky-silver Simorgh sash
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(j.chest.a - UP);
    ctx.strokeStyle = look.sash;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(-4, -3.2);
    ctx.lineTo(4, 3.6);
    ctx.stroke();
    ctx.restore();
  }
  if (kind === 'arash') {
    // Compact quiver silhouette behind shoulder
    ctx.save();
    ctx.translate(cx - 4.2, cy - 1);
    ctx.rotate(-0.45);
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.0;
    ctx.fillRect(-1.8, -5.5, 3.6, 9);
    ctx.strokeRect(-1.8, -5.5, 3.6, 9);
    ctx.restore();
  }

  // Tier 2+ gold tazhib belt trim across waist
  if (tier >= 2) {
    ctx.save();
    ctx.translate(cx, cy + 3.2);
    ctx.rotate(j.chest.a - UP);
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-4.8, 0);
    ctx.lineTo(4.8, 0);
    ctx.stroke();
    ctx.restore();
  }

  // --- front leg ---
  limb(ctx, j.kneeR.x, j.kneeR.y, j.kneeR.a, j.kneeR.len, 3.4, look.cloth, INK, 1.5);
  limb(ctx, j.footR.x, j.footR.y, j.footR.a, j.footR.len, 3, '#5a3a1c', INK, 1.5);

  // --- head ---
  drawHead(ctx, j, kind, look, t, tier);

  // --- front arm + weapon ---
  const hand = j.handR;
  limb(ctx, j.shoulderR.x, j.shoulderR.y, j.shoulderR.a, j.shoulderR.len + j.elbowR.len, 3.2, look.skin, INK, 1.5);
  const wpn = (h.weapons || [])[0]?.id || 'mace';
  drawWeapon(ctx, wpn, hand.x, hand.y, j.shoulderR.a - 0.55, look, tier);
  jointDot(ctx, hand.x, hand.y, 1.6, look.skin, INK, 1);

  // --- shield (Gordafarid) ---
  if (kind === 'gordafarid') {
    const sx = j.shoulderL.x + Math.cos(j.shoulderL.a) * 7;
    const sy = j.shoulderL.y + Math.sin(j.shoulderL.a) * 7;
    ctx.beginPath();
    ctx.arc(sx, sy, 5.2, 0, TAU);
    ctx.fillStyle = look.shield;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, 1.4, 0, TAU);
    ctx.fillStyle = look.cloth;
    ctx.fill();
  }
}

/**
 * Draw the hero. The caller has translated to (h.x, h.y) in world space and
 * applied the camera zoom. Flip so the character faces its movement direction.
 */
export function drawHeroSprite(ctx, world) {
  const h = world.hero;
  const kind = heroKind(h);
  const look = LOOKS[kind];
  const faceLeft = h.moveX < 0;
  const kick = Math.max(0, Math.min(1, Number(h.recoilKick) || 0));
  ctx.save();
  if (kick > 0.01) {
    const ang = Number.isFinite(h.recoilAngle) ? h.recoilAngle : faceLeft ? Math.PI : 0;
    ctx.translate(-Math.cos(ang) * kick * 4.5, -Math.sin(ang) * kick * 4.5);
  }
  if (faceLeft) ctx.scale(-1, 1);
  ctx.scale(1.6, 1.6); // fills the hp ring; readable at phone size
  // squash & stretch: tiny bob while moving
  const bob = h.vel > 4 ? Math.abs(Math.sin(world.time * 12)) * -1.2 : 0;
  ctx.translate(0, 1.5 + bob); // body spans y -13..+7 -> centred on the hit circle
  drawBody(ctx, world, h, kind, look, heroVisualTier(world));
  ctx.restore();
}

/**
 * Draw a framed Shahnameh medallion portrait of a rigged hero.
 * Safe when heroDef.weapons holds strings, objects, or is omitted (uses startWeapon).
 */
export function drawHeroPortrait(ctx, w, h, heroDef, time = 0) {
  const cx = w / 2;
  const cy = h / 2;
  const rad = Math.min(w, h) * 0.46;
  const def = heroDef || {};
  const id = KNOWN_HEROES.has(def.id) ? def.id : heroKind({ id: def.id, color: def.color });
  const look = LOOKS[id] || LOOKS.rostam;
  const accent = def.color || look.cloth;
  const defaultStart = {
    sohrab: 'spear',
    gordafarid: 'lanceshield',
    siavash: 'firebrand',
    zal: 'simorgh',
    arash: 'bow',
    kaveh: 'kaveh_axe',
    esfandiyar: 'mace',
    tahmineh: 'moon_ring',
    bijan: 'kamand',
    faramarz: 'twin_javelins',
    bahram: 'wind_whip',
  }[id] || 'mace';
  const rawWeapons = Array.isArray(def.weapons) && def.weapons.length
    ? def.weapons.map((wp) => (typeof wp === 'string' ? { id: wp, level: 1 } : wp))
    : [{ id: def.startWeapon || defaultStart, level: 1 }];

  ctx.save();
  ctx.clearRect?.(0, 0, w, h);

  // Subtle warm Damavand medallion backdrop with gold tazhib rim.
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, TAU);
  if (typeof ctx.createRadialGradient === 'function') {
    const bg = ctx.createRadialGradient(cx, cy - rad * 0.25, rad * 0.1, cx, cy, rad);
    bg.addColorStop(0, '#2c2230');
    bg.addColorStop(0.65, '#19141f');
    bg.addColorStop(1, '#0e0b12');
    ctx.fillStyle = bg;
  } else {
    ctx.fillStyle = '#1b1522';
  }
  ctx.fill();

  // Clip portrait content inside the circular medallion.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, rad - 1.5, 0, TAU);
  ctx.clip?.();

  // Soft hero-tinted glow behind the figure.
  if (typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(cx, cy + rad * 0.1, 2, cx, cy, rad * 0.9);
    glow.addColorStop(0, accent + '55');
    glow.addColorStop(1, accent + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  // Draw the rigged hero centered and framed (waist/full hero silhouette).
  const scale = Math.min(w, h) / 36;
  ctx.translate(cx - 1.5 * scale * 0.5, cy + rad * 0.28);
  ctx.scale(scale, scale);
  const fakeWorld = {
    time,
    swings: [],
    hero: {
      id,
      color: accent,
      vel: 0,
      moveX: 1,
      moveY: 0,
      weapons: rawWeapons,
      fury: { active: false },
      charge: null,
      whirl: null,
      firewalk: null,
    },
  };
  drawBody(ctx, fakeWorld, fakeWorld.hero, id, look);
  ctx.restore();

  // Outer gold tazhib ring + four tiny cardinal diamond studs.
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, TAU);
  ctx.strokeStyle = '#e5a43a';
  ctx.lineWidth = Math.max(1.5, rad * 0.06);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, rad - 3, 0, TAU);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.globalAlpha = 1;

  for (let i = 0; i < 4; i++) {
    const ang = (i * TAU) / 4;
    const dx = cx + Math.cos(ang) * rad;
    const dy = cy + Math.sin(ang) * rad;
    ctx.beginPath();
    ctx.moveTo(dx, dy - 2);
    ctx.lineTo(dx + 2, dy);
    ctx.lineTo(dx, dy + 2);
    ctx.lineTo(dx - 2, dy);
    ctx.closePath();
    ctx.fillStyle = '#f5c15d';
    ctx.fill();
  }
  ctx.restore();
}

export { LOOKS };
