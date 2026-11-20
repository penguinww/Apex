import * as THREE from 'three';
import type { LightingPreset } from './tracksCatalog';

export type { LightingPreset };

/**
 * Custom GLSL atmospheric sky dome supporting all track location biomes:
 * temperate daylight, coastal sea breeze, arid desert sun, golden dusk twilight,
 * and starry illuminated night sky (Singapore, Las Vegas, Qatar, Abu Dhabi, Jeddah).
 * Features Rayleigh/Mie horizon scattering, backlit domain-warped volumetric clouds,
 * high-altitude cirrus wisps, dual-tier twinkling stars, and night skyline glow.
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
    uZenithColor: { value: new THREE.Color(0x164a94) },
    uMidSkyColor: { value: new THREE.Color(0x4f93d4) },
    uHorizonColor: { value: new THREE.Color(0xd2e7f8) },
    uSunColor: { value: new THREE.Color(0xfff2cc) },
    uCloudTint: { value: new THREE.Color(0xf4f8ff) },
    uCloudShadow: { value: new THREE.Color(0x708aa8) },
    uNightFactor: { value: 0.0 },
    uGoldenFactor: { value: 0.0 },
  };

  // Mobile GPUs use fast 3-octave FBM (>50% less sky fragment cost with virtually identical visual richness)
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
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 sunD = normalize(uSunDir);

        // Multi-band Rayleigh atmospheric sky gradient (Forza Horizon 5 cerulean -> luminous horizon)
        vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.22, h));
        sky = mix(sky, uZenithColor, smoothstep(0.16, 0.84, h));

        // Atmospheric horizon aerial mist & warm Mie forward-scattering halo
        float sunDot = max(dot(dir, sunD), 0.0);
        float horizonBand = exp(-h * 10.5);
        float dayWeight = mix(1.0, 0.22, uNightFactor);
        sky += uSunColor * horizonBand * (0.18 + pow(sunDot, 2.8) * 0.44) * dayWeight;

        // Golden-hour fiery twilight horizon glow
        if (uGoldenFactor > 0.01) {
          float antiSun = pow(sunDot, 2.0);
          sky += vec3(0.58, 0.20, 0.05) * horizonBand * antiSun * uGoldenFactor;
        }

        // Sun glow, Mie scattering corona & intense HDR solar disc (subtle moon in night mode)
        float halo = pow(sunDot, 7.0) * 0.38 * dayWeight;
        float corona = pow(sunDot, 95.0) * 0.92 * dayWeight;
        float disc = smoothstep(0.9989, 0.99965, sunDot) * mix(3.2, 1.05, uNightFactor);
        sky += uSunColor * (halo + corona + disc);

        // Night sky: dual-tier twinkling starfield, Milky Way dust band & distant stadium skyline haze
        if (uNightFactor > 0.05) {
          float cityGlow = exp(-max(dir.y, 0.0) * 8.5);
          float skylinePulse = 0.75 + 0.25 * sin(atan(dir.z, dir.x) * 6.0);
          sky += mix(vec3(0.08, 0.18, 0.34), vec3(0.28, 0.18, 0.10), skylinePulse) * cityGlow * uNightFactor * 0.78;

          if (dir.y > 0.04) {
            float mwPlane = exp(-pow(dot(dir, normalize(vec3(0.42, 0.25, -0.87))), 2.0) * 14.0);
            float mwNoise = fbmCloud(dir.xz * 3.2 + vec2(2.1, -1.4));
            sky += vec3(0.06, 0.09, 0.16) * mwPlane * smoothstep(0.32, 0.72, mwNoise) * smoothstep(0.06, 0.4, dir.y) * uNightFactor;

            vec2 starGrid = dir.xz / (dir.y + 0.34) * 150.0;
            vec2 id = floor(starGrid);
            vec2 gv = fract(starGrid) - 0.5;
            float rnd = hash21(id);
            if (rnd > 0.958) {
              float d = length(gv);
              float twinkle = 0.62 + 0.38 * sin(uTime * (1.8 + rnd * 3.0) + rnd * 52.0);
              float star = smoothstep(0.26, 0.015, d) * twinkle * smoothstep(0.04, 0.28, dir.y);
              vec3 starTint = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.92, 0.76), fract(rnd * 37.3));
              sky += starTint * star * uNightFactor * 1.3;
            }

            vec2 fineGrid = dir.xz / (dir.y + 0.34) * 290.0;
            vec2 fid = floor(fineGrid);
            vec2 fgv = fract(fineGrid) - 0.5;
            float frnd = hash21(fid + 71.4);
            if (frnd > 0.968) {
              float fd = length(fgv);
              float fstar = smoothstep(0.22, 0.02, fd) * smoothstep(0.08, 0.35, dir.y);
              sky += vec3(0.75, 0.84, 0.98) * fstar * uNightFactor * 0.48;
            }
          }
        }

        // Multi-layered volumetric-feel drifting clouds + backlit silver lining + cirrus wisps
        if (dir.y > 0.015) {
          vec2 cloudUv = dir.xz / (dir.y + 0.20) * 1.24 + vec2(uTime * 0.007, uTime * 0.0025);
          float warp = fbmCloud(cloudUv * 0.75 + vec2(4.2, -2.7));
          vec2 warpedUv = cloudUv + vec2(warp * 0.36, -warp * 0.22);
          float c = fbmCloud(warpedUv);

          // Offset sample toward the sun for volumetric self-shadowing & bright silver rim
          vec2 sunOff = sunD.xz * 0.14;
          float cSun = fbmCloud(warpedUv + sunOff);
          float litDepth = clamp((c - cSun) * 2.6 + 0.54, 0.0, 1.0);

          float horizonFade = smoothstep(0.015, 0.20, dir.y);
          float cloudMask = smoothstep(0.46, 0.78, c) * horizonFade;

          vec3 baseCloud = mix(uCloudShadow, uCloudTint, litDepth);
          float silverLining = pow(sunDot, 5.0) * smoothstep(0.42, 0.62, c) * (1.0 - smoothstep(0.65, 0.86, c));
          vec3 cloudCol = mix(baseCloud, uSunColor * 1.24, pow(sunDot, 3.8) * 0.46 * dayWeight);
          cloudCol += uSunColor * silverLining * 0.85 * dayWeight;

          sky = mix(sky, cloudCol, cloudMask * mix(0.72, 0.28, uNightFactor));

          ${
            isMobile
              ? ''
              : `
          // High-altitude sunlit cirrus wisps (desktop tier)
          vec2 cirrusUv = dir.xz / (dir.y + 0.35) * vec2(2.6, 0.85) + vec2(uTime * 0.011, -uTime * 0.003);
          float cirrus = fbmCloud(cirrusUv);
          float cirrusMask = smoothstep(0.62, 0.84, cirrus) * smoothstep(0.06, 0.34, dir.y);
          sky = mix(sky, mix(uCloudTint, uSunColor, 0.35 * dayWeight), cirrusMask * mix(0.24, 0.06, uNightFactor));
          `
          }
        }

        gl_FragColor = vec4(sky, 1.0);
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
        uniforms.uZenithColor.value.setHex(0x030612);
        uniforms.uMidSkyColor.value.setHex(0x0b162e);
        uniforms.uHorizonColor.value.setHex(0x1c2e4e);
        uniforms.uSunColor.value.setHex(0xc8dffa);
        uniforms.uCloudTint.value.setHex(0x233452);
        uniforms.uCloudShadow.value.setHex(0x0b1222);
        uniforms.uNightFactor.value = 1.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else if (preset === 'golden') {
        uniforms.uSunDir.value.set(0.75, 0.19, -0.58).normalize();
        uniforms.uZenithColor.value.setHex(0x143162);
        uniforms.uMidSkyColor.value.setHex(0x82729c);
        uniforms.uHorizonColor.value.setHex(0xf8a768);
        uniforms.uSunColor.value.setHex(0xffc360);
        uniforms.uCloudTint.value.setHex(0xffdbb5);
        uniforms.uCloudShadow.value.setHex(0x635476);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 1.0;
      } else if (preset === 'desert') {
        uniforms.uSunDir.value.set(0.45, 0.68, 0.38).normalize();
        uniforms.uZenithColor.value.setHex(0x2060ab);
        uniforms.uMidSkyColor.value.setHex(0x8db2d0);
        uniforms.uHorizonColor.value.setHex(0xf2dec0);
        uniforms.uSunColor.value.setHex(0xfff5d4);
        uniforms.uCloudTint.value.setHex(0xfaf2e4);
        uniforms.uCloudShadow.value.setHex(0xb0a18c);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else if (preset === 'coastal') {
        uniforms.uSunDir.value.set(0.48, 0.58, 0.44).normalize();
        uniforms.uZenithColor.value.setHex(0x0c54ac);
        uniforms.uMidSkyColor.value.setHex(0x49a2e4);
        uniforms.uHorizonColor.value.setHex(0xd4f0ff);
        uniforms.uSunColor.value.setHex(0xfff6d8);
        uniforms.uCloudTint.value.setHex(0xf7fcff);
        uniforms.uCloudShadow.value.setHex(0x749cc0);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else {
        // 'afternoon' (Forza Horizon 5 sunlit azure sky)
        uniforms.uSunDir.value.set(0.55, 0.44, 0.38).normalize();
        uniforms.uZenithColor.value.setHex(0x164a94);
        uniforms.uMidSkyColor.value.setHex(0x4f93d4);
        uniforms.uHorizonColor.value.setHex(0xd2e7f8);
        uniforms.uSunColor.value.setHex(0xfff2cc);
        uniforms.uCloudTint.value.setHex(0xf4f8ff);
        uniforms.uCloudShadow.value.setHex(0x708aa8);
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
 * Extends PBR asphalt MeshStandardMaterial via onBeforeCompile to deliver signature
 * Monoposto / Forza Horizon 5 tarmac realism at near-zero mobile GPU cost:
 * - Twin rubbered-in racing groove darkening & longitudinal bitumen seam variation
 * - Grazing-angle Fresnel satin reflection boost (looking down the straight reflects sky/sun/floodlights!)
 * - Micro-aggregate granite sun sparkle + dynamic roughness contrast against dusty marble margins
 * - Grounded edge ambient occlusion along white FIA track limits
 */
export function enhanceAsphaltMaterial(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
      #include <color_fragment>
      float apexGrooveFactor = 0.0;
      float apexEdgeDust = 0.0;
      float apexGraniteGlint = 0.0;
      #ifdef USE_MAP
        float trackLat = abs(vMapUv.x - 0.5) * 2.0;
        // Twin rubbered-in racing grooves + center dark bitumen tone
        float grooveL = exp(-pow((trackLat - 0.25) * 3.1, 2.0));
        float grooveC = exp(-pow(trackLat * 2.0, 2.0)) * 0.56;
        apexGrooveFactor = max(grooveL, grooveC);
        diffuseColor.rgb *= mix(1.0, 0.65, apexGrooveFactor * 0.84);
        // Subtle longitudinal bitumen seam, braking rubber & asphalt micro-grain
        float longWave = sin(vMapUv.y * 0.55) * 0.5 + 0.5;
        float fineStreak = sin(vMapUv.x * 46.0 + sin(vMapUv.y * 0.28) * 1.4) * 0.5 + 0.5;
        diffuseColor.rgb *= mix(0.92, 1.05, longWave * 0.42 + fineStreak * 0.16);
        // High-frequency crushed granite mineral glint seed for grazing sunlight sparkle
        apexGraniteGlint = fract(sin(dot(floor(vMapUv * vec2(180.0, 240.0)), vec2(12.9898, 78.233))) * 43758.5453);
        apexGraniteGlint = step(0.86, apexGraniteGlint);
        // Tyre marbles & weathered dust near outer white lines + crisp track-edge AO grounding
        apexEdgeDust = smoothstep(0.72, 0.94, trackLat);
        float edgeAo = smoothstep(0.92, 0.995, trackLat);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.14 + vec3(0.028), apexEdgeDust * 0.38);
        diffuseColor.rgb *= mix(1.0, 0.86, edgeAo * 0.6);
      #endif
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      #include <roughnessmap_fragment>
      // Polished rubber racing groove catches crisp specular sheen while outer marble lanes stay matte
      roughnessFactor = clamp(roughnessFactor - apexGrooveFactor * 0.28 + apexEdgeDust * 0.15, 0.22, 0.98);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      /* glsl */ `
      #include <normal_fragment_begin>
      // Monoposto / FH5 grazing-angle Fresnel tarmac sheen (reflects bright horizon sky, sun & floodlights)
      float apexNdotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
      float apexGrazing = pow(1.0 - apexNdotV, 2.6);
      roughnessFactor = clamp(
        roughnessFactor - apexGrazing * (0.19 + apexGrooveFactor * 0.25) - apexGraniteGlint * apexGrazing * 0.18,
        0.15,
        0.98
      );
      `
    );
  };
  mat.customProgramCacheKey = () => 'apex_asphalt_fh5_monoposto_v4';
}

/**
 * Animated GLSL waterfront/harbor ocean shader for coastal circuits
 * (Monaco, Miami, Melbourne, Baku, Singapore, Jeddah, Montreal, Yas Marina, Zandvoort).
 * Renders dual-scrolling capillary ripples, Fresnel sky reflection, animated solar/lunar
 * glitter path, and subtle night harbor skyline reflections.
 */
export function createHarborWaterMaterial(isNight: boolean): {
  material: THREE.ShaderMaterial;
  update: (time: number, sunDir: THREE.Vector3, fogColor: THREE.Color) => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.48, 0.62, 0.42).normalize() },
    uDeepColor: { value: new THREE.Color(isNight ? 0x040d1a : 0x0a3959) },
    uShallowColor: { value: new THREE.Color(isNight ? 0x0b223d : 0x16688f) },
    uSkyReflect: { value: new THREE.Color(isNight ? 0x192a48 : 0xaad4f0) },
    uSunColor: { value: new THREE.Color(isNight ? 0x9ec5f8 : 0xfff3d4) },
    uFogColor: { value: new THREE.Color(isNight ? 0x111a2c : 0xcbe6f6) },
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

      float waveHeight(vec2 p, float t) {
        float w = 0.0;
        w += sin(p.x * 0.11 + p.y * 0.07 + t * 1.15) * 0.42;
        w += sin(p.x * -0.08 + p.y * 0.14 + t * 1.48) * 0.30;
        w += sin(p.x * 0.24 - p.y * 0.19 + t * 2.10) * 0.16;
        w += cos(p.x * 0.43 + p.y * 0.37 - t * 2.65) * 0.08;
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float eps = 0.45;
        float h0 = waveHeight(p, uTime);
        float hx = waveHeight(p + vec2(eps, 0.0), uTime);
        float hz = waveHeight(p + vec2(0.0, eps), uTime);
        vec3 N = normalize(vec3((h0 - hx) * 0.32, 1.0, (h0 - hz) * 0.32));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float ndv = max(dot(N, V), 0.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);

        vec3 waterBase = mix(uDeepColor, uShallowColor, clamp(0.45 + h0 * 0.32, 0.0, 1.0));
        vec3 col = mix(waterBase, uSkyReflect, clamp(fresnel * 0.85, 0.0, 0.88));

        // Crisp sun/moon sparkle glitter path across animated ripples
        float specBroad = pow(max(dot(N, H), 0.0), 48.0) * 0.42;
        float specSharp = pow(max(dot(N, H), 0.0), 320.0) * mix(2.2, 1.1, uNightFactor);
        col += uSunColor * (specBroad + specSharp);

        // Shimmering waterfront city lights reflection on night circuits
        if (uNightFactor > 0.5) {
          float shimmer = pow(max(0.0, sin(p.x * 0.19 + uTime * 1.9) * cos(p.y * 0.23 - uTime * 1.5)), 4.0);
          col += mix(vec3(0.08, 0.45, 0.72), vec3(0.85, 0.58, 0.22), fract(sin(dot(floor(p * 0.03), vec2(12.9, 78.2))) * 43758.5))
            * shimmer * fresnel * 0.38;
        }

        // Seamless distance fog matching scene.fog
        float dist = length(cameraPosition - vWorldPos);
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
 * Camera-attached GLSL speed-line & aerodynamic boost vignette overlay mesh.
 * Renders subtle peripheral wind streaks and intensifies when DRS/ERS aero flow is active.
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
        float radialMask = smoothstep(0.66, 1.22, r);
        if (radialMask <= 0.001) discard;

        float angle = atan(p.y, p.x);
        float normA = (angle + 3.14159265) / 6.2831853;
        float rays = normA * 124.0;
        float rayId = floor(rays);
        float raySub = abs(fract(rays) - 0.5) * 2.0;
        float rayLine = 1.0 - smoothstep(0.06, 0.30, raySub);

        float rnd = hash(rayId);
        float pulse = fract(r * 1.45 - uTime * (2.1 + rnd * 1.8) + rnd * 5.0);
        float streak = smoothstep(0.55, 0.92, pulse) * (1.0 - smoothstep(0.92, 1.0, pulse));

        float alpha = radialMask * rayLine * streak * uIntensity * (0.28 + uDrs * 0.24);
        // Subtle glowing cyan rim pulse when DRS/ERS boost is engaged
        float boostRim = smoothstep(0.84, 1.32, r) * uDrs * uIntensity * 0.14;
        vec3 col = mix(vec3(0.86, 0.93, 1.0), vec3(0.24, 0.84, 1.0), uDrs);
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
