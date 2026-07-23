export const ONBOARDING_VERSION = 1;

export const ONBOARDING_TIP_IDS = Object.freeze([
  'grow-first',
  'mutate-first',
  'choose-child',
  'generation-progress',
  'garden-next',
]);

const tipIds = new Set(ONBOARDING_TIP_IDS);

export function onboardingStage(progress = {}) {
  const accepted = Math.max(0, Math.floor(Number(progress.acceptedGenerations) || 0));
  if (accepted >= 3) return 'complete';
  if (accepted === 2) return 'generation-3';
  if (accepted === 1) return 'generation-2';
  return Math.max(0, Math.floor(Number(progress.maxAge) || 0)) >= 10 ? 'mutate' : 'grow';
}

export function normalizeOnboardingRecord(value = {}, progress = {}, now = Date.now()) {
  const stage = onboardingStage(progress);
  const completed = stage === 'complete';
  const status = completed
    ? 'complete'
    : value?.status === 'skipped' ? 'skipped' : 'active';
  const dismissedTipIds = [...new Set(
    (Array.isArray(value?.dismissedTipIds) ? value.dismissedTipIds : [])
      .map(String)
      .filter((id) => tipIds.has(id)),
  )];
  return {
    version: ONBOARDING_VERSION,
    status,
    stage,
    dismissedTipIds,
    completedAt: completed
      ? Math.max(1, Math.floor(Number(value?.completedAt) || now))
      : null,
  };
}

export function projectOnboardingState(value = {}, progress = {}, now = Date.now()) {
  return Object.freeze(normalizeOnboardingRecord(value, progress, now));
}
