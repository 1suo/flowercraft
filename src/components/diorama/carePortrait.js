import { createIdleCompute } from "../../flower/idleCompute.js";
import * as THREE from 'three';
import { DeterministicRng } from '../../flower/determinism.js';
import { growthProgress } from './tissueMotion.js';

// The portrait uses the planted flower's vertex slots directly. Shared vertices
// give the folded surface continuous normals without altering its topology.
export function createCarePortrait(canvas) {
  const compute = createIdleCompute();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.07;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const view = new THREE.Matrix4();
  const point = new THREE.Vector3();
  let halfWidth, halfHeight, zoom;
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,20);
  camera.position.set(0,1.42,5);
  camera.lookAt(0,.15,0);
  const model = new THREE.Group();
  scene.add(model, new THREE.HemisphereLight(0xfff8ec,0xf1c6a9,1.15));
  const sun = new THREE.DirectionalLight(0xffefd4,2.1);
  sun.position.set(-3,5,3);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left:-1.6,right:1.6,top:1.6,bottom:-1.6,near:.1,far:12 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.normalBias = .003;
  const rim = new THREE.DirectionalLight(0xbde9ff,1.8);
  rim.position.set(2,2,-3);
  scene.add(sun,rim);

  function mesh(geometry,material) {
    const object = new THREE.Mesh(geometry,material);
    object.castShadow = object.receiveShadow = true;
    model.add(object);
    return object;
  }
  const gold = new THREE.MeshStandardMaterial({color:0xe9b764,metalness:.62,roughness:.31});
  const ceramic = new THREE.MeshStandardMaterial({color:0x195963,roughness:.32,side:THREE.DoubleSide});
  ceramic.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 clay;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n clay = position;');
    shader.fragmentShader = 'varying vec3 clay;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float a = atan(clay.z,clay.x);
      float y = clay.y;
      float fleck = fract(sin(dot(floor(clay*390.),vec3(17.,31.,71.)))*4131.7);
      float flutes = .5+.5*cos(a*32.);
      diffuseColor.rgb *= (.76+.25*flutes+.1*fleck)*(1.+.04*sin(310.*y));
      // Repeating leaf and almond inlay between two bands of gold slip.
      vec2 uv = vec2(fract(a*16./6.2831853+.5)-.5,(y+.214)*5.6);
      float motif = abs(uv.x)*1.8 + uv.y*uv.y;
      float petal = 1.-smoothstep(.42,.456,motif);
      float outline = 1.-smoothstep(.025,.055,abs(motif-.52));
      vec3 enamel = mix(vec3(.08,.38,.38),vec3(.56,.81,.65),uv.y+.5);
      diffuseColor.rgb = mix(diffuseColor.rgb,enamel,petal);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.87,.57,.21),max(outline,petal*(1.-smoothstep(.005,.025,abs(uv.x)))));
    `);
  };
  const profile = [[.01,-.44],[.32,-.44],[.34,-.43],[.34,-.40],[.31,-.38],[.39,-.35],
    [.46,-.29],[.51,-.20],[.535,-.11],[.53,-.075],[.55,-.06],[.55,-.026],
    [.537,-.012],[.501,-.012],[.49,-.035],[.46,-.15]];
  mesh(new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),96),ceramic);
  for (const [radius,y,width] of [[.543,-.027,.009],[.531,-.086,.006],[.394,-.35,.007],[.337,-.414,.009]]) {
    const band = mesh(new THREE.TorusGeometry(radius,width,8,96),gold);
    band.rotation.x = Math.PI/2;
    band.position.y = y;
  }
  const earth = mesh(new THREE.CylinderGeometry(.495,.48,.05,80),
    new THREE.MeshStandardMaterial({color:0x513627,roughness:1}));
  earth.position.y = -.055;
  const rng = new DeterministicRng('edenica-clay');
  const gravel = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({roughness:.91}),260);
  const stone = new THREE.Object3D();
  for (let i=0;i<gravel.count;i++) {
    const a = i*2.39996, r = .46*Math.sqrt(rng.next()), w = rng.range(.008,.037);
    stone.position.set(Math.sin(a)*r,-.025,Math.cos(a)*r);
    stone.scale.set(w,.55*w,1.25*w);
    stone.rotation.y = a;
    stone.updateMatrix();
    gravel.setMatrixAt(i,stone.matrix);
    gravel.setColorAt(i,new THREE.Color(rng.pick([0x92664b,0x76513b,0xc3a17b,0x483127])));
  }
  gravel.receiveShadow = true;
  model.add(gravel);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(6,6),new THREE.ShadowMaterial({opacity:.16}));
  shadow.rotation.x = -Math.PI/2;
  shadow.position.y = -.445;
  shadow.receiveShadow = true;
  scene.add(shadow);
  const tissue = new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.63});
  tissue.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = 1.-abs(dot(normal,normalize(vViewPosition)));
      outgoingLight += diffuseColor.rgb*(.18+.45*edge*edge) + vec3(.16,.089,.034)*pow(edge,3.);
      #include <opaque_fragment>
    `);
  };
  const plant = mesh(new THREE.BufferGeometry(),tissue);
  plant.position.y = -.045;
  const droplets = new THREE.InstancedMesh(new THREE.SphereGeometry(1,8,6),
    new THREE.MeshStandardMaterial({color:0x52cfed,roughness:.18}),24);
  droplets.frustumCulled = false;
  model.add(droplets);

  let current, revision, fast, width, height;
  function render(flower, change, now, dt, event, speed) {
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width,height,false);
      const half = Math.max(.94,.97*height/width);
      halfHeight = half;
      halfWidth = half*width/height;
      zoom = null;
    }
    const p = flower.physics;
    p.relax(dt, compute);
    if (current !== flower || revision !== change) {
      if (current !== flower) zoom = null;
      fast = speed >= 3;
      current = flower;
      revision = change;
      if (plant.geometry.index?.array !== p.faceIndices) {
        plant.geometry.dispose();
        plant.geometry = new THREE.BufferGeometry();
        plant.geometry.setIndex(new THREE.BufferAttribute(p.faceIndices,1));
        for (const key of ['position','color']) plant.geometry.setAttribute(key,
          new THREE.BufferAttribute(new Float32Array(p.count*3),3));
      }
      const color = plant.geometry.attributes.color;
      for (let i=0;i<p.count;i++) {
        const c = flower.cells.get(p.indexToId[i]).getAppearance();
        const lift = 1+c.luminescence*.35;
        color.setXYZ(i,c.r*lift,c.g*lift,c.b*lift);
      }
      color.needsUpdate = true;
    }
    const progress = growthProgress(flower,now,fast);
    const t = progress*progress*(3-2*progress);
    const position = plant.geometry.attributes.position;
    // Include the pot and the rotated canopy in camera space. A trailing
    // branch can extend much farther on one side than the other.
    plant.updateWorldMatrix(true,false);
    camera.updateMatrixWorld();
    view.multiplyMatrices(camera.matrixWorldInverse, plant.matrixWorld);
    let left=-.58, right=.58, bottom=-.72, top=.08;
    for (let i=0;i<p.count;i++) {
      point.set(p.prevPx[i]*(1-t)+p.px[i]*t,p.prevPy[i]*(1-t)+p.py[i]*t,p.prevPz[i]*(1-t)+p.pz[i]*t);
      position.setXYZ(i,point.x,point.y,point.z);
      point.applyMatrix4(view);
      left=Math.min(left,point.x);
      right=Math.max(right,point.x);
      bottom=Math.min(bottom,point.y);
      top=Math.max(top,point.y);
    }
    position.needsUpdate = true;
    plant.geometry.computeVertexNormals();
    plant.geometry.computeBoundingSphere();
    const fit = Math.min(1,1.72*halfWidth/(right-left),1.72*halfHeight/(top-bottom));
    if (zoom == null || fit < zoom) zoom = fit;
    const w=halfWidth/zoom, h=halfHeight/zoom;
    const x=THREE.MathUtils.clamp(0,right-.86*w,left+.86*w);
    const y=THREE.MathUtils.clamp(0,top-.86*h,bottom+.86*h);
    camera.left=x-w;
    camera.right=x+w;
    camera.bottom=y-h;
    camera.top=y+h;
    camera.updateProjectionMatrix();
    const elapsed = event ? (now-event.time)/1000 : Infinity;
    droplets.visible = elapsed < 1;
    if (droplets.visible) {
      const compound = flower.context.molecules.find(m => m.chemical.id === event.compoundId);
      if (compound) droplets.material.color.setRGB(...compound.chemical.optics.rgb);
      for (let i=0;i<droplets.count;i++) {
        const a = i*2.4, u = THREE.MathUtils.clamp((elapsed-i*.018)/.56,0,1);
        const r = .24+.18*Math.sin(a*7);
        stone.position.set(r*Math.cos(a),(1-u*u)*.98,r*Math.sin(a));
        stone.scale.setScalar(Math.sin(Math.PI*u)*.019);
        stone.scale.y *= 1.9;
        stone.updateMatrix();
        droplets.setMatrixAt(i,stone.matrix);
      }
      droplets.instanceMatrix.needsUpdate = true;
    }
    renderer.render(scene,camera);
  }
  return {
    render,
    turn(dx) { model.rotation.y += dx*.012; },
    dispose() {
      compute.dispose();
      scene.traverse(o => {
        if (o.isInstancedMesh) o.dispose();
        o.geometry?.dispose();
        o.material?.dispose();
      });
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
