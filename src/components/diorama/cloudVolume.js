import * as THREE from 'three';

// A 10 x 4 x 10 model volume. Retain the immutable density data across edits.
const W = 160, H = 64;
let cachedField;

function cloudField() {
  if (cachedField) return cachedField;
  const field = new Float32Array(W * H * W).fill(-1);
  let seed = 7261;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Smooth unions of ellipsoids, evaluated only in the neighbourhood of each lobe.
  function lobe(x, y, z, rx, ry, rz) {
    const sx = W / 10, sy = H / 4;
    const cx = x*sx + W/2 - .5, cy = y*sy + H/2 - .5, cz = z*sx + W/2 - .5;
    const r = Math.min(rx, ry, rz);
    const margin = 1 + .38 / r;
    const a = rx*sx, b = ry*sy, c = rz*sx;
    const xmax = Math.min(W, cx + a*margin);
    const ymax = Math.min(H, cy + b*margin);
    const zmax = Math.min(W, cz + c*margin);
    for (let k = Math.max(0,Math.floor(cz-c*margin)); k < zmax; k++) {
      const dz = (k-cz)/c;
      for (let j = Math.max(0,Math.floor(cy-b*margin)); j < ymax; j++) {
        const d2 = dz*dz + ((j-cy)/b)**2;
        if (d2 > margin*margin) continue;
        const row = W*(j + H*k);
        for (let i = Math.max(0,Math.floor(cx-a*margin)); i < xmax; i++) {
          const d = (1-Math.sqrt(d2 + ((i-cx)/a)**2))*r;
          const old = field[row+i];
          const join = Math.max(0,.14-Math.abs(d-old));
          field[row+i] = Math.max(d,old) + join*join/.56;
        }
      }
    }
  }

  lobe(0,-.32,0,3.8,.85,3.55);
  // Skirt, middle banks and crowns. Leave the central stonework exposed.
  for (const [count,radius,base,size] of [[24,3.27,-.32,.62],[16,2.82,.02,.91],[10,2.55,.44,.78]]) {
    for (let i=0; i<count; i++) {
      const angle = (i + rand()*.56)*Math.PI*2/count;
      const d = radius + .22*Math.cos(angle*3) + .36*(rand()-.5);
      const x = d*Math.cos(angle), z = d*Math.sin(angle)*.95;
      const y = base + (rand()-.5)*.49;
      const r = size*(.72+.53*rand());
      lobe(x,y,z,r*1.12,r*(.66+.36*rand()),r);
      for (let j=0; j<8; j++) {
        const theta = rand()*Math.PI*2;
        const small = r*(.22+.29*rand());
        lobe(x+Math.cos(theta)*r*.89,y+r*(rand()*.97-.18),z+Math.sin(theta)*r*.89,small,small*.9,small);
      }
    }
  }

  // Erode the surface at three spatial frequencies, once at startup.
  const grid = Float32Array.from({ length: 32**3 }, () => rand()-.5);
  const at = (x,y,z) => grid[(x&31) + ((y&31)<<5) + ((z&31)<<10)];
  const smooth = t => t*t*(3-2*t);
  const mix = (a,b,t) => a+(b-a)*t;
  function noise(x,y,z) {
    const i=x|0, j=y|0, k=z|0;
    const u=smooth(x-i), v=smooth(y-j), w=smooth(z-k);
    const slice = l => mix(mix(at(i,j,l),at(i+1,j,l),u),mix(at(i,j+1,l),at(i+1,j+1,l),u),v);
    return mix(slice(k),slice(k+1),w);
  }
  const bytes = new Uint8Array(field.length);
  for (let k=0; k<W; k++) for (let j=0; j<H; j++) for (let i=0; i<W; i++) {
    const index = i + W*(j+H*k);
    const d = field[index];
    if (d < -.35) continue;
    const n = .33*noise(i*.16,j*.16,k*.16) + .19*noise(i*.32,j*.32,k*.32)
      + .11*noise(i*.64,j*.64,k*.64);
    const edge = Math.min(i,j,k,W-i-1,H-j-1,W-k-1);
    bytes[index] = 255*Math.min(1,edge/4,Math.max(0,.42+4.5*(d+n)));
  }
  cachedField = bytes;
  return bytes;
}

export function buildCloudVolume(footprint, height, time, palette, sun, seed = 0) {
  const volume = new THREE.Data3DTexture(cloudField(), W,H,W);
  volume.format = THREE.RedFormat;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.unpackAlignment = 1;
  volume.needsUpdate = true;

  const span = (footprint.radiusXZ + 1.38)*2.30;
  const extent = new THREE.Vector3(span,4,span);
  // Vary the silhouette without rebuilding the density texture on each shuffle.
  const roll = Math.imul((seed ^ (seed >>> 16)) >>> 0, 0x9e3779b1) >>> 0;
  const windProfile = new THREE.Vector4(
    (roll & 255) * Math.PI / 128, ((roll >>> 8) & 255) * Math.PI / 128,
    .022 + ((roll >>> 16) & 255) * .00006, (roll >>> 24) / 255,
  );
  const lift = 1.03;
  const geo = new THREE.BoxGeometry(...extent.toArray());
  geo.translate(0,lift,0);
  // Solid architecture and living flowers clip the fog. Cache depth while the view and tissue are still.
  const depthScene = new THREE.Scene();
  const depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, colorWrite: false });
  const target = new THREE.WebGLRenderTarget(1,1, {
    depthTexture: new THREE.DepthTexture(1,1), generateMipmaps: false,
  });
  const resolution = new THREE.Vector2();
  const previous = new THREE.Matrix4();
  const projection = new THREE.Matrix4();
  const solids = new Map();
  const seen = new Set();
  function syncOccluders(garden) {
    let changed = false;
    seen.clear();
    garden.traverse(obj => {
      if (!obj.isMesh || (!obj.userData?.terrace && !obj.userData?.cloudOccluder)) return;
      seen.add(obj);
      let proxy = solids.get(obj);
      if (!proxy) {
        proxy = new THREE.Mesh(obj.geometry, depthMaterial);
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        solids.set(obj, proxy);
        depthScene.add(proxy);
        changed = true;
      } else if (proxy.geometry !== obj.geometry) {
        proxy.geometry = obj.geometry;
        changed = true;
      }
      const nextVis = obj.userData.cloudOccluder
        ? Boolean(obj.visible && obj.geometry?.attributes?.position?.count > 0)
        : Boolean(obj.visible);
      if (proxy.visible !== nextVis) {
        proxy.visible = nextVis;
        changed = true;
      }
    });
    for (const [source, proxy] of solids) {
      if (!seen.has(source)) {
        depthScene.remove(proxy);
        solids.delete(source);
        changed = true;
      }
    }
    seen.clear();
    return changed;
  }
  function prepareDepth(renderer, camera, garden, moving = false) {
    camera.updateMatrixWorld();
    renderer.getDrawingBufferSize(resolution);
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const occludersChanged = syncOccluders(garden);
    if (!moving && !occludersChanged && previous.equals(projection) && target.width === resolution.x && target.height === resolution.y) return;
    for (const [source, proxy] of solids) {
      source.updateWorldMatrix(true,false);
      proxy.matrix.copy(source.matrixWorld);
      proxy.matrixWorldNeedsUpdate = true;
    }
    target.setSize(resolution.x,resolution.y);
    mat.uniforms.depthRange.value = camera.far-camera.near;
    const saved = renderer.getRenderTarget();
    const pending = renderer.shadowMap.needsUpdate;
    try {
      renderer.setRenderTarget(target);
      renderer.render(depthScene,camera);
      previous.copy(projection);
    } finally {
      renderer.setRenderTarget(saved);
      renderer.shadowMap.needsUpdate = pending;
    }
  }
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false,
    uniforms: {
      cloudCenter: { value: height + lift },
      stoneDepth: { value: target.depthTexture }, resolution: { value: resolution }, depthRange: { value: 0 },
      windProfile: { value: windProfile }, time, field: { value: volume }, extent: { value: extent },
      sun: { value: new THREE.Vector3(...sun).normalize() },
      crown: { value: new THREE.Vector3(...palette.cloudCrown) },
      middle: { value: new THREE.Vector3(...palette.cloudMid) },
      shadowTint: { value: new THREE.Vector3(...palette.cloudShadow) },
      opacityScale: { value: palette.cloudOpacity },
    },
    vertexShader: `
      varying vec3 localPoint;
      void main() {
        localPoint = position - vec3(0.,LIFT,0.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      uniform highp sampler3D field;
      uniform vec3 extent, sun, crown, middle, shadowTint;
      uniform float time, opacityScale;
      uniform vec4 windProfile;
      uniform highp sampler2D stoneDepth;
      uniform vec2 resolution;
      uniform float depthRange, cloudCenter;
      varying vec3 localPoint;

      void main() {
        // The garden uses parallel orthographic rays. Trace from the near side.
        vec3 eye = normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]));
        vec3 travel = (.5*extent - sign(eye)*localPoint) / max(abs(eye),vec3(.00001));
        float distanceInside = min(travel.x,min(travel.y,travel.z));
        float depth = texture2D(stoneDepth,gl_FragCoord.xy/resolution).x;
        float blocked = max(0.,(gl_FragCoord.z-depth)*depthRange);
        if (blocked >= distanceInside) discard;
        float stepSize = (distanceInside-blocked) / float(STEPS);
        vec3 stepUV = eye*stepSize/extent;
        vec3 lightUV = sun/extent;
        vec3 hash = fract(gl_FragCoord.xyx * .1031);
        hash += dot(hash, hash.yzx + 33.33);
        float jitter = fract((hash.x + hash.y)*hash.z);
        vec3 uv = (localPoint+eye*blocked)/extent + .5 + stepUV*(float(STEPS)-jitter);
        vec3 sum = vec3(0.);
        float transmission = 1.;
        float angle = windProfile.x + time*windProfile.z;
        mat2 wind = mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
        lightUV.xz = wind*lightUV.xz;
        float silver = pow(max(dot(-eye,sun),0.),4.);
        for (int i=0; i<STEPS; i++) {
          vec3 q = uv;
          uv -= stepUV;
          q.xz = wind*(q.xz-.5) + .5;
          q.xz += .028*sin(q.zx*8. + windProfile.y + time*.07);
          q.xz += .017*sin(q.yx*12. + time*.32 + q.zz*6.);
          q.y += (.02+.026*windProfile.w)*sin(q.x*10.-q.z*7.+windProfile.y+time*.12);
          q.y += .024*sin(q.x*19. + q.z*13. - time*.42);
          // Keep the lowest playable floor legible even under a tall crest.
          float worldY = cloudCenter + (uv.y + stepUV.y - .5)*extent.y;
          float rho = texture(field,q).r * (1.-smoothstep(.16,.54,worldY));
          if (rho < .012) continue;
          float occlusion = texture(field,q+lightUV*.13).r*1.32
                          + texture(field,q+lightUV*.36).r*1.02
                          + texture(field,q+lightUV*.85).r*.74;
          float direct = exp(-occlusion*.72);
          float sky = smoothstep(.14,.82,q.y);
          float island = 1.-smoothstep(.10,.30,length(q.xz-.5 + (wind*sun.xz)*.08));
          direct *= 1.-.56*island;
          vec3 ambient = mix(shadowTint,middle,sky*(.86-.36*island));
          vec3 lit = mix(ambient,crown,clamp(direct*(.76+.52*sky),0.,1.));
          lit += crown*(.14+.28*silver)*direct*(1.-rho);
          float alpha = 1.-exp(-rho*stepSize*7.2*opacityScale);
          sum += transmission*alpha*lit;
          transmission *= 1.-alpha;
          if (transmission < .012) break;
        }
        float alpha = 1.-transmission;
        if (alpha < .003) discard;
        gl_FragColor = vec4(sum/alpha, alpha);
        #include <colorspace_fragment>
      }
    `,
    defines: { STEPS: globalThis.matchMedia?.('(pointer: coarse)').matches ? 30 : 48, LIFT: lift },
  });
  const mesh = new THREE.Mesh(geo,mat);
  mesh.name = 'CitadelCloud';
  mesh.position.set(footprint.centerX,height,footprint.centerZ);
  // Render volumetric clouds right after opaque geometry (0) and strictly before water/halos/blooms
  // so background clouds never overdraw waterfalls, water pools, flower blooms, or HUD markers.
  mesh.renderOrder = 1;
  return {
    mesh, prepareDepth,
    setLight(p, direction) {
      mat.uniforms.sun.value.set(...direction).normalize();
      mat.uniforms.crown.value.set(...p.cloudCrown);
      mat.uniforms.middle.value.set(...p.cloudMid);
      mat.uniforms.shadowTint.value.set(...p.cloudShadow);
      mat.uniforms.opacityScale.value = p.cloudOpacity;
    },
    dispose() {
      solids.clear();
      depthScene.clear();
      depthMaterial.dispose();
      target.dispose();
      geo.dispose();
      mat.dispose();
      volume.dispose();
    },
  };
}
