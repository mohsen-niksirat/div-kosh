// Pure DOM-free Shahnameh Arcana (متون شاهنامه) and stage modifiers (Phase E).

export const ARCANA_TIMES = Object.freeze([0, 220, 420]);
export const MAX_ARCANA = 3;

export function arcanaChoiceCount(world) {
  const owned = Array.isArray(world?.arcana) ? world.arcana.length : 0;
  if (owned >= MAX_ARCANA) return 0;
  if (owned === 0) {
    return Array.isArray(world?.worldRelics) && world.worldRelics.includes('farr_kiani_bozorg') ? 4 : 3;
  }
  return 4;
}

export function emptyModifiers() {
  return { hyper: false, hurry: false, endless: false, curse: 0 };
}

export function normalizeModifiers(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawCurse = Number(src.curse);
  const curse = Number.isFinite(rawCurse) ? Math.max(0, Math.min(5, Math.floor(rawCurse))) : 0;
  return {
    hyper: src.hyper === true,
    hurry: src.hurry === true,
    endless: src.endless === true,
    curse,
  };
}

export function hasArcana(world, id) {
  return Boolean(id && Array.isArray(world?.arcana) && world.arcana.includes(id));
}

export function rollArcanaChoices(world, data, count = 3) {
  const all = Array.isArray(data?.arcana) ? data.arcana : [];
  const owned = new Set(Array.isArray(world?.arcana) ? world.arcana : []);
  const unlockedCamp = new Set(Array.isArray(world?.unlockedCampaignArcana) ? world.unlockedCampaignArcana : []);
  const pool = all.filter((c) => {
    if (!c || typeof c.id !== 'string' || owned.has(c.id)) return false;
    if (c.unlockCampaign && !unlockedCamp.has(c.id)) return false;
    return true;
  });
  const rnd = world?.rng || Math.random;
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, count));
}

export function applyArcana(world, id) {
  if (!world || typeof id !== 'string' || !id) return false;
  const list = (world.arcana ||= []);
  if (list.length >= MAX_ARCANA || list.includes(id)) return false;
  list.push(id);
  if ((world.pendingArcana || 0) > 0) world.pendingArcana--;
  (world.events ||= []).push({ type: 'arcana', id });
  return true;
}
