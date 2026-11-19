import * as THREE from 'three';
import type { LightingPreset } from './tracksCatalog';

export type { LightingPreset };

/**
 * Custom GLSL atmospheric sky dome supporting all track location biomes:
 * temperate daylight, coastal sea breeze, arid desert sun, golden dusk twilight,
 * and starry illuminated night sky (Singapore, Las Vegas, Qatar, Abu Dhabi, Jeddah).
 */
export function createSkyDome(): {
  mesh: THREE.Mesh;
  update: (time: number, centerPos: THREE.Vector3) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  dispose: () => void;
} {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.48, 0.35).normalize() },
    uZenithColor: { value: new THREE.Color(0x2a5a94) },
    uMidSkyColor: { value: new THREE.Color(0x6d9cc7) },
    uHorizonColor: { value: new THREE.Color(0xbcd3e6) },
    uSunColor: { value: new THREE.Color(0xfff1cf) },
    uCloudTint: { value: new THREE.Color(0xdbe5f2) },
    uNightFactor: { value: 0.0 },
  };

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
      uniform float uNightFactor;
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

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise2D(p);
          p *= 2.04;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
        sky = mix(sky, uZenithColor, smoothstep(0.22, 0.88, h));

        // Sun glow & Mie scattering disc (suppressed in night mode -> becomes faint moonlight)
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float dayWeight = mix(1.0, 0.22, uNightFactor);
        float halo = pow(sunDot, 10.0) * 0.36 * dayWeight;
        float corona = pow(sunDot, 130.0) * 0.58 * dayWeight;
        float disc = smoothstep(0.9991, 0.9996, sunDot) * mix(1.15, 0.55, uNightFactor);
        sky += uSunColor * (halo + corona + disc);

        // Starfield in night biomes
        if (uNightFactor > 0.05 && dir.y > 0.05) {
          vec2 starGrid = dir.xz / (dir.y + 0.35) * 145.0;
          vec2 id = floor(starGrid);
          vec2 gv = fract(starGrid) - 0.5;
          float rnd = hash21(id);
          if (rnd > 0.965) {
            float d = length(gv);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + rnd * 40.0);
            float star = smoothstep(0.24, 0.02, d) * twinkle * smoothstep(0.05, 0.32, dir.y);
            sky += vec3(0.85, 0.92, 1.0) * star * uNightFactor * 0.9;
          }
        }

        // Soft drifting cloud layer above horizon
        if (dir.y > 0.02) {
          vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);
          float c = fbm(cloudUv);
          float cloudMask = smoothstep(0.46, 0.78, c) * smoothstep(0.02, 0.20, dir.y);
          vec3 cloudCol = mix(uCloudTint, uSunColor, pow(sunDot, 4.0) * 0.42 * dayWeight);
          sky = mix(sky, cloudCol, cloudMask * mix(0.52, 0.22, uNightFactor));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  // Large sky dome comfortably framing even 7 km circuits (Spa)
  const geometry = new THREE.SphereGeometry(5400, 32, 20);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (time: number, centerPos: THREE.Vector3) => {
      uniforms.uTime.value = time;
      mesh.position.set(centerPos.x, 0, centerPos.z);
    },
    setLightingPreset: (preset: LightingPreset) => {
      if (preset === 'night') {
        uniforms.uSunDir.value.set(-0.45, 0.58, -0.45).normalize();
        uniforms.uZenithColor.value.setHex(0x040711);
        uniforms.uMidSkyColor.value.setHex(0x0c1528);
        uniforms.uHorizonColor.value.setHex(0x1b2842);
        uniforms.uSunColor.value.setHex(0xb8cff5);
        uniforms.uCloudTint.value.setHex(0x1b263c);
        uniforms.uNightFactor.value = 1.0;
      } else if (preset === 'golden') {
        uniforms.uSunDir.value.set(0.75, 0.20, -0.58).normalize();
        uniforms.uZenithColor.value.setHex(0x213b66);
        uniforms.uMidSkyColor.value.setHex(0x7c7b96);
        uniforms.uHorizonColor.value.setHex(0xe2b185);
        uniforms.uSunColor.value.setHex(0xffc978);
        uniforms.uCloudTint.value.setHex(0xf2cfb3);
        uniforms.uNightFactor.value = 0.0;
      } else if (preset === 'desert') {
        uniforms.uSunDir.value.set(0.45, 0.72, 0.35).normalize();
        uniforms.uZenithColor.value.setHex(0x3a70a8);
        uniforms.uMidSkyColor.value.setHex(0x9ab3c7);
        uniforms.uHorizonColor.value.setHex(0xe3d1b3);
        uniforms.uSunColor.value.setHex(0xfff4d4);
        uniforms.uCloudTint.value.setHex(0xf4ead8);
        uniforms.uNightFactor.value = 0.0;
      } else if (preset === 'coastal') {
        uniforms.uSunDir.value.set(0.48, 0.62, 0.42).normalize();
        uniforms.uZenithColor.value.setHex(0x1860a8);
        uniforms.uMidSkyColor.value.setHex(0x5fa8dc);
        uniforms.uHorizonColor.value.setHex(0xcbe6f6);
        uniforms.uSunColor.value.setHex(0xfff5db);
        uniforms.uCloudTint.value.setHex(0xeef6fc);
        uniforms.uNightFactor.value = 0.0;
      } else {
        // 'afternoon'
        uniforms.uSunDir.value.set(0.55, 0.48, 0.35).normalize();
        uniforms.uZenithColor.value.setHex(0x2a5a94);
        uniforms.uMidSkyColor.value.setHex(0x6d9cc7);
        uniforms.uHorizonColor.value.setHex(0xbcd3e6);
        uniforms.uSunColor.value.setHex(0xfff1cf);
        uniforms.uCloudTint.value.setHex(0xdbe5f2);
        uniforms.uNightFactor.value = 0.0;
      }
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Extends PBR asphalt MeshStandardMaterial via onBeforeCompile to add
 * rubbered-in racing groove darkening & subtle worn edge variation.
 */
export function enhanceAsphaltMaterial(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
      #include <color_fragment>
      #ifdef USE_MAP
        float trackLat = abs(vMapUv.x - 0.5) * 2.0;
        // Twin rubbered-in racing grooves + center sheen
        float grooveL = exp(-pow((trackLat - 0.24) * 3.1, 2.0));
        float grooveC = exp(-pow(trackLat * 2.2, 2.0)) * 0.55;
        float rubber = max(grooveL, grooveC);
        diffuseColor.rgb *= mix(1.0, 0.72, rubber * 0.78);
        // Subtle longitudinal bitumen seam & braking rubber streaks
        float longWave = sin(vMapUv.y * 0.55) * 0.5 + 0.5;
        diffuseColor.rgb *= mix(0.95, 1.03, longWave * 0.45);
        // Tyre marbles & weathered dust near outer white lines
        float edgeDust = smoothstep(0.74, 0.98, trackLat);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.14 + vec3(0.035), edgeDust * 0.42);
      #endif
      `
    );
  };
  mat.customProgramCacheKey = () => 'apex_asphalt_groove_v2';
}

/**
 * Camera-attached GLSL speed-line & aerodynamic boost vignette overlay mesh.
 * Renders subtle peripheral wind streaks and intensifies when DRS/aero flow is active.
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
        float radialMask = smoothstep(0.62, 1.18, r);
        if (radialMask <= 0.001) discard;

        float angle = atan(p.y, p.x);
        float normA = (angle + 3.14159265) / 6.2831853;
        float rays = normA * 110.0;
        float rayId = floor(rays);
        float raySub = abs(fract(rays) - 0.5) * 2.0;
        float rayLine = 1.0 - smoothstep(0.08, 0.36, raySub);

        float rnd = hash(rayId);
        float pulse = fract(r * 1.4 - uTime * (1.8 + rnd * 1.6) + rnd * 5.0);
        float streak = smoothstep(0.55, 0.92, pulse) * (1.0 - smoothstep(0.92, 1.0, pulse));

        float alpha = radialMask * rayLine * streak * uIntensity * (0.34 + uDrs * 0.28);
        vec3 col = mix(vec3(0.84, 0.91, 1.0), vec3(0.28, 0.80, 1.0), uDrs);
        gl_FragColor = vec4(col, alpha);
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
      const targetIntensity = Math.max(0, (speedRatio - 0.15) / 0.85);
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
