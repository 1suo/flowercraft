const coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const lowConcurrency = typeof navigator !== 'undefined' && Number(navigator.hardwareConcurrency) <= 4;
const limit = coarsePointer || lowConcurrency ? 2 : 3;
let active = 0;
const waiting = [];
let nextOrder = 0;
let drainScheduled = false;

function drain() {
  waiting.sort((left, right) => right.priority - left.priority || left.order - right.order);
  while (active < limit && waiting.length) {
    active += 1;
    const { resolve } = waiting.shift();
    let released = false;
    resolve(() => {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      drain();
    });
  }
}

function scheduleDrain() {
  if (drainScheduled) return;
  drainScheduled = true;
  queueMicrotask(() => {
    drainScheduled = false;
    drain();
  });
}

export function acquireMutationPreviewPermit(priority = 0) {
  return new Promise((resolve) => {
    waiting.push({
      resolve,
      priority: Number.isFinite(Number(priority)) ? Number(priority) : 0,
      order: nextOrder++,
    });
    scheduleDrain();
  });
}
