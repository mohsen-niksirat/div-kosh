// Canvas renderer. This is the ONLY place that draws. Everything here can be swapped
// for sprites later without touching game logic (see AGENT_GUIDE.md rule 4).

import { TAU } from '../core/engine.js';

const BG = '#0b1020';
const GRID = 'rgba(255,255,255,0.04)';
const HERO = '#d97706';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let dpr = 1;
  let faceX = 1; // hero facing kept between frames for the front-shield arc
  let faceY = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  window.addEventListener('resize', resize);
  resize();

  function draw(world, alpha, camera, stick) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    const zoom = camera.zoom || 1;
    const shakeX = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 14 : 0;
    const shakeY = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 14 : 0;
    // World -> screen: centre on the camera, then scale by zoom around the screen centre.
    const ox = w / 2 + shakeX;
    const oy = h / 2 + shakeY;

    // arena grid
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(zoom, zoom);
    ctx.translate(-camera.x, -camera.y);
    // with zoom, the visible half-extents grow by 1/zoom
    drawGrid(ctx, camera, w / zoom, h / zoom);
    drawArenaEdge(ctx);

    // pickups
    for (const p of world.pickups) {
      ctx.fillStyle = p.kind === 'xp' ? '#38bdf8' : p.kind === 'coin' ? '#fbbf24' : '#4ade80';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }

    // swings (mace arc)
    for (const s of world.swings || []) {
      const k = s.t / s.dur;
      ctx.strokeStyle = `rgba(253,230,138,${1 - k})`;
      ctx.lineWidth = 10 * (1 - k) + 2;
      ctx.beginPath();
      const start = s.base - s.arc / 2 + s.arc * k * 0.4;
      ctx.arc(s.x, s.y, s.range, start, start + s.arc);
      ctx.stroke();
    }

    // enemies
    for (const e of world.enemies) drawEnemy(ctx, e, world.hero, world.time);

    // bullets
    for (const b of world.bullets) drawBullet(ctx, b);

    // simorgh: orbiting bird (body + wing triangles)
    for (const w of world.hero.weapons) {
      if (w.angle === undefined || !w.orbit) continue;
      const s = w.orbit;
      for (let i = 0; i < s.count; i++) {
        drawBird(ctx, world.hero.x + Math.cos(w.angle + (i / s.count) * TAU) * s.radius, world.hero.y + Math.sin(w.angle + (i / s.count) * TAU) * s.radius, w.angle + (i / s.count) * TAU + Math.PI / 2);
      }
    }

    // hero
    drawHero(ctx, world);

    // particles (dots) + kill rings
    for (const p of world.particles) {
      const k = 1 - p.t / p.life;
      if (p.ring) {
        ctx.globalAlpha = k * 0.8;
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

    // floaters
    ctx.textAlign = 'center';
    for (const f of world.floaters) {
      ctx.globalAlpha = Math.min(1, 2 - f.t / 0.45);
      ctx.font = f.dmg ? 'bold 12px system-ui, sans-serif' : 'bold 13px system-ui, sans-serif';
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // boss windup telegraph
    for (const e of world.enemies) {
      if (e.shockwave?.state === 'windup') {
        const s = e.shockwave;
        ctx.strokeStyle = 'rgba(251,191,36,0.7)';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.arc(e.x, e.y, s.radius, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // boss spawn warning: pulsing red ring for the first 1.5 s after the boss wave fires
    for (const e of world.enemies) {
      if (!e.boss || e.hp <= 0) continue;
      const at = (world.waves?.bosses || []).find((b) => b.boss === e.id)?.time;
      const since = at === undefined ? -1 : world.time - at;
      if (since < 0 || since > 1.5) continue;
      const pulse = 0.5 + 0.5 * Math.sin(world.time * 16);
      ctx.strokeStyle = `rgba(239,68,68,${0.35 + 0.45 * pulse})`;
      ctx.lineWidth = 3 + 3 * pulse;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r + 18 + 10 * (since / 1.5), 0, TAU);
      ctx.stroke();
    }

    ctx.restore();

    // hero hurt: white flash + red vignette (screen-space, after the world)
    const hurt = world.hero.hurt > 0 ? world.hero.hurt / 0.3 : 0;
    if (hurt > 0) {
      ctx.fillStyle = `rgba(255,255,255,${Math.min(0.35, hurt * 0.5)})`;
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
      g.addColorStop(0, 'rgba(239,68,68,0)');
      g.addColorStop(1, `rgba(239,68,68,${0.55 * hurt})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // thumbstick (screen-space): ring at the touch origin + knob under the finger
    if (stick && stick.active) {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(stick.ox, stick.oy, 70, 0, TAU);
      ctx.stroke();
      const kx = stick.ox + stick.vx * 70;
      const ky = stick.oy + stick.vy * 70;
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(kx, ky, 22, 0, TAU);
      ctx.fill();
    }
  }

  function drawGrid(ctx, camera, w, h) {
    const step = 60;
    const x0 = Math.floor((camera.x - w / 2) / step) * step;
    const y0 = Math.floor((camera.y - h / 2) / step) * step;
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= camera.x + w / 2 + step; x += step) {
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y0 + h + step * 2);
    }
    for (let y = y0; y <= camera.y + h / 2 + step; y += step) {
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + w + step * 2, y);
    }
    ctx.stroke();
  }

  function drawArenaEdge(ctx) {
    ctx.strokeStyle = 'rgba(217,119,6,0.25)';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, 720, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawHero(ctx, world) {
    const h = world.hero;
    const blink = h.invuln > 0 && Math.floor(h.invuln * 20) % 2 === 0;
    if (h.moveX || h.moveY) { // last real facing; used by the front-shield arc when idle
      const l = Math.hypot(h.moveX, h.moveY) || 1;
      faceX = h.moveX / l;
      faceY = h.moveY / l;
    }
    // mace points at the nearest enemy; swings narrow that angle with their arc
    let aim = Math.atan2(h.moveY, h.moveX);
    let best = Infinity;
    for (const e of world.enemies) {
      if (e.hp <= 0) continue;
      const d = (e.x - h.x) ** 2 + (e.y - h.y) ** 2;
      if (d < best) {
        best = d;
        aim = Math.atan2(e.y - h.y, e.x - h.x);
      }
    }
    for (const s of world.swings || []) {
      if (s.t / s.dur < 0.5) aim = s.base;
    }
    ctx.globalAlpha = blink ? 0.4 : 1;
    // fury aura
    if (h.fury.active) {
      ctx.strokeStyle = 'rgba(245,158,11,0.8)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r + 8 + Math.sin(world.time * 12) * 3, 0, TAU);
      ctx.stroke();
    }
    // Sohrab dash: after-images trail behind, speed lines stretch back; both fade with the timer
    const c = h.charge;
    if (c?.active) {
      const k = Math.max(0, Math.min(1, c.timer / c.duration));
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(Math.atan2(c.dirY, c.dirX));
      ctx.fillStyle = '#0ea5e9';
      for (let i = 1; i <= 4; i++) {
        const bx = -i * 16 * (0.6 + 0.4 * k);
        ctx.globalAlpha = k * 0.4 * (1 - i / 5);
        ctx.beginPath();
        ctx.moveTo(bx + 18, 0);
        ctx.lineTo(bx - 10, 12);
        ctx.lineTo(bx - 10, -12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2;
      ctx.globalAlpha = k * 0.7;
      for (let i = -1; i <= 1; i += 2) {
        ctx.beginPath();
        ctx.moveTo(-14, i * 8);
        ctx.lineTo(-14 - 50 * k, i * 8);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Gordafarid: whirling shield ring (3 rotating shield arcs) / faint front arc when idle
    if (h.whirl?.active) {
      const rr = h.r + 16;
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(h.x, h.y, rr, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        const a0 = world.time * 8 + (i / 3) * TAU;
        ctx.beginPath();
        ctx.arc(h.x, h.y, rr, a0, a0 + 0.6);
        ctx.stroke();
      }
      ctx.globalAlpha = blink ? 0.4 : 1;
    } else if (h.shieldFront) {
      const fa = Math.atan2(faceY, faceX);
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = '#f9a8d4';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r + 10, fa - Math.PI / 3, fa + Math.PI / 3);
      ctx.stroke();
      ctx.globalAlpha = blink ? 0.4 : 1;
    }
    ctx.fillStyle = h.color || HERO;
    ctx.beginPath();
    ctx.moveTo(h.x + h.moveX * 18, h.y + h.moveY * 18);
    ctx.lineTo(h.x - h.moveX * 10 - h.moveY * 12, h.y - h.moveY * 10 + h.moveX * 12);
    ctx.lineTo(h.x - h.moveX * 10 + h.moveY * 12, h.y - h.moveY * 10 - h.moveX * 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1c1002';
    ctx.lineWidth = 2;
    ctx.stroke();
    // mace: short line from the hand toward the aim, with a heavy head
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(aim);
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(h.r * 0.6, 0);
    ctx.lineTo(h.r + 10, 0);
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(h.r + 12, 0, 5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    // hp ring
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.r + 14, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.r + 14, -Math.PI / 2, -Math.PI / 2 + TAU * (h.hp / h.maxHp));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // One silhouette per enemy id. Bosses are both 'square' in data, so they branch on id.
  function drawEnemyBody(ctx, e, hero, time, r, fill, stroke) {
    const square = (s) => {
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeRect(-s, -s, s * 2, s * 2);
    };
    switch (e.boss ? e.id : e.def.shape) {
      case 'div_sepid': // white square + dark crown notch (three teeth on top)
        square(r * 0.8);
        ctx.fillStyle = stroke;
        const s = r * 0.8;
        ctx.beginPath();
        ctx.moveTo(-s * 0.7, -s);
        ctx.lineTo(-s * 0.7, -s - r * 0.45);
        ctx.lineTo(-s * 0.35, -s - r * 0.15);
        ctx.lineTo(0, -s - r * 0.5);
        ctx.lineTo(s * 0.35, -s - r * 0.15);
        ctx.lineTo(s * 0.7, -s - r * 0.45);
        ctx.lineTo(s * 0.7, -s);
        ctx.closePath();
        ctx.fill();
        break;
      case 'akvan': // black square, amber outline; extra ring while charging the shockwave
        ctx.lineWidth = 4;
        square(r * 0.8);
        if (e.shockwave?.state === 'windup') {
          ctx.strokeStyle = 'rgba(251,191,36,0.85)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.8 + 10, 0, TAU);
          ctx.stroke();
        }
        break;
      case 'triangle': { // light: small sharp dart aimed at the hero
        const a = Math.atan2(hero.y - e.y, hero.x - e.x);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(r * 1.3, 0);
        ctx.lineTo(-r, r * 0.6);
        ctx.lineTo(-r * 0.45, 0);
        ctx.lineTo(-r, -r * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'square': { // heavy: rotating square with a smaller inner square
        ctx.rotate(time * 0.6);
        square(r * 0.8);
        ctx.strokeStyle = stroke;
        ctx.strokeRect(-r * 0.35, -r * 0.35, r * 0.7, r * 0.7);
        break;
      }
      case 'circle': { // archer: body + bow-arc facing the hero
        const a = Math.atan2(hero.y - e.y, hero.x - e.x);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, a - 0.7, a + 0.7);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(Math.cos(a - 0.7) * (r + 5), Math.sin(a - 0.7) * (r + 5));
        ctx.lineTo(Math.cos(a + 0.7) * (r + 5), Math.sin(a + 0.7) * (r + 5));
        ctx.stroke();
        break;
      }
      case 'hex': { // shield bearer: hexagon + faint blue front arc
        ctx.rotate(Math.atan2(hero.y - e.y, hero.x - e.x));
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(186,230,253,0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, -Math.PI / 2, Math.PI / 2);
        ctx.stroke();
        break;
      }
      case 'diamond': { // stalker: elongated diamond aimed at the hero, dash = solid fill
        ctx.rotate(Math.atan2(hero.y - e.y, hero.x - e.x));
        ctx.globalAlpha = e.flank?.state === 'dash' ? 1 : 0.75;
        ctx.beginPath();
        ctx.moveTo(r * 1.5, 0);
        ctx.lineTo(0, r * 0.8);
        ctx.lineTo(-r, 0);
        ctx.lineTo(0, -r * 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      }
      default: // bomber: circle + pulsing fuse dot
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = `rgba(254,226,226,${0.6 + Math.sin(time * 14) * 0.4})`;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(2, r * 0.3), 0, TAU);
        ctx.fill();
        break;
    }
  }

  function drawEnemy(ctx, e, hero, time) {
    ctx.save();
    ctx.translate(e.x, e.y);
    const flash = e.flash > 0;
    const fill = flash ? '#ffffff' : e.def.color;
    const stroke = flash ? '#9ca3af' : e.def.stroke || (e.id === 'div_light' ? '#1f2937' : 'rgba(0,0,0,0.5)');
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    const r = e.r;
    drawEnemyBody(ctx, e, hero, time, r, fill, stroke);
    // bomber fuse ring
    if (e.exploder?.fuse >= 0) {
      const k = 1 - e.exploder.fuse / 0.6;
      ctx.strokeStyle = `rgba(239,68,68,${0.5 + k * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6 + k * 6, 0, TAU);
      ctx.stroke();
    }
    // charge telegraph
    if (e.charge?.state === 'windup') {
      ctx.strokeStyle = 'rgba(239,68,68,0.8)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    // boss hp bar
    if (e.boss) {
      const w = 90;
      ctx.fillStyle = '#111827';
      ctx.fillRect(e.x - w / 2, e.y - e.r - 18, w, 7);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(e.x - w / 2, e.y - e.r - 18, w * Math.max(0, e.hp / e.maxHp), 7);
    }
  }

  function drawBird(ctx, x, y, dir) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#e0f2fe';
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
    const flap = Math.sin(world.time * 18) * 5;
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
    if (b.shape === 'arrow' || b.shape === 'knife') {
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
