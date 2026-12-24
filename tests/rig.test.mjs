// Body-proportion checks for the rigged hero (numeric stand-in for a visual review).
import assert from 'node:assert/strict';
import { SKELETON, walkCycle, attackPose } from '../web/src/render/rig.js';

const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;
const heroPose = (w = walkCycle(0.3, 0.6), atk = null) => ({
  chest: [0, 1],
  kneeL: [w.kneeL[0], 1],
  kneeR: [w.kneeR[0], 1],
  footL: [w.footL[0], 1],
  footR: [w.footR[0], 1],
  shoulderL: [Math.PI + 0.35, 1],
  elbowL: [0.5, 1],
  shoulderR: [atk ? atk.shoulderR[0] : Math.PI - 0.35, 1],
  elbowR: [atk ? atk.elbowR[0] : -0.5, 1],
  ...(atk ? { chest: [(atk.chest?.[0] || 0) * 0.3, 1] } : {}),
});

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

{
  const j = SKELETON.solve(heroPose());
  ok(j.head.y < j.chest.y - 8, 'head sits well above the chest');
  ok(j.footR.y > 0 && j.footL.y > 0, 'feet are below the hips');
  ok(j.handR.y > j.shoulderR.y + 3, 'resting hand hangs well below the shoulder');
  ok(j.handR.x > 0, 'weapon hand is in front of the body');
  const stride = Math.abs(j.footL.x - j.footR.x);
  ok(stride > 0.5, `legs separate while walking (stride ${stride.toFixed(1)})`);
}

{
  // strike: hand goes forward and up relative to rest
  const rest = SKELETON.solve(heroPose(walkCycle(0, 0)));
  const strike = SKELETON.solve(heroPose(walkCycle(0, 0), attackPose(0.6)));
  ok(strike.handR.x > rest.handR.x + 2, 'attack extends the weapon hand forward');
  ok(strike.handR.y < rest.handR.y, 'attack raises the hand (swing arc)');
}

{
  // no NaN across a full cycle
  for (let t = 0; t < 2; t += 0.05) {
    const j = SKELETON.solve(heroPose(walkCycle(t, 1)));
    for (const k of Object.keys(j)) {
      if (Number.isNaN(j[k].x) || Number.isNaN(j[k].y)) throw new Error(`NaN at ${k} t=${t}`);
    }
  }
  ok(true, 'no NaN across a full walk cycle');
}

console.log(`\n${n} proportion checks passed`);
