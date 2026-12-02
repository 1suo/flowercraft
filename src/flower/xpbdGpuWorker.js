import { PhysicsXPBDGPU } from './physicsXPBD_gpu.js';
import { PHYSICS_CONFIG } from './physicsConfig.js';
import { mergeFlatStateIntoGraph, prepareTopologyHandoff } from './topologyHandoff.js';

let device = null;
let solver = null;
let stopped = true;
let generation = 0;
let running = false;
let applyingTopology = false;
let pendingUpdate = null;
let pendingRestart = null;
let pendingDispose = false;
let currentPreparedGraph = null;
let currentTopologyVersion = 0;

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
    mode: 'live',
    iterations: PHYSICS_CONFIG.xpbd.gpuWorkerIterations ?? PHYSICS_CONFIG.xpbd.iterations,
    finalEdgeIterations: PHYSICS_CONFIG.xpbd.gpuWorkerFinalEdgeIterations ?? PHYSICS_CONFIG.xpbd.finalEdgeIterations,
    readObjects: false,
  });
  return solver;
}

function prepareSolverData(data = {}) {
  const prepared = prepareTopologyHandoff(data, currentPreparedGraph);
  currentPreparedGraph = prepared.graph;
  currentTopologyVersion = Number.isInteger(data.topologyVersion) ? data.topologyVersion : currentTopologyVersion;
  return {
    ...data,
    nodes: prepared.nodes,
    links: prepared.links,
    indices: prepared.indices,
  };
}

function syncPreparedGraphFromReadback(state) {
  currentPreparedGraph = mergeFlatStateIntoGraph(currentPreparedGraph, state.positionsFlat, state.velocitiesFlat);
}

function flatStateFromNodes(nodes = []) {
  const positionsFlat = new Float32Array(Math.max(1, nodes.length) * 4);
  const velocitiesFlat = new Float32Array(Math.max(1, nodes.length) * 4);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    positionsFlat[i * 4] = Number(node.x) || 0;
    positionsFlat[i * 4 + 1] = Number(node.y) || 0;
    positionsFlat[i * 4 + 2] = Number(node.z) || 0;
    velocitiesFlat[i * 4] = Number(node.vx) || 0;
    velocitiesFlat[i * 4 + 1] = Number(node.vy) || 0;
    velocitiesFlat[i * 4 + 2] = Number(node.vz) || 0;
  }
  return { positionsFlat, velocitiesFlat };
}

function postPreparedState(
  nodes = [],
  tickCount = solver?.tickCount || 0,
  alpha = solver?.alpha ?? PHYSICS_CONFIG.xpbd.growthAlpha,
  topologyVersion = currentTopologyVersion,
) {
  if (!nodes.length) return;
  const state = flatStateFromNodes(nodes);
  const message = {
    type: 'tick',
    positionsFlat: state.positionsFlat,
    velocitiesFlat: state.velocitiesFlat,
    nodeCount: nodes.length,
    tickCount,
    alpha,
    adjusted: 0,
    d: 0,
    handoff: true,
    topologyVersion,
  };
  self.postMessage(message, [state.positionsFlat.buffer, state.velocitiesFlat.buffer]);
}

async function runLoop(loopGeneration) {
  if (running) return;
  running = true;
  try {
    while (!stopped && loopGeneration === generation && solver && solver.nodeCount > 0) {
      if (pendingUpdate || pendingRestart || pendingDispose) break;
      const frameStart = performance.now();
      const state = await solver.tick(STEPS_PER_READBACK);
      if (stopped || loopGeneration !== generation) break;
      syncPreparedGraphFromReadback(state);
      const message = {
        type: 'tick',
        positionsFlat: state.positionsFlat,
        velocitiesFlat: state.velocitiesFlat,
        nodeCount: solver.nodeCount,
        tickCount: solver.tickCount,
        alpha: solver.alpha,
        adjusted: state.adjusted || 0,
        d: state.d || 0,
        topologyVersion: currentTopologyVersion,
      };
      const transfer = [state.positionsFlat?.buffer, state.velocitiesFlat?.buffer].filter(Boolean);
      self.postMessage(message, transfer);
      const remaining = FRAME_DELAY_MS - (performance.now() - frameStart);
      if (remaining > 1) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      if (pendingUpdate || pendingRestart || pendingDispose) break;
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
  currentPreparedGraph = null;
  currentTopologyVersion = 0;
  device?.destroy?.();
  device = null;
}

async function initSolver(data = {}) {
  if (applyingTopology) {
    pendingUpdate = data;
    return;
  }
  applyingTopology = true;
  try {
    const xpbd = await ensureSolver();
    const prepared = prepareSolverData(data);
    xpbd.init(prepared.nodes || [], prepared.links || [], prepared.indices || []);
    if (data.alpha !== undefined) xpbd.setAlpha(data.alpha, 'replace');
    stopped = !(prepared.nodes?.length > 0);
    self.postMessage({ type: 'ready', tickCount: xpbd.tickCount, alpha: xpbd.alpha });
    postPreparedState(prepared.nodes, xpbd.tickCount, xpbd.alpha, currentTopologyVersion);
    if (!stopped && !pendingUpdate && !pendingRestart && !pendingDispose) {
      generation++;
      runLoop(generation);
    }
  } finally {
    applyingTopology = false;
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

async function applyUpdate(data = {}) {
  if (applyingTopology) {
    pendingUpdate = data;
    return;
  }
  applyingTopology = true;
  try {
    const xpbd = await ensureSolver();
    generation++;
    const prepared = prepareSolverData(data);
    xpbd.init(prepared.nodes || [], prepared.links || [], prepared.indices || []);
    xpbd.setAlpha(data.alpha ?? PHYSICS_CONFIG.xpbd.growthAlpha, 'replace');
    stopped = !(prepared.nodes?.length > 0);
    postPreparedState(prepared.nodes, xpbd.tickCount, xpbd.alpha, currentTopologyVersion);
    if (!stopped && !pendingUpdate && !pendingRestart && !pendingDispose) runLoop(generation);
  } finally {
    applyingTopology = false;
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
        if (running || applyingTopology) {
          pendingUpdate = data;
          break;
        }
        await applyUpdate(data);
        break;
      }
      case 'restart':
        if (running || applyingTopology) {
          pendingRestart = data;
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
        if (running || applyingTopology) pendingDispose = true;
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
