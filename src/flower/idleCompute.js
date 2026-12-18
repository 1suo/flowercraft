// One in-flight solve per view. Re-upload only when growth or chemistry changes.
export function packTissue(p) {
  const n = p.count;
  const state = new Float32Array(n*8);
  const traits = new Float32Array(n*8);
  const offsets = new Uint32Array(n+1);
  const links = new Float32Array(2*(p.edgeCount+p.hingeCount)*4);
  const pairs = [[p.edgeA,p.edgeB,p.edgeRest,1], [p.hingeC,p.hingeD,p.hingeRest,0]];
  for (const [a,b] of pairs) {
    for (let k=0; k<a.length; k++) { offsets[a[k]+1]++; offsets[b[k]+1]++; }
  }
  for (let i=0; i<n; i++) {
    offsets[i+1]+=offsets[i];
    const r=p.reference;
    state.set([p.px[i],p.py[i],p.pz[i],0,r.lastX[i],r.lastY[i],r.lastZ[i],0],8*i);
    traits.set([r.x[i],r.y[i],r.z[i],p.invMass[i],p.turgor[i],p.tropism[i],0,0],8*i);
  }
  const cursor=offsets.slice();
  for (const [a,b,rest,edge] of pairs) {
    for (let k=0; k<a.length; k++) {
      links.set([b[k],rest[k],edge,0],4*cursor[a[k]]++);
      links.set([a[k],rest[k],edge,0],4*cursor[b[k]]++);
    }
  }
  const params=new Float32Array([p.baseEdgeLength,p.ledgeRadius,p.maxCascadeDrop,p.lightDirectionY ?? 1]);
  return {state,traits,offsets,links,params};
}

export function createIdleCompute() {
  let worker, pending, owner, version, ready=false, disabled=false;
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
          const {pose,solver,revision}=pending;
          pending=null;
          if (solver.reference!==pose || solver.solveVersion!==revision) return;
          for (let i=1;i<solver.count;i++) {
            solver.px[i]=data[i*8]; solver.py[i]=data[i*8+1]; solver.pz[i]=data[i*8+2];
            pose.lastX[i]=data[i*8+4]; pose.lastY[i]=data[i*8+5]; pose.lastZ[i]=data[i*8+6];
          }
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
      pending={pose:p.reference,solver:p,revision:version,start:performance.now()};
      worker.postMessage({init,steps},init ? Object.values(init).map(a=>a.buffer) : []);
      p.accumulator-=steps/60;
      return true;
    } catch { fail(); return false; }
  }
  return {advance,dispose};
}
