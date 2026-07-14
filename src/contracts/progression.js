export const LAUNCH_TASKS = Object.freeze([
  Object.freeze({ id: 'age-10', title: 'Grow a flower to age 10', metric: 'maxAge', target: 10, rewardCoins: 25 }),
  Object.freeze({ id: 'cells-100', title: 'Grow a flower to 100 cells', metric: 'maxCells', target: 100, rewardCoins: 50 }),
  Object.freeze({ id: 'mint-lineage', title: 'Mint a lineage', metric: 'mintedLineages', target: 1, rewardCoins: 100 }),
  Object.freeze({ id: 'accept-3', title: 'Accept three generations', metric: 'acceptedGenerations', target: 3, rewardCoins: 75 }),
]);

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

export function projectTaskState(index, progress = {}) {
  const taskIndex = Math.min(LAUNCH_TASKS.length, Math.max(0, Math.floor(Number(index) || 0)));
  const task = LAUNCH_TASKS[taskIndex] || null;
  if (!task) return { complete: true, index: LAUNCH_TASKS.length, current: null, upcoming: [] };
  const currentProgress = Math.max(0, Math.floor(Number(progress[task.metric]) || 0));
  return {
    complete: false,
    index: taskIndex,
    current: { ...task, progress: currentProgress, claimable: currentProgress >= task.target },
    upcoming: LAUNCH_TASKS.slice(taskIndex + 1).map(({ id, title }) => ({ id, title })),
  };
}
