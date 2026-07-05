import { PhysicsXPBDGPU } from './physicsXPBD_gpu.js';
import { PHYSICS_CONFIG } from './physicsConfig.js';

let device = null;
let solver = null;
let stopped = true;
let generation = 0;
let running = false;
let pendingUpdate = null;
let pendingRestart = null;
let pendingDispose = false;

const ALPHA_MIN = 0.001;
const FRAME_DELAY_MS = Math.max(0, PHYSICS_CONFIG.xpbd.gpuWorkerFrameDelayMs ?? 16);
const STEPS_PER_READBACK = Math.max(1, PHYSICS_CONFIG.xpbd.gpuWorkerStepsPerReadback ?? 1);

function postError(error) {
  self.postMessage({
    type: 'error',
    error: error?.message || error?.toString?.() || String(error),
  });
}

async function ensureSolver() {
  if (solver) return solver;
  if (!self.navigator?.gpu) throw new Error('WebGPU unavailable in XPBD worker');
  const adapter = await self.navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('GPU adapter unavailable in XPBD worker');
  device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (event) => {
    postError(event.error || 'Uncaptured WebGPU XPBD worker error');
  });
  solver = new PhysicsXPBDGPU(device, {
    iterations: PHYSICS_CONFIG.xpbd.gpuWorkerIterations ?? PHYSICS_CONFIG.xpbd.iterations,
    finalEdgeIterations: PHYSICS_CONFIG.xpbd.gpuWorkerFinalEdgeIterations ?? PHYSICS_CONFIG.xpbd.finalEdgeIterations,
    enableGlobalConstraints: PHYSICS_CONFIG.xpbd.gpuWorkerEnableGlobalConstraints ?? false,
    volumeInterval: PHYSICS_CONFIG.xpbd.gpuWorkerVolumeInterval ?? 1,
    collisionInterval: PHYSICS_CONFIG.xpbd.gpuWorkerCollisionInterval ?? 1,
    maxGlobalConstraintNodes: PHYSICS_CONFIG.xpbd.gpuWorkerMaxGlobalConstraintNodes ?? PHYSICS_CONFIG.xpbd.maxCollisionVertices,
    readObjects: false,
  });
  return solver;
}

async function runLoop(loopGeneration) {
  if (running) return;
  running = true;
  try {
    while (!stopped && loopGeneration === generation && solver && solver.nodeCount > 0) {
      const state = await solver.tick(STEPS_PER_READBACK);
      if (stopped || loopGeneration !== generation) break;
      const message = {
        type: 'tick',
        positionsFlat: state.positionsFlat,
        velocitiesFlat: state.velocitiesFlat,
        nodeCount: solver.nodeCount,
        tickCount: solver.tickCount,
        alpha: solver.alpha,
      };
      const transfer = [state.positionsFlat?.buffer, state.velocitiesFlat?.buffer].filter(Boolean);
      self.postMessage(message, transfer);
      if (solver.alpha <= ALPHA_MIN) {
        stopped = true;
        self.postMessage({ type: 'end', tickCount: solver.tickCount, alpha: solver.alpha });
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, FRAME_DELAY_MS));
    }
  } catch (error) {
    stopped = true;
    postError(error);
  } finally {
    running = false;
    if (pendingDispose) {
      pendingDispose = false;
      disposeSolver();
      return;
    }
    if (pendingUpdate) {
      const update = pendingUpdate;
      pendingUpdate = null;
      await applyUpdate(update);
      return;
    }
    if (pendingRestart) {
      const restart = pendingRestart;
      pendingRestart = null;
      applyRestart(restart);
    }
  }
}

function disposeSolver() {
  solver?.dispose?.();
  solver = null;
  device?.destroy?.();
  device = null;
}

async function initSolver(data = {}) {
  const xpbd = await ensureSolver();
  xpbd.init(data.nodes || [], data.links || [], data.indices || []);
  if (data.alpha !== undefined) xpbd.setAlpha(data.alpha);
  stopped = !(data.nodes?.length > 0);
  self.postMessage({ type: 'ready', tickCount: xpbd.tickCount, alpha: xpbd.alpha });
  if (!stopped) {
    generation++;
    runLoop(generation);
  }
}

async function applyUpdate(data = {}) {
  const xpbd = await ensureSolver();
  generation++;
  xpbd.init(data.nodes || [], data.links || [], data.indices || []);
  xpbd.setAlpha(data.alpha ?? PHYSICS_CONFIG.xpbd.growthAlpha);
  stopped = !(data.nodes?.length > 0);
  if (!stopped) runLoop(generation);
}

function applyRestart(data = {}) {
  if (!solver) return;
  generation++;
  solver.restart(data.alpha ?? PHYSICS_CONFIG.xpbd.resetAlpha);
  stopped = solver.nodeCount <= 0;
  if (!stopped) runLoop(generation);
}

self.onmessage = async (event) => {
  const { type, data = {} } = event.data || {};
  try {
    switch (type) {
      case 'init':
        await initSolver(data);
        break;
      case 'update': {
        generation++;
        if (running) {
          pendingUpdate = data;
          stopped = true;
          break;
        }
        await applyUpdate(data);
        break;
      }
      case 'restart':
        generation++;
        if (running) {
          pendingRestart = data;
          stopped = true;
        } else {
          applyRestart(data);
        }
        break;
      case 'stop':
        stopped = true;
        generation++;
        break;
      case 'dispose':
        stopped = true;
        generation++;
        if (running) pendingDispose = true;
        else disposeSolver();
        break;
      default:
        break;
    }
  } catch (error) {
    stopped = true;
    postError(error);
  }
};
