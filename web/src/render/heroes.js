// heroes.js — the three Shahnameh heroes as rigged vector characters.
// Each hero is drawn from the shared 2D skeleton (rig.js) with its own colours,
// head-gear, weapon and silhouette. Rendering only; reads world state.

import { SKELETON, walkCycle, attackPose, lungePose, guardPose, limb, jointDot, blob } from './rig.js';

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
};

/** Which hero is playing: by colour first (set from JSON), else by weapon. */
function heroKind(h) {
  const c = (h.color || '').toLowerCase();
  if (c === '#0ea5e9' || (h.weapons || []).some((w) => w.id === 'spear')) return 'sohrab';
  if (c === '#ec4899' || (h.weapons || []).some((w) => w.id === 'lanceshield')) return 'gordafarid';
  return 'rostam';
}

/** Whether the hero is currently attacking (mace swing just started / dash). */
function attacking(world) {
  const s = world.swings || [];
  return (s.length > 0 && s[s.length - 1].t / s[s.length - 1].dur < 0.6) || !!world.hero.charge?.active;
}

/** Draw a weapon at (x,y) with absolute angle a. */
function drawWeapon(ctx, kind, x, y, a, look) {
  if (kind === 'mace') {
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
    ctx.fillStyle = look.metal;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'spear' || kind === 'lanceshield') {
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
    ctx.fillStyle = look.metal;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }
}

function drawHead(ctx, j, kind, look, t) {
  const hx = j.head.x;
  const hy = j.head.y;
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
  } else {
    // long braid
    blob(ctx, hx, hy - 2.8, 4.3, 2.4, look.hair, INK, 1.2);
    limb(ctx, hx - 3.5, hy, -UP + 0.3, 9, 2.4, look.hair, INK, 1);
  }
  // eye
  ctx.fillStyle = INK;
  ctx.fillRect(hx + 1.6, hy - 0.6, 1.2, 1.2);
}

/** Shared body draw; `kind` picks the silhouette details. */
function drawBody(ctx, world, h, kind, look) {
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

  const j = SKELETON.solve(pose);
  const hipX = 0;
  const hipY = 0;

  // --- back leg / back arm (darker) ---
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

  // --- front leg ---
  limb(ctx, j.kneeR.x, j.kneeR.y, j.kneeR.a, j.kneeR.len, 3.4, look.cloth, INK, 1.5);
  limb(ctx, j.footR.x, j.footR.y, j.footR.a, j.footR.len, 3, '#5a3a1c', INK, 1.5);

  // --- head ---
  drawHead(ctx, j, kind, look, t);

  // --- front arm + weapon ---
  const hand = j.handR;
  limb(ctx, j.shoulderR.x, j.shoulderR.y, j.shoulderR.a, j.shoulderR.len + j.elbowR.len, 3.2, look.skin, INK, 1.5);
  const wpn = (h.weapons || [])[0]?.id || 'mace';
  drawWeapon(ctx, wpn, hand.x, hand.y, j.shoulderR.a - 0.55, look);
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
  ctx.save();
  if (faceLeft) ctx.scale(-1, 1);
  ctx.scale(1.6, 1.6); // fills the hp ring; readable at phone size
  // squash & stretch: tiny bob while moving
  const bob = h.vel > 4 ? Math.abs(Math.sin(world.time * 12)) * -1.2 : 0;
  ctx.translate(0, 1.5 + bob); // body spans y -13..+7 → centred on the hit circle
  drawBody(ctx, world, h, kind, look);
  ctx.restore();
}

export { LOOKS };
