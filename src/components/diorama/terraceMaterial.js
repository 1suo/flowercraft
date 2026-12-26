import * as THREE from 'three';

function getTerraceTodUniforms(timeOfDay = 'noon', isDark = false) {
  const tod = timeOfDay || 'noon';
  if (tod === 'dawn') {
    return {
      todGlow: isDark ? 1.48 : 1.24,
      skyBounce: isDark ? [0.76, 0.56, 0.62] : [1.08, 0.85, 0.78],
      causticTint: [0.62, 0.96, 0.88],
      causticStrength: isDark ? 0.42 : 0.52,
      underBounceWeight: isDark ? 0.34 : 0.42,
    };
  }
  if (tod === 'sunset') {
    return {
      todGlow: isDark ? 1.72 : 1.48,
      skyBounce: isDark ? [0.82, 0.46, 0.38] : [1.14, 0.74, 0.52],
      causticTint: [0.92, 0.86, 0.64],
      causticStrength: isDark ? 0.38 : 0.48,
      underBounceWeight: isDark ? 0.36 : 0.44,
    };
  }
  if (tod === 'night') {
    return {
      todGlow: isDark ? 2.02 : 1.88,
      skyBounce: [0.34, 0.54, 0.84],
      causticTint: [0.34, 0.78, 0.96],
      causticStrength: 0.32,
      underBounceWeight: 0.34,
    };
  }
  // 'noon'
  return {
    todGlow: isDark ? 1.28 : 1.0,
    skyBounce: isDark ? [0.28, 0.46, 0.58] : [1.00, 0.95, 0.87],
    causticTint: isDark ? [0.32, 0.86, 0.94] : [0.54, 0.98, 0.94],
    causticStrength: isDark ? 0.46 : 0.62,
    underBounceWeight: isDark ? 0.30 : 0.36,
  };
}

// One program and draw per parcel. Surface.x distinguishes stone, water,
// falling water, grass/vines, timber, bronze/lit windows, glaze and cloth.
// Surface.yz carry blade/vine progress, submerged stone flag (>0.5 for finish 0),
// waterfall progress/width, or flat-water impact/shoreline metrics.
// Flow.xy carries world-space 2D downstream velocity for directional water advection.
export function terraceMaterial(time, seed, isDark = false, timeOfDay = 'noon') {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.84,
  });

  const initialTod = getTerraceTodUniforms(timeOfDay, isDark);
  const dynamicUniforms = {
    seasonTime: time,
    grainSeed: { value: (seed >>> 0) % 4093 },
    uDark: { value: isDark ? 1.0 : 0.0 },
    uTodGlow: { value: initialTod.todGlow },
    uSkyBounce: { value: new THREE.Vector3(...initialTod.skyBounce) },
    uCausticTint: { value: new THREE.Vector3(...initialTod.causticTint) },
    uCausticStrength: { value: initialTod.causticStrength },
    uUnderBounceWeight: { value: initialTod.underBounceWeight },
  };

  function setTimeOfDay(nextTod = 'noon', nextDark = isDark) {
    const cfg = getTerraceTodUniforms(nextTod, nextDark);
    dynamicUniforms.uDark.value = nextDark ? 1.0 : 0.0;
    dynamicUniforms.uTodGlow.value = cfg.todGlow;
    dynamicUniforms.uSkyBounce.value.set(...cfg.skyBounce);
    dynamicUniforms.uCausticTint.value.set(...cfg.causticTint);
    dynamicUniforms.uCausticStrength.value = cfg.causticStrength;
    dynamicUniforms.uUnderBounceWeight.value = cfg.underBounceWeight;
  }

  material.userData.setTimeOfDay = setTimeOfDay;

  const shared = `
    uniform float seasonTime;
    varying vec3 gardenPosition;
    varying vec3 gardenSurface;
    varying vec2 gardenFlow;
    varying vec3 gardenWorldNormal;
  `;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, dynamicUniforms);
    shader.vertexShader = shared + 'attribute vec3 surface;\nattribute vec2 flow;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `
      #include <begin_vertex>
      gardenPosition = (modelMatrix * vec4(position,1.)).xyz;
      gardenSurface = surface;
      gardenFlow = flow;
      gardenWorldNormal = normalize(mat3(modelMatrix) * normal);
      if (surface.x > 2.5 && surface.x < 3.5) {
        float gust = sin(dot(gardenPosition.xz,vec2(2.1,1.6)) + seasonTime*1.65);
        float flutter = .38*sin(gardenPosition.z*8.5 - gardenPosition.x*5.2 - seasonTime*3.3);
        float vineWave = .44*sin(gardenPosition.y*4.8 - seasonTime*2.35 + dot(gardenPosition.xz, vec2(1.9, -1.5)));
        float wind = gust + flutter + vineWave * 0.55;
        float swayAmp = clamp(surface.y, 0.0, 1.0);
        transformed.xz += vec2(.18,.09)*swayAmp*wind + vec2(.045,-.055)*swayAmp*vineWave;
        transformed.y -= abs(wind)*0.016*swayAmp;
      }
    `);
    shader.fragmentShader = shared + `
      uniform float grainSeed;
      uniform float uDark;
      uniform float uTodGlow;
      uniform vec3 uSkyBounce;
      uniform vec3 uCausticTint;
      uniform float uCausticStrength;
      uniform float uUnderBounceWeight;
      float grainHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float grain(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(grainHash(i),grainHash(i+vec2(1,0)),f.x),
          mix(grainHash(i+vec2(0,1)),grainHash(i+1.),f.x),f.y);
      }
      float waterCaustics(vec2 uv, float t) {
        vec2 a = uv * 4.8 + vec2(t * 0.24, -t * 0.19);
        vec2 b = vec2(uv.x * 0.72 - uv.y * 0.69, uv.x * 0.69 + uv.y * 0.72) * 5.6 + vec2(-t * 0.21, t * 0.27);
        float c1 = abs(sin(a.x + sin(a.y * 1.4 + t * 0.6)) * cos(a.y - cos(a.x * 1.3)));
        float c2 = abs(sin(b.x - cos(b.y * 1.5)) * cos(b.y + sin(b.x * 1.2 - t * 0.5)));
        float net = 1.0 - min(c1, c2);
        return pow(clamp(net, 0.0, 1.0), 4.2);
      }
      vec2 flowRipples(vec2 pos, vec2 fDir, vec2 fPerp, float t) {
        // Align elongated current filaments along local downstream direction.
        vec2 fuv = vec2(dot(pos, fPerp), dot(pos, fDir));
        float swell = grain(fuv * vec2(4.2, 2.1) + vec2(0.18 * sin(t * 0.5), 0.0));
        float streaks = grain(fuv * vec2(12.5, 5.4) + vec2(1.4 * swell, -0.35 * swell));
        float micro = grain(pos * 15.5 + vec2(0.45 * swell, -0.45 * streaks));
        return vec2(swell, streaks * 0.68 + micro * 0.32);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 p = gardenPosition;
      float finish = gardenSurface.x;
      float waterFoam = 0.0;
      float waterGlint = 0.0;
      float stoneRough = 0.84;
      float stoneUnderBounce = 0.0;
      float submergedCaustics = 0.0;
      float bronzePatina = 0.0;
      float windowEmissive = 0.0;
      vec3 windowGlow = vec3(0.0);
      if (finish < .5) {
        // Sculptural travertine / Babylonian sandstone masonry with sedimentary strata,
        // warm mineral micro-grain, vertical cavity grounding, and floating-keel cloud sky-bounce.
        vec2 uv = vec2(p.x+.71*p.z,p.y+.29*p.z-.24*p.x) + grainSeed*.013;
        float broad = grain(uv*2.6);
        float warp = broad + .30*grain(uv*9.5);
        float vein = abs(sin(uv.y*24.+warp*4.2));
        float stratum = smoothstep(.02,.28,vein);
        float fineGrain = grain(uv*86.) - 0.5;
        float pores = smoothstep(0.68, 0.94, grain(uv*38. + vec2(3.1, 7.4)));

        // Subtle vertical grounding: slightly warmer/anchored near course & ground bases,
        // sun-kissed creamy alabaster lift toward upper cornices and higher ziggurat tiers.
        float tierPhase = fract(max(0.0, p.y - 0.52) / 0.94);
        float courseGround = mix(0.93, 1.03, smoothstep(0.0, 0.36, tierPhase));
        float heightLift = mix(0.94, 1.05, clamp(p.y * 0.16, 0.0, 1.0));
        float cavityWarm = (1.0 - smoothstep(0.0, 0.32, tierPhase)) * 0.055;

        float tone = (.79 + .14*stratum + .13*warp + .15*fineGrain - .05*pores) * courseGround * heightLift;
        diffuseColor.rgb *= tone;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.04, 0.95, 0.86), cavityWarm + (1.0 - stratum) * 0.08);

        // Warm reflected cloud sky-bounce fill on downward-facing floating stone under-keels
        stoneUnderBounce = smoothstep(-0.15, -0.82, gardenWorldNormal.y);
        vec3 underTint = mix(vec3(1.0), uSkyBounce * 1.04, 0.72);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * underTint, stoneUnderBounce * 0.56);

        stoneRough = clamp(0.76 + 0.14 * (1.0 - stratum) + 0.06 * pores, 0.72, 0.92);

        // Submerged basin stone & channel walls: wet darkened sheen + animated sunlit caustic web
        if (gardenSurface.y > 0.5) {
          float wetFactor = clamp((gardenSurface.y - 0.5) * 2.0, 0.65, 1.0);
          vec2 caustUv = p.xz + vec2(p.y * 0.38, -p.y * 0.28);
          float cWeb = waterCaustics(caustUv, seasonTime);
          float cSoft = waterCaustics(caustUv * 0.68 + vec2(0.4, -0.3), seasonTime * 0.85);
          float caustNet = clamp(cWeb * 0.85 + cSoft * 0.32, 0.0, 1.2);
          float upFacing = 0.55 + 0.45 * max(0.0, gardenWorldNormal.y);
          submergedCaustics = caustNet * upFacing * wetFactor;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.75, 0.85, 0.90), wetFactor);
          diffuseColor.rgb += uCausticTint * submergedCaustics * uCausticStrength * 0.42;
          stoneRough = mix(stoneRough, 0.42, wetFactor);
        }
      } else if (finish < 2.5) {
        float t = seasonTime;
        vec3 worldViewDir = isOrthographic
          ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]))
          : normalize(cameraPosition - p);
        vec3 sunDir = normalize(vec3(-5.0, 12.0, 9.0));
        vec3 baseWater = diffuseColor.rgb;
        float reflection = 0.0;

        if (finish > 1.5) {
          // Accelerating frosted waterfall / cascade sheet (finish 2)
          float fall = clamp(gardenSurface.y, 0.0, 1.0);
          float across = gardenSurface.z;
          float sheet = smoothstep(0.0, 0.14, fall);
          float swell = grain(vec2(across * 4.5 + p.x * 1.4, fall * 1.8 - t * 1.25));
          float ribbon1 = grain(vec2(across * 11.5 + 0.32 * swell, fall * 3.4 - t * 2.55));
          float ribbon2 = grain(vec2(across * 24.0 - 0.24 * ribbon1, fall * 7.2 - t * 4.35));
          float streaks = smoothstep(0.28, 0.84, ribbon1 * 0.62 + ribbon2 * 0.48);
          float lipCrest = smoothstep(0.18, 0.0, fall) * (0.44 + 0.46 * ribbon2);
          float edgeSpray = smoothstep(0.74, 1.0, abs(across)) * (0.34 + 0.48 * ribbon2);
          float baseSurge = smoothstep(0.58, 1.0, fall + 0.14 * (ribbon1 - 0.5)) * (0.58 + 0.42 * ribbon2);

          // Rich sunlit translucent turquoise core with aerated whitewater streaks
          vec3 fallTint = mix(baseWater * vec3(0.84, 1.12, 1.16), baseWater * vec3(1.06, 1.32, 1.30), 0.35 + 0.35 * streaks);
          diffuseColor.rgb = fallTint * (0.68 + 0.32 * swell + 0.16 * streaks);
          reflection = mix(0.14, 0.12 + 0.38 * streaks + 0.22 * edgeSpray, sheet);
          waterFoam = clamp(max(max(lipCrest, baseSurge), edgeSpray * 0.72 + streaks * 0.28 * sheet), 0.0, 1.0);
          waterGlint = pow(max(0.0, ribbon2 * streaks), 2.4) * (0.35 + 0.45 * lipCrest);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.93, 0.96), clamp(reflection, 0.0, 0.72));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.91, 0.98, 1.0), waterFoam);
        } else {
          // Flat water (channels, sluices, shrines, canal pools — finish 1)
          // Dual-phase flow mapping: zero stretching across elbows & infinite time!
          float flowLen = length(gardenFlow);
          vec2 flowDir = flowLen > 0.005 ? gardenFlow / flowLen : vec2(0.7071, 0.7071);
          vec2 flowPerp = vec2(-flowDir.y, flowDir.x);
          float speed = mix(0.28, 1.08, clamp(flowLen, 0.0, 1.4));

          float phaseT = t * 0.46;
          float p0 = fract(phaseT);
          float p1 = fract(phaseT + 0.5);
          float blend = abs(2.0 * p0 - 1.0);
          float advDist = 1.48 * speed;
          vec2 pos0 = p.xz - flowDir * (p0 * advDist);
          vec2 pos1 = p.xz - flowDir * (p1 * advDist);

          vec2 r0 = flowRipples(pos0, flowDir, flowPerp, t);
          vec2 r1 = flowRipples(pos1, flowDir, flowPerp, t);
          vec2 rip = mix(r0, r1, blend);
          float swell = rip.x;
          float wave = rip.y;
          float crest = smoothstep(0.62, 0.86, wave);

          // Subtle downstream traveling micro-ripple for unmistakable current direction
          float tWave0 = sin(dot(pos0, flowDir) * 20.0 + swell * 3.2);
          float tWave1 = sin(dot(pos1, flowDir) * 20.0 + swell * 3.2);
          float travelRipple = mix(tWave0, tWave1, blend);
          float currentRibbon = smoothstep(0.45, 0.92, travelRipple * 0.5 + 0.5) * smoothstep(0.15, 0.85, flowLen);

          // Shoreline proximity & depth gradient (lapis center -> luminous aqua banks)
          bool hasImpact = gardenSurface.y < 0.85;
          float shore = hasImpact
            ? smoothstep(0.74, 1.10, abs(gardenSurface.z))
            : max(clamp(gardenSurface.y - 1.0, 0.0, 1.0), clamp(abs(gardenSurface.z), 0.0, 1.0));

          vec3 deepCol = baseWater * vec3(0.66, 0.88, 1.08);
          vec3 shallowCol = baseWater * vec3(0.96, 1.38, 1.32) + vec3(0.03, 0.11, 0.12);
          vec3 waterCol = mix(deepCol, shallowCol, smoothstep(0.32, 0.96, shore));

          // Sunlit underwater caustics dancing on submerged stone bed
          float caust0 = waterCaustics(pos0, t);
          float caust1 = waterCaustics(pos1, t);
          float caustics = mix(caust0, caust1, blend) * (0.45 + 0.55 * smoothstep(0.15, 0.88, shore));
          waterCol += vec3(0.14, 0.34, 0.34) * caustics * 0.58;

          // Crisp shoreline meniscus & aerated edge foam along stone channel walls
          float shoreFoam = smoothstep(0.84, 0.99, shore + 0.08 * (wave - 0.5)) * (0.30 + 0.38 * wave);
          waterFoam = shoreFoam;

          // Animated Fresnel & sun sparkles from perturbed ripple normal
          vec3 nPerturb = normalize(vec3(
            (wave - 0.5) * 0.28 + flowDir.x * travelRipple * 0.07,
            1.0,
            (swell - 0.5) * 0.28 + flowDir.y * travelRipple * 0.07
          ));
          float fresnel = pow(1.0 - max(0.0, dot(nPerturb, worldViewDir)), 2.8);
          vec3 halfVec = normalize(sunDir + worldViewDir);
          float spec = pow(max(0.0, dot(nPerturb, halfVec)), 48.0);
          waterGlint = spec * (0.55 + 0.85 * crest + 0.35 * currentRibbon);
          reflection = 0.09 * swell + 0.11 * crest + 0.07 * currentRibbon + 0.26 * fresnel;

          // Waterfall impact splash collar, expanding concentric ripples, & bubble trail
          if (hasImpact) {
            float impactY = gardenSurface.y;
            float impactX = max(0.0, abs(gardenSurface.z) - 0.78) * 0.28;
            float impactDist = length(vec2(impactX, impactY));

            // Boiling aerated plunge collar right where cascade enters pool
            float swirl = grain(vec2(gardenSurface.z * 9.5, impactY * 15.0 - t * 4.4));
            float collar = 1.0 - smoothstep(0.015, 0.115 + 0.045 * wave, impactDist);
            waterFoam = max(waterFoam, collar * (0.62 + 0.38 * swirl));

            // Expanding concentric ripple rings radiating outward from impact
            float ringWave = sin(impactDist * 54.0 - t * 10.5 + swell * 2.2);
            float ringMask = exp(-impactDist * 4.6) * smoothstep(0.022, 0.075, impactDist);
            float rings = pow(max(0.0, ringWave), 2.8) * ringMask;
            waterFoam = max(waterFoam, rings * 0.62);
            reflection += rings * 0.28;
            waterGlint += rings * 0.42;

            // Aerated bubble wisps drifting downstream from the plunge
            float trailEnv = smoothstep(-0.02, 0.04, impactY)
              * (1.0 - smoothstep(0.05, 0.42, impactY))
              * (1.0 - smoothstep(0.62, 1.15, abs(gardenSurface.z)));
            float bubbles = smoothstep(0.42, 0.82, grain(vec2(gardenSurface.z * 11.5, impactY * 16.5 - t * 3.9)));
            waterFoam = max(waterFoam, trailEnv * bubbles * 0.54);
          }

          diffuseColor.rgb = waterCol * (0.62 + 0.34 * swell + 0.18 * wave);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.92, 0.96), clamp(reflection, 0.0, 0.68));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.98, 1.0), clamp(waterFoam, 0.0, 1.0));
          diffuseColor.rgb += vec3(0.95, 0.98, 0.92) * min(0.65, waterGlint * 0.55);
        }
      } else if (finish < 3.5) {
        // Lively sunlit olive-emerald foliage & hanging vines with leaf-vein & warm sunlit tip variation
        float bladeH = clamp(gardenSurface.y * 3.6, 0.0, 1.0);
        float leafVar = grain(p.xz * 7.5 + vec2(p.y * 2.2, grainSeed * 0.02));
        float vein = 0.92 + 0.14 * sin((p.x - p.z) * 42.0 + leafVar * 4.0);
        vec3 rootTint = diffuseColor.rgb * (0.54 + 0.62 * bladeH);
        vec3 sunTip = diffuseColor.rgb * vec3(1.26, 1.32, 0.78);
        diffuseColor.rgb = mix(rootTint, sunTip, smoothstep(0.35, 1.0, bladeH) * (0.35 + 0.35 * leafVar)) * vein;
      } else if (finish < 4.5) {
        float knots=grain(p.xz*4.+p.y);
        diffuseColor.rgb *= .87+.16*sin(165.*(p.x+p.z)+knots*8.)+.16*knots;
      } else if (finish < 5.5) {
        if (gardenSurface.y > 0.5) {
          // Warm glowing interior window / shrine portal / lantern with living candlelight shimmer
          float phase = gardenSurface.z * 6.283185;
          float shimmer = 0.97 + 0.03 * sin(seasonTime * 2.1 + phase + 0.32 * sin(seasonTime * 4.1 + phase * 1.7));
          float vignette = clamp(max(abs(gardenFlow.x), abs(gardenFlow.y)), 0.0, 1.0);
          float warmVar = grain(vec2((p.x + p.z) * 9.5, p.y * 9.5) + vec2(0.0, seasonTime * 0.14));
          vec3 coreGold = vec3(1.0, 0.624, 0.162);
          vec3 frameAmber = vec3(0.694, 0.188, 0.018);
          vec3 litCol = mix(coreGold, frameAmber, smoothstep(0.24, 0.96, vignette) * 0.72 + (1.0 - warmVar) * 0.18);
          litCol *= shimmer;
          diffuseColor.rgb = litCol;
          windowGlow = litCol;
          windowEmissive = 1.0;
        } else {
          // Burnished Mesopotamian gilded bronze with hammered micro-patina
          float hammer = grain(vec2(p.x * 18.0 + p.z * 14.0, p.y * 22.0) + grainSeed * 0.03);
          bronzePatina = smoothstep(0.55, 0.92, grain(p.xz * 9.0 + p.y * 6.0));
          vec3 goldHighlight = diffuseColor.rgb * vec3(1.18, 1.07, 0.84);
          vec3 agedCrevice = diffuseColor.rgb * vec3(0.76, 0.72, 0.62);
          diffuseColor.rgb = mix(goldHighlight, agedCrevice, bronzePatina * 0.42) * (0.92 + 0.16 * hammer);
        }
      } else if (finish < 6.5) {
        // Deep jewel-like Ishtar-gate glazed ceramic tiles with crisp tile micro-joints
        vec2 tileUv = vec2((p.x + p.z) * 14.0, p.y * 16.0);
        vec2 fTile = abs(fract(tileUv) - 0.5);
        float grout = smoothstep(0.43, 0.49, max(fTile.x, fTile.y));
        float glazeVar = grain(floor(tileUv) * 1.37 + grainSeed * 0.05);
        vec3 jewel = diffuseColor.rgb * mix(vec3(0.86, 1.04, 1.16), vec3(1.08, 1.16, 1.22), glazeVar);
        diffuseColor.rgb = mix(jewel, diffuseColor.rgb * 0.55, grout * 0.45);
      } else if (finish > 6.5) {
        float weave = sin(p.x*210.)*cos(p.z*210.);
        float slub = grain(p.xz * 26.0);
        diffuseColor.rgb *= .94 + .045*weave + .05*(slub - 0.5);
      }
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      if (finish < .5) roughnessFactor = stoneRough;
      if (finish > .5 && finish < 2.5) roughnessFactor = mix(finish > 1.5 ? 0.34 : 0.20, 0.62, waterFoam);
      if (finish > 2.5 && finish < 3.5) roughnessFactor = 0.60;
      if (finish > 3.5 && finish < 4.5) roughnessFactor = 0.66;
      if (finish > 4.5 && finish < 5.5) roughnessFactor = windowEmissive > 0.5 ? 0.20 : mix(0.24, 0.40, bronzePatina);
      if (finish > 5.5 && finish < 6.5) roughnessFactor = 0.16;
      if (finish > 6.5) roughnessFactor = 0.88;
    `).replace('#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      if (finish > 4.5 && finish < 5.5) metalnessFactor = windowEmissive > 0.5 ? 0.0 : 0.78;
      if (finish > 5.5 && finish < 6.5) metalnessFactor = 0.14;
    `).replace('#include <opaque_fragment>', `
      if (finish < .5 && stoneUnderBounce > 0.001) {
        outgoingLight += diffuseColor.rgb * uSkyBounce * stoneUnderBounce * uUnderBounceWeight;
      }
      if (submergedCaustics > 0.001) {
        outgoingLight += uCausticTint * submergedCaustics * uCausticStrength * 0.48;
      }
      if (finish > .5 && finish < 2.5) {
        outgoingLight = mix(diffuseColor.rgb * 0.80, outgoingLight, 0.56)
          + vec3(0.95, 0.99, 1.0) * min(0.45, waterGlint * 0.38);
      }
      if (windowEmissive > 0.5) {
        outgoingLight = windowGlow * (0.84 + 0.14 * uTodGlow);
      }
      #include <opaque_fragment>
    `);
  };
  return material;
}
