// Pure DOM-free Offline Patrol (گشت آفلاین).
// Hard-capped at 8 hours and conservative ~30% active rate so device clock
// manipulation can never break the economy (negative deltas yield 0, zero penalty).

export const PATROL_CAP_SEC = 8 * 3600; // 8 hours hard cap
export const PATROL_RATE_PER_HOUR = 240; // ~1,920 coins max per 8h away
export const PATROL_MIN_CLAIM_SEC = 60; // wait at least 1 minute between claims

export function computePatrol(save, nowMs = Date.now()) {
  const now = Number.isFinite(Number(nowMs)) ? Math.floor(Number(nowMs)) : 0;
  const lastRaw = Number(save?.patrol?.lastClaimAt);
  if (!Number.isFinite(lastRaw) || lastRaw <= 0) {
    return { elapsedSec: 0, cappedSec: 0, coins: 0, capped: false, ready: false, needsInit: true };
  }
  const elapsedSec = Math.max(0, Math.floor((now - lastRaw) / 1000));
  const cappedSec = Math.min(PATROL_CAP_SEC, elapsedSec);
  const coins = Math.floor((cappedSec / 3600) * PATROL_RATE_PER_HOUR);
  return {
    elapsedSec,
    cappedSec,
    coins,
    capped: elapsedSec >= PATROL_CAP_SEC,
    ready: cappedSec >= PATROL_MIN_CLAIM_SEC && coins > 0,
    needsInit: false,
  };
}

export function initPatrolIfMissing(save, nowMs = Date.now()) {
  if (!save || typeof save !== 'object') return;
  const now = Number.isFinite(Number(nowMs)) ? Math.floor(Number(nowMs)) : 0;
  if (!save.patrol || typeof save.patrol !== 'object' || !(Number(save.patrol.lastClaimAt) > 0)) {
    save.patrol = { lastClaimAt: now };
  }
}

export function claimPatrol(save, nowMs = Date.now(), { doubled = false } = {}) {
  if (!save || typeof save !== 'object') return { coins: 0 };
  const status = computePatrol(save, nowMs);
  if (status.needsInit) {
    save.patrol = { lastClaimAt: Math.floor(Number(nowMs) || 0) };
    return { coins: 0 };
  }
  if (!status.ready) return { coins: 0 };
  const payout = doubled ? status.coins * 2 : status.coins;
  save.coins = Math.floor(Number(save.coins) || 0) + payout;
  save.patrol = { lastClaimAt: Math.floor(Number(nowMs) || 0) };
  return { coins: payout, baseCoins: status.coins, doubled: Boolean(doubled), cappedSec: status.cappedSec };
}
