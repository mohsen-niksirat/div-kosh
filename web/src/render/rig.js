// rig.js — tiny DOM-free 2D vector rig for the heroes (and anything else that
// needs a body). Pure math + canvas ctx calls. Nothing here knows about the game.
//
// Conventions:
//   - Local space, origin at the hips, +x = forward (the character looks right),
//     +y = down (canvas). Scale is "1 unit = 1 px at hero scale"; callers scale.
//   - Angles are radians, 0 = pointing forward (+x), positive = clockwise
//     (toward +y, i.e. downward) because canvas y is flipped.
//   - A pose is `{ jointName: [angleOffset, lenScale] }`; missing joints keep the
//     rest pose. Poses are plain objects so they can be blended / cached.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;

/** Rest skeleton: joint -> { x, y, parent, len } in local space. */
export const REST = {
  // legs hang from the hips; angles are relative to straight-down (+PI/2).
  kneeL: { x: -1, y: 0, parent: null, len: 7, base: DOWN },
  footL: { x: 0, y: 0, parent: 'kneeL', len: 7, base: 0 },
  kneeR: { x: 1, y: 0, parent: null, len: 7, base: DOWN },
  footR: { x: 0, y: 0, parent: 'kneeR', len: 7, base: 0 },
  // spine: hips -> chest -> head (angles relative to straight-up, -PI/2).
  chest: { x: 0, y: -1, parent: null, len: 9, base: UP },
  neck: { x: 0, y: 0, parent: 'chest', len: 3, base: 0 },
  head: { x: 0, y: 0, parent: 'neck', len: 5, base: 0 },
  // arms from the shoulders (shoulder sits on the chest top).
  shoulderL: { x: 0, y: 0, parent: 'chest', len: 0, base: 0 },
  elbowL: { x: 0, y: 0, parent: 'shoulderL', len: 6, base: 0 },
  handL: { x: 0, y: 0, parent: 'elbowL', len: 0, base: 0 },
  shoulderR: { x: 0, y: 0, parent: 'chest', len: 0, base: 0 },
  elbowR: { x: 0, y: 0, parent: 'shoulderR', len: 6, base: 0 },
  handR: { x: 0, y: 0, parent: 'elbowR', len: 0, base: 0 },
};

/**
 * Build a Skeleton: an ordered list of bones { name, parent, len, angle (rest),
 * absolute rest angle }. Bone angle is measured from the parent's direction.
 * Order = draw order (back limbs first so front limbs overlap them).
 */
export function Skeleton(def) {
  const order = [];
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const j = def[name];
    if (j.parent) visit(j.parent);
    order.push({ name, parent: j.parent, len: j.len, x: j.x, y: j.y, base: j.base || 0 });
  };
  for (const n of ['kneeL', 'footL', 'shoulderL', 'elbowL', 'handL', 'kneeR', 'footR', 'chest', 'neck', 'head', 'shoulderR', 'elbowR', 'handR']) visit(n);
  return {
    bones: order,
    names: order.map((b) => b.name),
    /** Resolve the skeleton with a pose; returns { name: {x, y, a} } (absolute angles). */
    solve(pose = {}) {
      const out = {};
      for (const b of order) {
        const p = pose[b.name];
        const da = p ? p[0] : 0;
        const ls = p ? p[1] : 1;
        const parent = b.parent ? out[b.parent] : null;
        if (!parent) {
          out[b.name] = { x: b.x, y: b.y, a: b.base + da, len: b.len * ls };
          continue;
        }
        // Rest direction of this bone relative to the parent's rest angle.
        const restA = parent.a - (pose[b.parent] ? pose[b.parent][0] : 0) + b.base;
        // Joint angles in a pose are relative to the parent bone's direction
        // (chest points up, so an arm hanging down is PI ± tilt).
        const a = parent.a + b.base + da;
        out[b.name] = { x: parent.x + Math.cos(parent.a) * parent.len * ls, y: parent.y + Math.sin(parent.a) * parent.len * ls, a, len: b.len * ls };
        // (restA kept for reference/debug; not used further)
        void restA;
      }
      return out;
    },
  };
}

// Default skeleton instance (heroes share it).
export const SKELETON = Skeleton(REST);

/** Linear blend of two poses. Joints missing in one pose use the other's value. */
export function easePose(a, b, t) {
  const out = {};
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const pa = a?.[k] || [0, 1];
    const pb = b?.[k] || [0, 1];
    out[k] = [pa[0] + (pb[0] - pb[0]) * 0 + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
  }
  return out;
}

/**
 * Walk / run cycle. `t` = seconds, `speedRatio` 0..1 (walk -> run).
 * Returns a pose (angles in radians) for legs and arms. The stride grows with
 * speedRatio; at 0 it returns a near-idle stance (small stance offset).
 */
export function walkCycle(t, speedRatio = 1) {
  const k = Math.max(0, Math.min(1, speedRatio));
  const f = 2.2 + 1.6 * k; // strides per second
  const p = t * f * TAU;
  const s = Math.sin(p);
  const c = Math.cos(p);
  const swing = (0.55 + 0.35 * k) * s;
  const kneeL = 0.5 + 0.9 * k; // knee bend when the leg is behind
  const kneeR = 0.5 + 0.1 * k;
  const arm = (0.4 + 0.3 * k) * s;
  return {
    kneeL: [swing, 1], kneeR: [-swing, 1],
    footL: [Math.max(0, c) * kneeL, 1], footR: [Math.max(0, -c) * kneeR, 1],
    elbowL: [-0.3 - Math.max(0, -s) * 0.5 * k, 1],
    elbowR: [-0.3 - Math.max(0, s) * 0.5 * k, 1],
  };
}

/** Attack pose: `progress` 0..1 = wind-up -> strike -> recover.
 *  shoulderR is relative to the chest (which points up), so forward-down = ~1.77. */
export function attackPose(progress) {
  const p = Math.max(0, Math.min(1, progress));
  const REST_ABS = 1.22; // arm hanging down-forward, absolute
  const WIND_ABS = -1.9; // raised up-back
  const HIT_ABS = 0.2; // extended forward
  let abs;
  if (p < 0.3) abs = REST_ABS + (WIND_ABS - REST_ABS) * (p / 0.3);
  else if (p < 0.6) abs = WIND_ABS + (HIT_ABS - WIND_ABS) * ((p - 0.3) / 0.3);
  else abs = HIT_ABS + (REST_ABS - HIT_ABS) * ((p - 0.6) / 0.4);
  return { shoulderR: [abs + Math.PI / 2, 1], elbowR: [-0.25, 1], chest: [0.25 * Math.sin(p * Math.PI), 1] };
}

/** Arm-forward pose (dash / charge): weapon arm straight ahead, body leaning. */
export function lungePose() {
  return { shoulderR: [Math.PI / 2 + 0.1, 1], elbowR: [0, 1], chest: [0.3, 1] };
}

/** Shield arm extended forward (whirl). */
export function guardPose() {
  return { shoulderL: [Math.PI / 2 - 0.25, 1], elbowL: [0.3, 1] };
}

/**
 * Tapered capsule from (x, y) along `angle` for `len`; w = width at the start,
 * tapering to ~60% at the far end. Fill + outline in one path (2 ctx ops).
 */
export function limb(ctx, x, y, angle, len, w, color, outline = '#1c1002', lw = 2) {
  const ex = x + Math.cos(angle) * len;
  const ey = y + Math.sin(angle) * len;
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  const r0 = w / 2;
  const r1 = r0 * 0.6;
  ctx.beginPath();
  ctx.moveTo(x + nx * r0, y + ny * r0);
  ctx.lineTo(ex + nx * r1, ey + ny * r1);
  ctx.arc(ex, ey, r1, angle + Math.PI / 2, angle - Math.PI / 2);
  ctx.lineTo(x - nx * r0, y - ny * r0);
  ctx.arc(x, y, r0, angle - Math.PI / 2, angle + Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  return { x: ex, y: ey };
}

/** Small filled circle (joint / hand / eye / mace head). */
export function jointDot(ctx, x, y, r, color, outline = null, lw = 1.5) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** Outlined rounded blob (torso, head): ellipse by rx/ry, optional rotation. */
export function blob(ctx, x, y, rx, ry, color, outline = '#1c1002', lw = 2, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export { TAU, DEG };
