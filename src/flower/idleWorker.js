// Predict and project in separate dispatches. A vertex owns its output,
// and reads only immutable predicted positions during the Jacobi pass.
const code=`
struct Pose { pos:vec4f, prev:vec4f }
@group(0) @binding(0) var<storage,read_write> state:array<Pose>;
@group(0) @binding(1) var<storage,read> traits:array<Pose>;
@group(0) @binding(2) var<storage,read> offsets:array<u32>;
@group(0) @binding(3) var<storage,read> links:array<vec4f>;
@group(0) @binding(4) var<uniform> params:vec4f;
@group(0) @binding(5) var<storage,read_write> predicted:array<vec4f>;
@group(0) @binding(6) var<storage,read_write> heads:array<atomic<u32>>;
@group(0) @binding(7) var<storage,read_write> chain:array<u32>;
fn hash(c:vec3i)->u32 {
  let h=vec3u(c)*vec3u(73856093,19349663,83492791);
  return (h.x^h.y^h.z)%arrayLength(&heads);
}
fn bin(p:vec3f)->vec3i { return vec3i(floor(p/(params.x*.52))); }
@compute @workgroup_size(64)
fn predict(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if(i>=arrayLength(&state)){return;}
  let x=state[i].pos.xyz;
  let t=traits[i].prev.xy;
  let delta=traits[i].pos.xyz-x;
  let strain=delta/params.x;
  var p=x+.25*(x-state[i].prev.xyz)+delta*((.3+.6*t.x+2.*dot(strain,strain))/3600.);
  let r=length(p.xz);
  var dir=p.xz/max(r,.0001);
  var lift=(.25+t.y*.9)*params.w*t.x;
  var radial=select(0.,.18,r>.0001);
  if(t.y<0.){
    if(r<params.y+.08){
      if(r<=.0001){dir=vec2f(cos(f32(i)*2.4),sin(f32(i)*2.4));}
      lift=.12; radial=.95;
    }else{lift=t.y*1.15-.35; radial=.22;}
  }
  p+=vec3f(dir.x*radial,lift,dir.y*radial)*(params.x/200.);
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
      correction+=delta*((d-link.y)/d*.075*mix(.22,.78,link.z)*mass/(mass+traits[j].pos.w));
    }
  }
  let cell=bin(x);
  let radius=params.x*.52;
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
        correction+=dir*((radius-d)*.075*.24*(.35+.12*.65));
      }
    }
  }
  var p=x+correction;
  let r=length(p.xz);
  p.y=max(p.y,select(-params.z,.03,r<params.y));
  if(p.y<.02 && r<params.y+.06){
    let scale=(params.y+.06)/max(.0001,r);
    p.x*=scale; p.z*=scale;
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
