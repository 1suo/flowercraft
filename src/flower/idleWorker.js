// Predict and project in separate dispatches. A vertex owns its output,
// and reads only immutable predicted positions during the Jacobi pass.
const code=`
struct Pose { pos:vec4f, prev:vec4f }
struct Box { lo:vec4f, hi:vec4f }
struct Env { params:vec4f, extra:vec4f, boxes:array<Box,48> }
@group(0) @binding(0) var<storage,read_write> state:array<Pose>;
@group(0) @binding(1) var<storage,read> traits:array<Pose>;
@group(0) @binding(2) var<storage,read> offsets:array<u32>;
@group(0) @binding(3) var<storage,read> links:array<vec4f>;
@group(0) @binding(4) var<uniform> env:Env;
@group(0) @binding(5) var<storage,read_write> predicted:array<vec4f>;
@group(0) @binding(6) var<storage,read_write> heads:array<atomic<u32>>;
@group(0) @binding(7) var<storage,read_write> chain:array<u32>;
fn hash(c:vec3i)->u32 {
  let h=vec3u(c)*vec3u(73856093,19349663,83492791);
  return (h.x^h.y^h.z)%arrayLength(&heads);
}
fn bin(p:vec3f)->vec3i { return vec3i(floor(p/(env.params.x*1.32))); }
@compute @workgroup_size(64)
fn predict(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if(i>=arrayLength(&state)){return;}
  let x=state[i].pos.xyz;
  let w=traits[i].pos.w;
  let t=traits[i].prev.xy;
  let wood=traits[i].prev.z;
  let delta=traits[i].pos.xyz-x;
  let strain=delta/env.params.x;
  let pace=max(1.,env.extra.w);
  let carry=min(.20,.16+(pace-1.)*.011);
  var p=x+carry*(x-state[i].prev.xyz)+delta*(((.18+.35*t.x+.85*wood+.75*dot(strain,strain))*pace)/3600.);
  if(i>0u && w>0.){
    let f=(env.params.x/277.)*pace;
    let r=length(p.xz);
    let effTrop=select(t.y,t.y*(1.-wood*.92)+wood*.52,wood>0.);
    let flex=1.-wood*.82;
    let grav=(.09+.14*(1.-t.x)*flex+.11*r*flex)*(1.-wood*.45);
    let head=1./(1.+max(0.,p.y)*.55);
    let liftMass=select(min(1.12,w),min(1.12,w+wood*(.95-w)),wood>0.);
    let upLift=(.42+max(0.,effTrop)*.96)*env.params.w*(.40+.60*t.x)*liftMass*head;
    let weeping=select(0.,min(1.,-effTrop*8.5)*flex,effTrop<0.);
    if(weeping<=0.){
      p.y+=f*(upLift-grav);
      if(r>.0001){
        let spread=(f*.12*flex/(1.+r*1.1))/r;
        p.x+=p.x*spread;
        p.z+=p.z*spread;
      }
    }else{
      // Smooth arching/trailing blend across the rim band (RIM_BAND = .06).
      let uprightVy=upLift-grav;
      let rim=env.params.y+.08;
      let outer=smoothstep(0.,1.,clamp((r-rim+.06)/.12,0.,1.));
      var weepV=vec3f(0.);
      if(outer<1.){
        var dir=p.xz/max(r,.0001);
        if(r<=.0001){dir=vec2f(cos(f32(i)*2.4),sin(f32(i)*2.4));}
        let archFade=(.45+.55*(1.-r/rim))*(1.-outer);
        weepV=vec3f(dir.x*.92*archFade,(.14*t.x-grav*.42)*(1.-outer),dir.y*.92*archFade);
      }
      if(outer>0.){
        let s=(.08/(1.+(r-rim)*2.5))/r*outer;
        weepV+=vec3f(p.x*s,(effTrop*1.05-grav)*outer,p.z*s);
      }
      p.x+=f*weeping*weepV.x;
      p.z+=f*weeping*weepV.z;
      p.y+=f*((1.-weeping)*uprightVy+weeping*weepV.y);
    }
  }
  if(i==0u){p=x;}
  predicted[i]=vec4f(p,0.);
  chain[i]=atomicExchange(&heads[hash(bin(p))],i+1u);
}
fn adjacent(i:u32,j:u32)->bool {
  for(var k=offsets[i];k<offsets[i+1u];k++){
    if(links[k].z==0.){break;}
    if(u32(links[k].x)==j){return true;}
  }
  return false;
}
@compute @workgroup_size(64)
fn solve(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if(i==0u || i>=arrayLength(&state)){return;}
  let x=predicted[i].xyz;
  let mass=traits[i].pos.w;
  var correction=vec3f(0.);
  for(var k=offsets[i];k<offsets[i+1u];k++){
    let link=links[k];
    let j=u32(link.x);
    let delta=predicted[j].xyz-x;
    let d=length(delta);
    if(d>.000001){
      correction+=delta*((d-link.y)/d*.10*mix(.06+.10*link.w,.92,link.z)*mass/(mass+traits[j].pos.w));
    }
  }
  let cell=bin(x);
  let radius=env.params.x*1.32;
  for(var a=0;a<27;a++){
    let c=cell+vec3i(a%3,(a/3)%3,a/9)-vec3i(1);
    var head=atomicLoad(&heads[hash(c)]);
    while(head!=0u){
      let j=head-1u;
      head=chain[j];
      if(i==j || any(bin(predicted[j].xyz)!=c)){continue;}
      let delta=x-predicted[j].xyz;
      let d=length(delta);
      if(d<radius && !adjacent(i,j)){
        let dir=select(vec3f(select(-1.,1.,i>j),0.,0.),delta/max(d,1e-12),d>0.);
        correction+=dir*((radius-d)*.10*.32*(.35+.16*.65));
      }
    }
  }
  var p=x+correction;
  if(i<=3u && arrayLength(&state)>=4u){
    let cWood=(traits[1u].prev.z+traits[2u].prev.z+traits[3u].prev.z)*.33333334;
    if(cWood>.02){
      let cPull=min(.22,.16*cWood);
      let yC=.02+env.params.x*.68;
      let cXZ=(predicted[1u].xz+predicted[2u].xz+predicted[3u].xz)*.33333334*cPull;
      p.x-=cXZ.x;
      p.z-=cXZ.y;
      p.y=max(.044,p.y+(yC-p.y)*cPull);
    }
  }
  let r=length(p.xz);
  p.y=max(p.y,select(env.extra.x,.03,r<env.params.y));
  if(p.y<.02 && r<env.params.y+.06){
    let scale=(env.params.y+.06)/max(.0001,r);
    p.x*=scale; p.z*=scale;
  }
  let boxCount=u32(env.extra.y);
  if(boxCount>0u && !(p.y>=.09 && dot(p.xz,p.xz)<env.extra.z)){
    let prev=state[i].pos.xyz;
    for(var b=0u;b<boxCount;b++){
      let lo=env.boxes[b].lo;
      let hi=env.boxes[b].hi;
      if(p.x<=lo.x || p.x>=hi.x || p.y<=lo.y || p.y>=hi.y || p.z<=lo.z || p.z>=hi.z){continue;}
      var anchorAxis=6u;
      var anchorBest=1e9;
      if(prev.x<=lo.x+1e-4 && p.x-lo.x<anchorBest){anchorBest=p.x-lo.x;anchorAxis=0u;}
      if(prev.x>=hi.x-1e-4 && hi.x-p.x<anchorBest){anchorBest=hi.x-p.x;anchorAxis=1u;}
      if(lo.w>.5 && prev.y<=lo.y+1e-4 && p.y-lo.y<anchorBest){anchorBest=p.y-lo.y;anchorAxis=2u;}
      if(prev.y>=hi.y-1e-4 && hi.y-p.y<anchorBest){anchorBest=hi.y-p.y;anchorAxis=3u;}
      if(prev.z<=lo.z+1e-4 && p.z-lo.z<anchorBest){anchorBest=p.z-lo.z;anchorAxis=4u;}
      if(prev.z>=hi.z-1e-4 && hi.z-p.z<anchorBest){anchorBest=hi.z-p.z;anchorAxis=5u;}
      var axis=anchorAxis;
      if(axis==6u){
        var best=p.x-lo.x;
        axis=0u;
        let dxHi=hi.x-p.x;
        if(dxHi<best){best=dxHi;axis=1u;}
        if(lo.w>.5){
          let dyLo=p.y-lo.y;
          if(dyLo<best){best=dyLo;axis=2u;}
        }
        let dyHi=hi.y-p.y;
        if(dyHi<best){best=dyHi;axis=3u;}
        let dzLo=p.z-lo.z;
        if(dzLo<best){best=dzLo;axis=4u;}
        let dzHi=hi.z-p.z;
        if(dzHi<best){axis=5u;}
      }
      if(axis==0u){p.x=lo.x;}
      else if(axis==1u){p.x=hi.x;}
      else if(axis==2u){p.y=lo.y;}
      else if(axis==3u){p.y=hi.y;}
      else if(axis==4u){p.z=lo.z;}
      else{p.z=hi.z;}
    }
  }
  state[i]=Pose(vec4f(p,0.),state[i].pos);
}`;

let device, pipelines, buffers, groups, readback;
function fail(error){ self.postMessage({error:String(error)}); }
async function setup(hardwareOnly){
  const adapter=await navigator.gpu.requestAdapter();
  if(!adapter) throw Error('No WebGPU adapter');
  if(hardwareOnly && (adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter)) throw Error('Software adapter');
  device=await adapter.requestDevice();
  device.lost.then(fail);
  device.onuncapturederror=e=>fail(e.error);
  const module=device.createShaderModule({code});
  pipelines=await Promise.all(['predict','solve'].map(entryPoint=>
    device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}})));
}
function upload({state,traits,offsets,links,params}){
  buffers?.forEach(b=>b.destroy());
  readback?.destroy();
  const U=GPUBufferUsage;
  const n=state.length/8;
  buffers=[state,traits,offsets,links,params,n*16,n*16,n*4].map((value,i)=>{
    const usage=(i===4?U.UNIFORM:U.STORAGE)|U.COPY_DST|(i===0?U.COPY_SRC:0);
    const buffer=device.createBuffer({size:value.byteLength ?? value,usage});
    if(value.byteLength) device.queue.writeBuffer(buffer,0,value);
    return buffer;
  });
  groups=pipelines.map((pipeline,i)=>device.createBindGroup({
    layout:pipeline.getBindGroupLayout(0),
    entries:(i?[0,1,2,3,4,5,6,7]:[0,1,4,5,6,7]).map(binding=>({binding,resource:{buffer:buffers[binding]}}))
  }));
  readback=device.createBuffer({size:state.byteLength,usage:U.COPY_DST|U.MAP_READ});
}
self.onmessage=async ({data:{init,steps,warmup}})=>{
  try {
    if(!device) await setup(warmup);
    if(warmup) return self.postMessage({ready:true});
    if(init) upload(init);
    const encoder=device.createCommandEncoder();
    for(let step=0;step<steps;step++){
      encoder.clearBuffer(buffers[6]);
      const pass=encoder.beginComputePass();
      pipelines.forEach((pipeline,i)=>{
        pass.setPipeline(pipeline);
        pass.setBindGroup(0,groups[i]);
        pass.dispatchWorkgroups(Math.ceil(readback.size/(32*64)));
      });
      pass.end();
    }
    encoder.copyBufferToBuffer(buffers[0],0,readback,0,readback.size);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const result=new Float32Array(readback.getMappedRange().slice(0));
    readback.unmap();
    self.postMessage(result,[result.buffer]);
  } catch(error){ fail(error); }
};
