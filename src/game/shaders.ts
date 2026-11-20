import * as THREE from 'three';
import type { LightingPreset } from './tracksCatalog';

export type { LightingPreset };

/**
 * Remastered GLSL atmospheric sky dome (bright, saturated "Forza Horizon" daylight).
 * Supports every biome preset: afternoon, coastal, desert, golden hour and night.
 *
 * - Preetham/Rayleigh-inspired gradient: rich cerulean zenith, luminous whitened horizon,
 *   deeper blue anti-solar side and a Mie forward-scattering glow around the sun.
 * - Soft cumulus with sun-offset self shadowing, powder-lit bellies and bright sun rim,
 *   plus desktop-only high cirrus. FBM octave count: 3 on mobile / 5 on desktop.
 * - Modest HDR sun disc (~2.5) with a wide bloom-friendly corona.
 * - Night: moon with soft glow, twinkling two-tier stars, milky way and city skyline haze.
 */
export function createSkyDome(isMobile = false): {
  mesh: THREE.Mesh;
  update: (time: number, centerPos: THREE.Vector3) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  getSunDir: () => THREE.Vector3;
  dispose: () => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.44, 0.38).normalize() },
    uZenithColor: { value: new THREE.Color(0x3084e0) },
    uMidSkyColor: { value: new THREE.Color(0x6cbcf4) },
    uHorizonColor: { value: new THREE.Color(0xcfeaff) },
    uSunColor: { value: new THREE.Color(0xfff1cf) },
    uCloudTint: { value: new THREE.Color(0xffffff) },
    uCloudShadow: { value: new THREE.Color(0x9db8d8) },
    uNightFactor: { value: 0.0 },
    uGoldenFactor: { value: 0.0 },
  };

  // Mobile GPUs use fast 3-octave FBM; desktop gets 5 octaves + domain warp + cirrus.
  const cloudOctaves = isMobile ? 3 : 5;

  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uCloudTint;
      uniform vec3 uCloudShadow;
      uniform float uNightFactor;
      uniform float uGoldenFactor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbmCloud(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < ${cloudOctaves}; i++) {
          v += amp * noise2D(p);
          p = rot * p * 2.02 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 sunD = normalize(uSunDir);
        float sunDot = max(dot(dir, sunD), 0.0);
        float dayWeight = 1.0 - uNightFactor;

        // ---- Rayleigh-style gradient: luminous horizon -> cerulean mid -> rich zenith ----
        float hz = pow(h, 0.52);
        vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.30, hz));
        sky = mix(sky, uZenithColor, smoothstep(0.22, 0.95, hz));

        // Anti-solar side is a touch deeper/bluer, sun side whitens toward the horizon (Preetham feel)
        float sunSide = dot(normalize(vec2(dir.x, dir.z) + 1e-4), normalize(vec2(sunD.x, sunD.z) + 1e-4)) * 0.5 + 0.5;
        sky = mix(sky * vec3(0.93, 0.97, 1.06), sky, sunSide);

        // Horizon aerial haze + warm Mie forward-scattering glow
        float horizonBand = exp(-h * 7.5);
        sky = mix(sky, uHorizonColor * 1.04, horizonBand * 0.34 * dayWeight);
        sky += uSunColor * horizonBand * (0.04 + pow(sunDot, 3.0) * 0.30) * dayWeight;

        // Golden hour: fiery band hugging the horizon below the sun, lilac belt opposite
        if (uGoldenFactor > 0.01) {
          float sunAz = pow(sunDot, 1.6);
          sky += vec3(0.95, 0.38, 0.10) * exp(-h * 9.0) * sunAz * 0.55 * uGoldenFactor;
          sky += vec3(0.30, 0.10, 0.20) * exp(-h * 5.0) * (1.0 - sunSide) * 0.35 * uGoldenFactor;
          sky = mix(sky, sky * vec3(1.06, 0.98, 0.9), smoothstep(0.2, 0.9, h) * sunAz * uGoldenFactor);
        }

        // ---- Sun: modest HDR disc (~2.5) + wide bloom-friendly corona ----
        float halo = pow(sunDot, 8.0) * 0.26 + pow(sunDot, 2.0) * 0.05;
        float corona = pow(sunDot, 90.0) * 0.55 + pow(sunDot, 700.0) * 0.55;
        float disc = smoothstep(0.99935, 0.99975, sunDot) * 2.5;
        sky += uSunColor * (halo + corona + disc) * dayWeight;

        // ---- Night: skyline haze, moon, milky way, twinkling stars ----
        if (uNightFactor > 0.02) {
          float cityGlow = exp(-h * 6.0);
          float skylinePulse = 0.75 + 0.25 * sin(atan(dir.z, dir.x) * 6.0);
          sky += mix(vec3(0.07, 0.16, 0.32), vec3(0.32, 0.20, 0.10), skylinePulse) * cityGlow * uNightFactor * 0.85;

          // Moon with soft halo and subtle maria
          float moonDot = sunDot;
          float moonDisc = smoothstep(0.9993, 0.99965, moonDot);
          vec2 mUv = (dir.xz - sunD.xz) * 90.0;
          float maria = 0.82 + 0.18 * noise2D(mUv * 1.7);
          sky += vec3(0.88, 0.94, 1.0) * moonDisc * maria * 1.6 * uNightFactor;
          sky += vec3(0.38, 0.52, 0.80) * (pow(moonDot, 40.0) * 0.22 + pow(moonDot, 6.0) * 0.07) * uNightFactor;

          if (dir.y > 0.03) {
            float mwPlane = exp(-pow(dot(dir, normalize(vec3(0.42, 0.25, -0.87))), 2.0) * 14.0);
            float mwNoise = fbmCloud(dir.xz * 3.2 + vec2(2.1, -1.4));
            sky += vec3(0.08, 0.12, 0.22) * mwPlane * smoothstep(0.30, 0.72, mwNoise) * smoothstep(0.06, 0.4, dir.y) * uNightFactor;

            vec2 starGrid = dir.xz / (dir.y + 0.34) * 150.0;
            vec2 id = floor(starGrid);
            vec2 gv = fract(starGrid) - 0.5;
            float rnd = hash21(id);
            if (rnd > 0.955) {
              float d = length(gv);
              float twinkle = 0.62 + 0.38 * sin(uTime * (1.8 + rnd * 3.0) + rnd * 52.0);
              float star = smoothstep(0.26, 0.015, d) * twinkle * smoothstep(0.04, 0.28, dir.y);
              vec3 starTint = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.92, 0.76), fract(rnd * 37.3));
              sky += starTint * star * uNightFactor * 1.4;
            }
            ${
              isMobile
                ? ''
                : `
            vec2 fineGrid = dir.xz / (dir.y + 0.34) * 290.0;
            vec2 fid = floor(fineGrid);
            vec2 fgv = fract(fineGrid) - 0.5;
            float frnd = hash21(fid + 71.4);
            if (frnd > 0.966) {
              float fstar = smoothstep(0.22, 0.02, length(fgv)) * smoothstep(0.08, 0.35, dir.y);
              sky += vec3(0.75, 0.84, 0.98) * fstar * uNightFactor * 0.5;
            }`
            }
          }
        }

        // ---- Cumulus: soft, bright, sun-offset self shadowing with powder belly + silver rim ----
        if (dir.y > 0.012) {
          vec2 cloudUv = dir.xz / (dir.y + 0.20) * 1.20 + vec2(uTime * 0.007, uTime * 0.0025);
          ${
            isMobile
              ? 'vec2 warpedUv = cloudUv;'
              : `
          float warp = fbmCloud(cloudUv * 0.70 + vec2(4.2, -2.7));
          vec2 warpedUv = cloudUv + vec2(warp * 0.38, -warp * 0.22);`
          }
          float c = fbmCloud(warpedUv);
          float cSun = fbmCloud(warpedUv + sunD.xz * 0.16);

          float horizonFade = smoothstep(0.012, 0.20, dir.y);
          float cover = smoothstep(0.47, 0.74, c) * horizonFade;
          float thick = smoothstep(0.47, 0.90, c);

          // Light penetration: thinner toward sun => lit; thick cores keep soft blue-grey bellies
          float lit = clamp(0.62 + (c - cSun) * 3.2, 0.0, 1.0);
          lit = mix(lit, 1.0, 0.25 * (1.0 - thick));
          vec3 cloudCol = mix(uCloudShadow, uCloudTint, lit);
          // Powder / ambient fill: keep undersides luminous, never muddy
          cloudCol = mix(cloudCol, uCloudTint * 0.94 + uHorizonColor * 0.06, 0.20);
          // Bright sun-facing rim (thin cloud edges glow with forward scattering)
          float edge = (1.0 - smoothstep(0.50, 0.80, c)) * smoothstep(0.46, 0.55, c);
          cloudCol += uSunColor * (pow(sunDot, 4.0) * 0.30 + pow(sunDot, 14.0) * 0.30) * (0.35 + edge * 0.9) * dayWeight;
          // Haze toward horizon so distant clouds melt into the sky
          cloudCol = mix(cloudCol, uHorizonColor, (1.0 - smoothstep(0.02, 0.32, dir.y)) * 0.55);
          // Golden hour: clouds catch the warm light
          cloudCol = mix(cloudCol, cloudCol * vec3(1.12, 0.92, 0.74) + uSunColor * 0.12 * pow(sunDot, 2.0), uGoldenFactor * 0.6);

          sky = mix(sky, cloudCol, cover * mix(0.88, 0.30, uNightFactor));
          ${
            isMobile
              ? ''
              : `
          // High-altitude sunlit cirrus wisps (desktop tier)
          vec2 cirrusUv = dir.xz / (dir.y + 0.35) * vec2(2.6, 0.85) + vec2(uTime * 0.011, -uTime * 0.003);
          float cirrus = fbmCloud(cirrusUv);
          float cirrusMask = smoothstep(0.58, 0.82, cirrus) * smoothstep(0.06, 0.34, dir.y);
          sky = mix(sky, mix(uCloudTint, uSunColor, 0.30 * dayWeight), cirrusMask * mix(0.28, 0.06, uNightFactor));`
          }
        }

        // Cheap screen-space dither removes gradient banding in the big smooth sky
        sky += (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;

        gl_FragColor = vec4(max(sky, vec3(0.0)), 1.0);
      }
    `,
  });

  // Large sky dome comfortably framing even 7 km circuits (Spa)
  const geometry = new THREE.SphereGeometry(5400, isMobile ? 28 : 40, isMobile ? 16 : 24);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (time: number, centerPos: THREE.Vector3) => {
      uniforms.uTime.value = time;
      mesh.position.set(centerPos.x, 0, centerPos.z);
    },
    getSunDir: () => uniforms.uSunDir.value,
    setLightingPreset: (preset: LightingPreset) => {
      if (preset === 'night') {
        uniforms.uSunDir.value.set(-0.45, 0.58, -0.45).normalize();
        uniforms.uZenithColor.value.setHex(0x0b1838);
        uniforms.uMidSkyColor.value.setHex(0x1b3770);
        uniforms.uHorizonColor.value.setHex(0x3b629c);
        uniforms.uSunColor.value.setHex(0xd4e6ff);
        uniforms.uCloudTint.value.setHex(0x3a5384);
        uniforms.uCloudShadow.value.setHex(0x16264a);
        uniforms.uNightFactor.value = 1.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else if (preset === 'golden') {
        uniforms.uSunDir.value.set(0.75, 0.19, -0.58).normalize();
        uniforms.uZenithColor.value.setHex(0x2a5cb4);
        uniforms.uMidSkyColor.value.setHex(0x9a86c4);
        uniforms.uHorizonColor.value.setHex(0xffb878);
        uniforms.uSunColor.value.setHex(0xffc868);
        uniforms.uCloudTint.value.setHex(0xffe6c8);
        uniforms.uCloudShadow.value.setHex(0x9a80a8);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 1.0;
      } else if (preset === 'desert') {
        uniforms.uSunDir.value.set(0.45, 0.68, 0.38).normalize();
        uniforms.uZenithColor.value.setHex(0x3688dc);
        uniforms.uMidSkyColor.value.setHex(0x82bce8);
        uniforms.uHorizonColor.value.setHex(0xf8e8cc);
        uniforms.uSunColor.value.setHex(0xfff4d2);
        uniforms.uCloudTint.value.setHex(0xfffaf0);
        uniforms.uCloudShadow.value.setHex(0xc8b8a2);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else if (preset === 'coastal') {
        uniforms.uSunDir.value.set(0.48, 0.58, 0.44).normalize();
        uniforms.uZenithColor.value.setHex(0x2088ee);
        uniforms.uMidSkyColor.value.setHex(0x5ccaf8);
        uniforms.uHorizonColor.value.setHex(0xdaf5ff);
        uniforms.uSunColor.value.setHex(0xfff4d6);
        uniforms.uCloudTint.value.setHex(0xffffff);
        uniforms.uCloudShadow.value.setHex(0x92c2e6);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else {
        // 'afternoon' — clean, saturated sunlit azure sky
        uniforms.uSunDir.value.set(0.55, 0.44, 0.38).normalize();
        uniforms.uZenithColor.value.setHex(0x3084e0);
        uniforms.uMidSkyColor.value.setHex(0x6cbcf4);
        uniforms.uHorizonColor.value.setHex(0xcfeaff);
        uniforms.uSunColor.value.setHex(0xfff1cf);
        uniforms.uCloudTint.value.setHex(0xffffff);
        uniforms.uCloudShadow.value.setHex(0x9db8d8);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      }
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Extends PBR asphalt MeshStandardMaterial via onBeforeCompile for a clean, lighter
 * charcoal tarmac that never crushes the base albedo:
 * - Gentle racing-line polish (slightly smoother, barely darker) + longitudinal seam variation
 * - Grazing-angle Fresnel sheen that reflects the sky/ambient light (scales with scene lighting)
 * - Sparse aggregate sparkle, wet-look tolerant roughness range
 * - Soft edge AO along track limits plus a touch of lifted dusty margins
 */
export function enhanceAsphaltMaterial(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
      #include <color_fragment>
      float apexLine = 0.0;
      float apexEdgeDust = 0.0;
      float apexGlint = 0.0;
      #ifdef USE_MAP
        float trackLat = abs(vMapUv.x - 0.5) * 2.0;
        // Twin racing lines + centre rubbered strip (very mild tonal change)
        float lineL = exp(-pow((trackLat - 0.26) * 3.4, 2.0));
        float lineC = exp(-pow(trackLat * 2.2, 2.0)) * 0.5;
        apexLine = max(lineL, lineC);
        // Lift overall tone slightly so the tarmac reads as mid-dark charcoal, not black
        diffuseColor.rgb = diffuseColor.rgb * 1.10 + vec3(0.006);
        diffuseColor.rgb *= mix(1.0, 0.95, apexLine * 0.6);
        // Longitudinal bitumen seam / micro-grain variation
        float longWave = sin(vMapUv.y * 0.55) * 0.5 + 0.5;
        float fineStreak = sin(vMapUv.x * 46.0 + sin(vMapUv.y * 0.28) * 1.4) * 0.5 + 0.5;
        diffuseColor.rgb *= mix(0.97, 1.04, longWave * 0.45 + fineStreak * 0.15);
        // Crushed-aggregate glint seed
        apexGlint = fract(sin(dot(floor(vMapUv * vec2(180.0, 240.0)), vec2(12.9898, 78.233))) * 43758.5453);
        apexGlint = step(0.90, apexGlint);
        // Dusty lighter margins + very soft edge AO
        apexEdgeDust = smoothstep(0.70, 0.94, trackLat);
        float edgeAo = smoothstep(0.93, 0.998, trackLat);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.10 + vec3(0.012), apexEdgeDust * 0.35);
        diffuseColor.rgb *= mix(1.0, 0.92, edgeAo * 0.5);
      #endif
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      #include <roughnessmap_fragment>
      // Polished racing line is smoother; dusty margins stay matte. Wide clamp tolerates wet looks.
      roughnessFactor = clamp(roughnessFactor - apexLine * 0.18 + apexEdgeDust * 0.10, 0.12, 0.98);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      /* glsl */ `
      #include <normal_fragment_begin>
      float apexNdotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
      float apexGrazing = pow(1.0 - apexNdotV, 3.0);
      roughnessFactor = clamp(
        roughnessFactor - apexGrazing * (0.14 + apexLine * 0.16) - apexGlint * apexGrazing * 0.12,
        0.10,
        0.98
      );
      `
    );

    // Fresnel sky sheen scaled by actual ambient/hemisphere irradiance so it fades correctly at night
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      /* glsl */ `
      #include <lights_fragment_end>
      #if defined( RE_IndirectDiffuse )
        vec3 apexSheenTint = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.94, 0.84), 0.25);
        reflectedLight.indirectSpecular += irradiance * apexSheenTint * apexGrazing * (0.16 + apexLine * 0.10 + apexGlint * 0.10);
      #endif
      `
    );
  };
  mat.customProgramCacheKey = () => 'apex_asphalt_remaster_v5';
}

/**
 * Remastered animated harbor ocean shader for coastal circuits.
 * Analytic multi-wave normals (single evaluation), turquoise-to-deep gradient,
 * Schlick Fresnel sky reflection, sparkling sun glitter, soft crest foam, subsurface glow
 * and a moonlit night variant with shimmering waterfront lights.
 */
export function createHarborWaterMaterial(isNight: boolean): {
  material: THREE.ShaderMaterial;
  update: (time: number, sunDir: THREE.Vector3, fogColor: THREE.Color) => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.48, 0.62, 0.42).normalize() },
    uDeepColor: { value: new THREE.Color(isNight ? 0x07162c : 0x0a73b8) },
    uShallowColor: { value: new THREE.Color(isNight ? 0x123a63 : 0x22cbd0) },
    uSkyReflect: { value: new THREE.Color(isNight ? 0x2a4476 : 0xc4e8ff) },
    uSunColor: { value: new THREE.Color(isNight ? 0xb8d4ff : 0xfff3d6) },
    uFogColor: { value: new THREE.Color(isNight ? 0x1a2a46 : 0xd2edff) },
    uFogNear: { value: 560.0 },
    uFogFar: { value: 3550.0 },
    uNightFactor: { value: isNight ? 1.0 : 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyReflect;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uNightFactor;
      varying vec3 vWorldPos;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // Sum of directional waves: returns (height, dh/dx, dh/dz) analytically
      void addWave(inout vec3 w, vec2 p, vec2 k, float amp, float speed, float t) {
        float ph = dot(p, k) + t * speed;
        w.x += sin(ph) * amp;
        float d = cos(ph) * amp;
        w.y += d * k.x;
        w.z += d * k.y;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;
        vec3 w = vec3(0.0);
        addWave(w, p, vec2(0.11, 0.07), 0.42, 1.15, t);
        addWave(w, p, vec2(-0.08, 0.14), 0.30, 1.48, t);
        addWave(w, p, vec2(0.24, -0.19), 0.16, 2.10, t);
        addWave(w, p, vec2(0.43, 0.37), 0.09, 2.65, t);
        addWave(w, p, vec2(-0.71, 0.58), 0.045, 3.30, t);

        vec3 N = normalize(vec3(-w.y * 0.85, 1.0, -w.z * 0.85));
        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.001);
        // Flatten ripples with distance to avoid shimmer aliasing
        N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(250.0, 1800.0, dist) * 0.7));
        vec3 L = normalize(uSunDir);
        vec3 R = reflect(-V, N);

        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
        fresnel = clamp(fresnel * 1.15 + 0.04, 0.0, 1.0);

        // Turquoise shallows -> deep blue, modulated by wave height and view angle
        float depthMix = clamp(0.50 + w.x * 0.35 + (1.0 - ndv) * 0.25, 0.0, 1.0);
        vec3 waterBase = mix(uDeepColor, uShallowColor, depthMix);

        // Subsurface glow through wave crests that face the sun
        float sss = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 3.0) * clamp(w.x * 0.8 + 0.4, 0.0, 1.0);
        waterBase += uShallowColor * sss * 0.22 * (1.0 - uNightFactor);

        // Sky reflection: vertical gradient from luminous horizon to deeper zenith
        float ry = clamp(R.y, 0.0, 1.0);
        vec3 zenithRefl = uSkyReflect * vec3(0.42, 0.68, 1.05);
        vec3 skyRefl = mix(uSkyReflect, zenithRefl, pow(ry, 0.45));
        vec3 col = mix(waterBase, skyRefl, clamp(fresnel, 0.0, 0.92));

        // Sun / moon glitter: broad sheen + crisp sparkles that twinkle per cell
        vec3 H = normalize(L + V);
        float nh = max(dot(N, H), 0.0);
        float sparkle = 0.55 + 0.45 * hash12(floor(p * 2.2) + floor(t * 3.0));
        float specBroad = pow(nh, 55.0) * 0.38;
        float specSharp = pow(nh, 380.0) * mix(2.4, 1.4, uNightFactor) * sparkle;
        col += uSunColor * (specBroad + specSharp);

        // Soft crest foam
        float foamN = hash12(floor(p * 0.9)) * 0.5 + hash12(floor(p * 2.3 + 7.0)) * 0.5;
        float crest = smoothstep(0.62, 1.0, w.x * 0.9 + foamN * 0.28);
        float foam = crest * (0.30 + 0.45 * foamN) * (1.0 - smoothstep(300.0, 1400.0, dist));
        col = mix(col, mix(vec3(0.92, 0.97, 1.0), uSkyReflect, uNightFactor * 0.75), clamp(foam, 0.0, 0.55));

        // Night: shimmering waterfront city-light reflections
        if (uNightFactor > 0.5) {
          float shimmer = pow(max(0.0, sin(p.x * 0.19 + t * 1.9) * cos(p.y * 0.23 - t * 1.5)), 4.0);
          vec3 lightCol = mix(vec3(0.10, 0.50, 0.80), vec3(0.95, 0.62, 0.24), hash12(floor(p * 0.03)));
          col += lightCol * shimmer * (fresnel * 0.5 + 0.12) * 0.55;
        }

        // Seamless distance fog matching scene.fog
        float fogFactor = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return {
    material,
    update: (time: number, sunDir: THREE.Vector3, fogColor: THREE.Color) => {
      uniforms.uTime.value = time;
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uFogColor.value.copy(fogColor);
    },
  };
}

/**
 * Camera-attached speed-feel overlay mesh.
 * Draws fine radial wind streaks along the screen periphery, a faint luminous edge haze
 * (radial-blur impression) and a cool cyan rim when DRS/ERS boost is engaged.
 * Single pass, no loops/texture reads — cheap enough for mobile.
 */
export function createSpeedShaderOverlay(camera: THREE.Camera): {
  mesh: THREE.Mesh;
  update: (time: number, speedRatio: number, drsActive: boolean) => void;
  dispose: () => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
    uDrs: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDrs;
      varying vec2 vUv;

      float hash(float n) {
        return fract(sin(n) * 43758.5453123);
      }

      void main() {
        if (uIntensity <= 0.01) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float radialMask = smoothstep(0.62, 1.25, r);
        if (radialMask <= 0.001) discard;

        float angle = atan(p.y, p.x);
        float normA = (angle + 3.14159265) / 6.2831853;

        // Two layers of angular streaks (fine + broad) that rush outward
        float raysA = normA * 140.0;
        float idA = floor(raysA);
        float lineA = 1.0 - smoothstep(0.05, 0.28, abs(fract(raysA) - 0.5) * 2.0);
        float rndA = hash(idA);
        float pulseA = fract(r * 1.35 - uTime * (2.2 + rndA * 1.9) + rndA * 5.0);
        float streakA = smoothstep(0.50, 0.90, pulseA) * (1.0 - smoothstep(0.90, 1.0, pulseA));

        float raysB = normA * 52.0;
        float idB = floor(raysB);
        float lineB = 1.0 - smoothstep(0.10, 0.45, abs(fract(raysB) - 0.5) * 2.0);
        float rndB = hash(idB + 91.7);
        float pulseB = fract(r * 0.9 - uTime * (1.4 + rndB * 1.2) + rndB * 3.0);
        float streakB = smoothstep(0.35, 0.85, pulseB) * (1.0 - smoothstep(0.85, 1.0, pulseB));

        float streaks = lineA * streakA * (step(0.35, rndA)) + lineB * streakB * 0.45 * step(0.55, rndB);

        // Faint luminous edge haze = cheap radial-blur impression (additive, never darkens the image)
        float haze = smoothstep(0.85, 1.45, r) * 0.05;

        float k = uIntensity * (0.30 + uDrs * 0.22);
        float alpha = radialMask * streaks * k + haze * uIntensity;
        float boostRim = smoothstep(0.84, 1.32, r) * uDrs * uIntensity * 0.12;
        vec3 col = mix(vec3(0.90, 0.96, 1.0), vec3(0.30, 0.86, 1.0), uDrs);
        gl_FragColor = vec4(col, alpha + boostRim);
      }
    `,
  });

  const geometry = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 999;
  mesh.visible = false;
  camera.add(mesh);

  return {
    mesh,
    update: (time: number, speedRatio: number, drsActive: boolean) => {
      uniforms.uTime.value = time;
      const targetIntensity = Math.max(0, (speedRatio - 0.18) / 0.82);
      uniforms.uIntensity.value += (targetIntensity - uniforms.uIntensity.value) * 0.18;
      uniforms.uDrs.value += ((drsActive ? 1 : 0) - uniforms.uDrs.value) * 0.2;
      mesh.visible = uniforms.uIntensity.value > 0.01;
    },
    dispose: () => {
      camera.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
