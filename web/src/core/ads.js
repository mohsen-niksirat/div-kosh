// Optional rewarded-ad abstraction layer (zero external SDKs, zero interstitials,
// zero mid-run ads, zero energy systems). In web/PWA builds, ad buttons stay hidden
// unless save.settings.mockAds === true (5s simulated countdown). APK builds swap
// the provider via registerAdProvider().

export const AD_PLACEMENTS = Object.freeze(['revive', 'double_coins', 'reroll', 'daily_chest', 'patrol_double']);

export const AD_CAPS = Object.freeze({
  revive: 1, // per run, only after meta revival is spent
  double_coins: 1, // per run, result screen
  reroll: 2, // per run, level-up modal when normal rerolls are 0
  daily_chest: 1, // per UTC day, home screen
  patrol_double: 1, // per patrol claim
});

export const MOCK_AD_SECONDS = 5;

const mockWebProvider = {
  id: 'mock-web',
  isNative: false,
  isAvailable(save) {
    return Boolean(save?.settings?.mockAds === true || hasRemoveAds(save));
  },
  async showRewarded(placement, { onCountdown, signal } = {}) {
    if (!AD_PLACEMENTS.includes(placement)) {
      return { ok: false, rewarded: false, reason: 'unknown_placement' };
    }
    for (let left = MOCK_AD_SECONDS; left >= 1; left--) {
      if (signal?.aborted) return { ok: true, rewarded: false, reason: 'cancelled' };
      onCountdown?.(left);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (signal?.aborted) return { ok: true, rewarded: false, reason: 'cancelled' };
    onCountdown?.(0);
    return { ok: true, rewarded: true, provider: 'mock-web' };
  },
};

let activeProvider = mockWebProvider;

export function hasRemoveAds(save) {
  return Array.isArray(save?.ownedItems) && save.ownedItems.includes('remove_ads');
}

/** Swap provider cleanly for Bazaar/Myket APK SDK without touching game UI/logic. */
export function registerAdProvider(provider) {
  if (provider && typeof provider.showRewarded === 'function') {
    activeProvider = provider;
    return true;
  }
  activeProvider = mockWebProvider;
  return false;
}

export function getAdProvider() {
  return activeProvider;
}

export function isAdsEnabled(save) {
  if (hasRemoveAds(save)) return true;
  if (typeof activeProvider?.isAvailable === 'function') return Boolean(activeProvider.isAvailable(save));
  return Boolean(activeProvider?.isNative);
}

/** Pure cap check for strictly optional placements. */
export function canShowRewardedAd(placement, { save = null, run = null, dayKey = '' } = {}) {
  if (!AD_PLACEMENTS.includes(placement)) return false;
  if (!isAdsEnabled(save)) return false;
  const uses = run?.adUses && typeof run.adUses === 'object' ? run.adUses : {};
  if (placement === 'revive') {
    if (!run?.world || (Number(run.world.hero?.revivesLeft) || 0) > 0) return false;
    return (Number(uses.revive) || 0) < AD_CAPS.revive;
  }
  if (placement === 'double_coins') {
    return (Number(uses.double_coins) || 0) < AD_CAPS.double_coins;
  }
  if (placement === 'reroll') {
    const leftMeta = Number(run?.world?.runRerolls) || 0;
    const leftPack = Number(run?.world?.rerolls) || 0;
    if (leftMeta > 0 || leftPack > 0) return false;
    return (Number(uses.reroll) || 0) < AD_CAPS.reroll;
  }
  if (placement === 'daily_chest') {
    return Boolean(dayKey && save?.dailyChestDay !== dayKey);
  }
  if (placement === 'patrol_double') {
    return true;
  }
  return false;
}

/** Record successful reward usage (called strictly after rewarded === true). */
export function recordAdRewardUsed(placement, { save = null, run = null, dayKey = '' } = {}) {
  if (placement === 'daily_chest' && save && dayKey) {
    save.dailyChestDay = dayKey;
    return;
  }
  if (run) {
    run.adUses = run.adUses && typeof run.adUses === 'object' ? run.adUses : {};
    run.adUses[placement] = (Number(run.adUses[placement]) || 0) + 1;
  }
}

/** Trigger an optional rewarded ad placement; honours Remove Ads instantly. */
export async function showRewardedAd(placement, opts = {}) {
  if (!canShowRewardedAd(placement, opts)) {
    return { ok: false, rewarded: false, reason: 'unavailable_or_capped' };
  }
  if (hasRemoveAds(opts.save)) {
    recordAdRewardUsed(placement, opts);
    return { ok: true, rewarded: true, instant: true, provider: 'remove_ads' };
  }
  const res = await activeProvider.showRewarded(placement, opts);
  if (res?.rewarded) recordAdRewardUsed(placement, opts);
  return res || { ok: false, rewarded: false, reason: 'empty_response' };
}
