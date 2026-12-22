// One in-flight solve per view. Re-upload only when growth or chemistry changes.
export function packTissue(p) {
  p.ensureHingeRest?.();
  const n = p.count;
  const state = new Float32Array(n*8);
  const traits = new Float32Array(n*8);
  const offsets = new Uint32Array(n+1);
  const links = new Float32Array(2*(p.edgeCount+p.hingeCount)*4);
  const pairs = [[p.edgeA,p.edgeB,p.edgeRest,1,p.edgeCount], [p.hingeC,p.hingeD,p.hingeRest,0,p.hingeCount]];
  for (const [a,b,,,len] of pairs) {
    for (let k=0; k<len; k++) { offsets[a[k]+1]++; offsets[b[k]+1]++; }
  }
  for (let i=0; i<n; i++) {
    offsets[i+1]+=offsets[i];
    const r=p.reference;
    const base = 8 * i;
    state[base] = p.px[i];
    state[base + 1] = p.py[i];
    state[base + 2] = p.pz[i];
    state[base + 4] = r.lastX[i];
    state[base + 5] = r.lastY[i];
    state[base + 6] = r.lastZ[i];
    traits[base] = r.x[i];
    traits[base + 1] = r.y[i];
    traits[base + 2] = r.z[i];
    traits[base + 3] = p.invMass[i];
    traits[base + 4] = p.turgor[i];
    traits[base + 5] = p.tropism[i];
    traits[base + 6] = p.woody ? p.woody[i] : 0;
  }
  const cursor=offsets.slice();
  const woody = p.woody;
  for (const [a,b,rest,edge,len] of pairs) {
    for (let k=0; k<len; k++) {
      const hWood = !edge && woody
        ? (woody[a[k]] + woody[b[k]] + woody[p.hingeA[k]] + woody[p.hingeB[k]]) * 0.25
        : 0;
      const ca = 4 * cursor[a[k]]++;
      links[ca] = b[k];
      links[ca + 1] = rest[k];
      links[ca + 2] = edge;
      links[ca + 3] = hWood;
      const cb = 4 * cursor[b[k]]++;
      links[cb] = a[k];
      links[cb + 1] = rest[k];
      links[cb + 2] = edge;
      links[cb + 3] = hWood;
    }
  }
  const maxBoxes = 48;
  const params = new Float32Array(8 + maxBoxes * 8);
  params[0] = p.baseEdgeLength;
  params[1] = p.ledgeRadius;
  params[2] = p.maxCascadeDrop;
  params[3] = p.lightDirectionY ?? 1;
  params[4] = Math.min(-0.02, p.groundFloorY ?? -p.maxCascadeDrop);
  const boxCount = Math.min(maxBoxes, p.envBoxCount || 0);
  params[5] = boxCount;
  params[6] = p.envSafeRadiusSq || 0;
  params[7] = p._relaxPace || 1;
  p._packedPace = params[7];
  for (let b = 0; b < boxCount; b++) {
    const src = b * 7;
    const dst = 8 + b * 8;
    params[dst] = p.envBoxes[src];
    params[dst + 1] = p.envBoxes[src + 1];
    params[dst + 2] = p.envBoxes[src + 2];
    params[dst + 3] = p.envBoxes[src + 6];
    params[dst + 4] = p.envBoxes[src + 3];
    params[dst + 5] = p.envBoxes[src + 4];
    params[dst + 6] = p.envBoxes[src + 5];
  }
  return {state,traits,offsets,links,params};
}

export function createIdleCompute() {
  let worker, pending, owner, version, ready=false, disabled=false;
  function releaseOwner() {
    pending=null;
    owner=null;
  }
  function dispose() {
    worker?.terminate();
    worker=pending=owner=null;
    ready=false;
  }
  function fail() {
    dispose();
    disabled=true;
  }
  function advance(p) {
    if (disabled || p.count<512 || !globalThis.navigator?.gpu || typeof Worker==='undefined') return false;
    try {
      if (!worker) {
        worker=new Worker(new URL('./idleWorker.js',import.meta.url),{type:'module'});
        worker.onerror=fail;
        worker.onmessage=({data})=>{
          if (data.ready) { ready=true; return; }
          if (data.error || !pending || !data.every(Number.isFinite)) return fail();
          const {pose,solver,revision,steps}=pending;
          pending=null;
          if (solver.reference!==pose || solver.solveVersion!==revision) return;
          let speedSq=0;
          const oldX = solver.px.slice(0, solver.count);
          const oldY = solver.py.slice(0, solver.count);
          const oldZ = solver.pz.slice(0, solver.count);
          for (let i=1;i<solver.count;i++) {
            const x=data[i*8], y=data[i*8+1], z=data[i*8+2];
            const lx=data[i*8+4], ly=data[i*8+5], lz=data[i*8+6];
            const v2=(x-lx)**2+(y-ly)**2+(z-lz)**2;
            if (v2>speedSq) speedSq=v2;
            solver.px[i]=x; solver.py[i]=y; solver.pz[i]=z;
            pose.lastX[i]=lx; pose.lastY[i]=ly; pose.lastZ[i]=lz;
          }
          // Reference pose is already turgor-inflated in step(); only recover deep (< -90 deg) creases.
          solver._bendHinges?.(0, .06);
          for (let i=1;i<solver.count;i++) {
            solver.prevPx[i]+=solver.px[i]-oldX[i];
            solver.prevPy[i]+=solver.py[i]-oldY[i];
            solver.prevPz[i]+=solver.pz[i]-oldZ[i];
          }
          solver._trackMotion?.(speedSq,steps);
          solver._poseRevision = (solver._poseRevision ?? 0) + 1;
        };
        worker.postMessage({warmup:true});
      }
      // Continue CPU relaxation during adapter discovery and pipeline compilation.
      if (!ready) return false;
      if (pending) {
        if (performance.now()-pending.start>1500) { fail(); return false; }
        p.accumulator=Math.min(p.accumulator,.08);
        return true;
      }
      const steps=Math.min(5,Math.floor(p.accumulator*60));
      const init=owner!==p || version!==p.solveVersion ? packTissue(p) : null;
      owner=p;
      version=p.solveVersion;
      pending={pose:p.reference,solver:p,revision:version,steps,start:performance.now()};
      worker.postMessage({init,steps},init ? Object.values(init).map(a=>a.buffer) : []);
      p.accumulator-=steps/60;
      return true;
    } catch { fail(); return false; }
  }
  return {
    advance,
    dispose,
    releaseOwner,
    get isReady() { return ready && !disabled; },
    get isDisabled() { return disabled; },
  };
}
