// Canvas renderer. This is the ONLY place that draws. Everything here can be swapped
// for sprites later without touching game logic (see AGENT_GUIDE.md rule 4).

import { TAU } from '../core/engine.js';
import { drawDemon } from './demons.js';
import { drawHeroSprite } from './heroes.js';
import { createSpriteCache, drawCachedSprite, targetSpriteHeight } from './sprites.js';
import { ARENA_RADIUS, PILLARS, heroVisualTier } from '../game/world.js';
import { CHUNK_SIZE, MINIMAP_SIZE_PX, MINIMAP_RANGE_MULT, createChunkCache, projectToMinimap } from '../game/world-map.js';
import { nearestUndiscoveredCompass, SHRINE_HOLD_SEC, FIRE_TEMPLE_MAX_SEC } from '../game/landmarks.js';

const BG = '#0d0b10';
const ARENA_R = ARENA_RADIUS;
const BRAZIER_COUNT = 8;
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

// Build an offscreen-cached Shahnameh arena tile per stage (Damavand basalt or Mazandaran moss).
function buildStonePattern(mainCtx, stage = null) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  if (typeof mainCtx.createPattern !== 'function') return null;
  try {
    const size = 240;
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const tc = tile.getContext('2d');
    if (!tc) return null;

    const kind = stage?.obstacleKind || 'pillar';
    const isForest = stage?.id === 'mazandaran' || kind === 'tree';
    const isDesert = stage?.id === 'desert' || kind === 'arch';
    const isGlacier = stage?.id === 'glacier' || kind === 'crystal';
    const isPeak = stage?.id === 'damavand_peak' || kind === 'spire';
    const pal = stage?.palette || {};
    const tileA = pal.tileA || '#16121c';
    const tileB = pal.tileB || '#18141f';
    const seam = pal.seam || 'rgba(229,180,112,0.065)';

    tc.fillStyle = isForest ? '#0f1812' : isDesert ? '#231810' : isGlacier ? '#0d1921' : isPeak ? '#110d19' : '#15111a';
    tc.fillRect(0, 0, size, size);

    const slab = 60;
    const tones = isForest
      ? [tileA, tileB, '#101a13', '#152319']
      : isDesert
        ? [tileA, tileB, '#281b11', '#312115']
        : isGlacier
          ? [tileA, tileB, '#0f202a', '#162c38']
          : isPeak
            ? [tileA, tileB, '#171124', '#1d1429']
            : [tileA, tileB, '#15121b', '#1a1521'];
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const hash = (gx * 7 + gy * 13 + gx * gy * 3) & 3;
        tc.fillStyle = tones[hash];
        tc.fillRect(gx * slab + 1, gy * slab + 1, slab - 2, slab - 2);
      }
    }

    tc.strokeStyle = seam;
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

    if (isForest) {
      // Subtle night fern fronds & tiny glowing mushroom ring accents
      tc.fillStyle = 'rgba(46,160,107,0.12)';
      for (let y = 30; y < size; y += 120) {
        for (let x = 30; x < size; x += 120) {
          tc.beginPath();
          tc.ellipse(x, y, 10, 4, 0.5, 0, TAU);
          tc.ellipse(x + 6, y - 4, 8, 3, -0.4, 0, TAU);
          tc.fill();
        }
      }
      tc.strokeStyle = 'rgba(52,211,153,0.09)';
      tc.beginPath();
      tc.arc(120, 120, 26, 0, TAU);
      tc.stroke();
      tc.fillStyle = 'rgba(167,243,208,0.16)';
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU;
        tc.beginPath();
        tc.arc(120 + Math.cos(a) * 26, 120 + Math.sin(a) * 26, 2, 0, TAU);
        tc.fill();
      }
    } else if (isDesert) {
      tc.strokeStyle = 'rgba(245,158,11,0.08)';
      for (let y = 20; y < size; y += 40) {
        tc.beginPath();
        tc.moveTo(0, y);
        tc.quadraticCurveTo(size * 0.5, y + 8, size, y);
        tc.stroke();
      }
    } else if (isGlacier) {
      tc.strokeStyle = 'rgba(186,230,253,0.1)';
      tc.beginPath();
      tc.moveTo(30, 10);
      tc.lineTo(120, 110);
      tc.lineTo(210, 60);
      tc.moveTo(120, 110);
      tc.lineTo(95, 215);
      tc.stroke();
    } else if (isPeak) {
      tc.strokeStyle = 'rgba(217,72,72,0.15)';
      tc.lineWidth = 1.6;
      tc.beginPath();
      tc.moveTo(10, 200);
      tc.lineTo(80, 140);
      tc.lineTo(160, 170);
      tc.lineTo(230, 80);
      tc.stroke();
    } else {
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
    }

    // Deterministic mineral / soil grain speckles (zero per-frame noise cost).
    let seed = isForest ? 2719 : 1337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 220; i++) {
      const gx = nextRand() * size;
      const gy = nextRand() * size;
      const light = nextRand() > 0.45;
      tc.fillStyle = light
        ? isForest
          ? 'rgba(134,239,172,0.035)'
          : 'rgba(239,230,213,0.025)'
        : 'rgba(0,0,0,0.08)';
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

  const patternCache = new Map();
  function getStagePattern(stage) {
    const key = stage?.id || 'damavand';
    if (!patternCache.has(key)) patternCache.set(key, buildStonePattern(ctx, stage));
    return patternCache.get(key);
  }
  const shadowSprite = buildShadowSprite();
  const sprites = createSpriteCache({ preload: false });
  const companionMedia = new Map();
  function getCompanionImg(key, src) {
    if (typeof Image !== 'function') return null;
    let rec = companionMedia.get(key);
    if (rec) return rec.ready ? rec.img : null;
    rec = { img: new Image(), ready: false, failed: false };
    companionMedia.set(key, rec);
    rec.img.decoding = 'async';
    rec.img.onerror = () => { rec.failed = true; };
    rec.img.onload = () => {
      if (rec.img.naturalWidth > 0 && rec.img.naturalHeight > 0) rec.ready = true;
      else rec.failed = true;
    };
    rec.img.src = src;
    return null;
  }
  const chunkCache = createChunkCache();
  const mmOut = { sx: 0, sy: 0, clamped: false, dist: 0 };
  const drawablesBuf = [];
  let lastPruneCx = 1e9;
  let lastPruneCy = 1e9;
  let preloadedForHero = null;
  let heroFacing = 1;

  // Lightweight render-only interpolation state (never mutates simulation objects).
  let lastWorld = null;
  let lastWorldTime = -1;
  let prevPos = new WeakMap();
  let currPos = new WeakMap();
  let needsResize = false;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth || 0;
    const ch = canvas.clientHeight || 0;
    if (cw > 0 && ch > 0) {
      w = cw;
      h = ch;
      needsResize = false;
    } else {
      w = Math.max(1, window.innerWidth || 360);
      h = Math.max(1, window.innerHeight || 640);
      needsResize = true;
    }
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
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
    if (needsResize) resize();
    const a = clamp01(alpha);
    syncInterp(world);
    const activeHeroId = world.hero?.id || 'rostam';
    if (preloadedForHero !== activeHeroId) {
      preloadedForHero = activeHeroId;
      sprites.preloadKinds(activeHeroId);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (world._hasStageBackdrop && typeof ctx.clearRect === 'function') {
      ctx.clearRect(0, 0, w, h);
    } else {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, w, h);
    }

    const zoom = camera.zoom || 1;
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const shakeOn = world.settings?.screenShake !== false;
    const shakeX = !reduced && shakeOn && world.shake > 0 ? (Math.random() - 0.5) * world.shake * 14 : 0;
    const shakeY = !reduced && shakeOn && world.shake > 0 ? (Math.random() - 0.5) * world.shake * 14 : 0;
    const kickX = !reduced && shakeOn ? Number(world.camKickX) || 0 : 0;
    const kickY = !reduced && shakeOn ? Number(world.camKickY) || 0 : 0;
    const ox = w / 2 + shakeX - kickX;
    const oy = h / 2 + shakeY - kickY;

    const toScreenX = (wx) => ox + (wx - camera.x) * zoom;
    const toScreenY = (wy) => oy + (wy - camera.y) * zoom;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(zoom, zoom);
    ctx.translate(-camera.x, -camera.y);

    const viewW = w / zoom;
    const viewH = h / zoom;
    const vMinX = camera.x - viewW * 0.5 - 120;
    const vMaxX = camera.x + viewW * 0.5 + 120;
    const vMinY = camera.y - viewH * 0.5 - 120;
    const vMaxY = camera.y + viewH * 0.5 + 120;
    const inView = (px, py, pad = 0) => px >= vMinX - pad && px <= vMaxX + pad && py >= vMinY - pad && py <= vMaxY + pad;

    // Seamless tiled ground -> sparse chunk props -> recessed battle decals -> fire pools -> Kaveh banner -> corpses
    drawArenaGround(ctx, camera, viewW, viewH, world.stage, Boolean(world._hasStageBackdrop), Boolean(world.bounded));
    if (!world.bounded) drawChunkProps(ctx, camera, viewW, viewH, world.stage, world.seed || 0);
    drawDecals(ctx, world.decals || [], inView);
    drawHazardWorld(ctx, world, world.time, inView);
    drawFirePools(ctx, world.firePools || [], world.time, inView);
    drawEnemyFirePools(ctx, world.enemyFirePools || [], world.time, inView);
    drawKavehBanner(ctx, world.hero.kavehBanner, world.time);
    drawCorpses(ctx, world.corpses || [], inView);
    drawDestructibles(ctx, world.destructibles || [], world.time, inView);
    if (world.bounded) drawArenaEdge(ctx, world.time, world.stage);

    // Pre-spawn boss summoning telegraph (shamseh rune ring at saved spawn point)
    if (world.bossWarning) {
      drawBossSummonRing(ctx, world.bossWarning, world.time);
    }
    // Landmark ground interaction zones (drawn below units so hero stands visibly inside)
    drawLandmarkZones(ctx, world.landmarks, world.time, inView);
    if (world.campaign) drawCampaignGround(ctx, world.campaign, world.time, inView);
    // Forced-movement event telegraphs (encircling ring / linear swarm wave)
    if (Array.isArray(world.activeWarnings) && world.activeWarnings.length) {
      for (const warn of world.activeWarnings) {
        const pulse = 0.55 + 0.4 * Math.sin(world.time * 14);
        ctx.save();
        if (warn.type === 'ring') {
          ctx.strokeStyle = `rgba(217, 72, 72, ${0.45 + 0.4 * pulse})`;
          ctx.lineWidth = 4;
          ctx.setLineDash([12, 8]);
          ctx.beginPath();
          ctx.arc(world.hero.x, world.hero.y, warn.radius || 310, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (warn.type === 'swarm') {
          ctx.fillStyle = `rgba(217, 72, 72, ${0.08 + 0.08 * pulse})`;
          ctx.fillRect(world.hero.x - 560, world.hero.y - 260, 1120, 520);
          ctx.strokeStyle = `rgba(245, 193, 93, ${0.5 + 0.4 * pulse})`;
          ctx.lineWidth = 3;
          ctx.setLineDash([16, 12]);
          ctx.beginPath();
          ctx.moveTo(world.hero.x - 540, world.hero.y - 260);
          ctx.lineTo(world.hero.x + 540, world.hero.y - 260);
          ctx.moveTo(world.hero.x - 540, world.hero.y + 260);
          ctx.lineTo(world.hero.x + 540, world.hero.y + 260);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }

    // Elevated floating pickups with floor shadow + crisp ink outlines (viewport-culled)
    drawPickups(ctx, world.pickups || [], world.time, inView);

    // soft footstep dust puffs
    for (const d of world.dust || []) {
      if (!inView(d.x, d.y, 20)) continue;
      const k = 1 - d.t / d.life;
      if (k <= 0) continue;
      ctx.globalAlpha = k * 0.4;
      ctx.fillStyle = d.color || '#d6c19d';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r * (0.7 + (1 - k) * 0.8), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Tumbling spent debris (arrow shafts, shards, stone chips)
    drawDebris(ctx, world.debris || [], inView);

    // swings & weapon-specific persistent/expanding VFX (distinct silhouettes, full 360° rings)
    drawVortexZones(ctx, world.vortexZones || [], world.time, inView);
    drawMeteorTelegraphs(ctx, world.meteorTelegraphs || [], world.time, inView);
    for (const s of world.swings || []) {
      if (inView(s.x, s.y, s.range || 60)) drawSlashRibbon(ctx, s);
    }
    for (const s of world.slashArcs || []) {
      if (inView(s.x, s.y, s.range || 60)) drawSlashRibbon(ctx, s);
    }
    drawExpandingRings(ctx, world.expandingRings || [], inView);
    drawKamandHooks(ctx, world.kamandHooks || [], world.hero);
    drawMirrorBeams(ctx, world.mirrorBeams || []);

    // 2.5D Y-sorted layer: (bounded pillars only) + culled enemies + hero (with Simorgh birds)
    const hPos = interpPos(world.hero, a);
    drawablesBuf.length = 0;
    if (world.bounded) {
      for (let i = 0; i < PILLARS.length; i++) {
        const p = PILLARS[i];
        drawablesBuf.push({ sortY: p.y + p.r * 0.5, kind: 'pillar', p, i });
      }
    }
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      const pos = interpPos(e, a);
      if (!e.boss && !inView(pos.x, pos.y, e.r * 2 + 40)) continue;
      drawablesBuf.push({ sortY: pos.y + e.r * 0.5, kind: 'enemy', e, pos });
    }
    drawablesBuf.push({ sortY: hPos.y + world.hero.r * 0.5, kind: 'hero', pos: hPos });
    drawablesBuf.sort((u, v) => u.sortY - v.sortY);

    for (let i = 0; i < drawablesBuf.length; i++) {
      const item = drawablesBuf[i];
      if (item.kind === 'pillar') {
        const obs = world.stage?.obstacleKind || 'pillar';
        if (obs === 'tree') drawCypressTree25D(ctx, item.p, item.i, world.time);
        else if (obs === 'arch' || obs === 'crystal' || obs === 'spire') drawBiomeObstacle25D(ctx, item.p, item.i, world.time, obs);
        else drawPillar25D(ctx, item.p, item.i, world.time);
      } else if (item.kind === 'enemy') {
        const e = item.e;
        const spId = e.spriteId || e.id;
        const spKind = e.boss && sprites.get('bosses', spId) ? 'bosses' : e.boss ? 'enemies' : 'enemies';
        const spRec = sprites.get(spKind, spId);
        const sRx = spRec ? (e.boss ? 46 : Math.max(16, e.r * 1.45)) : e.r * 1.15;
        const sRy = spRec ? (e.boss ? 16 : Math.max(6, e.r * 0.56)) : e.r * 0.48;
        const shAlpha = (e.boss ? 0.88 : 0.68) * (Number.isFinite(e.stealthAlpha) ? e.stealthAlpha : 1);
        drawShadow(item.pos.x, item.pos.y + e.r * 0.78, sRx, sRy, shAlpha);
        drawEnemy(ctx, e, item.pos, world.hero, world.time, spRec, spKind);
      } else {
        // Continuous firebrand aura ring + orbiting birds/mirror shards
        for (const wp of world.hero.weapons) {
          if (wp.aura && wp.aura.radius > 0) {
            drawFirebrandAura(ctx, hPos.x, hPos.y, wp.aura.radius, world.time, Boolean(wp.aura.evolved || wp.evolved));
          }
          if (wp.angle === undefined || !wp.orbit) continue;
          const s = wp.orbit;
          for (let j = 0; j < s.count; j++) {
            const ang = wp.angle + (j / s.count) * TAU;
            const bx = hPos.x + Math.cos(ang) * s.radius;
            const by = hPos.y + Math.sin(ang) * s.radius;
            if (s.mirror) {
              drawShadow(bx, by + 10, 9, 4, 0.35);
              drawMirrorShard(ctx, bx, by, ang + world.time * 1.4, Boolean(s.evolved || wp.evolved));
            } else {
              drawShadow(bx, by + 12, 10, 4.5, 0.35);
              drawBird(ctx, bx, by, ang + Math.PI / 2, world.time, Boolean(s.evolved || wp.evolved), Boolean(s.phoenix || wp.union));
            }
          }
        }
        drawHero(ctx, world, hPos);
      }
    }

    // friendly bullets beneath effects so hostile projectiles always stay readable above player VFX
    for (const b of world.bullets) {
      if (!b.hostile && inView(b.x, b.y, 40)) drawBullet(ctx, b);
    }

    // Crisp weapon release / muzzle flashes
    drawMuzzleFlashes(ctx, world.muzzleFlashes || []);

    // particles (directional spark streaks + dots + softened subtle rings)
    for (const p of world.particles) {
      if (!inView(p.x, p.y, 40)) continue;
      const k = 1 - p.t / p.life;
      if (k <= 0) continue;
      if (p.ring) {
        ctx.globalAlpha = k * 0.22;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.min(1.5, 0.6 + 0.9 * k);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + (1 - k) * 5, 0, TAU);
        ctx.stroke();
        continue;
      }
      if (p.spark) {
        ctx.globalAlpha = k;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.r * k);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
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

    // Landmark emblems & soft halo (above units/ground for readability, strictly below hostile bullets)
    drawLandmarkEmblems(ctx, world.landmarks, world.time, inView);
    if (world.campaign) drawCampaignActors(ctx, world.campaign, world.time, inView);
    if (Array.isArray(world.arashBeams) && world.arashBeams.length) drawArashBeams(ctx, world.arashBeams);

    // Red line: hostile enemy projectiles ALWAYS render ABOVE player effects for crisp readability.
    for (const b of world.bullets) {
      if (b.hostile && inView(b.x, b.y, 30)) drawBullet(ctx, b);
    }

    // floaters (Persian digits; toggleable damage numbers, larger golden crits)
    const showDmgNums = world.settings?.damageNumbers !== false;
    ctx.textAlign = 'center';
    for (const f of world.floaters) {
      if (f.dmg && !showDmgNums) continue;
      if (!inView(f.x, f.y, 40)) continue;
      ctx.globalAlpha = Math.min(1, 2 - f.t / 0.45);
      ctx.font = f.crit
        ? 'bold 17px "Vazirmatn", system-ui, sans-serif'
        : f.dmg
          ? 'bold 12px "Vazirmatn", system-ui, sans-serif'
          : 'bold 13px "Vazirmatn", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(13,11,16,0.75)';
      const txt = toFaDigits(f.text);
      ctx.fillText(txt, f.x + 1, f.y + 1);
      ctx.fillStyle = f.crit ? '#f5c15d' : f.color;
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

    // Braziers soft additive warm light pools (bounded arena only).
    if (world.bounded) drawBrazierLights(ctx, world.time);

    ctx.restore();

    // Subtle scrolling parallax atmosphere (fireflies / sand / snow / volcanic embers)
    if (!reduced) drawParallaxAtmosphere(ctx, w, h, camera, world.stage, world.time);

    // Screen-space atmospheric miniature vignette
    drawVignette(ctx, w, h, !!world.hero.fury?.active, world.time);
    drawHazardOverlay(ctx, world, w, h, world.time);
    if (world.campaign?.rules?.directionalWave) {
      drawDirectionalWaveBanner(ctx, world.campaign.waveAngle || 0, w, world.time);
    }

    // Off-screen boss / pre-spawn warning directional arrows
    if (world.bossWarning) {
      drawEdgeArrow(ctx, toScreenX(world.bossWarning.x), toScreenY(world.bossWarning.y), w, h, '#d94848', world.time);
    }
    for (const e of world.enemies) {
      if (!e.boss || e.dead || e.hp <= 0) continue;
      const pos = interpPos(e, a);
      drawEdgeArrow(ctx, toScreenX(pos.x), toScreenY(pos.y), w, h, '#f5c15d', world.time);
    }
    // Optional landmark compass chevron (only moving within 2x diag, or always with Tir-e Arash relic)
    const compassTarget = world.campaign?.compassTarget || nearestUndiscoveredCompass(world, Math.hypot(viewW, viewH));
    if (compassTarget) {
      drawCompassChevron(ctx, toScreenX(compassTarget.x), toScreenY(compassTarget.y), w, h, compassTarget.color, world.time);
    }

    // hero hurt: gentle subtle crimson edge pulse only (zero blinding white washout)
    const hurt = world.hero.hurt > 0 ? clamp01(world.hero.hurt / 0.3) : 0;
    if (hurt > 0 && typeof ctx.createRadialGradient === 'function') {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.max(w, h) * 0.72);
      g.addColorStop(0, 'rgba(217,72,72,0)');
      g.addColorStop(1, `rgba(217,72,72,${0.14 * hurt})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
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

    // Circular bottom-left minimap (toggleable in pause settings; zero per-frame allocations)
    if (world.settings?.minimap !== false && w >= 220 && h >= 220) {
      drawMinimap(ctx, world, w, h);
    }
  }

  function drawChunkProps(ctx, camera, viewW, viewH, stage, seed) {
    const sid = stage?.id || 'damavand';
    const pad = 90;
    const cMinX = Math.floor((camera.x - viewW * 0.5 - pad) / CHUNK_SIZE);
    const cMaxX = Math.floor((camera.x + viewW * 0.5 + pad) / CHUNK_SIZE);
    const cMinY = Math.floor((camera.y - viewH * 0.5 - pad) / CHUNK_SIZE);
    const cMaxY = Math.floor((camera.y + viewH * 0.5 + pad) / CHUNK_SIZE);
    const centerCx = Math.floor(camera.x / CHUNK_SIZE);
    const centerCy = Math.floor(camera.y / CHUNK_SIZE);
    if (centerCx !== lastPruneCx || centerCy !== lastPruneCy) {
      lastPruneCx = centerCx;
      lastPruneCy = centerCy;
      chunkCache.prune(centerCx, centerCy, 4);
    }

    ctx.save();
    for (let cy = cMinY; cy <= cMaxY; cy++) {
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        const list = chunkCache.get(sid, cx, cy, seed);
        for (let i = 0; i < list.length; i++) {
          const pr = list[i];
          ctx.save();
          ctx.translate(pr.x, pr.y);
          ctx.scale(pr.flip * pr.scale, pr.scale);
          ctx.globalAlpha = 0.58;
          if (pr.kind === 'tree') {
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.beginPath(); ctx.ellipse(2, 16, 16, 6, 0, 0, TAU); ctx.fill();
            ctx.fillStyle = '#3b2418'; ctx.fillRect(-3.5, 2, 7, 15);
            ctx.fillStyle = '#183a27';
            ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(15, 6); ctx.lineTo(-15, 6); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#225238';
            ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(11, 2); ctx.lineTo(-10, 2); ctx.closePath(); ctx.fill();
          } else if (pr.kind === 'rock' || pr.kind === 'basalt' || pr.kind === 'crag') {
            ctx.fillStyle = pr.kind === 'crag' ? '#2c4152' : pr.kind === 'basalt' ? '#251c29' : '#2a332b';
            ctx.strokeStyle = pr.kind === 'crag' ? 'rgba(186,230,253,0.28)' : 'rgba(229,180,112,0.12)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(-14, 7); ctx.lineTo(-10, -7); ctx.lineTo(2, -10); ctx.lineTo(14, -2); ctx.lineTo(11, 8);
            ctx.closePath(); ctx.fill(); ctx.stroke();
          } else if (pr.kind === 'bones') {
            ctx.strokeStyle = 'rgba(218,200,168,0.52)';
            ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.moveTo(-12, 4); ctx.lineTo(10, -4); ctx.stroke();
            ctx.beginPath(); ctx.arc(-6, 0, 4, 0, Math.PI, true); ctx.stroke();
            ctx.beginPath(); ctx.arc(0, -2, 4, 0, Math.PI, true); ctx.stroke();
            ctx.beginPath(); ctx.arc(6, -3, 3.5, 0, Math.PI, true); ctx.stroke();
          } else if (pr.kind === 'cactus') {
            ctx.fillStyle = '#2e5d3b';
            ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-4, -18, 8, 28, 4) : ctx.rect(-4, -18, 8, 28); ctx.fill();
            ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-12, -10, 9, 5, 2) : ctx.rect(-12, -10, 9, 5); ctx.fill();
            ctx.beginPath(); ctx.roundRect ? ctx.roundRect(3, -13, 9, 5, 2) : ctx.rect(3, -13, 9, 5); ctx.fill();
          } else if (pr.kind === 'ruin' || pr.kind === 'broken_pillar') {
            ctx.fillStyle = pr.kind === 'ruin' ? '#4a3525' : '#312636';
            ctx.strokeStyle = 'rgba(229,164,58,0.22)';
            ctx.lineWidth = 1.2;
            ctx.fillRect(-10, -8, 20, 16); ctx.strokeRect(-10, -8, 20, 16);
            ctx.fillRect(-14, 5, 28, 6);
          } else if (pr.kind === 'ice') {
            ctx.fillStyle = 'rgba(125,211,252,0.42)';
            ctx.strokeStyle = 'rgba(224,242,254,0.48)';
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(-10, 8); ctx.lineTo(-4, -18); ctx.lineTo(3, -10); ctx.lineTo(10, 8); ctx.closePath();
            ctx.fill(); ctx.stroke();
          } else if (pr.kind === 'banner') {
            ctx.strokeStyle = '#9a6b38'; ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.moveTo(-2, 12); ctx.lineTo(-2, -20); ctx.stroke();
            ctx.fillStyle = 'rgba(185,28,28,0.56)';
            ctx.beginPath(); ctx.moveTo(-2, -20); ctx.lineTo(15, -15); ctx.lineTo(10, -9); ctx.lineTo(16, -4); ctx.lineTo(-2, -6); ctx.closePath();
            ctx.fill();
          } else {
            // cairn
            ctx.fillStyle = '#3c3144';
            ctx.beginPath(); ctx.ellipse(0, 7, 13, 5, 0, 0, TAU); ctx.fill();
            ctx.beginPath(); ctx.ellipse(0, 1, 9, 4, 0, 0, TAU); ctx.fill();
            ctx.beginPath(); ctx.ellipse(0, -4, 5, 3, 0, 0, TAU); ctx.fill();
          }
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }

  function drawParallaxAtmosphere(ctx, vw, vh, camera, stage, time) {
    const sid = stage?.id || 'damavand';
    const factor = sid === 'desert' ? 0.32 : sid === 'damavand_peak' ? 0.35 : 0.28;
    const count = 18;
    const col = sid === 'mazandaran'
      ? 'rgba(167,243,208,0.32)'
      : sid === 'desert'
        ? 'rgba(245,193,93,0.22)'
        : sid === 'glacier'
          ? 'rgba(224,242,254,0.32)'
          : 'rgba(251,146,60,0.26)';
    ctx.save();
    ctx.fillStyle = col;
    const driftX = sid === 'desert' ? time * 26 : Math.sin(time * 0.4) * 14;
    const driftY = sid === 'glacier' ? time * 24 : -time * 12;
    for (let i = 0; i < count; i++) {
      const bx = (i * 197 + 43) % vw;
      const by = (i * 131 + 29) % vh;
      const sx = (((bx - camera.x * factor + driftX) % vw) + vw) % vw;
      const sy = (((by - camera.y * factor + driftY) % vh) + vh) % vh;
      const r = sid === 'glacier' ? 1.8 + (i % 3) * 0.6 : 1.5 + (i % 2) * 0.8;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMinimap(ctx, world, vw, vh) {
    const size = MINIMAP_SIZE_PX;
    const mmR = size * 0.5;
    const cx = 14 + mmR;
    const cy = vh - 14 - mmR;
    const rangeR = Math.hypot(vw, vh) * (MINIMAP_RANGE_MULT * 0.5);
    const hx = world.hero.x;
    const hy = world.hero.y;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(13, 11, 16, 0.78)';
    ctx.strokeStyle = 'rgba(229, 164, 58, 0.58)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, mmR, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // Subtle range guide ring & crosshairs
    ctx.strokeStyle = 'rgba(229, 164, 58, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, mmR * 0.5, 0, TAU);
    ctx.moveTo(-mmR + 6, 0); ctx.lineTo(mmR - 6, 0);
    ctx.moveTo(0, -mmR + 6); ctx.lineTo(0, mmR - 6);
    ctx.stroke();

    const drawR = mmR - 5;

    // Ground chests (gold dot)
    const pickups = world.pickups || [];
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p || p.taken || p.kind !== 'chest') continue;
      projectToMinimap(p.x, p.y, hx, hy, rangeR, drawR, mmOut);
      ctx.fillStyle = '#f5c15d';
      ctx.strokeStyle = '#0d0b10';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mmOut.sx, mmOut.sy, mmOut.clamped ? 3.2 : 3.6, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // Registered POI hooks (discovered secret Shahnameh landmarks & world relics)
    const pois = world.minimapPois;
    if (Array.isArray(pois) && pois.length) {
      for (let i = 0; i < pois.length; i++) {
        const poi = pois[i];
        if (!poi) continue;
        projectToMinimap(poi.x, poi.y, hx, hy, rangeR, drawR, mmOut);
        const px = mmOut.sx;
        const py = mmOut.sy;
        const r = poi.radius || 4.0;
        ctx.fillStyle = poi.color || '#38bdf8';
        ctx.strokeStyle = '#0d0b10';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        if (poi.icon === 'star') {
          ctx.moveTo(px, py - r - 1.2);
          ctx.lineTo(px + r * 0.45, py - r * 0.45);
          ctx.lineTo(px + r + 1.2, py);
          ctx.lineTo(px + r * 0.45, py + r * 0.45);
          ctx.lineTo(px, py + r + 1.2);
          ctx.lineTo(px - r * 0.45, py + r * 0.45);
          ctx.lineTo(px - r - 1.2, py);
          ctx.lineTo(px - r * 0.45, py - r * 0.45);
          ctx.closePath();
        } else if (poi.icon === 'chest') {
          ctx.rect(px - r * 0.78, py - r * 0.65, r * 1.56, r * 1.3);
        } else if (poi.icon === 'flame') {
          ctx.moveTo(px, py - r - 0.8);
          ctx.lineTo(px + r * 0.85, py + r * 0.85);
          ctx.lineTo(px - r * 0.85, py + r * 0.85);
          ctx.closePath();
        } else {
          ctx.moveTo(px, py - r);
          ctx.lineTo(px + r, py);
          ctx.lineTo(px, py + r);
          ctx.lineTo(px - r, py);
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
      }
    }

    // Elites (orange) & Bosses/Minibosses (large red); regular enemies intentionally omitted
    const enemies = world.enemies || [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || e.dead || (!e.boss && !e.miniboss)) continue;
      projectToMinimap(e.x, e.y, hx, hy, rangeR, drawR, mmOut);
      ctx.fillStyle = e.boss ? '#ef4444' : '#f97316';
      ctx.strokeStyle = '#0d0b10';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(mmOut.sx, mmOut.sy, e.boss ? 5.2 : 4.1, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // Hero centered (crisp ivory-gold diamond)
    ctx.fillStyle = '#fff4d6';
    ctx.strokeStyle = '#7d4f0a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -4.5);
    ctx.lineTo(4.2, 0);
    ctx.lineTo(0, 4.5);
    ctx.lineTo(-4.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawArenaGround(ctx, camera, viewW, viewH, stage, translucent = false, bounded = false) {
    const x0 = camera.x - viewW / 2 - 60;
    const y0 = camera.y - viewH / 2 - 60;
    const gw = viewW + 120;
    const gh = viewH + 120;
    const pat = getStagePattern(stage);
    const isForest = stage?.id === 'mazandaran' || stage?.obstacleKind === 'tree';

    if (translucent) {
      ctx.save();
      ctx.globalAlpha = bounded ? 0.56 : 0.84;
    }
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(x0, y0, gw, gh);
    } else {
      ctx.fillStyle = stage?.palette?.tileA || '#16121c';
      ctx.fillRect(x0, y0, gw, gh);
      const step = 60;
      const sx = Math.floor(x0 / step) * step;
      const sy = Math.floor(y0 / step) * step;
      ctx.strokeStyle = stage?.palette?.seam || 'rgba(229,180,112,0.06)';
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
    if (translucent) ctx.restore();

    if (bounded) {
      // Subtle concentric sanctuary carpet/clearing medallion at bounded arena center (0,0)
      ctx.strokeStyle = isForest ? 'rgba(46,160,107,0.16)' : 'rgba(229,164,58,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 120, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = isForest ? 'rgba(46,160,107,0.09)' : 'rgba(229,164,58,0.07)';
      ctx.beginPath();
      ctx.arc(0, 0, 260, 0, TAU);
      ctx.stroke();
    }
  }

  function drawArenaEdge(ctx, time, stage) {
    const rim = stage?.palette?.rim || '#e5a43a';
    const isForest = stage?.id === 'mazandaran' || stage?.obstacleKind === 'tree';
    // Deep carved shadow rim outside playable courtyard
    ctx.strokeStyle = 'rgba(7,5,10,0.75)';
    ctx.lineWidth = 44;
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R + 28, 0, TAU);
    ctx.stroke();

    // Stone masonry or dark moss rim blocks
    ctx.strokeStyle = isForest ? '#192b21' : '#332939';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R + 8, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = rim;
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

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

  function hash01(seed) {
    const x = Math.sin(seed) * 43758.5453123;
    return x - Math.floor(x);
  }

  function drawPaintedSplatter(ctx, d) {
    const baseSeed = Number.isFinite(d.seed)
      ? d.seed
      : (d.x || 0) * 12.9898 + (d.y || 0) * 78.233 + (d.rot || 0) * 37.719;
    const r = Math.max(1, Number(d.r) || 8);
    const n = 8;
    const pts = [];
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * TAU + (hash01(baseSeed + k * 3.1) - 0.5) * 0.34;
      const lobe =
        k % 2 === 0
          ? 0.9 + hash01(baseSeed + k * 7.3) * 0.45
          : 0.45 + hash01(baseSeed + k * 5.9) * 0.24;
      pts.push({ x: Math.cos(ang) * r * lobe, y: Math.sin(ang) * r * lobe * 0.78 });
    }
    ctx.beginPath();
    const last = pts[n - 1];
    ctx.moveTo((last.x + pts[0].x) * 0.5, (last.y + pts[0].y) * 0.5);
    for (let k = 0; k < n; k++) {
      const cur = pts[k];
      const nxt = pts[(k + 1) % n];
      if (typeof ctx.quadraticCurveTo === 'function') {
        ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + nxt.x) * 0.5, (cur.y + nxt.y) * 0.5);
      } else {
        ctx.lineTo(cur.x, cur.y);
      }
    }
    ctx.closePath();
    ctx.fill();
    // 2 small irregular satellite droplets so marks read like painted ink, not ovals.
    for (let j = 0; j < 2; j++) {
      const da = hash01(baseSeed + 19.7 + j * 4.9) * TAU;
      const dist = r * (0.95 + hash01(baseSeed + 23.1 + j * 6.1) * 0.45);
      const dr = r * (0.14 + hash01(baseSeed + 29.3 + j * 3.7) * 0.14);
      ctx.beginPath();
      ctx.arc(Math.cos(da) * dist, Math.sin(da) * dist * 0.8, dr, 0, TAU);
      ctx.fill();
    }
  }

  function drawFirePools(ctx, pools, time, inView = null) {
    if (!pools.length) return;
    ctx.save();
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      if (!p || p.life <= 0) continue;
      if (inView && !inView(p.x, p.y, p.r || 40)) continue;
      const fade = clamp01(p.life / Math.max(0.2, p.maxLife || 2));
      const pulse = 0.88 + 0.12 * Math.sin(time * 9 + i * 1.4);
      const r = Math.max(4, p.r * (0.94 + 0.06 * pulse));
      if (typeof ctx.createRadialGradient === 'function') {
        const g = ctx.createRadialGradient(p.x, p.y, r * 0.12, p.x, p.y, r);
        if (p.evolved) {
          g.addColorStop(0, 'rgba(255,244,214,0.52)');
          g.addColorStop(0.5, 'rgba(245,193,93,0.34)');
          g.addColorStop(0.85, 'rgba(56,189,248,0.18)');
          g.addColorStop(1, 'rgba(249,115,22,0)');
        } else {
          g.addColorStop(0, 'rgba(254,240,138,0.44)');
          g.addColorStop(0.55, 'rgba(249,115,22,0.30)');
          g.addColorStop(1, 'rgba(217,72,72,0)');
        }
        ctx.globalAlpha = fade;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
      } else {
        ctx.globalAlpha = fade * 0.35;
        ctx.fillStyle = p.evolved ? '#f5c15d' : '#f97316';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
      }
      // Subtle animated inner flame ring
      ctx.globalAlpha = fade * 0.55;
      ctx.strokeStyle = p.evolved ? '#f5c15d' : '#fb923c';
      ctx.lineWidth = p.evolved ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.72 * pulse, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawDecals(ctx, decals, inView = null) {
    if (!decals.length) return;
    ctx.save();
    for (let i = 0; i < decals.length; i++) {
      const d = decals[i];
      if (!d) continue;
      if (inView && !inView(d.x, d.y, d.r || 24)) continue;
      const rawA = clamp01(d.alpha ?? 0.32);
      ctx.globalAlpha =
        d.kind === 'splatter' || d.kind === 'droplet'
          ? Math.min(0.28, Math.max(0.16, rawA * 0.56))
          : Math.min(0.32, rawA * 0.78);
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot || 0);
      ctx.scale(0.85, 0.85);
      if (d.kind === 'splatter') {
        ctx.fillStyle = d.color || 'rgba(112,24,36,0.45)';
        drawPaintedSplatter(ctx, d);
      } else if (d.kind === 'droplet') {
        ctx.fillStyle = d.color || 'rgba(112,24,36,0.42)';
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(1, d.r * 0.88), Math.max(1, d.r * 0.62), 0, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'smear') {
        ctx.fillStyle = d.color || 'rgba(112,24,36,0.38)';
        ctx.beginPath();
        ctx.ellipse(0, 0, d.r * 1.45, d.r * 0.36, 0, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'scorch' || d.kind === 'crater') {
        ctx.fillStyle = d.color || 'rgba(14,10,18,0.48)';
        ctx.beginPath();
        ctx.arc(0, 0, d.r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = d.kind === 'scorch' ? 'rgba(229,164,58,0.22)' : 'rgba(214,193,157,0.18)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, d.r * 0.72, 0, TAU);
        ctx.stroke();
      } else if (d.kind === 'embedded' || d.kind === 'shaft') {
        ctx.strokeStyle = d.color || '#8b6a44';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-d.r * 0.6, 0);
        ctx.lineTo(d.r * 0.5, 0);
        ctx.stroke();
        ctx.fillStyle = '#d6d3d1';
        ctx.beginPath();
        ctx.moveTo(d.r * 0.65, 0);
        ctx.lineTo(d.r * 0.3, -2);
        ctx.lineTo(d.r * 0.3, 2);
        ctx.closePath();
        ctx.fill();
      } else if (d.kind === 'shard' || d.kind === 'splinter') {
        ctx.fillStyle = d.color || '#9a6b38';
        ctx.beginPath();
        ctx.moveTo(-d.r * 0.7, -d.r * 0.25);
        ctx.lineTo(d.r * 0.7, 0);
        ctx.lineTo(-d.r * 0.4, d.r * 0.35);
        ctx.closePath();
        ctx.fill();
      } else {
        // stone chip
        ctx.fillStyle = d.color || '#7a6c5d';
        ctx.fillRect(-d.r * 0.5, -d.r * 0.4, d.r, d.r * 0.8);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawDebris(ctx, debris, inView = null) {
    if (!debris.length) return;
    for (let i = 0; i < debris.length; i++) {
      const db = debris[i];
      if (inView && !inView(db.x, db.y, 16)) continue;
      ctx.save();
      ctx.translate(db.x, db.y - (db.z || 0) * 0.6);
      ctx.rotate(db.rot || 0);
      ctx.fillStyle = db.color || '#9a6b38';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 0.8;
      if (db.kind === 'shaft') {
        ctx.fillRect(-db.size * 0.5, -1.2, db.size, 2.4);
      } else {
        ctx.beginPath();
        ctx.moveTo(-db.size * 0.6, -db.size * 0.3);
        ctx.lineTo(db.size * 0.6, 0);
        ctx.lineTo(-db.size * 0.3, db.size * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawCorpses(ctx, corpses, inView = null) {
    if (!corpses.length) return;
    for (let i = 0; i < corpses.length; i++) {
      const c = corpses[i];
      if (inView && !inView(c.x, c.y, c.r || 24)) continue;
      const lifeRatio = c.t / (c.life || 2.6);
      // Recessed into the basalt floor so corpses never compete with pickups or live enemies.
      const alpha = lifeRatio > 0.6 ? Math.max(0, (1 - lifeRatio) / 0.4) * 0.24 : 0.24;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot || 0);
      ctx.scale(0.85, 0.85);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = c.splatColor || '#261e2b';
      ctx.strokeStyle = 'rgba(13,11,16,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, c.r * 1.02, c.r * 0.52, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawPickups(ctx, pickups, time, inView = null) {
    if (!pickups.length) return;
    const INK = '#0d0b10';
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p || p.taken) continue;
      if (inView && !inView(p.x, p.y, 24)) continue;
      const bob = Math.sin(time * 4.5 + (p.x || 0) * 0.1) * 3;
      const fx = p.x;
      const fy = p.y - 7 - bob;
      const r = Math.max(4, Number(p.r) || 5);

      // Floor oval shadow grounds the floating item cleanly above the basalt courtyard.
      drawShadow(p.x, p.y + 4, r * 1.25, r * 0.55, 0.6);

      ctx.save();
      ctx.translate(fx, fy);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (p.kind === 'xp') {
        if (p.vacuum) {
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(0, 0, r * 1.7, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        // Luminous turquoise diamond gem
        ctx.fillStyle = p.vacuum ? '#7dd3fc' : '#38bdf8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.35);
        ctx.lineTo(r * 0.95, 0);
        ctx.lineTo(0, r * 1.35);
        ctx.lineTo(-r * 0.95, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.9);
        ctx.lineTo(r * 0.35, -r * 0.1);
        ctx.lineTo(-r * 0.3, -r * 0.1);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'coin') {
        // Warm gold octagonal coin
        ctx.fillStyle = '#f5c15d';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU + Math.PI / 8;
          const px = Math.cos(a) * r * 1.05;
          const py = Math.sin(a) * r * 1.05;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff4d6';
        ctx.beginPath();
        ctx.arc(-r * 0.25, -r * 0.25, Math.max(1.2, r * 0.26), 0, TAU);
        ctx.fill();
      } else if (p.kind === 'heal') {
        // Pulsing ruby-emerald pomegranate / heart (انار حیات)
        const pulse = 1 + 0.08 * Math.sin(time * 6);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 1, r * 0.95, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.35);
        ctx.lineTo(r * 0.45, -r * 0.6);
        ctx.lineTo(-r * 0.45, -r * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath();
        ctx.arc(-r * 0.3, -r * 0.15, Math.max(1.4, r * 0.24), 0, TAU);
        ctx.fill();
      } else if (p.kind === 'magnet') {
        // Bold crimson-silver U-shaped magnet with soft beckoning halo
        const pulse = 1 + 0.1 * Math.sin(time * 5.5);
        ctx.globalAlpha = 0.26;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.45 * pulse, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 5;
        ctx.strokeStyle = INK;
        ctx.beginPath();
        ctx.arc(0, 1, r * 0.72, 0, Math.PI, false);
        ctx.stroke();
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(0, 1, r * 0.72, 0, Math.PI, false);
        ctx.stroke();
        // Silver magnet tips
        ctx.fillStyle = '#e5e7eb';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        ctx.fillRect(-r * 0.92, -r * 0.62, r * 0.42, r * 0.72);
        ctx.strokeRect(-r * 0.92, -r * 0.62, r * 0.42, r * 0.72);
        ctx.fillRect(r * 0.5, -r * 0.62, r * 0.42, r * 0.72);
        ctx.strokeRect(r * 0.5, -r * 0.62, r * 0.42, r * 0.72);
      } else if (p.kind === 'gold') {
        // Amber treasure pouch (کیسه‌ی زر)
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 2, r * 0.95, r * 0.85, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5c15d';
        ctx.beginPath();
        ctx.moveTo(-r * 0.55, -r * 0.55);
        ctx.lineTo(r * 0.55, -r * 0.55);
        ctx.lineTo(r * 0.3, -r * 1.15);
        ctx.lineTo(-r * 0.3, -r * 1.15);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff4d6';
        ctx.beginPath();
        ctx.arc(-r * 0.25, 0, Math.max(1.3, r * 0.22), 0, TAU);
        ctx.fill();
      } else if (p.kind === 'chest') {
        // Elevated 2.5D gold-bound Shahnameh treasure chest
        const pulse = 1 + 0.06 * Math.sin(time * 5);
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = '#f5c15d';
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.48 * pulse, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
        // Walnut wood base
        ctx.fillStyle = '#5c3317';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        roundRectPath(ctx, -r * 0.95, -r * 0.2, r * 1.9, r * 0.98, 2.5);
        ctx.fill();
        ctx.stroke();
        // Domed lid
        ctx.fillStyle = '#7c451f';
        ctx.beginPath();
        ctx.moveTo(-r * 0.95, -r * 0.16);
        ctx.quadraticCurveTo(0, -r * 1.25, r * 0.95, -r * 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Gold vertical straps and center clasp
        ctx.fillStyle = '#f5c15d';
        ctx.fillRect(-r * 0.56, -r * 0.62, r * 0.22, r * 1.38);
        ctx.fillRect(r * 0.34, -r * 0.62, r * 0.22, r * 1.38);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.1;
        ctx.fillRect(-r * 0.22, -r * 0.32, r * 0.44, r * 0.44);
        ctx.strokeRect(-r * 0.22, -r * 0.32, r * 0.44, r * 0.44);
      } else if (p.kind === 'purge') {
        // Azure-gold sacred flame crystal (شعله‌ی تطهیر)
        const pulse = 1 + 0.08 * Math.sin(time * 7);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.35);
        ctx.lineTo(r * 0.85, 0);
        ctx.lineTo(0, r * 1.1);
        ctx.lineTo(-r * 0.85, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5c15d';
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.7);
        ctx.lineTo(r * 0.42, 0.5);
        ctx.lineTo(0, r * 0.55);
        ctx.lineTo(-r * 0.42, 0.5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawMuzzleFlashes(ctx, flashes) {
    if (!flashes.length) return;
    ctx.save();
    for (let i = 0; i < flashes.length; i++) {
      const fl = flashes[i];
      const k = 1 - clamp01(fl.t / (fl.dur || 0.085));
      if (k <= 0) continue;
      ctx.save();
      ctx.translate(fl.x, fl.y);
      ctx.rotate(fl.angle || 0);
      ctx.globalAlpha = k * 0.92;
      const sz = (fl.size || 14) * (0.65 + (1 - k) * 0.65);
      ctx.fillStyle = fl.color || '#ffe8a3';
      ctx.beginPath();
      if (fl.kind === 'spearFlash') {
        ctx.moveTo(sz * 1.25, 0);
        ctx.lineTo(-sz * 0.3, sz * 0.38);
        ctx.lineTo(-sz * 0.1, 0);
        ctx.lineTo(-sz * 0.3, -sz * 0.38);
      } else {
        for (let p = 0; p < 8; p++) {
          const ang = (p / 8) * TAU;
          const rr = p % 2 === 0 ? sz : sz * 0.38;
          const px = Math.cos(ang) * rr;
          const py = Math.sin(ang) * rr;
          if (p === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fffdf7';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, sz * 0.28), 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawPillar25D(ctx, p, i, time) {
    const px = p.x;
    const py = p.y;
    const wallH = 22;
    const flicker = 0.86 + 0.14 * Math.sin(time * 8.5 + i * 2.2) * Math.cos(time * 12.1 + i);

    // Directional cast ground shadow extending right-downward across basalt stones
    drawShadow(px + 9, py + 14, 30, 13, 0.82);

    // Stepped carved sandstone pedestal base (ground plane)
    ctx.fillStyle = '#251e2c';
    ctx.strokeStyle = 'rgba(229,164,58,0.45)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, px - 20, py - 10, 40, 24, 5);
    ctx.fill();
    ctx.stroke();

    // Extruded vertical front sandstone wall face (2.5D depth!)
    ctx.fillStyle = '#2e2433';
    ctx.strokeStyle = '#18121d';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, px - 16, py - wallH, 32, wallH + 6, 4);
    ctx.fill();
    ctx.stroke();
    // Carved vertical masonry groove lines on front face
    ctx.strokeStyle = 'rgba(229,164,58,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px - 7, py - wallH + 3);
    ctx.lineTo(px - 7, py + 3);
    ctx.moveTo(px + 7, py - wallH + 3);
    ctx.lineTo(px + 7, py + 3);
    ctx.stroke();

    // Beveled octagonal top cap elevated above base
    const capY = py - wallH;
    ctx.fillStyle = '#3c3044';
    ctx.strokeStyle = '#e5a43a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const ka = (k / 8) * TAU + Math.PI / 8;
      const cx = px + Math.cos(ka) * 15;
      const cy = capY + Math.sin(ka) * 12;
      if (k === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Elevated fire bowl & live ember flame
    ctx.fillStyle = '#120d14';
    ctx.beginPath();
    ctx.ellipse(px, capY - 1, 9, 6.8, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#d94848';
    ctx.beginPath();
    ctx.arc(px, capY - 2, 6.0 * flicker, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#f5c15d';
    ctx.beginPath();
    ctx.arc(px, capY - 3, 3.6 * flicker, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#fff4d6';
    ctx.beginPath();
    ctx.arc(px, capY - 3.5, 1.7 * flicker, 0, TAU);
    ctx.fill();

    drawBrazierEmbers(ctx, px, capY - 2, time, i + 10);
  }

  function drawCypressTree25D(ctx, p, i, time) {
    const px = p.x;
    const py = p.y;
    const sway = Math.sin(time * 1.4 + i * 1.7) * 2.2;
    drawShadow(px + 10, py + 14, 28, 12, 0.8);
    // Root mound
    ctx.fillStyle = '#1b2b20';
    ctx.strokeStyle = '#0d1812';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(px, py + 4, 18, 10, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // Bark trunk
    ctx.fillStyle = '#4a3220';
    roundRectPath(ctx, px - 6, py - 14, 12, 20, 3);
    ctx.fill();
    ctx.stroke();
    // 2.5D layered Persian cypress canopy
    const tiers = [
      { y: py - 18, rx: 22, ry: 18, col: '#14532d' },
      { y: py - 34, rx: 16, ry: 16, col: '#166534' },
      { y: py - 49, rx: 9, ry: 14, col: '#1f7a44' },
    ];
    for (let t = 0; t < tiers.length; t++) {
      const tr = tiers[t];
      ctx.fillStyle = tr.col;
      ctx.strokeStyle = '#0c2417';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px + sway * (t + 1) * 0.4, tr.y - tr.ry);
      ctx.quadraticCurveTo(px + tr.rx + sway * 0.3, tr.y + tr.ry * 0.2, px + tr.rx * 0.6, tr.y + tr.ry * 0.6);
      ctx.lineTo(px - tr.rx * 0.6, tr.y + tr.ry * 0.6);
      ctx.quadraticCurveTo(px - tr.rx + sway * 0.3, tr.y + tr.ry * 0.2, px + sway * (t + 1) * 0.4, tr.y - tr.ry);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Faint emerald firefly mote
    const fy = py - 28 + Math.sin(time * 2.5 + i * 2) * 8;
    const fx = px + Math.cos(time * 1.9 + i) * 16;
    ctx.fillStyle = 'rgba(134,239,172,0.6)';
    ctx.beginPath();
    ctx.arc(fx, fy, 1.8, 0, TAU);
    ctx.fill();
  }

  function drawBiomeObstacle25D(ctx, p, i, time, kind) {
    const px = p.x;
    const py = p.y;
    drawShadow(px + 9, py + 13, 28, 12, 0.78);
    if (kind === 'arch') {
      ctx.fillStyle = '#7c4a1d';
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, px - 18, py - 24, 36, 30, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#231810';
      ctx.beginPath();
      ctx.arc(px, py + 4, 10, Math.PI, 0, false);
      ctx.fill();
    } else if (kind === 'crystal') {
      ctx.fillStyle = '#0ea5e9';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px, py - 42);
      ctx.lineTo(px + 15, py - 10);
      ctx.lineTo(px + 10, py + 8);
      ctx.lineTo(px - 10, py + 8);
      ctx.lineTo(px - 15, py - 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      const pulse = 0.65 + 0.35 * Math.sin(time * 4.5 + i);
      ctx.fillStyle = '#1e1628';
      ctx.strokeStyle = '#4c1d95';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px, py - 46);
      ctx.lineTo(px + 16, py + 6);
      ctx.lineTo(px - 16, py + 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = `rgba(217,72,72,${pulse * 0.85})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py - 34);
      ctx.lineTo(px + 3, py - 14);
      ctx.lineTo(px - 2, py + 2);
      ctx.stroke();
    }
  }

  function drawKavehBanner(ctx, banner, time) {
    if (!banner?.active) return;
    const r = Number(banner.radius) || 145;
    const pulse = 0.85 + 0.15 * Math.sin(time * 8);
    ctx.save();
    ctx.globalAlpha = 0.16 * pulse;
    ctx.fillStyle = '#f5c15d';
    ctx.beginPath();
    ctx.arc(banner.x, banner.y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(banner.x, banner.y, r, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // Banner staff & crimson-gold flag
    drawShadow(banner.x, banner.y + 4, 10, 4.5, 0.65);
    ctx.strokeStyle = '#e5a43a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(banner.x, banner.y + 2);
    ctx.lineTo(banner.x, banner.y - 34);
    ctx.stroke();
    const wave = Math.sin(time * 9) * 3;
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#f5c15d';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(banner.x, banner.y - 33);
    ctx.lineTo(banner.x + 20, banner.y - 29 + wave);
    ctx.lineTo(banner.x + 15, banner.y - 21 + wave * 0.6);
    ctx.lineTo(banner.x + 22, banner.y - 14 + wave);
    ctx.lineTo(banner.x, banner.y - 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawBrazierLights(ctx, time) {
    if (typeof ctx.createRadialGradient !== 'function') return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < PILLARS.length; i++) {
      const { x: bx, y: by } = PILLARS[i];
      const pulse = 0.88 + 0.12 * Math.sin(time * 7.5 + i * 1.9);
      const rad = 132 * pulse;
      const g = ctx.createRadialGradient(bx, by - 22, 4, bx, by - 22, rad);
      g.addColorStop(0, 'rgba(245,175,70,0.09)');
      g.addColorStop(0.45, 'rgba(229,120,40,0.035)');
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

  function drawVortexZones(ctx, zones, time, inView) {
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!inView(z.x, z.y, z.r + 16)) continue;
      const fade = clamp01(z.life / Math.max(0.4, z.maxLife || 2.8));
      ctx.save();
      ctx.translate(z.x, z.y);
      ctx.globalAlpha = fade * 0.22;
      ctx.fillStyle = z.evolved ? '#f5c15d' : '#0284c7';
      ctx.beginPath();
      ctx.arc(0, 0, z.r, 0, TAU);
      ctx.fill();
      ctx.rotate(time * 4.2 + i);
      ctx.globalAlpha = fade * 0.78;
      ctx.strokeStyle = z.evolved ? '#fde68a' : '#38bdf8';
      ctx.lineWidth = 2.4;
      for (let arm = 0; arm < 3; arm++) {
        ctx.save();
        ctx.rotate((arm / 3) * TAU);
        ctx.beginPath();
        ctx.moveTo(6, 0);
        for (let k = 1; k <= 8; k++) {
          const t = k / 8;
          const a = t * 2.4;
          const rad = 8 + t * (z.r - 12);
          ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  function drawMeteorTelegraphs(ctx, list, time, inView) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!inView(m.x, m.y, m.r + 80)) continue;
      const p = 1 - clamp01(m.timer / Math.max(0.1, m.maxTimer || 0.65));
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.globalAlpha = 0.2 + p * 0.22;
      ctx.fillStyle = m.evolved ? '#f5c15d' : '#ea580c';
      ctx.beginPath();
      ctx.arc(0, 0, m.r * p, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = m.evolved ? '#fef08a' : '#fb923c';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, m.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      // Descending fiery boulder
      const hOff = (1 - p) * 180;
      ctx.fillStyle = '#7c2d12';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -hOff, 11 + p * 4, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawExpandingRings(ctx, rings, inView) {
    for (let i = 0; i < rings.length; i++) {
      const rg = rings[i];
      if (!inView(rg.x, rg.y, rg.maxR + 12)) continue;
      const p = clamp01(rg.r / Math.max(1, rg.maxR));
      ctx.save();
      ctx.translate(rg.x, rg.y);
      ctx.globalAlpha = (1 - p) * 0.88;
      ctx.strokeStyle = rg.color || '#eab308';
      ctx.lineWidth = Math.max(2, 6 * (1 - p));
      ctx.beginPath();
      ctx.arc(0, 0, rg.r, 0, TAU);
      ctx.stroke();
      if (rg.r > 22) {
        ctx.globalAlpha = (1 - p) * 0.48;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, rg.r - 12, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawKamandHooks(ctx, hooks, hero) {
    if (!hero) return;
    for (let i = 0; i < hooks.length; i++) {
      const hk = hooks[i];
      const tgt = hk.target;
      if (!tgt || tgt.dead) continue;
      ctx.save();
      ctx.strokeStyle = hk.color || '#d6b47c';
      ctx.lineWidth = hk.evolved ? 3.5 : 2.6;
      ctx.setLineDash([6, 3]);
      ctx.beginPath();
      ctx.moveTo(hero.x, hero.y);
      ctx.lineTo(tgt.x, tgt.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tgt.x, tgt.y, (tgt.r || 12) + 5, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawMirrorBeams(ctx, beams) {
    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      const fade = 1 - clamp01(bm.t / Math.max(0.05, bm.dur));
      ctx.save();
      ctx.globalAlpha = fade * 0.9;
      ctx.strokeStyle = bm.color || '#67e8f9';
      ctx.lineWidth = 3.5 * fade + 1;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawFirebrandAura(ctx, x, y, radius, time, evolved) {
    const pulse = 0.94 + 0.06 * Math.sin(time * 9);
    const r = radius * pulse;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = evolved ? '#f5c15d' : '#f97316';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 0.62;
    ctx.strokeStyle = evolved ? '#fef08a' : '#fb923c';
    ctx.lineWidth = evolved ? 3 : 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  function drawMirrorShard(ctx, x, y, angle, evolved) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = evolved ? '#fef08a' : '#bae6fd';
    ctx.strokeStyle = evolved ? '#f5c15d' : '#0284c7';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 10);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawSlashRibbon(ctx, s) {
    const k = clamp01(s.t / (s.dur || 0.2));
    if (s.kind === 'whip') {
      const fx = Math.cos(s.base);
      const fy = Math.sin(s.base);
      const len = s.range * Math.min(1, 0.35 + k * 0.9);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = s.color || '#7dd3fc';
      ctx.globalAlpha = (1 - k) * 0.85;
      ctx.lineWidth = Math.max(3, (s.evolved ? 10 : 7) * (1 - k));
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.quadraticCurveTo(s.x + fx * len * 0.5, s.y + fy * len * 0.5 + 8 * Math.sin(k * Math.PI), s.x + fx * len, s.y + fy * len);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (s.kind === 'shield-bash') {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = s.evolved ? '#f5c15d' : s.color || '#f472b6';
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.lineWidth = (s.evolved ? 14 : 11) * (1 - k) + 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.range * (0.7 + 0.35 * k), s.base - s.arc * 0.5, s.base + s.arc * 0.5);
      ctx.stroke();
      ctx.restore();
      return;
    }
    // Full 360-degree blasts ALWAYS render as complete closed circles, never crescent arcs.
    if (s.arc >= TAU - 0.05) {
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.72;
      ctx.strokeStyle = s.color || '#f97316';
      ctx.lineWidth = Math.max(2, (s.evolved ? 10 : 7) * (1 - k));
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.range * (0.45 + 0.55 * k), 0, TAU);
      ctx.stroke();
      ctx.restore();
      return;
    }
    const head = s.base - s.arc / 2 + s.arc * (0.25 + k * 0.55);
    const tail = head - s.arc * (0.85 - k * 0.35);
    ctx.save();
    ctx.lineCap = 'round';
    if (s.kind === 'lasso') {
      ctx.strokeStyle = s.evolved ? `rgba(245,193,93,${(1 - k) * 0.9})` : `rgba(214,180,124,${(1 - k) * 0.9})`;
      ctx.lineWidth = (s.evolved ? 6 : 4.5) * (1 - k) + 1.5;
      ctx.setLineDash([7, 4]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.range * (0.45 + 0.55 * (1 - k)), tail, head);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }
    // Outer warm ember / evolved saffron-gold halo
    ctx.strokeStyle = s.evolved
      ? `rgba(245,193,93,${(1 - k) * 0.72})`
      : s.kind === 'axe'
        ? `rgba(249,115,22,${(1 - k) * 0.55})`
        : `rgba(229,164,58,${(1 - k) * 0.45})`;
    ctx.lineWidth = (s.evolved ? 22 : s.kind === 'axe' ? 20 : 16) * (1 - k) + 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.range, tail, head);
    ctx.stroke();
    // Crisp bright ivory-gold core blade arc
    ctx.strokeStyle = s.evolved
      ? `rgba(255,248,220,${(1 - k) * 0.98})`
      : `rgba(255,244,214,${(1 - k) * 0.92})`;
    ctx.lineWidth = (s.evolved ? 7.5 : 5.5) * (1 - k) + 1;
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

  function drawLandmarkZones(ctx, landmarks, time, inView) {
    if (!Array.isArray(landmarks) || !landmarks.length) return;
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || !inView(lm.x, lm.y, (lm.radius || 60) + 28)) continue;
      const r = lm.radius || 60;
      const pulse = 0.88 + 0.12 * Math.sin(time * 4.2 + i * 1.3);
      ctx.save();
      ctx.translate(lm.x, lm.y);
      ctx.globalAlpha = lm.used ? 0.18 : 0.22 * pulse;
      ctx.fillStyle = lm.color || '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();

      ctx.globalAlpha = lm.used ? 0.35 : 0.72;
      ctx.strokeStyle = lm.color || '#38bdf8';
      ctx.lineWidth = lm.type === 'relic' ? 2.6 : 2;
      ctx.setLineDash(lm.used ? [6, 8] : [10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      // Shrine hold progress arc
      if (!lm.used && lm.type === 'shrine' && lm.hold > 0) {
        const pct = clamp01(lm.hold / SHRINE_HOLD_SEC);
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = '#f5c15d';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, r + 6, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TAU);
        ctx.stroke();
      }
      // Fire temple remaining duration arc
      if (!lm.used && lm.type === 'fire_temple' && lm.usedSec > 0) {
        const rem = clamp01(1 - lm.usedSec / FIRE_TEMPLE_MAX_SEC);
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, -Math.PI * 0.5, -Math.PI * 0.5 + rem * TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawLandmarkEmblems(ctx, landmarks, time, inView) {
    if (!Array.isArray(landmarks) || !landmarks.length) return;
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || !inView(lm.x, lm.y, 48)) continue;
      const bob = lm.used ? 0 : Math.sin(time * 3.6 + i * 1.9) * 3.5;
      const col = lm.color || '#38bdf8';
      ctx.save();
      ctx.translate(lm.x, lm.y - 16 + bob);
      ctx.globalAlpha = lm.used ? 0.42 : 1;

      // Soft medallion backdrop + gold/tinted halo
      if (!lm.used) {
        ctx.save();
        ctx.globalAlpha = 0.24 + 0.1 * Math.sin(time * 5 + i);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, lm.type === 'relic' ? 24 : 19, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(13,11,16,0.9)';
      ctx.strokeStyle = lm.type === 'relic' ? '#facc15' : col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, lm.type === 'relic' ? 16 : 13.5, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // Crisp emblem glyph per landmark type
      ctx.fillStyle = col;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (lm.type === 'shrine') {
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.quadraticCurveTo(7, -2, 2, 7);
        ctx.quadraticCurveTo(-5, 2, -2, -5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0d0b10';
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(0, 8);
        ctx.stroke();
      } else if (lm.type === 'stele') {
        ctx.strokeRect(-5.5, -7, 11, 14);
        ctx.beginPath();
        ctx.moveTo(-3, -3); ctx.lineTo(3, -3);
        ctx.moveTo(-3, 0.5); ctx.lineTo(3, 0.5);
        ctx.moveTo(-3, 4); ctx.lineTo(1.5, 4);
        ctx.stroke();
      } else if (lm.type === 'chest') {
        ctx.fillStyle = '#8b4513';
        ctx.fillRect(-7, -3, 14, 9);
        ctx.strokeStyle = '#f5c15d';
        ctx.strokeRect(-7, -3, 14, 9);
        ctx.fillStyle = '#f5c15d';
        ctx.fillRect(-2, -1, 4, 4);
      } else if (lm.type === 'spring') {
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.quadraticCurveTo(7, 1, 0, 7.5);
        ctx.quadraticCurveTo(-7, 1, 0, -8);
        ctx.closePath();
        ctx.fill();
      } else if (lm.type === 'fire_temple') {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.quadraticCurveTo(7, 1, 0, 6.5);
        ctx.quadraticCurveTo(-7, 1, 0, -8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.quadraticCurveTo(3.5, 1.5, 0, 5);
        ctx.quadraticCurveTo(-3.5, 1.5, 0, -3);
        ctx.closePath();
        ctx.fill();
      } else {
        // 8-point Shahnameh shamsa star for World Relic
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * TAU + time * 0.6;
          const rr = k % 2 === 0 ? 10 : 4.5;
          if (k === 0) ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
          else ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Label above discovered or close landmarks
      if (lm.discovered && !lm.used) {
        ctx.font = 'bold 11px "Vazirmatn", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(13,11,16,0.85)';
        ctx.fillText(lm.name, 1, -21);
        ctx.fillStyle = '#fff4d6';
        ctx.fillText(lm.name, 0, -22);
      }
      ctx.restore();
    }
  }

  function drawCompassChevron(ctx, sx, sy, vw, vh, color, time) {
    const margin = 38;
    if (sx >= margin && sx <= vw - margin && sy >= margin && sy <= vh - margin) return;
    const cx = vw * 0.5;
    const cy = vh * 0.5;
    const dx = sx - cx;
    const dy = sy - cy;
    const ang = Math.atan2(dy, dx);
    const halfW = Math.max(20, vw * 0.5 - margin);
    const halfH = Math.max(20, vh * 0.5 - margin);
    const tx = dx !== 0 ? halfW / Math.abs(dx) : Infinity;
    const ty = dy !== 0 ? halfH / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty);
    const ax = cx + dx * t;
    const ay = cy + dy * t;
    const pulse = 0.68 + 0.32 * Math.sin(time * 6.5);

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#0d0b10';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, -8); ctx.lineTo(6, 0); ctx.lineTo(-6, 8);
    ctx.stroke();
    ctx.strokeStyle = color || '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-6, -8); ctx.lineTo(6, 0); ctx.lineTo(-6, 8);
    ctx.stroke();
    ctx.fillStyle = '#fff4d6';
    ctx.beginPath();
    ctx.arc(-8, 0, 2.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawDestructibles(ctx, list, time, inView) {
    if (!Array.isArray(list) || !list.length) return;
    const INK = '#0d0b10';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || p.broken || !inView(p.x, p.y, 24)) continue;
      drawShadow(p.x, p.y + 8, p.r * 1.15, p.r * 0.45, 0.62);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      if (p.kind === 'clay_jar' || p.kind === 'desert_amphora') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 1, p.r * 0.78, p.r * 0.92, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = p.accent;
        ctx.fillRect(-p.r * 0.36, -p.r * 0.95, p.r * 0.72, 4.5);
        ctx.strokeRect(-p.r * 0.36, -p.r * 0.95, p.r * 0.72, 4.5);
        ctx.fillStyle = 'rgba(255,244,214,0.3)';
        ctx.beginPath();
        ctx.ellipse(-3, -2, 2.2, 4.5, 0.2, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'wood_crate') {
        const s = p.r * 1.55;
        ctx.fillStyle = p.color;
        roundRectPath(ctx, -s * 0.5, -s * 0.5, s, s, 2.5);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = p.accent;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-s * 0.42, -s * 0.42); ctx.lineTo(s * 0.42, s * 0.42);
        ctx.moveTo(-s * 0.42, 0); ctx.lineTo(s * 0.42, 0);
        ctx.stroke();
      } else if (p.kind === 'dry_trunk') {
        ctx.fillStyle = p.color;
        roundRectPath(ctx, -p.r * 0.72, -p.r * 0.78, p.r * 1.44, p.r * 1.56, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#9c7853';
        ctx.beginPath();
        ctx.ellipse(0, -p.r * 0.65, p.r * 0.62, p.r * 0.32, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'ice_crystal') {
        const glint = 0.8 + 0.2 * Math.sin(time * 4 + i);
        ctx.globalAlpha = glint;
        ctx.fillStyle = p.color;
        ctx.strokeStyle = p.accent;
        ctx.beginPath();
        ctx.moveTo(0, -p.r * 1.15);
        ctx.lineTo(p.r * 0.75, -p.r * 0.15);
        ctx.lineTo(p.r * 0.55, p.r * 0.82);
        ctx.lineTo(-p.r * 0.55, p.r * 0.82);
        ctx.lineTo(-p.r * 0.75, -p.r * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // lava_rock
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(-p.r * 0.85, p.r * 0.55);
        ctx.lineTo(-p.r * 0.55, -p.r * 0.7);
        ctx.lineTo(p.r * 0.2, -p.r * 0.88);
        ctx.lineTo(p.r * 0.88, -p.r * 0.1);
        ctx.lineTo(p.r * 0.65, p.r * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = p.accent;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-4, -3); ctx.lineTo(2, 1); ctx.lineTo(5, 5);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawEnemyFirePools(ctx, pools, time, inView) {
    if (!Array.isArray(pools) || !pools.length) return;
    ctx.save();
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      if (!p || p.life <= 0 || !inView(p.x, p.y, p.r || 24)) continue;
      const fade = clamp01(p.life / Math.max(0.2, p.maxLife || 2.2));
      ctx.globalAlpha = fade * 0.42;
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.9 + 0.1 * Math.sin(time * 8 + i)), 0, TAU);
      ctx.fill();
      ctx.globalAlpha = fade * 0.7;
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 0.72, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHazardWorld(ctx, world, time, inView) {
    const hz = world?.hazard;
    if (!hz) return;
    if (hz.kind === 'ice_patch' && Array.isArray(hz.patches)) {
      const warn = hz.phase === 'warning';
      for (let i = 0; i < hz.patches.length; i++) {
        const p = hz.patches[i];
        if (!inView(p.x, p.y, p.r + 16)) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = warn ? 0.14 + 0.1 * Math.sin(time * 10) : 0.28;
        ctx.fillStyle = '#7dd3fc';
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = warn ? 0.45 : 0.65;
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 2;
        ctx.setLineDash(warn ? [10, 8] : []);
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        // subtle specular ice cracks
        ctx.beginPath();
        ctx.moveTo(-p.r * 0.45, -p.r * 0.2); ctx.lineTo(0, 0); ctx.lineTo(p.r * 0.4, -p.r * 0.35);
        ctx.moveTo(0, 0); ctx.lineTo(-p.r * 0.18, p.r * 0.45);
        ctx.stroke();
        ctx.restore();
      }
    } else if (hz.kind === 'lava_fissure' && Array.isArray(hz.fissures)) {
      const active = hz.phase === 'active';
      const pulse = 0.5 + 0.5 * Math.sin(time * (active ? 22 : 11));
      for (let i = 0; i < hz.fissures.length; i++) {
        const f = hz.fissures[i];
        if (!inView(f.x, f.y, f.r + 20)) continue;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.globalAlpha = active ? 0.55 : 0.2 + 0.25 * pulse;
        ctx.fillStyle = active ? '#fb923c' : '#dc2626';
        ctx.beginPath();
        ctx.arc(0, 0, f.r, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = active ? '#fef08a' : '#fb923c';
        ctx.lineWidth = active ? 3.5 : 2.2;
        ctx.setLineDash(active ? [] : [8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, f.r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        // glowing jagged crack lines
        ctx.strokeStyle = active ? '#fff7ed' : '#facc15';
        ctx.lineWidth = active ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(-f.r * 0.65, -f.r * 0.18);
        ctx.lineTo(-f.r * 0.15, f.r * 0.12);
        ctx.lineTo(f.r * 0.22, -f.r * 0.2);
        ctx.lineTo(f.r * 0.65, f.r * 0.25);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawHazardOverlay(ctx, world, vw, vh, time) {
    const hz = world?.hazard;
    if (!hz) return;
    if (hz.kind === 'fog' && hz.phase === 'active') {
      if (typeof ctx.createRadialGradient === 'function') {
        const g = ctx.createRadialGradient(vw * 0.5, vh * 0.5, Math.min(vw, vh) * 0.22, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.68);
        g.addColorStop(0, 'rgba(190,220,205,0.06)');
        g.addColorStop(1, 'rgba(28,48,40,0.68)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, vw, vh);
      }
    } else if (hz.kind === 'sandstorm') {
      const active = hz.phase === 'active';
      const ang = Math.atan2(hz.dirY, hz.dirX);
      if (active) {
        ctx.save();
        ctx.fillStyle = 'rgba(217, 155, 78, 0.14)';
        ctx.fillRect(0, 0, vw, vh);
        ctx.strokeStyle = 'rgba(245, 208, 138, 0.36)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 16; i++) {
          const sx = (((i * 97 + time * hz.dirX * 260) % vw) + vw) % vw;
          const sy = (((i * 73 + time * hz.dirY * 260) % vh) + vh) % vh;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + hz.dirX * 32, sy + hz.dirY * 32);
          ctx.stroke();
        }
        ctx.restore();
      }
      // Wind direction arrow placed cleanly below the warning banner so nothing overlaps.
      ctx.save();
      ctx.translate(vw * 0.5, 152);
      ctx.fillStyle = 'rgba(13,11,16,0.78)';
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(ang);
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 0); ctx.lineTo(9, 0);
      ctx.moveTo(3, -6); ctx.lineTo(10, 0); ctx.lineTo(3, 6);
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
    const hRec = sprites.get('heroes', h.id || 'rostam');

    // Soft radial contact shadow directly beneath feet
    const shRx = hRec ? 22 : h.r * 1.45;
    const shRy = hRec ? 8 : h.r * 0.58;
    drawShadow(pos.x, pos.y + h.r * 0.85, shRx, shRy, 0.85);

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.globalAlpha = blink ? 0.45 : 1;

    // Tier 3 Farr-e Izadi subtle golden foot aura ring
    if (heroVisualTier(world) >= 3) {
      const p = 0.28 + 0.12 * Math.sin(world.time * 4.5);
      ctx.strokeStyle = `rgba(245,193,93,${p})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, h.r * 0.72, h.r * 1.35, h.r * 0.62, 0, 0, TAU);
      ctx.stroke();
    }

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
    // firewalk embers (Siavash)
    if (h.firewalk?.active) {
      const pulse = 0.88 + 0.12 * Math.sin(world.time * 14);
      ctx.strokeStyle = 'rgba(249,115,22,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, (h.r + 11) * pulse, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const fa = world.time * 6 + (i / 4) * TAU;
        ctx.fillStyle = i % 2 === 0 ? '#f5c15d' : '#fb923c';
        ctx.beginPath();
        ctx.arc(Math.cos(fa) * (h.r + 12), Math.sin(fa) * (h.r + 12), 2.8, 0, TAU);
        ctx.fill();
      }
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

    // Slowed jade web ring when hit by spider_black web bolt
    if (h.slowTimer > 0) {
      ctx.strokeStyle = 'rgba(167,243,208,0.75)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, h.r + 7, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = blink ? 0.45 : 1;
    if (h.moveX < -0.05) heroFacing = -1;
    else if (h.moveX > 0.05) heroFacing = 1;
    const moveMag = Math.min(1, (Number(h.vel) || 0) / Math.max(1, Number(h.speed) || 120));
    const hPhase = world.time * (moveMag > 0.1 ? 11.0 : 3.2);
    const drawnHeroH = drawCachedSprite(
      ctx,
      hRec,
      'heroes',
      h.id || 'rostam',
      h.r,
      heroFacing,
      moveMag,
      hPhase,
      h.r * 0.92,
      h.hurt > 0.16
    );
    if (!drawnHeroH) drawHeroSprite(ctx, world);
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

  function drawCampaignGround(ctx, cp, time, inView) {
    if (cp.spring && inView(cp.spring.x, cp.spring.y, cp.spring.r + 24)) {
      const sp = cp.spring;
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(0, 0, sp.r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, sp.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (sp.defendTimer > 0) {
        const pct = clamp01(sp.defendTimer / Math.max(1, sp.defendGoal || 30));
        ctx.strokeStyle = '#f5c15d';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.arc(0, 0, sp.r + 6, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TAU);
        ctx.stroke();
      }
      ctx.font = 'bold 12px "Vazirmatn", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText('چشمه‌ی آب', 0, -sp.r - 10);
      ctx.restore();
    }
    if (cp.camp && inView(cp.camp.x, cp.camp.y, cp.camp.r + 24)) {
      const c = cp.camp;
      const isGold = cp.escort?.bannerAura || cp.goalType === 'reach_point' || cp.goalType === 'climb_summit';
      const fillCol = isGold ? '#f5c15d' : '#4ade80';
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.arc(0, 0, c.r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = fillCol;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, c.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 12px "Vazirmatn", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = isGold ? '#fef3c7' : '#dcfce7';
      ctx.fillText(c.label || 'اردوگاه', 0, -c.r - 10);
      ctx.restore();
    }
    // Kaveh Khan 1: Blacksmith Forge
    if (cp.forge && cp.forge.hp > 0 && inView(cp.forge.x, cp.forge.y, cp.forge.r + 48)) {
      const fg = cp.forge;
      const pulse = 0.5 + 0.5 * Math.sin(time * 7);
      ctx.save();
      ctx.translate(fg.x, fg.y);
      ctx.globalAlpha = 0.16 + 0.08 * pulse;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(0, 0, fg.r + 28, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#291a14';
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, fg.r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(0, 2, fg.r * (0.42 + 0.08 * pulse), 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, 0, fg.r * 0.22, 0, TAU);
      ctx.fill();
      ctx.restore();
      drawMiniActorBar(ctx, fg.x, fg.y - 16, fg.hp, fg.maxHp, fg.name || 'کوره‌ی آهنگری', '#fb923c');
    }
    // Arash Khan 2: Rest Sanctuaries
    if (Array.isArray(cp.restPoints)) {
      for (let i = 0; i < cp.restPoints.length; i++) {
        const rp = cp.restPoints[i];
        if (!inView(rp.x, rp.y, rp.r + 20)) continue;
        ctx.save();
        ctx.translate(rp.x, rp.y);
        ctx.globalAlpha = rp.used ? 0.08 : 0.22;
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.arc(0, 0, rp.r, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = rp.used ? 0.28 : 0.85;
        ctx.strokeStyle = rp.used ? '#64748b' : '#4ade80';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, rp.r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        if (!rp.used && rp.holdTimer > 0) {
          const pct = clamp01(rp.holdTimer / Math.max(0.1, rp.holdGoal));
          ctx.strokeStyle = '#f5c15d';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, rp.r + 5, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TAU);
          ctx.stroke();
        }
        ctx.font = 'bold 11.5px "Vazirmatn", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = rp.used ? '#94a3b8' : '#bbf7d0';
        ctx.fillText(rp.used ? 'پناهگاه (استفاده‌شده)' : 'پناهگاه استراحت', 0, -rp.r - 8);
        ctx.restore();
      }
    }
    // Arash Khan 1: Border Post Defense Circle
    if (cp.post && inView(cp.post.x, cp.post.y, cp.post.r + 30)) {
      const ps = cp.post;
      const pct = clamp01(ps.defendTimer / Math.max(1, ps.defendGoal));
      ctx.save();
      ctx.translate(ps.x, ps.y);
      ctx.globalAlpha = ps.paused ? 0.14 : 0.2;
      ctx.fillStyle = ps.paused ? '#f59e0b' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, ps.r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.88;
      ctx.strokeStyle = ps.paused ? '#fbbf24' : '#38bdf8';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([12, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, ps.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (pct > 0) {
        ctx.strokeStyle = '#f5c15d';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.arc(0, 0, ps.r + 7, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TAU);
        ctx.stroke();
      }
      ctx.font = 'bold 12px "Vazirmatn", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = ps.paused ? '#fde68a' : '#e0f2fe';
      ctx.fillText(ps.paused ? 'به موضع مرزی برگرد!' : ps.name || 'موضع مرزی', 0, -ps.r - 12);
      ctx.restore();
    }
    // Arash Khan 3: Summit Arrow Charge Circle
    if (cp.chargeCircle && inView(cp.chargeCircle.x, cp.chargeCircle.y, cp.chargeCircle.r + 36)) {
      const cc = cp.chargeCircle;
      const pct = clamp01(cc.chargeTimer / Math.max(1, cc.chargeGoal));
      const pulse = 0.5 + 0.5 * Math.sin(time * 9);
      ctx.save();
      ctx.translate(cc.x, cc.y);
      ctx.globalAlpha = cc.paused ? 0.14 : 0.22 + 0.1 * pct;
      ctx.fillStyle = cc.paused ? '#f59e0b' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, cc.r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = cc.paused ? '#fbbf24' : '#7dd3fc';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, cc.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      // Glowing golden-cyan charge arc around summit circle
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.arc(0, 0, cc.r + 8, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TAU);
      ctx.stroke();
      // Central celestial bow glow rising with charge
      ctx.globalAlpha = 0.28 + 0.45 * pct * (0.75 + 0.25 * pulse);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + 18 * pct, -0.9, 0.9);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.font = 'bold 12.5px "Vazirmatn", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fef08a';
      const pctTxt = Math.round(pct * 100).toLocaleString('fa-IR');
      ctx.fillText(cc.paused ? `توقف شارژ (${pctTxt}٪)` : `شارژ تیر نهایی: ${pctTxt}٪`, 0, -cc.r - 14);
      ctx.restore();
    }
    // Kaveh Khan 4: Zahhak Chaining Circle
    if (cp.chainPhase && cp.chainPhase.active && inView(cp.chainPhase.x, cp.chainPhase.y, cp.chainPhase.r + 36)) {
      const ch = cp.chainPhase;
      const pct = clamp01(ch.timer / Math.max(1, ch.goal));
      const pulse = 0.5 + 0.5 * Math.sin(time * 10);
      ctx.save();
      ctx.translate(ch.x, ch.y);
      ctx.globalAlpha = 0.18 + 0.08 * pulse;
      ctx.fillStyle = '#f5c15d';
      ctx.beginPath();
      ctx.arc(0, 0, ch.r, 0, TAU);
      ctx.fill();
      // Four radial iron-gold chains binding Zahhak to the mountain ring
      ctx.globalAlpha = 0.88;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 5]);
      for (let k = 0; k < 4; k++) {
        const a = k * (Math.PI * 0.5) + Math.PI * 0.25;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
        ctx.lineTo(Math.cos(a) * ch.r, Math.sin(a) * ch.r);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, ch.r, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(0, 0, ch.r + 8, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TAU);
      ctx.stroke();
      ctx.font = 'bold 12.5px "Vazirmatn", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fef08a';
      const rem = Math.max(0, Math.ceil(ch.goal - ch.timer)).toLocaleString('fa-IR');
      ctx.fillText(`بند ضحاک · ${rem} ثانیه در دایره بمان`, 0, ch.r + 26);
      ctx.restore();
    }
    if (cp.dragonBreathTelegraph) {
      const tg = cp.dragonBreathTelegraph;
      const pulse = 0.45 + 0.4 * Math.sin(time * 18);
      ctx.save();
      ctx.translate(tg.x, tg.y);
      ctx.rotate(tg.angle);
      ctx.globalAlpha = 0.25 + 0.2 * pulse;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, tg.range || 260, -0.26, 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawCampaignActors(ctx, cp, time, inView) {
    // Rakhsh companion (Khan 3): transparent miniature horse sprite facing target
    if (cp.rakhsh && !cp.rakhsh.down && inView(cp.rakhsh.x, cp.rakhsh.y, 48)) {
      const rk = cp.rakhsh;
      const bob = Math.sin(time * 10) * 2.2;
      const rkImg = getCompanionImg('rakhsh_sp', './sprites/companions/rakhsh.webp');
      drawShadow(rk.x, rk.y + 15, 22, 8, 0.72);
      if (rkImg) {
        const aspect = rkImg.naturalWidth / Math.max(1, rkImg.naturalHeight);
        const dh = 54;
        const dw = dh * aspect;
        ctx.save();
        ctx.translate(rk.x, rk.y + 16 + bob);
        ctx.scale(rk.facing < 0 ? -1 : 1, 1);
        ctx.drawImage(rkImg, -dw * 0.5, -dh, dw, dh);
        ctx.restore();
        drawMiniActorBar(ctx, rk.x, rk.y + 4, rk.hp, rk.maxHp, 'رخش', '#f5c15d', -26);
      } else {
        ctx.save();
        ctx.translate(rk.x, rk.y + bob);
        ctx.fillStyle = 'rgba(13,11,16,0.9)';
        ctx.strokeStyle = '#f5c15d';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5c15d';
        ctx.scale(rk.facing || 1, 1);
        ctx.beginPath();
        ctx.moveTo(-7, 6); ctx.lineTo(-4, -5); ctx.lineTo(3, -8); ctx.lineTo(8, -2); ctx.lineTo(4, 1); ctx.lineTo(5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        drawMiniActorBar(ctx, rk.x, rk.y, rk.hp, rk.maxHp, 'رخش', '#f5c15d');
      }
    }
    // Generic campaign companion (Fereydun in Kaveh Khan 3): circular gold-framed miniature portrait
    if (cp.companion && !cp.companion.down && inView(cp.companion.x, cp.companion.y, 48)) {
      const fm = cp.companion;
      const bob = Math.sin(time * 9.5) * 2;
      const col = fm.color || '#38bdf8';
      const fmImg = fm.id === 'fereydun' || !fm.id ? getCompanionImg('fereydun_art', './art/companions/fereydun.webp') : null;
      drawShadow(fm.x, fm.y + 14, 19, 7.5, 0.72);
      ctx.save();
      ctx.translate(fm.x, fm.y + bob);
      const rad = fmImg ? 20 : 15.5;
      ctx.fillStyle = 'rgba(13,11,16,0.92)';
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, TAU);
      ctx.fill();
      if (fmImg && typeof ctx.clip === 'function') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, rad - 1.5, 0, TAU);
        ctx.clip();
        // Crop inside tazhib border (center 72% of square portrait)
        const sw = fmImg.naturalWidth * 0.72;
        const sh = fmImg.naturalHeight * 0.72;
        const sx = (fmImg.naturalWidth - sw) * 0.5;
        const sy = fmImg.naturalHeight * 0.1;
        ctx.drawImage(fmImg, sx, sy, sw, sh, -rad, -rad, rad * 2, rad * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, -3, 5, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#f5c15d';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(6 * (fm.facing || 1), 6);
        ctx.lineTo(10 * (fm.facing || 1), -8);
        ctx.stroke();
      }
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, TAU);
      ctx.stroke();
      ctx.restore();
      drawMiniActorBar(ctx, fm.x, fm.y + (fmImg ? 7 : 0), fm.hp, fm.maxHp, fm.name || 'فریدون', col, fmImg ? -14 : 0);
    }
    // Escort NPC (Haft Khan 5 Olad & Kaveh Khan 2 Derafsh Kaviani banner-bearer)
    if (cp.escort && cp.escort.hp > 0 && inView(cp.escort.x, cp.escort.y, (cp.escort.bannerRadius || 40) + 24)) {
      const esc = cp.escort;
      const bob = Math.sin(time * 8.5) * 1.8;
      if (esc.bannerAura) {
        ctx.save();
        ctx.translate(esc.x, esc.y);
        ctx.globalAlpha = 0.14 + 0.05 * Math.sin(time * 6);
        ctx.fillStyle = '#f5c15d';
        ctx.beginPath();
        ctx.arc(0, 0, esc.bannerRadius || 160, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = '#f5c15d';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, esc.bannerRadius || 160, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      drawShadow(esc.x, esc.y + 12, 16, 6.5, 0.72);
      ctx.save();
      ctx.translate(esc.x, esc.y + bob);
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = esc.bannerAura ? '#f5c15d' : '#4ade80';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = esc.bannerAura ? '#451a03' : '#14532d';
      ctx.strokeStyle = esc.bannerAura ? '#f5c15d' : '#86efac';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f2e3c6';
      ctx.beginPath();
      ctx.arc(0, -3.5, 4.5, 0, TAU);
      ctx.fill();
      ctx.fillStyle = esc.bannerAura ? '#f5c15d' : '#86efac';
      ctx.beginPath();
      ctx.arc(0, 7, 7, Math.PI, 0);
      ctx.fill();
      if (esc.bannerAura) {
        // Derafsh Kaviani spear & crimson-gold pennon
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(8, 10);
        ctx.lineTo(8, -22);
        ctx.stroke();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.moveTo(8, -21);
        ctx.lineTo(22, -16);
        ctx.lineTo(8, -10);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      drawMiniActorBar(ctx, esc.x, esc.y, esc.hp, esc.maxHp, esc.name || 'اولاد', esc.bannerAura ? '#f5c15d' : '#4ade80');
    }
  }

  function drawArashBeams(ctx, beams) {
    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      const frac = clamp01(1 - bm.t / Math.max(0.1, bm.dur || 1));
      ctx.save();
      ctx.globalAlpha = frac * 0.45;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 18 * frac;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.globalAlpha = frac * 0.95;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 5 * frac;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawDirectionalWaveBanner(ctx, angle, w, time) {
    const cx = w * 0.5;
    const cy = 152;
    const pulse = 0.72 + 0.28 * Math.sin(time * 7);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = 'rgba(13, 11, 16, 0.84)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, -78, -16, 156, 32, 16);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.translate(-52, 0);
    // Arrow points inward from the incoming enemy direction
    ctx.rotate(angle + Math.PI);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-7, -6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-7, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.font = 'bold 11.5px "Vazirmatn", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('جهت هجوم دشمن', 14, 4);
    ctx.restore();
  }

  function drawMiniActorBar(ctx, x, y, hp, maxHp, label, color, labelDy = 0) {
    const bw = 42;
    const ratio = clamp01(hp / Math.max(1, maxHp));
    ctx.save();
    ctx.fillStyle = 'rgba(13,11,16,0.88)';
    roundRectPath(ctx, x - bw * 0.5 - 1, y + 17, bw + 2, 6, 3);
    ctx.fill();
    ctx.fillStyle = ratio < 0.3 ? '#ef4444' : color;
    roundRectPath(ctx, x - bw * 0.5, y + 18, bw * ratio, 4, 2);
    ctx.fill();
    ctx.font = 'bold 10.5px "Vazirmatn", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(13,11,16,0.88)';
    ctx.fillText(label, x + 1, y - 19 + labelDy);
    ctx.fillStyle = color;
    ctx.fillText(label, x, y - 20 + labelDy);
    ctx.restore();
  }

  function drawEnemyBody(ctx, e, hero, time, r, fill, stroke, spRec = null, spKind = null) {
    if (spRec && spRec.ready) {
      const kind = spKind || (e.boss ? 'bosses' : 'enemies');
      const spId = e.spriteId || e.id;
      const dirX = hero && hero.x < e.x ? -1 : 1;
      const moveMag = e.stun > 0 ? 0 : e.charge?.state === 'windup' || e.shockwave?.state === 'windup' ? 0.25 : 1;
      const freq = e.boss ? 6.2 : 9.2;
      const phase = time * freq + (e.def?.hp || 10) * 0.37 + r * 0.71;
      const drawnH = drawCachedSprite(ctx, spRec, kind, spId, r, dirX, moveMag, phase, r * 0.84, e.flash > 0);
      if (drawnH > 0) return drawnH;
    }
    drawDemon(ctx, e, hero, time, r, fill, stroke);
    return 0;
  }

  function drawEnemy(ctx, e, pos, hero, time, spRec = null, spKind = null) {
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (Number.isFinite(e.stealthAlpha)) ctx.globalAlpha *= clamp01(e.stealthAlpha);
    const flash = e.flash > 0;
    const fill = flash ? '#ffffff' : e.def.color;
    const stroke = flash ? '#9ca3af' : e.def.stroke || (e.id === 'div_light' ? '#1f2937' : 'rgba(0,0,0,0.5)');
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    const r = e.r;
    if (Array.isArray(e.affixes) && e.affixes.length) {
      // Compact colored foot ring for affixed elites (lightweight, high readability).
      ctx.save();
      ctx.strokeStyle = e.affixColor || '#facc15';
      ctx.globalAlpha = 0.82;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.72, r + 9, (r + 9) * 0.48, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    const drawnH = drawEnemyBody(ctx, e, hero, time, r, fill, stroke, spRec, spKind);
    if (e.exploder?.fuse >= 0) {
      const k = 1 - e.exploder.fuse / 0.6;
      ctx.strokeStyle = `rgba(217,72,72,${0.5 + k * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6 + k * 6, 0, TAU);
      ctx.stroke();
    }
    if (e.miniboss) {
      // Gold-bronze diamond rim + tiny crown pip marking chest-carrying minibosses.
      ctx.save();
      ctx.strokeStyle = '#f5c15d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r - 8);
      ctx.lineTo(r + 8, 0);
      ctx.lineTo(0, r + 8);
      ctx.lineTo(-r - 8, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#f5c15d';
      ctx.beginPath();
      ctx.moveTo(-6, -r - 4);
      ctx.lineTo(-4, -r - 11);
      ctx.lineTo(0, -r - 7);
      ctx.lineTo(4, -r - 11);
      ctx.lineTo(6, -r - 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (e.charge?.state === 'windup') {
      ctx.strokeStyle = 'rgba(217,72,72,0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    if (Array.isArray(e.affixes) && e.affixes.length && e.affixLabel) {
      const badgeY = drawnH > 0 ? pos.y + r * 0.84 - drawnH - 8 : pos.y - r - 18;
      ctx.save();
      ctx.font = 'bold 10.5px "Vazirmatn", system-ui, sans-serif';
      ctx.textAlign = 'center';
      const tw = ctx.measureText ? ctx.measureText(e.affixLabel).width : e.affixLabel.length * 6;
      const pw = Math.max(36, tw + 12);
      ctx.fillStyle = 'rgba(13,11,16,0.88)';
      ctx.strokeStyle = e.affixColor || '#facc15';
      ctx.lineWidth = 1.4;
      roundRectPath(ctx, pos.x - pw * 0.5, badgeY - 11, pw, 16, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = e.affixColor || '#facc15';
      ctx.fillText(e.affixLabel, pos.x, badgeY + 1);
      ctx.restore();
    }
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
      const barTop = drawnH > 0 ? pos.y + r * 0.84 - Math.max(drawnH, targetSpriteHeight('bosses', r)) - 14 : pos.y - e.r - 19;
      ctx.fillStyle = '#0d0b10';
      roundRectPath(ctx, pos.x - bw / 2 - 1, barTop, bw + 2, 9, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(229,164,58,0.65)';
      ctx.lineWidth = 1;
      roundRectPath(ctx, pos.x - bw / 2 - 1, barTop, bw + 2, 9, 3);
      ctx.stroke();
      ctx.fillStyle = '#d94848';
      roundRectPath(ctx, pos.x - bw / 2, barTop + 1, bw * ratio, 7, 2);
      ctx.fill();
    }
  }

  function drawBird(ctx, x, y, dir, time = 0, evolved = false, phoenix = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir);
    if (phoenix || evolved) {
      ctx.globalAlpha = phoenix ? 0.34 : 0.28;
      ctx.fillStyle = phoenix ? '#f97316' : '#f5c15d';
      ctx.beginPath();
      ctx.arc(0, 0, phoenix ? 17 : 15, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = phoenix ? '#dc2626' : evolved ? '#f5c15d' : '#4da6ba';
    ctx.strokeStyle = phoenix ? '#f5c15d' : evolved ? '#fff4d6' : '#efe6d5';
    ctx.lineWidth = phoenix || evolved ? 1.8 : 1.5;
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
    // Tapered velocity-aligned motion trail behind fast projectiles
    if (b.trail && b.trail.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < b.trail.length; i++) {
        const pt = b.trail[i];
        const nxPt = i + 1 < b.trail.length ? b.trail[i + 1] : b;
        const frac = (i + 1) / (b.trail.length + 1);
        ctx.globalAlpha = frac * (b.evolved ? 0.65 : 0.42);
        ctx.strokeStyle = b.evolved ? '#f5c15d' : b.color || '#f5c15d';
        ctx.lineWidth = Math.max(1.2, (b.r || 4) * frac * (b.evolved ? 1.35 : 0.9));
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(nxPt.x, nxPt.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    ctx.fillStyle = b.color;
    if (b.shape === 'horizon-arrow') {
      // Blazing saffron-gold Arash Horizon Arrow beam
      const len = Number(b.len) > 0 ? Number(b.len) : 48;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.globalAlpha = 0.32;
      ctx.fillStyle = '#f5c15d';
      ctx.beginPath();
      ctx.ellipse(-len * 0.1, 0, len * 0.85, 8.5, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffd460';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-len * 0.72, 0);
      ctx.lineTo(len * 0.38, 0);
      ctx.stroke();
      ctx.fillStyle = '#fff4d6';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(len * 0.68, 0);
      ctx.lineTo(len * 0.18, 6.5);
      ctx.lineTo(len * 0.3, 0);
      ctx.lineTo(len * 0.18, -6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'spear') {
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
      ctx.fillStyle = b.evolved ? '#ffd460' : b.color || '#cbd5e1';
      ctx.strokeStyle = b.evolved ? '#fff4d6' : '#efe6d5';
      ctx.lineWidth = b.evolved ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(len * 0.6, 0);
      ctx.lineTo(len * 0.12, hw);
      ctx.lineTo(len * 0.22, 0);
      ctx.lineTo(len * 0.12, -hw);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'axe') {
      const alt = Math.max(0, Number(b.z) || 0);
      drawShadow(b.x, b.y + 4, 11, 4.5, Math.max(0.25, 0.72 - alt / 160));
      ctx.save();
      ctx.translate(b.x, b.y - alt * 0.55);
      ctx.rotate(b.angle);
      ctx.fillStyle = b.evolved ? '#f5c15d' : '#f97316';
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#78350f';
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(0, 11);
      ctx.stroke();
      ctx.strokeStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(-2, -10);
      ctx.lineTo(9, -6);
      ctx.lineTo(9, 2);
      ctx.lineTo(-2, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'javelin') {
      const len = Number(b.len) > 0 ? Number(b.len) : 26;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.strokeStyle = b.evolved ? '#ffd460' : b.color || '#fb7185';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-len * 0.55, 0);
      ctx.lineTo(len * 0.45, 0);
      ctx.stroke();
      ctx.fillStyle = '#fff1f2';
      ctx.beginPath();
      ctx.moveTo(len * 0.62, 0);
      ctx.lineTo(len * 0.25, 3.8);
      ctx.lineTo(len * 0.25, -3.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = b.color || '#fb7185';
      ctx.beginPath();
      ctx.moveTo(-len * 0.55, 0);
      ctx.lineTo(-len * 0.35, 3.5);
      ctx.lineTo(-len * 0.35, -3.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (b.shape === 'arrow') {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      if (b.evolved) {
        ctx.globalAlpha = 0.34;
        ctx.fillStyle = '#f5c15d';
        ctx.beginPath();
        ctx.ellipse(2, 0, 12, 5.5, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      // Wooden shaft + white feather fletching + sharp arrowhead
      ctx.strokeStyle = '#d6b47c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(6, 0);
      ctx.stroke();
      ctx.fillStyle = b.evolved ? '#ffd460' : '#fef08a';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(4, 3.6);
      ctx.lineTo(4, -3.6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-10, 0); ctx.lineTo(-13, -3.5);
      ctx.moveTo(-10, 0); ctx.lineTo(-13, 3.5);
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'knife') {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      // Curved steel Persian khanjar blade
      ctx.fillStyle = b.evolved ? '#f5c15d' : '#cbd5e1';
      ctx.strokeStyle = b.evolved ? '#fff4d6' : '#64748b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10, -1);
      ctx.quadraticCurveTo(3, 5, -5, 2);
      ctx.lineTo(-9, 1);
      ctx.lineTo(-9, -2);
      ctx.lineTo(-4, -2);
      ctx.quadraticCurveTo(4, 0, 10, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'moon') {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.strokeStyle = b.evolved ? '#ffd460' : b.color || '#a78bfa';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, b.r + 3, -1.25, 1.25);
      ctx.stroke();
      ctx.restore();
    } else if (b.shape === 'web') {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = '#a7f3d0';
      ctx.strokeStyle = '#065f46';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, b.r + 1, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
    }
  }

  return { draw, resize };
}
