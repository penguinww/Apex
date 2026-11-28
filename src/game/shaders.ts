import * as THREE from 'three';
import type { LightingPreset } from './tracksCatalog';

export type { LightingPreset };

/**
 * Next-Gen GLSL atmospheric sky dome (photorealistic "Forza Horizon / F1 25" atmosphere).
 * Supports every biome preset: afternoon, coastal, desert, golden hour and night.
 *
 * - Physical Rayleigh + Henyey-Greenstein Mie forward-scattering sky gradient.
 * - Multi-layer volumetric cumulus with Beer-Lambert optical density, powder self-shadowing,
 *   silver-lined sunward rims, and subtle crepuscular god-ray light shafts fanning out from
 *   cloud gaps around the sun.
 * - Soft distant horizon haze & atmospheric skyline band for infinite spatial depth.
 * - Night: moon with maria & halo, milky way band, two-tier twinkling stars, and city glow.
 */
export function createSkyDome(isMobile = false): {
  mesh: THREE.Mesh;
  update: (time: number, centerPos: THREE.Vector3) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  setWeatherWetness: (wetness: number) => void;
  getSunDir: () => THREE.Vector3;
  dispose: () => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.44, 0.38).normalize() },
    uZenithColor: { value: new THREE.Color(0x2878d8) },
    uMidSkyColor: { value: new THREE.Color(0x64b6f2) },
    uHorizonColor: { value: new THREE.Color(0xcde8ff) },
    uSunColor: { value: new THREE.Color(0xfff1cf) },
    uCloudTint: { value: new THREE.Color(0xffffff) },
    uCloudShadow: { value: new THREE.Color(0x95b2d4) },
    uNightFactor: { value: 0.0 },
    uGoldenFactor: { value: 0.0 },
    uWetness: { value: 0.0 },
  };

  // Mobile GPUs use fast 3-octave FBM; desktop gets 5 octaves + domain warp + cirrus + god rays.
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
      uniform float uWetness;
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

      // Henyey-Greenstein Mie forward-scattering phase function
      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 sunD = normalize(uSunDir);
        float sunDot = max(dot(dir, sunD), 0.0);
        float dayWeight = 1.0 - uNightFactor;
        float sunClear = 1.0 - smoothstep(0.12, 0.82, uWetness);

        // ---- Rayleigh-style gradient: luminous horizon -> cerulean mid -> deep zenith ----
        float hz = pow(h, 0.50);
        vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, hz));
        sky = mix(sky, uZenithColor, smoothstep(0.20, 0.94, hz));

        // Overcast storm sky blend for damp / heavy rain conditions
        vec3 stormHorizon = mix(vec3(0.42, 0.47, 0.54), vec3(0.08, 0.11, 0.16), uNightFactor);
        vec3 stormZenith = mix(vec3(0.22, 0.26, 0.32), vec3(0.04, 0.06, 0.10), uNightFactor);
        vec3 stormGrad = mix(stormHorizon, stormZenith, smoothstep(0.0, 0.86, hz));
        sky = mix(sky, stormGrad, uWetness * 0.88);

        // Anti-solar side is deeper sapphire, sun side whitens slightly toward horizon
        float sunSide = dot(normalize(vec2(dir.x, dir.z) + 1e-4), normalize(vec2(sunD.x, sunD.z) + 1e-4)) * 0.5 + 0.5;
        sky = mix(sky * vec3(0.90, 0.96, 1.08), sky, sunSide);

        // Horizon aerial scattering + physical Henyey-Greenstein Mie glow
        float horizonBand = exp(-h * 7.2);
        float mieGlow = hgPhase(sunDot, 0.72) * 0.22 + hgPhase(sunDot, 0.35) * 0.14;
        sky = mix(sky, mix(uHorizonColor * 1.05, stormHorizon, uWetness), horizonBand * 0.36 * dayWeight);
        sky += uSunColor * (horizonBand * (0.04 + pow(sunDot, 3.0) * 0.28) + mieGlow * 0.16) * dayWeight * sunClear;

        // Golden hour: rich fiery amber belt hugging the sun horizon, twilight violet opposite
        if (uGoldenFactor > 0.01) {
          float sunAz = pow(sunDot, 1.55);
          sky += vec3(0.98, 0.38, 0.10) * exp(-h * 8.5) * sunAz * 0.62 * uGoldenFactor * sunClear;
          sky += vec3(0.32, 0.11, 0.24) * exp(-h * 4.8) * (1.0 - sunSide) * 0.38 * uGoldenFactor * sunClear;
          sky = mix(sky, sky * vec3(1.07, 0.98, 0.89), smoothstep(0.18, 0.88, h) * sunAz * uGoldenFactor * sunClear);
        }

        // ---- Sun: HDR solar disc + broad Mie corona (diffused behind overcast storm cloud deck) ----
        float halo = pow(sunDot, 8.0) * 0.24 + pow(sunDot, 2.0) * 0.05;
        float corona = pow(sunDot, 96.0) * 0.58 + pow(sunDot, 720.0) * 0.65;
        float disc = smoothstep(0.99935, 0.99978, sunDot) * 2.8;
        sky += uSunColor * (halo * mix(1.0, 0.25, uWetness) + (corona + disc) * sunClear) * dayWeight;

        // ---- Night: skyline haze, moon, milky way, two-tier twinkling stars ----
        if (uNightFactor > 0.02) {
          float cityGlow = exp(-h * 5.8);
          float skylinePulse = 0.72 + 0.28 * sin(atan(dir.z, dir.x) * 6.0);
          sky += mix(vec3(0.07, 0.16, 0.34), vec3(0.34, 0.20, 0.10), skylinePulse) * cityGlow * uNightFactor * 0.88;

          // Moon with soft corona and subtle maria craters
          float moonDot = sunDot;
          float moonDisc = smoothstep(0.9993, 0.99966, moonDot) * sunClear;
          vec2 mUv = (dir.xz - sunD.xz) * 90.0;
          float maria = 0.80 + 0.20 * noise2D(mUv * 1.7);
          sky += vec3(0.90, 0.95, 1.0) * moonDisc * maria * 1.7 * uNightFactor;
          sky += vec3(0.38, 0.52, 0.82) * (pow(moonDot, 42.0) * 0.24 + pow(moonDot, 6.0) * 0.08) * uNightFactor * sunClear;

          if (dir.y > 0.03 && sunClear > 0.1) {
            float mwPlane = exp(-pow(dot(dir, normalize(vec3(0.42, 0.25, -0.87))), 2.0) * 14.0);
            float mwNoise = fbmCloud(dir.xz * 3.2 + vec2(2.1, -1.4));
            sky += vec3(0.08, 0.13, 0.24) * mwPlane * smoothstep(0.30, 0.72, mwNoise) * smoothstep(0.06, 0.4, dir.y) * uNightFactor * sunClear;

            vec2 starGrid = dir.xz / (dir.y + 0.34) * 150.0;
            vec2 id = floor(starGrid);
            vec2 gv = fract(starGrid) - 0.5;
            float rnd = hash21(id);
            if (rnd > 0.954) {
              float d = length(gv);
              float twinkle = 0.62 + 0.38 * sin(uTime * (1.8 + rnd * 3.0) + rnd * 52.0);
              float star = smoothstep(0.26, 0.015, d) * twinkle * smoothstep(0.04, 0.28, dir.y);
              vec3 starTint = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.92, 0.76), fract(rnd * 37.3));
              sky += starTint * star * uNightFactor * 1.45 * sunClear;
            }
            ${
              isMobile
                ? ''
                : `
            vec2 fineGrid = dir.xz / (dir.y + 0.34) * 290.0;
            vec2 fid = floor(fineGrid);
            vec2 fgv = fract(fineGrid) - 0.5;
            float frnd = hash21(fid + 71.4);
            if (frnd > 0.965) {
              float fstar = smoothstep(0.22, 0.02, length(fgv)) * smoothstep(0.08, 0.35, dir.y);
              sky += vec3(0.75, 0.84, 0.98) * fstar * uNightFactor * 0.52 * sunClear;
            }`
            }
          }
        }

        // ---- Volumetric Cumulus: Beer-Lambert density, powder belly + silver rim + storm overcast ----
        if (dir.y > 0.012) {
          vec2 cloudUv = dir.xz / (dir.y + 0.20) * 1.22 + vec2(uTime * 0.0068, uTime * 0.0024);
          ${
            isMobile
              ? 'vec2 warpedUv = cloudUv;'
              : `
          float warp = fbmCloud(cloudUv * 0.72 + vec2(4.2, -2.7));
          vec2 warpedUv = cloudUv + vec2(warp * 0.40, -warp * 0.24);`
          }
          float c = fbmCloud(warpedUv);
          float cSun = fbmCloud(warpedUv + sunD.xz * 0.16);
          float cSunFar = fbmCloud(warpedUv + sunD.xz * 0.34);

          float horizonFade = smoothstep(0.012, 0.20, dir.y);
          float cover = smoothstep(mix(0.46, 0.14, uWetness), mix(0.74, 0.52, uWetness), c) * horizonFade;
          float thick = smoothstep(mix(0.46, 0.22, uWetness), 0.92, c);

          // Beer-Lambert optical attenuation + Schneider powder-sugar multiple-scattering term
          float opticalDepth = max(0.0, (cSun * 0.65 + cSunFar * 0.35 - 0.38) * 3.8);
          float beer = exp(-opticalDepth * 1.15);
          float powder = 1.0 - exp(-thick * 2.4);
          float lit = clamp(0.42 + beer * (0.48 + 0.38 * powder) + (c - cSun) * 2.1, 0.0, 1.0);
          lit = mix(lit, 1.0, 0.24 * (1.0 - thick));

          vec3 stormBelly = mix(vec3(0.24, 0.28, 0.34), vec3(0.07, 0.09, 0.14), uNightFactor);
          vec3 stormTop = mix(vec3(0.56, 0.61, 0.67), vec3(0.16, 0.20, 0.28), uNightFactor);
          vec3 cloudCol = mix(mix(uCloudShadow, stormBelly, uWetness * 0.85), mix(uCloudTint, stormTop, uWetness * 0.82), lit);
          // Ambient sky bounce on undersides so clouds stay sculptural, never muddy
          cloudCol = mix(cloudCol, mix(uCloudTint * 0.94 + uHorizonColor * 0.06, stormTop, uWetness), 0.20);
          // Forward-scattering silver-lining rim around sun-facing thin edges
          float edge = (1.0 - smoothstep(0.49, 0.80, c)) * smoothstep(0.45, 0.56, c);
          float silverLining = hgPhase(sunDot, 0.68) * (0.14 + edge * 0.45) + pow(sunDot, 12.0) * (0.22 + edge * 0.55);
          cloudCol += uSunColor * silverLining * 0.72 * dayWeight * sunClear;
          // Aerial perspective blend into horizon
          cloudCol = mix(cloudCol, mix(uHorizonColor, stormHorizon, uWetness), (1.0 - smoothstep(0.02, 0.32, dir.y)) * 0.55);
          // Golden hour warm underside illumination
          cloudCol = mix(
            cloudCol,
            cloudCol * vec3(1.14, 0.91, 0.72) + uSunColor * 0.16 * pow(sunDot, 2.0),
            uGoldenFactor * 0.65 * sunClear
          );

          sky = mix(sky, cloudCol, cover * mix(0.92, 0.55, uNightFactor));
          ${
            isMobile
              ? ''
              : `
          // High-altitude sunlit cirrus wisps + subtle crepuscular god-ray sunbeams (desktop)
          vec2 cirrusUv = dir.xz / (dir.y + 0.35) * vec2(2.6, 0.85) + vec2(uTime * 0.011, -uTime * 0.003);
          float cirrus = fbmCloud(cirrusUv);
          float cirrusMask = smoothstep(0.57, 0.82, cirrus) * smoothstep(0.06, 0.34, dir.y);
          sky = mix(sky, mix(uCloudTint, uSunColor, 0.32 * dayWeight), cirrusMask * mix(0.30, 0.06, uNightFactor) * sunClear);

          if (sunDot > 0.55 && dayWeight > 0.1 && sunClear > 0.1) {
            vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), sunD));
            vec3 sunUp = cross(sunD, sunRight);
            vec2 rayPlane = vec2(dot(dir, sunRight), dot(dir, sunUp));
            float rayAng = atan(rayPlane.y, rayPlane.x);
            float shaftPattern = noise2D(vec2(rayAng * 5.5 + uTime * 0.025, 1.7)) * 0.6
              + noise2D(vec2(rayAng * 12.0 - uTime * 0.018, 4.3)) * 0.4;
            float rayMask = pow(sunDot, 6.0) * (1.0 - cover * 0.75) * smoothstep(0.45, 0.88, shaftPattern);
            sky += uSunColor * rayMask * mix(0.09, 0.18, uGoldenFactor) * dayWeight * sunClear;
          }`
          }
        }

        // Subtle distant atmospheric horizon haze ridge so the sky meets ground seamlessly
        float lowMist = exp(-abs(dir.y) * 26.0);
        sky = mix(sky, mix(uHorizonColor, stormHorizon, uWetness) * mix(0.96, 0.68, uNightFactor), lowMist * mix(0.24, 0.48, uWetness));

        // Screen-space dither removes 8-bit gradient banding in the smooth sky
        sky += (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;

        gl_FragColor = vec4(max(sky, vec3(0.0)), 1.0);
      }
    `,
  });

  // Large sky dome comfortably framing even 7 km circuits (Spa)
  const geometry = new THREE.SphereGeometry(5400, isMobile ? 28 : 44, isMobile ? 16 : 28);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (time: number, centerPos: THREE.Vector3) => {
      uniforms.uTime.value = time;
      mesh.position.set(centerPos.x, 0, centerPos.z);
    },
    getSunDir: () => uniforms.uSunDir.value,
    setWeatherWetness: (wetness: number) => {
      uniforms.uWetness.value = Math.max(0, Math.min(1, wetness));
    },
    setLightingPreset: (preset: LightingPreset) => {
      if (preset === 'night') {
        uniforms.uSunDir.value.set(-0.45, 0.58, -0.45).normalize();
        uniforms.uZenithColor.value.setHex(0x0a1736);
        uniforms.uMidSkyColor.value.setHex(0x1a356c);
        uniforms.uHorizonColor.value.setHex(0x3a609a);
        uniforms.uSunColor.value.setHex(0xd4e6ff);
        uniforms.uCloudTint.value.setHex(0x3a5384);
        uniforms.uCloudShadow.value.setHex(0x16264a);
        uniforms.uNightFactor.value = 1.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else if (preset === 'golden') {
        uniforms.uSunDir.value.set(0.75, 0.19, -0.58).normalize();
        uniforms.uZenithColor.value.setHex(0x2656b0);
        uniforms.uMidSkyColor.value.setHex(0x9882c2);
        uniforms.uHorizonColor.value.setHex(0xffb672);
        uniforms.uSunColor.value.setHex(0xffc662);
        uniforms.uCloudTint.value.setHex(0xffe6c6);
        uniforms.uCloudShadow.value.setHex(0x967ca6);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 1.0;
      } else if (preset === 'desert') {
        uniforms.uSunDir.value.set(0.45, 0.68, 0.38).normalize();
        uniforms.uZenithColor.value.setHex(0x3082da);
        uniforms.uMidSkyColor.value.setHex(0x7eb9e8);
        uniforms.uHorizonColor.value.setHex(0xf8e7ca);
        uniforms.uSunColor.value.setHex(0xfff4d2);
        uniforms.uCloudTint.value.setHex(0xfffaf0);
        uniforms.uCloudShadow.value.setHex(0xc4b49e);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else if (preset === 'coastal') {
        uniforms.uSunDir.value.set(0.48, 0.58, 0.44).normalize();
        uniforms.uZenithColor.value.setHex(0x1c84ec);
        uniforms.uMidSkyColor.value.setHex(0x58c8f8);
        uniforms.uHorizonColor.value.setHex(0xd8f4ff);
        uniforms.uSunColor.value.setHex(0xfff4d6);
        uniforms.uCloudTint.value.setHex(0xffffff);
        uniforms.uCloudShadow.value.setHex(0x8ebfe4);
        uniforms.uNightFactor.value = 0.0;
        uniforms.uGoldenFactor.value = 0.0;
      } else {
        // 'afternoon' — clean, saturated sunlit azure sky
        uniforms.uSunDir.value.set(0.55, 0.44, 0.38).normalize();
        uniforms.uZenithColor.value.setHex(0x2878d8);
        uniforms.uMidSkyColor.value.setHex(0x64b6f2);
        uniforms.uHorizonColor.value.setHex(0xcde8ff);
        uniforms.uSunColor.value.setHex(0xfff1cf);
        uniforms.uCloudTint.value.setHex(0xffffff);
        uniforms.uCloudShadow.value.setHex(0x95b2d4);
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

export interface AsphaltShaderUniforms {
  uWetness: { value: number };
  uTime: { value: number };
}

/**
 * Multi-layer physical F1 tarmac shader via onBeforeCompile:
 * - World-space macro weathering, aggregate patch seams & longitudinal paver bands (zero tiling).
 * - Twin rubberized racing-line grooves, heavy braking-zone scrub marks, and outer marble dust.
 * - Optional dynamic track wetness (`uWetness`: 0 = crisp dry matte roughness 0.78..0.96; >0 = damp puddle specular).
 * - Close-range view-dependent micro-aggregate silica mineral sparkle inside direct sunlit specular cone.
 */
export function enhanceAsphaltMaterial(
  mat: THREE.MeshStandardMaterial,
  initialWetness = 0.0
): AsphaltShaderUniforms {
  const customUniforms: AsphaltShaderUniforms = {
    uWetness: { value: Math.max(0, Math.min(1, initialWetness)) },
    uTime: { value: 0 },
  };
  mat.userData.asphaltUniforms = customUniforms;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = customUniforms.uWetness;
    shader.uniforms.uTime = customUniforms.uTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vTrackUv;
        varying vec3 vAsphaltWorldPos;
        `
      )
      .replace(
        '#include <uv_vertex>',
        /* glsl */ `
        #include <uv_vertex>
        vTrackUv = uv;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vAsphaltWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uWetness;
        uniform float uTime;
        varying vec2 vTrackUv;
        varying vec3 vAsphaltWorldPos;
        float apexAsphaltHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float apexAsphaltNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(apexAsphaltHash(i), apexAsphaltHash(i + vec2(1.0, 0.0)), u.x),
            mix(apexAsphaltHash(i + vec2(0.0, 1.0)), apexAsphaltHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float apexLine = 0.0;
        float apexEdgeDust = 0.0;
        float apexPuddle = 0.0;
        float apexRipple = 0.0;
        {
          // Normalize lateral position across road even when texture repeat.x > 1
          float roadCross = clamp(vTrackUv.x, 0.0, 1.0);
          float trackLat = abs(roadCross - 0.5) * 2.0;

          // World-space macro asphalt weathering patches + subtle paving lane seams
          float macroA = apexAsphaltNoise(vAsphaltWorldPos.xz * 0.018);
          float macroB = apexAsphaltNoise(vAsphaltWorldPos.xz * 0.072 + vec2(11.4, -7.2));
          float macroC = apexAsphaltNoise(vAsphaltWorldPos.xz * 0.28 - vec2(4.1, 9.8));
          float macroPatch = (macroA * 0.52 + macroB * 0.33 + macroC * 0.15 - 0.5) * 0.19;
          diffuseColor.rgb *= (1.0 + macroPatch);

          // Subtle asphalt paver seam lines at 1/3 track width intervals
          float seamA = exp(-pow(abs(roadCross - 0.333) * 85.0, 2.0));
          float seamB = exp(-pow(abs(roadCross - 0.667) * 85.0, 2.0));
          diffuseColor.rgb *= (1.0 - (seamA + seamB) * 0.075);

          // Dynamic sweeping rubberized racing line + twin wheel tracks swinging apex-to-exit
          float lineSweep = 0.5 + 0.24 * sin(vTrackUv.y * 0.085 + sin(vTrackUv.y * 0.031) * 1.8);
          float lineDist = abs(roadCross - lineSweep) * 2.0;
          float wheelGrooveL = exp(-pow((lineDist - 0.15) * 7.2, 2.0));
          float wheelGrooveR = exp(-pow((lineDist - 0.04) * 5.0, 2.0)) * 0.52;
          float lineCenter = exp(-pow(lineDist * 2.8, 2.0)) * 0.42;
          float brakeMod = 0.60 + 0.40 * sin(vTrackUv.y * 0.38 + sin(vTrackUv.y * 0.11) * 2.4);
          float skidStreak = sin(roadCross * 64.0 + sin(vTrackUv.y * 0.42) * 1.9) * 0.5 + 0.5;
          apexLine = clamp(max(wheelGrooveL, max(wheelGrooveR, lineCenter)) * brakeMod, 0.0, 1.0);

          diffuseColor.rgb *= mix(1.0, 0.70, apexLine * (0.65 + 0.35 * skidStreak));

          // Subtle rubber marbles & light aggregate dust near outer track limits
          apexEdgeDust = smoothstep(0.70, 0.96, trackLat);
          float marbleSpeck = smoothstep(0.74, 0.93, apexAsphaltHash(floor(vAsphaltWorldPos.xz * 14.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.14 + vec3(0.008), apexEdgeDust * 0.32);
          diffuseColor.rgb *= (1.0 - marbleSpeck * apexEdgeDust * 0.25);

          // Kerb-edge drainage seam grounding
          float edgeSeam = smoothstep(0.935, 1.0, trackLat);
          diffuseColor.rgb *= (1.0 - edgeSeam * 0.19);

          // Dynamic wetness darkening, localized puddles & animated raindrop splash rings when uWetness > 0
          if (uWetness > 0.005) {
            float puddleNoise = macroA * 0.65 + macroB * 0.35;
            apexPuddle = smoothstep(0.56 - uWetness * 0.22, 0.74 - uWetness * 0.12, puddleNoise) * uWetness;
            diffuseColor.rgb *= mix(1.0, 0.56, clamp(uWetness * 0.55 + apexPuddle * 0.45, 0.0, 0.74));
            if (uWetness > 0.25) {
              vec2 rUv = vAsphaltWorldPos.xz * 2.4;
              vec2 rCell = floor(rUv);
              vec2 rLocal = fract(rUv) - 0.5;
              float rSeed = apexAsphaltHash(rCell);
              float rPhase = fract(uTime * 1.65 + rSeed);
              float rRing = exp(-pow((length(rLocal) - rPhase * 0.44) * 26.0, 2.0)) * (1.0 - rPhase);
              apexRipple = rRing * step(0.35, rSeed) * uWetness;
            }
          }
        }
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        // Strictly matte dry asphalt when uWetness == 0 (0.78..0.96), smoothly transitioning to reflective damp puddles when wet
        float dryRough = clamp(roughnessFactor - apexLine * 0.072 + apexEdgeDust * 0.055, 0.78, 0.96);
        roughnessFactor = mix(dryRough, mix(0.30, 0.07, apexPuddle) + apexRipple * 0.12, clamp(uWetness, 0.0, 1.0));
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        // Close-range sunlit silica micro-aggregate sparkle + subtle grazing asphalt Fresnel sheen
        {
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(14.0, 74.0, camDist);
          float ndv = saturate(dot(normal, geometryViewDir));
          float grazing = pow(1.0 - ndv, 4.2);
          if (nearFade > 0.01) {
            vec2 gritCell = floor(vAsphaltWorldPos.xz * 28.0);
            float h1 = apexAsphaltHash(gritCell);
            float h2 = apexAsphaltHash(gritCell + vec2(37.1, 19.7));
            vec3 viewDirW = normalize(cameraPosition - vAsphaltWorldPos);
            float facetAlign = sin(h1 * 6.2831 + viewDirW.x * 9.5 + viewDirW.z * 9.5) * 0.5 + 0.5;
            float glint = pow(facetAlign, 20.0) * step(0.76, h2) * nearFade * (1.0 - apexLine * 0.45);
            reflectedLight.directSpecular += reflectedLight.directDiffuse * (glint * 0.46 + apexRipple * 0.35);
          }
          // Subtle rubbered racing-line sheen & wet puddle sky mirror boost at shallow camera angles
          reflectedLight.indirectSpecular *= (1.0 + grazing * (0.14 * apexLine + uWetness * 0.92 + apexPuddle * 1.25));
        }
        `
      );
  };
  mat.customProgramCacheKey = () => 'apex_asphalt_remaster_pbr_v9';
  return customUniforms;
}

/**
 * Photorealistic automotive multi-coat metallic clearcoat paint shader via onBeforeCompile:
 * - Finish-aware PPG micro-metallic pearlescent flake sparkle (1.0 metallic, 0.45 gloss, 0.25 satin, 0.06 matte).
 * - Physical dual-lobe Schlick Fresnel paint flop.
 * - Ground-effect Venturi undercut AO computed in world-relative height above floor so elevated wings stay bright.
 */
export function enhanceAutomotivePaintMaterial(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  finish: 'gloss' | 'metallic' | 'matte' | 'satin' = 'gloss'
): void {
  const flakeMult =
    finish === 'metallic' ? 1.15 : finish === 'gloss' ? 0.52 : finish === 'satin' ? 0.28 : 0.06;
  const rimMult =
    finish === 'metallic' ? 0.44 : finish === 'gloss' ? 0.38 : finish === 'satin' ? 0.22 : 0.10;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlakeStrength = { value: flakeMult };
    shader.uniforms.uRimStrength = { value: rimMult };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vPaintLocalPos;
        varying vec3 vPaintLocalNormal;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vPaintLocalPos = transformed;
        vPaintLocalNormal = normalize(objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uFlakeStrength;
        uniform float uRimStrength;
        varying vec3 vPaintLocalPos;
        varying vec3 vPaintLocalNormal;
        float apexFlakeHash(vec3 p) {
          p = fract(p * vec3(443.897, 441.423, 437.195));
          p += dot(p, p.yzx + 19.19);
          return fract((p.x + p.y) * p.z);
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Ground-effect Venturi undercut AO: only applies when local Y > 0.04..0.28 (skips RearFlap centered at local Y=0)
        float underBodyMask = step(0.03, vPaintLocalPos.y) * (1.0 - step(0.34, vPaintLocalPos.y));
        float heightAo = mix(1.0, mix(0.76, 1.0, smoothstep(0.04, 0.32, vPaintLocalPos.y)), underBodyMask);
        float upwardBias = mix(0.90, 1.04, clamp(vPaintLocalNormal.y * 0.5 + 0.5, 0.0, 1.0));
        diffuseColor.rgb *= heightAo * upwardBias;
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        {
          float ndv = saturate(dot(normal, geometryViewDir));
          float fresnelRim = pow(1.0 - ndv, 3.4);
          float flopCurve = pow(1.0 - ndv, 1.8);

          // Two-scale metallic flake sparkle under sunlit clearcoat (distance-faded to prevent shimmer)
          float camDist = length(vViewPosition);
          float flakeFade = (1.0 - smoothstep(9.0, 44.0, camDist)) * uFlakeStrength;
          float flake = 0.0;
          if (flakeFade > 0.01) {
            vec3 flakeCellA = floor(vPaintLocalPos * 155.0);
            float f1 = apexFlakeHash(flakeCellA);
            float f2 = apexFlakeHash(flakeCellA + vec3(7.3, 13.1, 29.4));
            float viewSparkA = sin(f1 * 6.2831 + geometryViewDir.x * 18.0 + geometryViewDir.y * 13.0) * 0.5 + 0.5;
            float microFlake = pow(viewSparkA, 15.0) * step(0.52, f2);

            vec3 flakeCellB = floor(vPaintLocalPos * 78.0);
            float f3 = apexFlakeHash(flakeCellB + vec3(19.2, 3.7, 11.9));
            float broadSpark = pow(sin(f3 * 6.2831 + geometryViewDir.z * 11.0) * 0.5 + 0.5, 10.0) * step(0.65, f3);

            flake = (microFlake * 0.78 + broadSpark * 0.32) * flakeFade;
          }

          // Multi-coat pigment flop (rich deep core head-on -> brighter metallic sheen on curves)
          reflectedLight.directDiffuse *= mix(1.07, 0.88, flopCurve * 0.45);
          reflectedLight.directSpecular += (diffuseColor.rgb * 0.62 + vec3(0.38)) * flake * 0.38;
          reflectedLight.indirectSpecular *= (1.0 + fresnelRim * uRimStrength);
        }
        `
      );
  };
  mat.customProgramCacheKey = () => `apex_auto_paint_flake_v3_${finish}`;
}

/**
 * Aerospace 2x2 twill carbon-fiber triplanar anisotropic weave shader via onBeforeCompile:
 * Projects seamless 3K carbon weave along all 3 axes (horizontal floor/wings + vertical endplates/halo/cockpit)
 * with zero diagonal smearing.
 */
export function enhanceCarbonWeaveMaterial(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial
): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vCarbonLocalPos;
        varying vec3 vCarbonLocalNormal;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vCarbonLocalPos = transformed;
        vCarbonLocalNormal = normalize(objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vCarbonLocalPos;
        varying vec3 vCarbonLocalNormal;
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        {
          float camDist = length(vViewPosition);
          float weaveFade = 1.0 - smoothstep(8.0, 36.0, camDist);
          float ndv = saturate(dot(normal, geometryViewDir));
          float fresnel = pow(1.0 - ndv, 2.8);
          vec3 nAbs = abs(vCarbonLocalNormal);
          vec2 uvPlane = (nAbs.x > nAbs.y && nAbs.x > nAbs.z)
            ? vCarbonLocalPos.yz
            : (nAbs.z > nAbs.y ? vCarbonLocalPos.xy : vCarbonLocalPos.xz);
          float uCoord = (uvPlane.x + uvPlane.y) * 210.0;
          float vCoord = (uvPlane.x - uvPlane.y) * 210.0;
          float twillDiag = sin(uCoord + floor(vCoord * 0.5) * 1.5707);
          float fiberCross = sin(uCoord) * sin(vCoord);
          float weaveMask = clamp((twillDiag * 0.55 + fiberCross * 0.45) * 0.5 + 0.5, 0.0, 1.0);
          float anisoShift = 0.65 + 0.35 * sin(geometryViewDir.x * 5.0 + weaveMask * 3.14159);
          float sheen = (0.048 + weaveMask * 0.20 * weaveFade) * anisoShift * (0.35 + fresnel * 0.65);
          reflectedLight.directSpecular += vec3(0.76, 0.82, 0.90) * sheen * 0.40;
          reflectedLight.indirectSpecular *= (1.0 + fresnel * 0.30 + weaveMask * weaveFade * 0.10);
        }
        `
      );
  };
  mat.customProgramCacheKey = () => 'apex_carbon_twill_v3';
}

/**
 * World-space procedural terrain shader via onBeforeCompile:
 * Eliminates visible ground tiling across 4.4 km maps with biome-authentic macro variation,
 * slope-aware cliff/embankment strata blending, and subtle distance aerial perspective:
 * - 'grass': mowed infield bands, lush clover & sun-warmed dry turf + earthy slope embankments
 * - 'sand': sculpted wind-swept desert dunes & mineral ochre/terracotta/sandstone strata
 * - 'urban': subtle architectural plaza concrete slab variation & joint seams
 */
export function enhanceTerrainMaterial(
  mat: THREE.MeshStandardMaterial,
  biome: 'grass' | 'sand' | 'urban'
): void {
  const modeVal = biome === 'grass' ? 0 : biome === 'sand' ? 1 : 2;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vTerrainWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vTerrainWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        float apexTerrHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 19.19);
          return fract(p.x * p.y);
        }
        float apexTerrNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(apexTerrHash(i), apexTerrHash(i + vec2(1.0, 0.0)), u.x),
            mix(apexTerrHash(i + vec2(0.0, 1.0)), apexTerrHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        {
          vec2 wp = vTerrainWorldPos.xz;
          float nMacro = apexTerrNoise(wp * 0.0075);
          float nMid = apexTerrNoise(wp * 0.034 + vec2(5.2, -3.7));
          float nFine = apexTerrNoise(wp * 0.145 - vec2(8.1, 2.9));
          float slopeFactor = clamp(1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0), 0.0, 1.0);
          float cliffBlend = smoothstep(0.08, 0.34, slopeFactor);
          ${
            modeVal === 0
              ? `
          // Grass biome: mowed stadium bands, lush clover vs warm sunlit turf + rocky embankment cuts
          float mowStripe = sin(wp.x * 0.42 + wp.y * 0.18) * 0.5 + 0.5;
          vec3 lushTint = vec3(0.82, 1.08, 0.78);
          vec3 dryTint = vec3(1.12, 1.02, 0.80);
          diffuseColor.rgb *= mix(lushTint, dryTint, smoothstep(0.26, 0.78, nMacro * 0.68 + nMid * 0.32));
          diffuseColor.rgb *= (0.93 + mowStripe * 0.085 + (nFine - 0.5) * 0.11);
          vec3 rockSoil = vec3(0.34, 0.31, 0.27) * (0.85 + nFine * 0.32);
          diffuseColor.rgb = mix(diffuseColor.rgb, rockSoil, cliffBlend * 0.68);
          `
              : modeVal === 1
              ? `
          // Desert biome: wind-sculpted sand dune ripples + terracotta strata on steeper mesas
          float duneRipple = sin(wp.x * 0.24 + wp.y * 0.15 + nMacro * 4.4) * 0.5 + 0.5;
          vec3 ochreTint = vec3(1.08, 0.95, 0.82);
          vec3 paleSand = vec3(0.95, 0.98, 1.02);
          diffuseColor.rgb *= mix(ochreTint, paleSand, smoothstep(0.24, 0.76, nMacro * 0.65 + nMid * 0.35));
          diffuseColor.rgb *= (0.91 + duneRipple * 0.14 + (nFine - 0.5) * 0.08);
          float strata = sin(vTerrainWorldPos.y * 1.4 + nMid * 3.0) * 0.5 + 0.5;
          vec3 sandstone = mix(vec3(0.56, 0.40, 0.28), vec3(0.72, 0.54, 0.38), strata);
          diffuseColor.rgb = mix(diffuseColor.rgb, sandstone, cliffBlend * 0.72);
          `
              : `
          // Urban street-circuit plaza: architectural concrete paver tonal variation & subtle joint lines
          vec2 tileUv = fract(wp * 0.18);
          float joint = smoothstep(0.035, 0.0, min(min(tileUv.x, 1.0 - tileUv.x), min(tileUv.y, 1.0 - tileUv.y)));
          float slab = apexTerrHash(floor(wp * 0.18));
          diffuseColor.rgb *= (0.90 + nMacro * 0.12 + slab * 0.08) * (1.0 - joint * 0.12);
          `
          }
        }
        `
      );
  };
  mat.customProgramCacheKey = () => `apex_terrain_pbr_${biome}_v2`;
}

/**
 * Raced-on 3D FIA kerb shader via onBeforeCompile:
 * Adds authentic dark rubber tire-scuff marks across the apex/inner edge of kerbs,
 * chipped paint weathering along serrated crests, and grounded base bevel AO.
 */
export function enhanceKerbMaterial(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vKerbUv;
        varying vec3 vKerbWorldPos;
        `
      )
      .replace(
        '#include <uv_vertex>',
        /* glsl */ `
        #include <uv_vertex>
        vKerbUv = uv;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vKerbWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vKerbUv;
        varying vec3 vKerbWorldPos;
        float apexKerbHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 31.7);
          return fract(p.x * p.y);
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        {
          // Tire-rubber apex scuffing across inner half of kerb + chipped aggregate wear
          float scuffNoise = apexKerbHash(floor(vec2(vKerbWorldPos.x * 1.6, vKerbWorldPos.z * 1.6)));
          float chipNoise = apexKerbHash(floor(vec2(vKerbWorldPos.x * 9.0, vKerbWorldPos.z * 9.0)));
          float scuffWave = sin(vKerbUv.y * 0.58 + scuffNoise * 2.8) * 0.5 + 0.5;
          float innerCrown = smoothstep(0.04, 0.32, vKerbUv.x) * (1.0 - smoothstep(0.46, 0.88, vKerbUv.x));
          float rubberScuff = innerCrown * scuffWave * 0.36;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.08, 0.09), rubberScuff);

          // Subtle concrete wear specks exposed along high-traffic bevel crest
          float crestChip = smoothstep(0.84, 0.96, chipNoise) * innerCrown * 0.18;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.56, 0.58), crestChip);

          // Grounding micro-shadow at inner and outer kerb bases
          float baseShadow = smoothstep(0.16, 0.0, vKerbUv.x) + smoothstep(0.86, 1.0, vKerbUv.x);
          diffuseColor.rgb *= (1.0 - baseShadow * 0.25);
        }
        `
      );
  };
  mat.customProgramCacheKey = () => 'apex_kerb_scuff_v2';
}

/**
 * Custom GLSL volumetric supersonic exhaust flame & ERS plasma plume shader.
 * Renders animated Mach-diamond shock rings, incandescent white-blue inner core,
 * and smooth Fresnel edge fade (eliminates flat geometric cone edges).
 */
export function createExhaustFlameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uErsMode: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uErsMode;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;

      void main() {
        if (uIntensity <= 0.02) discard;
        // vUv.y runs from nozzle base (1.0) to flame tip (0.0) on rotated ConeGeometry
        float along = clamp(1.0 - vUv.y, 0.0, 1.0);
        float edgeFade = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.15);

        // Supersonic Mach shock diamonds pulsing down the plume
        float shock = 0.65 + 0.35 * sin(along * 26.0 - uTime * 68.0);
        float flicker = 0.82 + 0.18 * sin(uTime * 95.0 + vUv.x * 12.0);
        float tipFade = smoothstep(0.0, 0.14, along) * pow(1.0 - along, 1.35);

        // Overrun amber-orange flame vs ERS electric cyan-sapphire plasma
        vec3 coreHot = mix(vec3(1.0, 0.96, 0.85), vec3(0.86, 0.97, 1.0), uErsMode);
        vec3 midCol = mix(vec3(1.0, 0.52, 0.10), vec3(0.18, 0.72, 1.0), uErsMode);
        vec3 outerCol = mix(vec3(0.85, 0.16, 0.04), vec3(0.06, 0.28, 0.95), uErsMode);

        vec3 col = mix(coreHot, midCol, smoothstep(0.10, 0.55, along));
        col = mix(col, outerCol, smoothstep(0.55, 0.95, along));
        col *= (1.45 + shock * 0.95) * flicker;

        float alpha = clamp(tipFade * edgeFade * uIntensity * 1.15, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL volumetric stadium floodlight shaft shader with smooth Fresnel edge falloff,
 * vertical atmospheric attenuation, and subtle drifting dust-mote shimmer.
 */
export function createVolumetricFloodConeMaterial(isNight: boolean): {
  material: THREE.ShaderMaterial;
  setOpacity: (alpha: number) => void;
  update: (time: number) => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
    uColor: { value: new THREE.Color(isNight ? 0xffe4b8 : 0xffe8c2) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vWorldPos = (modelMatrix * wp).xyz;
        vec4 mv = viewMatrix * modelMatrix * wp;
        vViewPos = -mv.xyz;
        vec3 objNormal = normal;
        #ifdef USE_INSTANCING
          objNormal = mat3(instanceMatrix[0].xyz, instanceMatrix[1].xyz, instanceMatrix[2].xyz) * objNormal;
        #endif
        vNormalV = normalize(normalMatrix * objNormal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;

      void main() {
        if (uOpacity <= 0.002) discard;
        // Soft edge silhouette falloff so cone edges vanish cleanly into night sky
        float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.75);
        // Stronger near emitter (vUv.y -> 1), soft atmospheric fade toward ground (vUv.y -> 0)
        float vertical = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float dustShimmer = 0.86 + 0.14 * sin(vWorldPos.x * 0.22 + vWorldPos.y * 0.35 - uTime * 0.9);
        float alpha = edge * vertical * uOpacity * dustShimmer * 1.45;
        gl_FragColor = vec4(uColor * 1.2, alpha);
      }
    `,
  });

  return {
    material,
    setOpacity: (alpha: number) => {
      uniforms.uOpacity.value = alpha;
    },
    update: (time: number) => {
      uniforms.uTime.value = time;
    },
  };
}

/**
 * Remastered animated harbor ocean shader for coastal circuits.
 * Analytic multi-wave normals (6 directional waves including micro-capillaries),
 * turquoise-to-deep gradient with shallow caustics, Schlick Fresnel sky reflection,
 * sparkling sun glitter, soft crest foam, subsurface glow, and moonlit night reflections.
 */
export function createHarborWaterMaterial(isNight: boolean): {
  material: THREE.ShaderMaterial;
  update: (time: number, sunDir: THREE.Vector3, fogColor: THREE.Color, fogNear?: number, fogFar?: number) => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.48, 0.62, 0.42).normalize() },
    uDeepColor: { value: new THREE.Color(isNight ? 0x07162c : 0x086bb0) },
    uShallowColor: { value: new THREE.Color(isNight ? 0x123a63 : 0x1ec8d2) },
    uSkyReflect: { value: new THREE.Color(isNight ? 0x2a4476 : 0xc4e8ff) },
    uSunColor: { value: new THREE.Color(isNight ? 0xb8d4ff : 0xfff3d6) },
    uFogColor: { value: new THREE.Color(isNight ? 0x0b1424 : 0xb8d8f8) },
    uFogNear: { value: 380.0 },
    uFogFar: { value: 2600.0 },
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
        addWave(w, p, vec2(1.18, -0.92), 0.022, 4.10, t);

        vec3 N = normalize(vec3(-w.y * 0.85, 1.0, -w.z * 0.85));
        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.001);
        // Flatten micro-ripples with distance to avoid shimmer aliasing
        N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(250.0, 1800.0, dist) * 0.72));
        vec3 L = normalize(uSunDir);
        vec3 R = reflect(-V, N);

        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
        fresnel = clamp(fresnel * 1.15 + 0.04, 0.0, 1.0);

        // Turquoise shallows -> deep blue with subtle sunlit caustic ribbons
        float depthMix = clamp(0.50 + w.x * 0.35 + (1.0 - ndv) * 0.25, 0.0, 1.0);
        vec3 waterBase = mix(uDeepColor, uShallowColor, depthMix);
        float caustic = pow(abs(sin(p.x * 0.42 + t * 1.4) * cos(p.y * 0.38 - t * 1.2)), 4.0);
        waterBase += uShallowColor * caustic * 0.18 * (1.0 - uNightFactor) * (1.0 - smoothstep(120.0, 620.0, dist));

        // Subsurface glow through wave crests that face the sun
        float sss = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 3.0) * clamp(w.x * 0.8 + 0.4, 0.0, 1.0);
        waterBase += uShallowColor * sss * 0.26 * (1.0 - uNightFactor);

        // Sky reflection: vertical gradient from luminous horizon to deeper zenith
        float ry = clamp(R.y, 0.0, 1.0);
        vec3 zenithRefl = uSkyReflect * vec3(0.42, 0.68, 1.05);
        vec3 skyRefl = mix(uSkyReflect, zenithRefl, pow(ry, 0.45));
        vec3 col = mix(waterBase, skyRefl, clamp(fresnel, 0.0, 0.92));

        // Sun / moon glitter: broad sheen + crisp sparkles that twinkle per cell
        vec3 H = normalize(L + V);
        float nh = max(dot(N, H), 0.0);
        float sparkle = 0.55 + 0.45 * hash12(floor(p * 2.2) + floor(t * 3.0));
        float specBroad = pow(nh, 55.0) * 0.40;
        float specSharp = pow(nh, 380.0) * mix(2.6, 1.5, uNightFactor) * sparkle;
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
          col += lightCol * shimmer * (fresnel * 0.5 + 0.12) * 0.58;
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
    update: (time: number, sunDir: THREE.Vector3, fogColor: THREE.Color, fogNear = 380.0, fogFar = 2600.0) => {
      uniforms.uTime.value = time;
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uFogColor.value.copy(fogColor);
      uniforms.uFogNear.value = fogNear;
      uniforms.uFogFar.value = fogFar;
      const nightMode = fogColor.r + fogColor.g + fogColor.b < 0.35;
      uniforms.uNightFactor.value = nightMode ? 1.0 : 0.0;
      uniforms.uDeepColor.value.setHex(nightMode ? 0x07162c : 0x086bb0);
      uniforms.uShallowColor.value.setHex(nightMode ? 0x123a63 : 0x1ec8d2);
      uniforms.uSkyReflect.value.setHex(nightMode ? 0x2a4476 : 0xc4e8ff);
      uniforms.uSunColor.value.setHex(nightMode ? 0xb8d4ff : 0xfff3d6);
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
