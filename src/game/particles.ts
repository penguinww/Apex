import * as THREE from 'three';

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  groundY: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  scale: number;
  heat: number; // 1.0 = white-hot collision spark, 0.7 = floor skid spark
}

function createSlots(count: number): ParticleSlot[] {
  const arr: ParticleSlot[] = [];
  for (let i = 0; i < count; i++) {
    arr.push({
      active: false,
      life: 0,
      maxLife: 0.3,
      px: 0,
      py: -999,
      pz: 0,
      groundY: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      scale: 0,
      heat: 1.0,
    });
  }
  return arr;
}

export interface CollisionSparkBurstOptions {
  x: number;
  y: number;
  z: number;
  normalX: number;
  normalZ: number;
  carVx: number;
  carVz: number;
  intensity: number; // 0..1 normalized collision or scrape intensity
  source: 'opponent' | 'barrier';
}

export interface RaceParticleSystem {
  emitSpark: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    yaw: number,
    scale?: number,
    heat?: number
  ) => void;
  emitFloorSparks: (
    x: number,
    y: number,
    z: number,
    fx: number,
    fz: number,
    rx: number,
    rz: number,
    heading: number,
    speedMs: number,
    intensity: number
  ) => void;
  emitCollisionSparks: (opts: CollisionSparkBurstOptions) => number;
  emitTireSmoke: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    intensity?: number,
    colorHex?: number
  ) => void;
  emitDust: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    scale?: number
  ) => void;
  emitDebris: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex?: number,
    scale?: number
  ) => void;
  emitDetachedWheel: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number
  ) => void;
  emitSkidMark: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    length: number,
    width?: number,
    intensity?: number
  ) => void;
  emitWaterSpray: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    intensity?: number
  ) => void;
  setRainIntensity: (
    intensity: number,
    camPos: THREE.Vector3,
    carVx?: number,
    carVz?: number
  ) => void;
  getActiveSparkCount: () => number;
  getTotalCollisionSparksEmitted: () => number;
  update: (dt: number, cameraPos?: THREE.Vector3) => void;
  clear: () => void;
  dispose: () => void;
}

/**
 * Zero-GC pooled InstancedMesh particle emitters for:
 * - High-velocity HDR velocity-aligned collision & titanium floor sparks (thermal white->gold->ember cooling & asphalt bounce)
 * - Additive HDR collision impact flash bursts
 * - Dedicated buoyant billowing volumetric tire smoke & wet rooster-tail spray plumes
 * - Soft camera-billboarded gravel/grass dust & engine-fire smoke plumes
 * - Persistent 3D rubber tire skid mark decals laid on the asphalt during lockups & power oversteer
 * - Tumbling carbon-fiber crash debris shards
 * - Full-size 3D detached F1 tires that bounce down the track on 200+ km/h crashes.
 */
export function createRaceParticleSystem(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  smokeSprite?: THREE.Texture,
  particleScale = 1.0
): RaceParticleSystem {
  const scaleClamped = Math.max(0.5, Math.min(1.8, particleScale));
  const sparkCapacity = isSoftwareGl ? 110 : Math.round(340 * scaleClamped);
  const flashCapacity = isSoftwareGl ? 12 : Math.round(32 * scaleClamped);
  const smokeCapacity = isSoftwareGl ? 42 : Math.round(168 * scaleClamped);
  const dustCapacity = isSoftwareGl ? 28 : Math.round(76 * scaleClamped);
  const debrisCapacity = isSoftwareGl ? 20 : Math.round(54 * scaleClamped);
  const skidCapacity = isSoftwareGl ? 0 : Math.round(560 * scaleClamped);
  const rainCapacity = isSoftwareGl ? 90 : Math.round(240 * scaleClamped);
  const wheelCapacity = 8;

  // Elongated 3D spark streak aligned along +Z (oriented dynamically along velocity vector)
  const sparkGeo = new THREE.BoxGeometry(0.052, 0.042, 0.62);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCapacity);
  sparkMesh.frustumCulled = false;
  scene.add(sparkMesh);

  // Additive HDR impact flash burst at the exact collision contact point
  const flashGeo = new THREE.IcosahedronGeometry(0.42, 1);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfff3b0,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const flashMesh = new THREE.InstancedMesh(flashGeo, flashMat, flashCapacity);
  flashMesh.frustumCulled = false;
  scene.add(flashMesh);

  // Dedicated volumetric billowing tyre-smoke plumes (softer opacity, wider curl expansion)
  const smokeGeo = smokeSprite
    ? new THREE.PlaneGeometry(1.36, 1.36)
    : new THREE.DodecahedronGeometry(0.32, 1);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: smokeSprite ?? null,
    transparent: true,
    opacity: smokeSprite ? 0.44 : 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeCapacity);
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 4;
  scene.add(smokeMesh);

  // Soft volumetric billboarded gravel / grass dust & crash smoke puffs
  const dustGeo = smokeSprite
    ? new THREE.PlaneGeometry(1.18, 1.18)
    : new THREE.DodecahedronGeometry(0.28, 1);
  const dustMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: smokeSprite ?? null,
    transparent: true,
    opacity: smokeSprite ? 0.56 : 0.30,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCapacity);
  dustMesh.frustumCulled = false;
  dustMesh.renderOrder = 3;
  scene.add(dustMesh);

  // Sharp carbon-fiber / aero winglet shard geometry for crash debris
  const debrisGeo = new THREE.BoxGeometry(0.16, 0.025, 0.24);
  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.34,
  });
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, debrisCapacity);
  debrisMesh.frustumCulled = false;
  scene.add(debrisMesh);

  // Persistent 3D rubber tire skid marks laid directly onto the asphalt surface
  let skidGeo: THREE.PlaneGeometry | null = null;
  let skidMat: THREE.MeshBasicMaterial | null = null;
  let skidMesh: THREE.InstancedMesh | null = null;
  let skidCursor = 0;
  if (skidCapacity > 0) {
    skidGeo = new THREE.PlaneGeometry(1, 1);
    skidGeo.rotateX(-Math.PI / 2);
    skidMat = new THREE.MeshBasicMaterial({
      color: 0x0a0c10,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, skidCapacity);
    skidMesh.frustumCulled = false;
    skidMesh.renderOrder = 1;
    scene.add(skidMesh);
  }

  // Full-size 3D F1 tire + inner wheel rim for 200+ km/h wheel detachment crashes
  const wheelGeo = new THREE.CylinderGeometry(0.355, 0.355, 0.34, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.86,
    metalness: 0.08,
  });
  const wheelMesh = new THREE.InstancedMesh(wheelGeo, wheelMat, wheelCapacity);
  wheelMesh.frustumCulled = false;
  scene.add(wheelMesh);

  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.36, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xdc0700,
    roughness: 0.32,
    metalness: 0.78,
  });
  const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, wheelCapacity);
  rimMesh.frustumCulled = false;
  scene.add(rimMesh);

  // Camera-locked 3D falling rain streaks (zero-GC typed-array frustum wrap)
  const rainGeo = new THREE.BoxGeometry(0.016, 0.96, 0.016);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, rainCapacity);
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  rainMesh.renderOrder = 6;
  scene.add(rainMesh);

  const rainOffX = new Float32Array(rainCapacity);
  const rainOffY = new Float32Array(rainCapacity);
  const rainOffZ = new Float32Array(rainCapacity);
  const rainFallSpd = new Float32Array(rainCapacity);
  for (let i = 0; i < rainCapacity; i++) {
    rainOffX[i] = (Math.random() - 0.5) * 44;
    rainOffY[i] = Math.random() * 20;
    rainOffZ[i] = (Math.random() - 0.5) * 44;
    rainFallSpd[i] = 22 + Math.random() * 11;
  }
  let currentRainIntensity = 0;
  let rainCamX = 0;
  let rainCamY = 0;
  let rainCamZ = 0;
  let rainCarVx = 0;
  let rainCarVz = 0;

  const sparkSlots = createSlots(sparkCapacity);
  const flashSlots = createSlots(flashCapacity);
  const smokeSlots = createSlots(smokeCapacity);
  const dustSlots = createSlots(dustCapacity);
  const debrisSlots = createSlots(debrisCapacity);
  const wheelSlots = createSlots(wheelCapacity);
  let sparkCursor = 0;
  let flashCursor = 0;
  let smokeCursor = 0;
  let dustCursor = 0;
  let debrisCursor = 0;
  let wheelCursor = 0;
  let activeSparks = 0;
  let activeFlashes = 0;
  let activeSmoke = 0;
  let activeDust = 0;
  let activeDebris = 0;
  let activeWheels = 0;
  let totalCollisionSparksEmitted = 0;

  const dummy = new THREE.Object3D();
  const tempColor = new THREE.Color();
  // HDR emissive color stops so UnrealBloom creates realistic glowing titanium spark trails
  const hdrBoost = isSoftwareGl ? 1.0 : 2.25;
  const colWhiteHot = new THREE.Color(1.0 * hdrBoost, 0.96 * hdrBoost, 0.84 * hdrBoost);
  const colGoldHot = new THREE.Color(1.0 * hdrBoost, 0.68 * hdrBoost, 0.12 * hdrBoost);
  const colEmberCool = new THREE.Color(0.95 * hdrBoost, 0.24 * hdrBoost, 0.02 * hdrBoost);

  // Initialize hidden matrices cleanly
  const hideAll = () => {
    dummy.position.set(0, -999, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    activeSparks = 0;
    activeFlashes = 0;
    activeSmoke = 0;
    activeDust = 0;
    activeDebris = 0;
    activeWheels = 0;
    for (let i = 0; i < sparkCapacity; i++) {
      sparkSlots[i].active = false;
      sparkMesh.setMatrixAt(i, dummy.matrix);
      tempColor.copy(colGoldHot);
      sparkMesh.setColorAt(i, tempColor);
    }
    for (let i = 0; i < flashCapacity; i++) {
      flashSlots[i].active = false;
      flashMesh.setMatrixAt(i, dummy.matrix);
      tempColor.setHex(0xfff3b0);
      flashMesh.setColorAt(i, tempColor);
    }
    for (let i = 0; i < smokeCapacity; i++) {
      smokeSlots[i].active = false;
      smokeMesh.setMatrixAt(i, dummy.matrix);
      tempColor.setHex(0xe8eef5);
      smokeMesh.setColorAt(i, tempColor);
    }
    for (let i = 0; i < dustCapacity; i++) {
      dustSlots[i].active = false;
      dustMesh.setMatrixAt(i, dummy.matrix);
      tempColor.setHex(0xd4d8de);
      dustMesh.setColorAt(i, tempColor);
    }
    for (let i = 0; i < debrisCapacity; i++) {
      debrisSlots[i].active = false;
      debrisMesh.setMatrixAt(i, dummy.matrix);
      tempColor.setHex(0x1b2028);
      debrisMesh.setColorAt(i, tempColor);
    }
    for (let i = 0; i < wheelCapacity; i++) {
      wheelSlots[i].active = false;
      wheelMesh.setMatrixAt(i, dummy.matrix);
      rimMesh.setMatrixAt(i, dummy.matrix);
    }
    if (skidMesh) {
      tempColor.setRGB(0.06, 0.06, 0.06);
      for (let i = 0; i < skidCapacity; i++) {
        skidMesh.setMatrixAt(i, dummy.matrix);
        skidMesh.setColorAt(i, tempColor);
      }
      skidMesh.instanceMatrix.needsUpdate = true;
      if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;
      skidCursor = 0;
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    flashMesh.instanceMatrix.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
    dustMesh.instanceMatrix.needsUpdate = true;
    debrisMesh.instanceMatrix.needsUpdate = true;
    wheelMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
    if (flashMesh.instanceColor) flashMesh.instanceColor.needsUpdate = true;
    if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    if (dustMesh.instanceColor) dustMesh.instanceColor.needsUpdate = true;
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
  };
  hideAll();

  const spawnSingleSpark = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    yaw: number,
    scale = 1,
    heat = 1.0,
    maxLifeOverride?: number,
    groundY = y - 0.08
  ) => {
    const idx = sparkCursor;
    sparkCursor = (sparkCursor + 1) % sparkCapacity;
    const slot = sparkSlots[idx];
    if (!slot.active) activeSparks++;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLifeOverride ?? (0.28 + Math.random() * 0.26);
    slot.px = x;
    slot.groundY = groundY;
    slot.py = Math.max(groundY + 0.04, y);
    slot.pz = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.yaw = yaw;
    slot.scale = scale;
    slot.heat = heat;

    tempColor.copy(heat > 0.85 ? colWhiteHot : colGoldHot);
    sparkMesh.setColorAt(idx, tempColor);
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  };

  const spawnImpactFlash = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vz: number,
    scale: number,
    colorHex: number
  ) => {
    const idx = flashCursor;
    flashCursor = (flashCursor + 1) % flashCapacity;
    const slot = flashSlots[idx];
    if (!slot.active) activeFlashes++;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.14;
    slot.px = x;
    slot.groundY = y;
    slot.py = y;
    slot.pz = z;
    slot.vx = vx * 0.25;
    slot.vy = 0.4;
    slot.vz = vz * 0.25;
    slot.yaw = Math.random() * Math.PI * 2;
    slot.scale = scale;
    tempColor.setHex(colorHex).multiplyScalar(isSoftwareGl ? 1.0 : 2.2);
    flashMesh.setColorAt(idx, tempColor);
    if (flashMesh.instanceColor) flashMesh.instanceColor.needsUpdate = true;
  };

  return {
    emitSpark: (x, y, z, vx, vy, vz, yaw, scale = 1, heat = 0.78) => {
      spawnSingleSpark(x, y, z, vx, vy, vz, yaw, scale, heat, undefined, y - 0.06);
    },

    emitFloorSparks: (x, y, z, fx, fz, rx, rz, heading, speedMs, intensity) => {
      const clamped = Math.max(0.15, Math.min(1.0, intensity));
      const count = isSoftwareGl
        ? Math.max(1, Math.round(clamped * 2))
        : Math.max(2, Math.round(clamped * 5 * Math.min(1.25, scaleClamped)));
      const backSpeed = Math.max(12, Math.abs(speedMs) * 0.42);
      for (let i = 0; i < count; i++) {
        const side = (Math.random() - 0.5) * 0.65;
        const along = -1.15 - Math.random() * 0.65;
        const spreadX = (Math.random() - 0.5) * 3.4;
        const spreadZ = (Math.random() - 0.5) * 3.4;
        const vx = -fx * (backSpeed * (0.75 + Math.random() * 0.55)) + rx * spreadX;
        const vz = -fz * (backSpeed * (0.75 + Math.random() * 0.55)) + rz * spreadZ;
        const vy = 0.8 + Math.random() * 2.4 * (0.65 + clamped * 0.55);
        spawnSingleSpark(
          x + fx * along + rx * side,
          y + 0.08,
          z + fz * along + rz * side,
          vx,
          vy,
          vz,
          heading,
          0.75 + Math.random() * 0.75,
          i === 0 ? 0.96 : 0.78,
          0.22 + Math.random() * 0.24,
          y
        );
      }
    },

    emitTireSmoke: (x, y, z, vx, vy, vz, intensity = 0.75, colorHex = 0xe8eff7) => {
      const idx = smokeCursor;
      smokeCursor = (smokeCursor + 1) % smokeCapacity;
      const slot = smokeSlots[idx];
      if (!slot.active) activeSmoke++;
      const clamped = Math.max(0.2, Math.min(1.5, intensity));
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.72 + Math.random() * 0.48;
      slot.px = x + (Math.random() - 0.5) * 0.22;
      slot.groundY = y;
      slot.py = y + 0.14;
      slot.pz = z + (Math.random() - 0.5) * 0.22;
      slot.vx = vx + (Math.random() - 0.5) * 1.4;
      slot.vy = Math.max(0.45, vy) + Math.random() * 0.65;
      slot.vz = vz + (Math.random() - 0.5) * 1.4;
      slot.yaw = Math.random() * Math.PI * 2;
      slot.scale = 0.85 + clamped * 0.85;
      slot.heat = clamped;
      tempColor.setHex(colorHex);
      smokeMesh.setColorAt(idx, tempColor);
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    },

    emitCollisionSparks: (opts: CollisionSparkBurstOptions): number => {
      const clampedIntensity = Math.max(0.18, Math.min(1.25, opts.intensity));
      const nLen = Math.hypot(opts.normalX, opts.normalZ) || 1;
      const nx = opts.normalX / nLen;
      const nz = opts.normalZ / nLen;
      const tx = -nz;
      const tz = nx;

      const baseCount = opts.source === 'opponent' ? 18 : 16;
      const extraCount = Math.round(clampedIntensity * (opts.source === 'opponent' ? 28 : 24));
      const count = isSoftwareGl
        ? Math.max(8, Math.round((baseCount + extraCount) * 0.6))
        : Math.round((baseCount + extraCount) * Math.min(1.3, scaleClamped));

      if (clampedIntensity >= 0.25) {
        const flashColor = opts.source === 'opponent' ? 0xfff6cc : 0xffd166;
        spawnImpactFlash(
          opts.x,
          opts.y,
          opts.z,
          opts.carVx,
          opts.carVz,
          0.75 + clampedIntensity * 1.45,
          flashColor
        );
      }

      const carSpeed = Math.hypot(opts.carVx, opts.carVz);
      const baseHeading = Math.atan2(opts.carVx || nx, opts.carVz || nz);

      for (let i = 0; i < count; i++) {
        const fanAngle = (Math.random() - 0.5) * 2.5;
        const cosA = Math.cos(fanAngle);
        const sinA = Math.sin(fanAngle);
        const dirX = nx * cosA + tx * sinA;
        const dirZ = nz * cosA + tz * sinA;

        const burstSpeed = (6.5 + Math.random() * 19.5) * (0.55 + clampedIntensity * 0.75);
        const carryFactor = 0.35 + Math.random() * 0.38;
        const vx = opts.carVx * carryFactor + dirX * burstSpeed + (Math.random() - 0.5) * 5.5;
        const vz = opts.carVz * carryFactor + dirZ * burstSpeed + (Math.random() - 0.5) * 5.5;
        const vy =
          (1.8 + Math.random() * 7.6) * (0.65 + clampedIntensity * 0.65) +
          Math.min(2.5, carSpeed * 0.03);

        const jitterR = 0.25 + clampedIntensity * 0.35;
        const sx = opts.x + (Math.random() - 0.5) * jitterR;
        const sy = opts.y + (Math.random() - 0.3) * 0.28;
        const sz = opts.z + (Math.random() - 0.5) * jitterR;

        const sparkScale = (0.95 + Math.random() * 0.95) * (0.8 + clampedIntensity * 0.5);
        const sparkLife = 0.28 + Math.random() * 0.36;
        const sparkHeat = i % 3 === 0 ? 1.0 : 0.9;

        spawnSingleSpark(
          sx,
          sy,
          sz,
          vx,
          vy,
          vz,
          baseHeading,
          sparkScale,
          sparkHeat,
          sparkLife,
          opts.y - 0.38
        );
      }

      totalCollisionSparksEmitted += count;
      return count;
    },

    emitDust: (x, y, z, vx, vy, vz, colorHex, scale = 1) => {
      const idx = dustCursor;
      dustCursor = (dustCursor + 1) % dustCapacity;
      const slot = dustSlots[idx];
      if (!slot.active) activeDust++;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.52 + Math.random() * 0.32;
      slot.px = x;
      slot.groundY = y;
      slot.py = y;
      slot.pz = z;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.yaw = Math.random() * Math.PI * 2;
      slot.scale = scale;
      tempColor.setHex(colorHex);
      dustMesh.setColorAt(idx, tempColor);
      if (dustMesh.instanceColor) dustMesh.instanceColor.needsUpdate = true;
    },

    emitDebris: (x, y, z, vx, vy, vz, colorHex = 0x1a1e24, scale = 1) => {
      const idx = debrisCursor;
      debrisCursor = (debrisCursor + 1) % debrisCapacity;
      const slot = debrisSlots[idx];
      if (!slot.active) activeDebris++;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.65 + Math.random() * 0.35;
      slot.px = x;
      slot.groundY = y - 0.35;
      slot.py = y;
      slot.pz = z;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.yaw = Math.random() * Math.PI * 2;
      slot.scale = scale;
      tempColor.setHex(colorHex);
      debrisMesh.setColorAt(idx, tempColor);
      if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    },

    emitDetachedWheel: (x, y, z, vx, vy, vz) => {
      const idx = wheelCursor;
      wheelCursor = (wheelCursor + 1) % wheelCapacity;
      const slot = wheelSlots[idx];
      if (!slot.active) activeWheels++;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 5.5;
      slot.px = x;
      slot.groundY = y - 0.355;
      slot.py = y;
      slot.pz = z;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.yaw = Math.random() * Math.PI * 2;
      slot.scale = 1.0;
    },

    emitSkidMark: (x, y, z, yaw, length, width = 0.32, intensity = 0.85) => {
      if (!skidMesh || skidCapacity <= 0) return;
      const idx = skidCursor;
      skidCursor = (skidCursor + 1) % skidCapacity;
      dummy.position.set(x, y + 0.026, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(width, 1, Math.max(0.5, length));
      dummy.updateMatrix();
      skidMesh.setMatrixAt(idx, dummy.matrix);
      const shade = Math.max(0.02, 0.14 * (1 - Math.min(1, intensity) * 0.75));
      tempColor.setRGB(shade, shade, shade);
      skidMesh.setColorAt(idx, tempColor);
      skidMesh.instanceMatrix.needsUpdate = true;
      if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;
    },

    emitWaterSpray: (x, y, z, vx, vy, vz, intensity = 0.85) => {
      const idx = smokeCursor;
      smokeCursor = (smokeCursor + 1) % smokeCapacity;
      const slot = smokeSlots[idx];
      if (!slot.active) activeSmoke++;
      const clamped = Math.max(0.25, Math.min(1.6, intensity));
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.82 + Math.random() * 0.45;
      slot.px = x + (Math.random() - 0.5) * 0.48;
      slot.groundY = y;
      slot.py = y + 0.22 + Math.random() * 0.24;
      slot.pz = z + (Math.random() - 0.5) * 0.48;
      slot.vx = vx + (Math.random() - 0.5) * 2.2;
      slot.vy = Math.max(1.1, vy) + Math.random() * 1.4;
      slot.vz = vz + (Math.random() - 0.5) * 2.2;
      slot.yaw = Math.random() * Math.PI * 2;
      slot.scale = 1.05 + clamped * 1.15;
      slot.heat = clamped;
      tempColor.setHex(0xdbeafe);
      smokeMesh.setColorAt(idx, tempColor);
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    },

    setRainIntensity: (intensity, camPos, carVx = 0, carVz = 0) => {
      currentRainIntensity = Math.max(0, Math.min(1, intensity));
      rainCamX = camPos.x;
      rainCamY = camPos.y;
      rainCamZ = camPos.z;
      rainCarVx = carVx;
      rainCarVz = carVz;
      if (currentRainIntensity <= 0.04) {
        rainMesh.visible = false;
      } else {
        rainMesh.visible = true;
        rainMat.opacity = 0.18 + currentRainIntensity * 0.38;
      }
    },

    getActiveSparkCount: () => activeSparks,

    getTotalCollisionSparksEmitted: () => totalCollisionSparksEmitted,

    update: (dt: number, cameraPos?: THREE.Vector3) => {
      if (currentRainIntensity > 0.04 && rainMesh.visible) {
        const cx = cameraPos ? cameraPos.x : rainCamX;
        const cy = cameraPos ? cameraPos.y : rainCamY;
        const cz = cameraPos ? cameraPos.z : rainCamZ;
        const activeDrops = Math.max(18, Math.round(rainCapacity * currentRainIntensity));
        rainMesh.count = activeDrops;
        const tiltX = Math.max(-0.55, Math.min(0.55, -rainCarVz * 0.012));
        const tiltZ = Math.max(-0.55, Math.min(0.55, rainCarVx * 0.012));
        const streakLen = 0.75 + currentRainIntensity * 0.65 + Math.hypot(rainCarVx, rainCarVz) * 0.014;
        for (let i = 0; i < activeDrops; i++) {
          rainOffY[i] -= rainFallSpd[i] * dt;
          rainOffX[i] -= (rainCarVx * 0.28 - 2.4) * dt;
          rainOffZ[i] -= (rainCarVz * 0.28 + 1.5) * dt;
          if (rainOffY[i] < -3) rainOffY[i] += 20;
          if (rainOffX[i] < -22) rainOffX[i] += 44;
          else if (rainOffX[i] > 22) rainOffX[i] -= 44;
          if (rainOffZ[i] < -22) rainOffZ[i] += 44;
          else if (rainOffZ[i] > 22) rainOffZ[i] -= 44;

          dummy.position.set(cx + rainOffX[i], cy + rainOffY[i], cz + rainOffZ[i]);
          dummy.rotation.set(tiltX, 0, tiltZ);
          dummy.scale.set(1, streakLen, 1);
          dummy.updateMatrix();
          rainMesh.setMatrixAt(i, dummy.matrix);
        }
        rainMesh.instanceMatrix.needsUpdate = true;
      }

      if (activeSparks > 0) {
        let sparkDirty = false;
        let sparkColorDirty = false;
        for (let i = 0; i < sparkCapacity; i++) {
          const s = sparkSlots[i];
          if (!s.active) continue;
          sparkDirty = true;
          s.life += dt;
          if (s.life >= s.maxLife) {
            s.active = false;
            activeSparks--;
            dummy.position.set(0, -999, 0);
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            sparkMesh.setMatrixAt(i, dummy.matrix);
            continue;
          }
          const drag = Math.max(0, 1 - dt * 1.4);
          s.vx *= drag;
          s.vz *= drag;
          s.vy -= 14.2 * dt;
          s.px += s.vx * dt;
          s.py += s.vy * dt;
          s.pz += s.vz * dt;

          const floorY = s.groundY + 0.04;
          if (s.py < floorY && s.vy < 0) {
            s.py = floorY;
            s.vy = -s.vy * (0.42 + Math.random() * 0.24);
            s.vx = s.vx * 0.82 + (Math.random() - 0.5) * 2.4;
            s.vz = s.vz * 0.82 + (Math.random() - 0.5) * 2.4;
          }

          const t = s.life / s.maxLife;
          const fade = 1 - t;

          if (t < 0.28 && s.heat > 0.85) {
            tempColor.copy(colWhiteHot).lerp(colGoldHot, t / 0.28);
          } else {
            const coolT = Math.min(1, Math.max(0, (t - 0.25) / 0.75));
            tempColor.copy(colGoldHot).lerp(colEmberCool, coolT);
          }
          sparkMesh.setColorAt(i, tempColor);
          sparkColorDirty = true;

          const horizSpd = Math.hypot(s.vx, s.vz);
          const totalSpd = Math.hypot(horizSpd, s.vy);
          const velYaw = horizSpd > 0.1 ? Math.atan2(s.vx, s.vz) : s.yaw;
          const velPitch = horizSpd > 0.1 ? -Math.atan2(s.vy, horizSpd) : 0;
          const streakStretch = Math.min(2.8, 0.75 + totalSpd * 0.052);

          dummy.position.set(s.px, s.py, s.pz);
          dummy.rotation.set(velPitch, velYaw, 0);
          dummy.scale.set(
            s.scale * (0.45 + fade * 0.65),
            s.scale * (0.45 + fade * 0.65),
            s.scale * streakStretch * (0.45 + fade * 0.75)
          );
          dummy.updateMatrix();
          sparkMesh.setMatrixAt(i, dummy.matrix);
        }
        if (sparkDirty) {
          sparkMesh.instanceMatrix.needsUpdate = true;
        }
        if (sparkColorDirty && sparkMesh.instanceColor) {
          sparkMesh.instanceColor.needsUpdate = true;
        }
      }

      if (activeFlashes > 0) {
        let flashDirty = false;
        for (let i = 0; i < flashCapacity; i++) {
          const f = flashSlots[i];
          if (!f.active) continue;
          flashDirty = true;
          f.life += dt;
          if (f.life >= f.maxLife) {
            f.active = false;
            activeFlashes--;
            dummy.position.set(0, -999, 0);
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            flashMesh.setMatrixAt(i, dummy.matrix);
            continue;
          }
          f.px += f.vx * dt;
          f.py += f.vy * dt;
          f.pz += f.vz * dt;
          const t = f.life / f.maxLife;
          const pulse = Math.sin(t * Math.PI);
          const sc = f.scale * (0.45 + pulse * 1.15) * (1 - t * 0.55);
          dummy.position.set(f.px, f.py, f.pz);
          dummy.rotation.set(f.life * 8, f.yaw + f.life * 10, f.life * 6);
          dummy.scale.setScalar(Math.max(0.01, sc));
          dummy.updateMatrix();
          flashMesh.setMatrixAt(i, dummy.matrix);
        }
        if (flashDirty) {
          flashMesh.instanceMatrix.needsUpdate = true;
        }
      }

      if (activeSmoke > 0) {
        let smokeDirty = false;
        for (let i = 0; i < smokeCapacity; i++) {
          const sm = smokeSlots[i];
          if (!sm.active) continue;
          smokeDirty = true;
          sm.life += dt;
          if (sm.life >= sm.maxLife) {
            sm.active = false;
            activeSmoke--;
            dummy.position.set(0, -999, 0);
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            smokeMesh.setMatrixAt(i, dummy.matrix);
            continue;
          }
          const t = sm.life / sm.maxLife;
          // Aerodynamic wake drag + buoyant upward expansion + subtle turbulent swirl
          const drag = 1 - Math.min(0.88, dt * 2.8);
          sm.vx *= drag;
          sm.vz *= drag;
          sm.vy = sm.vy * (1 - Math.min(0.5, dt * 0.9)) + 0.35 * dt;
          const curl = Math.sin(sm.life * 6.5 + sm.yaw) * 0.45 * dt;
          sm.px += sm.vx * dt + curl;
          sm.py += sm.vy * dt;
          sm.pz += sm.vz * dt - curl * 0.7;

          // Billows out smoothly and shrinks smoothly at tail of lifetime so fade feels volumetric
          const billowScale = (0.45 + Math.pow(t, 0.72) * 2.35) * (1 - t * t * t * 0.78) * sm.scale;
          dummy.position.set(sm.px, sm.py, sm.pz);
          if (smokeSprite && cameraPos) {
            dummy.lookAt(cameraPos);
            dummy.rotateZ(sm.yaw + sm.life * 0.85);
          } else {
            dummy.rotation.set(0, sm.yaw + sm.life * 1.4, 0);
          }
          dummy.scale.setScalar(Math.max(0.01, billowScale));
          dummy.updateMatrix();
          smokeMesh.setMatrixAt(i, dummy.matrix);
        }
        if (smokeDirty) {
          smokeMesh.instanceMatrix.needsUpdate = true;
        }
      }

      if (activeDust > 0) {
        let dustDirty = false;
        for (let i = 0; i < dustCapacity; i++) {
          const d = dustSlots[i];
          if (!d.active) continue;
          dustDirty = true;
          d.life += dt;
          if (d.life >= d.maxLife) {
            d.active = false;
            activeDust--;
            dummy.position.set(0, -999, 0);
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            dustMesh.setMatrixAt(i, dummy.matrix);
            continue;
          }
          const t = d.life / d.maxLife;
          d.vx *= 1 - Math.min(0.9, dt * 2.2);
          d.vz *= 1 - Math.min(0.9, dt * 2.2);
          d.py += d.vy * dt;
          d.px += d.vx * dt;
          d.pz += d.vz * dt;
          const grow = (0.55 + t * 1.65) * (1 - t * t * 0.72) * d.scale;
          dummy.position.set(d.px, d.py, d.pz);
          if (smokeSprite && cameraPos) {
            dummy.lookAt(cameraPos);
            dummy.rotateZ(d.yaw + d.life * 1.1);
          } else {
            dummy.rotation.set(0, d.yaw + d.life * 2, 0);
          }
          dummy.scale.setScalar(Math.max(0.01, grow));
          dummy.updateMatrix();
          dustMesh.setMatrixAt(i, dummy.matrix);
        }
        if (dustDirty) {
          dustMesh.instanceMatrix.needsUpdate = true;
        }
      }

      if (activeDebris > 0) {
        let debrisDirty = false;
        for (let i = 0; i < debrisCapacity; i++) {
          const b = debrisSlots[i];
          if (!b.active) continue;
          debrisDirty = true;
          b.life += dt;
          if (b.life >= b.maxLife) {
            b.active = false;
            activeDebris--;
            dummy.position.set(0, -999, 0);
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            debrisMesh.setMatrixAt(i, dummy.matrix);
            continue;
          }
          b.vy -= 14.5 * dt;
          b.px += b.vx * dt;
          b.py += b.vy * dt;
          b.pz += b.vz * dt;
          const floorY = b.groundY + 0.05;
          if (b.py < floorY && b.vy < 0) {
            b.py = floorY;
            b.vy = -b.vy * 0.42;
            b.vx *= 0.72;
            b.vz *= 0.72;
          }
          const fade = 1 - Math.pow(b.life / b.maxLife, 2);
          dummy.position.set(b.px, b.py, b.pz);
          dummy.rotation.set(b.life * 11.5 + b.yaw, b.yaw + b.life * 8.2, b.life * 14.0);
          dummy.scale.setScalar(Math.max(0.01, b.scale * fade));
          dummy.updateMatrix();
          debrisMesh.setMatrixAt(i, dummy.matrix);
        }
        if (debrisDirty) {
          debrisMesh.instanceMatrix.needsUpdate = true;
        }
      }

      if (activeWheels > 0) {
        let wheelDirty = false;
        for (let i = 0; i < wheelCapacity; i++) {
          const w = wheelSlots[i];
          if (!w.active) continue;
          wheelDirty = true;
          w.life += dt;
          if (w.life >= w.maxLife) {
            w.active = false;
            activeWheels--;
            dummy.position.set(0, -999, 0);
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            wheelMesh.setMatrixAt(i, dummy.matrix);
            rimMesh.setMatrixAt(i, dummy.matrix);
            continue;
          }
          w.vy -= 16.5 * dt;
          w.px += w.vx * dt;
          w.py += w.vy * dt;
          w.pz += w.vz * dt;
          const floorY = w.groundY + 0.355;
          if (w.py < floorY && w.vy < 0) {
            w.py = floorY;
            w.vy = -w.vy * 0.64;
            w.vx *= 0.86;
            w.vz *= 0.86;
          }
          dummy.position.set(w.px, w.py, w.pz);
          dummy.rotation.set(w.life * 16.5, w.yaw + w.life * 4.2, Math.sin(w.life * 9.0) * 0.65);
          dummy.scale.setScalar(w.scale);
          dummy.updateMatrix();
          wheelMesh.setMatrixAt(i, dummy.matrix);
          rimMesh.setMatrixAt(i, dummy.matrix);
        }
        if (wheelDirty) {
          wheelMesh.instanceMatrix.needsUpdate = true;
          rimMesh.instanceMatrix.needsUpdate = true;
        }
      }
    },

    clear: hideAll,

    dispose: () => {
      scene.remove(sparkMesh, flashMesh, smokeMesh, dustMesh, debrisMesh, wheelMesh, rimMesh, rainMesh);
      if (skidMesh) scene.remove(skidMesh);
      sparkGeo.dispose();
      sparkMat.dispose();
      flashGeo.dispose();
      flashMat.dispose();
      smokeGeo.dispose();
      smokeMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
      wheelGeo.dispose();
      wheelMat.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      skidGeo?.dispose();
      skidMat?.dispose();
    },
  };
}
