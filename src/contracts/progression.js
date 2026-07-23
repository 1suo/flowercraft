export const LAUNCH_TASK_VERSION = 2;

export const LEGACY_LAUNCH_TASK_IDS = Object.freeze([
  'age-10',
  'cells-100',
  'mint-lineage',
  'accept-3',
]);

export const LAUNCH_TASKS = Object.freeze([
  Object.freeze({ id: 'age-10', title: 'Grow a flower to age 10', metric: 'maxAge', target: 10, rewardCoins: 25 }),
  Object.freeze({ id: 'accept-1', title: 'Accept your first generation', metric: 'acceptedGenerations', target: 1, rewardCoins: 25 }),
  Object.freeze({ id: 'accept-3', title: 'Accept three generations', metric: 'acceptedGenerations', target: 3, rewardCoins: 75 }),
  Object.freeze({ id: 'place-garden', title: 'Place a flower in the Garden', metric: 'gardenPlacements', target: 1, rewardCoins: 25 }),
  Object.freeze({ id: 'cells-100', title: 'Grow a flower to 100 cells', metric: 'maxCells', target: 100, rewardCoins: 50 }),
  Object.freeze({ id: 'mint-lineage', title: 'Mint a lineage', metric: 'mintedLineages', target: 1, rewardCoins: 100 }),
]);

const taskIds = new Set(LAUNCH_TASKS.map((task) => task.id));

export function claimedTaskIds(value = []) {
  const source = Array.isArray(value)
    ? value
    : LEGACY_LAUNCH_TASK_IDS.slice(0, Math.max(0, Math.min(
      LEGACY_LAUNCH_TASK_IDS.length,
      Math.floor(Number(value) || 0),
    )));
  const claimed = new Set(source.map(String).filter((id) => taskIds.has(id)));
  if (claimed.has('accept-3')) claimed.add('accept-1');
  return LAUNCH_TASKS.map((task) => task.id).filter((id) => claimed.has(id));
}

export const POLLEN_LEAGUES = Object.freeze([
  Object.freeze({ id: 'sprout', name: 'Sprout', min: 0, max: 499 }),
  Object.freeze({ id: 'bud', name: 'Bud', min: 500, max: 1_999 }),
  Object.freeze({ id: 'bloom', name: 'Bloom', min: 2_000, max: 9_999 }),
  Object.freeze({ id: 'eden', name: 'Eden', min: 10_000, max: Number.MAX_SAFE_INTEGER }),
]);

export function leagueForPollen(pollen = 0) {
  const normalized = Math.max(0, Math.floor(Number(pollen) || 0));
  return POLLEN_LEAGUES.find((league) => normalized >= league.min && normalized <= league.max) || POLLEN_LEAGUES[0];
}

export function projectTaskState(claimed = [], progress = {}) {
  const normalizedClaimed = claimedTaskIds(claimed);
  const claimedSet = new Set(normalizedClaimed);
  const taskIndex = LAUNCH_TASKS.findIndex((task) => !claimedSet.has(task.id));
  const task = taskIndex >= 0 ? LAUNCH_TASKS[taskIndex] : null;
  if (!task) {
    return {
      version: LAUNCH_TASK_VERSION,
      complete: true,
      index: LAUNCH_TASKS.length,
      claimedTaskIds: normalizedClaimed,
      current: null,
      upcoming: [],
    };
  }
  const currentProgress = Math.max(0, Math.floor(Number(progress[task.metric]) || 0));
  return {
    version: LAUNCH_TASK_VERSION,
    complete: false,
    index: taskIndex,
    claimedTaskIds: normalizedClaimed,
    current: { ...task, progress: currentProgress, claimable: currentProgress >= task.target },
    upcoming: LAUNCH_TASKS
      .slice(taskIndex + 1)
      .filter(({ id }) => !claimedSet.has(id))
      .map(({ id, title }) => ({ id, title })),
  };
}
