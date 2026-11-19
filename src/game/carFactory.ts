import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CarLivery } from './liveries';
import type { ProceduralTextureSet } from './textures';

export type CarSeries = 'f4' | 'f3' | 'f2' | 'f1';

export interface CarSeriesSpec {
  id: CarSeries;
  label: string;
  title: string;
  specs: string;
  bodyScale: [number, number, number];
  wheelTrackScale: number;
  wheelScale: [number, number, number];
  hasHalo: boolean;
  hasDrs: boolean;
}

export const CAR_SERIES_SPECS: Record<CarSeries, CarSeriesSpec> = {
  f4: {
    id: 'f4',
    label: 'F4',
    title: 'Formula 4',
    specs: '180 hp · Narrow Chassis · Open Roll Hoop',
    bodyScale: [0.76, 0.86, 0.78],
    wheelTrackScale: 0.78,
    wheelScale: [0.80, 0.84, 0.84],
    hasHalo: false,
    hasDrs: false,
  },
  f3: {
    id: 'f3',
    label: 'F3',
    title: 'Formula 3',
    specs: '380 hp · Slim Sidepods · Halo + DRS',
    bodyScale: [0.84, 0.92, 0.86],
    wheelTrackScale: 0.85,
    wheelScale: [0.88, 0.90, 0.90],
    hasHalo: true,
    hasDrs: true,
  },
  f2: {
    id: 'f2',
    label: 'F2',
    title: 'Formula 2',
    specs: '620 hp · Stepped Aero · Halo + DRS',
    bodyScale: [0.92, 0.96, 0.93],
    wheelTrackScale: 0.92,
    wheelScale: [0.94, 0.95, 0.95],
    hasHalo: true,
    hasDrs: true,
  },
  f1: {
    id: 'f1',
    label: 'F1',
    title: 'Formula 1 (2026)',
    specs: '~1000 hp · Wide Footprint · Active Aero',
    bodyScale: [1.0, 1.0, 1.0],
    wheelTrackScale: 1.0,
    wheelScale: [1.0, 1.0, 1.0],
    hasHalo: true,
    hasDrs: true,
  },
};

export const CAR_SERIES_LIST: CarSeriesSpec[] = [
  CAR_SERIES_SPECS.f4,
  CAR_SERIES_SPECS.f3,
  CAR_SERIES_SPECS.f2,
  CAR_SERIES_SPECS.f1,
];

export interface WheelRig {
  steerPivot: THREE.Object3D;
  spinNode: THREE.Object3D;
  isFront: boolean;
  baseY: number;
  radius: number;
  phase: number;
}

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: WheelRig[];
  rearFlap: THREE.Object3D | null;
  frontWing: THREE.Object3D | null;
  driverHead: THREE.Object3D | null;
  steeringWheel: THREE.Object3D | null;
  rainLightMat: THREE.MeshStandardMaterial | null;
  brakeGlowMat: THREE.MeshStandardMaterial | null;
  exhaustGlowMat: THREE.MeshStandardMaterial | null;
  bodyMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  secondaryMat: THREE.MeshStandardMaterial | null;
  accentMat: THREE.MeshStandardMaterial | null;
  markingMat: THREE.MeshStandardMaterial | null;
  shadowDisc: THREE.Mesh;
  series: CarSeries;
  isRealModel: boolean;
  dispose: () => void;
}

let cachedTemplatePromise: Promise<THREE.Group | null> | null = null;

export function preloadF1CarModel(): Promise<THREE.Group | null> {
  if (cachedTemplatePromise) return cachedTemplatePromise;
  const loader = new GLTFLoader();
  cachedTemplatePromise = new Promise((resolve) => {
    loader.load(
      '/models/f1_car.glb',
      (gltf) => {
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        console.warn('Failed to load /models/f1_car.glb, falling back:', err);
        resolve(null);
      }
    );
  });
  return cachedTemplatePromise;
}

function createContactShadowMesh(
  textures: ProceduralTextureSet,
  series: CarSeries
): THREE.Mesh {
  const spec = CAR_SERIES_SPECS[series];
  const geo = new THREE.PlaneGeometry(2.35 * spec.bodyScale[0], 5.35 * spec.bodyScale[2]);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0.02, 0.1);
  mesh.renderOrder = 2;
  return mesh;
}

function upgradeCarMaterial(
  origMat: THREE.Material,
  livery: CarLivery,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): THREE.Material {
  const name = (origMat.name || '').toLowerCase();

  if (name === 'body') {
    if (isSoftwareGl) {
      return new THREE.MeshStandardMaterial({
        name: 'body',
        color: livery.bodyColor,
        roughness: 0.24,
        metalness: 0.38,
        envMapIntensity: 1.25,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      name: 'body',
      color: livery.bodyColor,
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.4,
    });
  }

  if (name === 'secondary') {
    return new THREE.MeshStandardMaterial({
      name: 'secondary',
      color: livery.secondaryColor,
      roughness: 0.32,
      metalness: 0.28,
      envMapIntensity: 1.1,
    });
  }

  if (name === 'accent') {
    return new THREE.MeshStandardMaterial({
      name: 'accent',
      color: livery.accentColor,
      roughness: 0.25,
      metalness: 0.2,
      envMapIntensity: 1.15,
    });
  }

  if (name === 'carbon') {
    return new THREE.MeshStandardMaterial({
      name: 'carbon',
      color: 0x1a1e24,
      roughness: 0.42,
      metalness: 0.18,
      bumpMap: textures.carbonBump,
      bumpScale: 0.008,
      envMapIntensity: 0.95,
    });
  }

  if (name === 'tire') {
    return new THREE.MeshStandardMaterial({
      name: 'tire',
      color: 0x15171a,
      roughness: 0.88,
      metalness: 0.04,
      bumpMap: textures.tireBump,
      bumpScale: 0.012,
      envMapIntensity: 0.45,
    });
  }

  if (name === 'rim') {
    return new THREE.MeshStandardMaterial({
      name: 'rim',
      color: 0x262b33,
      roughness: 0.28,
      metalness: 0.85,
      envMapIntensity: 1.3,
    });
  }

  if (name === 'metal') {
    return new THREE.MeshStandardMaterial({
      name: 'metal',
      color: 0xaeb6c2,
      roughness: 0.24,
      metalness: 0.92,
      envMapIntensity: 1.4,
    });
  }

  if (name === 'glass') {
    return new THREE.MeshStandardMaterial({
      name: 'glass',
      color: 0x121923,
      roughness: 0.08,
      metalness: 0.45,
      transparent: true,
      opacity: 0.72,
      envMapIntensity: 1.5,
    });
  }

  if (name === 'marking') {
    return new THREE.MeshStandardMaterial({
      name: 'marking',
      color: livery.accentColor,
      roughness: 0.35,
      metalness: 0.1,
    });
  }

  if (name === 'interior') {
    return new THREE.MeshStandardMaterial({
      name: 'interior',
      color: 0x121418,
      roughness: 0.75,
      metalness: 0.05,
    });
  }

  return origMat.clone();
}

export function applyLiveryToCarRig(rig: CarRig, livery: CarLivery): void {
  if (rig.bodyMat) rig.bodyMat.color.setHex(livery.bodyColor);
  if (rig.secondaryMat) rig.secondaryMat.color.setHex(livery.secondaryColor);
  if (rig.accentMat) rig.accentMat.color.setHex(livery.accentColor);
  if (rig.markingMat) rig.markingMat.color.setHex(livery.accentColor);
}

/**
 * Tailors the real GLB open-wheeler chassis into F1 / F2 / F3 / F4 visual silhouettes:
 * - F1: full width, multi-element wings, wide tyres, Halo, active DRS flap
 * - F2: stepped-down width & wheelbase, slightly slimmer wings & tyres, Halo
 * - F3: compact chassis, narrower sidepods & wings, Halo
 * - F4: smallest/simplest — compact track, open cockpit roll hoop (Halo hidden), simplified wing scale
 */
function applySeriesSculpting(model: THREE.Group, series: CarSeries): void {
  const spec = CAR_SERIES_SPECS[series];
  model.scale.set(spec.bodyScale[0], spec.bodyScale[1], spec.bodyScale[2]);

  const halo = model.getObjectByName('Halo');
  if (halo) {
    halo.visible = spec.hasHalo;
  }

  const frontWing = model.getObjectByName('FrontWing');
  if (frontWing) {
    if (series === 'f4') {
      frontWing.scale.set(0.82, 0.78, 0.72);
    } else if (series === 'f3') {
      frontWing.scale.set(0.88, 0.85, 0.82);
    } else if (series === 'f2') {
      frontWing.scale.set(0.94, 0.92, 0.90);
    }
  }

  const rearWing = model.getObjectByName('RearWing');
  if (rearWing) {
    if (series === 'f4') {
      rearWing.scale.set(0.80, 0.84, 0.72);
    } else if (series === 'f3') {
      rearWing.scale.set(0.86, 0.90, 0.82);
    } else if (series === 'f2') {
      rearWing.scale.set(0.92, 0.95, 0.90);
    }
  }

  const sidepods = model.getObjectByName('Sidepods');
  if (sidepods) {
    if (series === 'f4') {
      sidepods.scale.set(0.76, 0.86, 0.88);
    } else if (series === 'f3') {
      sidepods.scale.set(0.84, 0.90, 0.92);
    }
  }

  const floor = model.getObjectByName('Floor');
  if (floor) {
    if (series === 'f4') {
      floor.scale.set(0.76, 1.0, 0.92);
    } else if (series === 'f3') {
      floor.scale.set(0.85, 1.0, 0.95);
    }
  }
}

export function buildRealCarRig(
  template: THREE.Group,
  livery: CarLivery,
  textures: ProceduralTextureSet,
  castShadow: boolean,
  isSoftwareGl: boolean,
  series: CarSeries = 'f1'
): CarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const model = SkeletonUtils.clone(template) as THREE.Group;
  applySeriesSculpting(model, series);
  bodyGroup.add(model);

  const spec = CAR_SERIES_SPECS[series];
  const matCache = new Map<string, THREE.Material>();
  let rearFlap: THREE.Object3D | null = null;
  const frontWing: THREE.Object3D | null = model.getObjectByName('FrontWing') ?? null;
  const driverHead: THREE.Object3D | null =
    model.getObjectByName('DriverHelmet') ?? model.getObjectByName('Helmet') ?? null;
  const steeringWheel: THREE.Object3D | null =
    model.getObjectByName('SteeringWheel') ?? null;
  let bodyMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  let secondaryMat: THREE.MeshStandardMaterial | null = null;
  let accentMat: THREE.MeshStandardMaterial | null = null;
  let markingMat: THREE.MeshStandardMaterial | null = null;

  model.traverse((obj) => {
    if (obj.name === 'RearFlap') {
      rearFlap = spec.hasDrs ? obj : null;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = castShadow && !isSoftwareGl;
      mesh.receiveShadow = false;
      if (mesh.material && !Array.isArray(mesh.material)) {
        const key = mesh.material.name || mesh.material.uuid;
        let upgraded = matCache.get(key);
        if (!upgraded) {
          upgraded = upgradeCarMaterial(mesh.material, livery, textures, isSoftwareGl);
          matCache.set(key, upgraded);
          const lower = key.toLowerCase();
          if (lower === 'body') bodyMat = upgraded as THREE.MeshStandardMaterial;
          else if (lower === 'secondary') secondaryMat = upgraded as THREE.MeshStandardMaterial;
          else if (lower === 'accent') accentMat = upgraded as THREE.MeshStandardMaterial;
          else if (lower === 'marking') markingMat = upgraded as THREE.MeshStandardMaterial;
        }
        mesh.material = upgraded;
      }
    }
  });

  // Add simple tubular F4 roll hoop when Halo is omitted on F4
  const extraDisposables: Array<{ dispose: () => void }> = [];
  if (series === 'f4') {
    const hoopGeo = new THREE.TorusGeometry(0.18, 0.032, 8, 16, Math.PI);
    const hoopMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, metalness: 0.7, roughness: 0.35 });
    const hoop = new THREE.Mesh(hoopGeo, hoopMat);
    hoop.position.set(0, 0.74, -0.18);
    model.add(hoop);
    extraDisposables.push(hoopGeo, hoopMat);
  }

  // Wrap each of the 4 wheel nodes in an orthogonal steerPivot -> spinNode hierarchy
  const wheelSpecs = [
    { name: 'FrontLeftWheel', isFront: true, radius: 0.3525 * spec.wheelScale[1] },
    { name: 'FrontRightWheel', isFront: true, radius: 0.3525 * spec.wheelScale[1] },
    { name: 'RearLeftWheel', isFront: false, radius: 0.355 * spec.wheelScale[1] },
    { name: 'RearRightWheel', isFront: false, radius: 0.355 * spec.wheelScale[1] },
  ];

  const wheels: WheelRig[] = [];
  for (let i = 0; i < wheelSpecs.length; i++) {
    const wSpec = wheelSpecs[i];
    const wheelNode = model.getObjectByName(wSpec.name);
    if (!wheelNode || !wheelNode.parent) continue;

    const parent = wheelNode.parent;
    const steerPivot = new THREE.Group();
    steerPivot.name = `SteerPivot_${wSpec.name}`;
    steerPivot.position.copy(wheelNode.position);
    wheelNode.position.set(0, 0, 0);

    // Adjust narrower wheel profile for junior categories (F4/F3/F2)
    if (series !== 'f1') {
      wheelNode.scale.set(
        spec.wheelScale[0] / spec.bodyScale[0],
        spec.wheelScale[1] / spec.bodyScale[1],
        spec.wheelScale[2] / spec.bodyScale[2]
      );
    }

    parent.remove(wheelNode);
    steerPivot.add(wheelNode);
    parent.add(steerPivot);

    wheels.push({
      steerPivot,
      spinNode: wheelNode,
      isFront: wSpec.isFront,
      baseY: steerPivot.position.y,
      radius: wSpec.radius,
      phase: i * 1.57,
    });
  }

  // Glowing carbon brake rotors tucked inside wheel hubs
  const rotorGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.03, 14);
  rotorGeo.rotateZ(Math.PI / 2);
  const brakeGlowMat = new THREE.MeshStandardMaterial({
    color: 0x26120c,
    emissive: 0xff4500,
    emissiveIntensity: 0,
    roughness: 0.45,
    metalness: 0.5,
  });
  extraDisposables.push(rotorGeo, brakeGlowMat);
  for (let i = 0; i < wheels.length; i++) {
    const rotor = new THREE.Mesh(rotorGeo, brakeGlowMat);
    const sideInward = wheels[i].steerPivot.position.x > 0 ? -0.06 : 0.06;
    rotor.position.set(sideInward, 0, 0);
    wheels[i].steerPivot.add(rotor);
  }

  // FIA rear rain/ERS light on rear crash structure (-Z)
  const rainLightGeo = new THREE.BoxGeometry(0.08, 0.11, 0.04);
  const rainLightMat = new THREE.MeshStandardMaterial({
    color: 0x330000,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.5,
    roughness: 0.3,
  });
  const rainLight = new THREE.Mesh(rainLightGeo, rainLightMat);
  rainLight.position.set(0, 0.34 * spec.bodyScale[1], -2.35 * spec.bodyScale[2]);
  bodyGroup.add(rainLight);
  extraDisposables.push(rainLightGeo, rainLightMat);

  // Rear central turbo exhaust pipe with dynamic afterburner/overrun glow
  const exhaustGeo = new THREE.CylinderGeometry(0.058, 0.064, 0.14, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustGlowMat = new THREE.MeshStandardMaterial({
    color: 0x1e2229,
    emissive: 0xff6a1a,
    emissiveIntensity: 0,
    roughness: 0.35,
    metalness: 0.78,
  });
  const exhaustMesh = new THREE.Mesh(exhaustGeo, exhaustGlowMat);
  exhaustMesh.position.set(0, 0.52 * spec.bodyScale[1], -2.26 * spec.bodyScale[2]);
  bodyGroup.add(exhaustMesh);
  extraDisposables.push(exhaustGeo, exhaustGlowMat);

  // Animated 3D Driver Helmet inside cockpit if not already present in GLB
  let resolvedDriverHead: THREE.Object3D | null = driverHead;
  if (!resolvedDriverHead) {
    const helmetGroup = new THREE.Group();
    helmetGroup.position.set(0, 0.64 * spec.bodyScale[1], -0.08 * spec.bodyScale[2]);
    const shellGeo = new THREE.SphereGeometry(0.135, 14, 12);
    const shellMat = new THREE.MeshStandardMaterial({
      color: livery.accentColor,
      roughness: 0.18,
      metalness: 0.35,
    });
    const shell = new THREE.Mesh(shellGeo, shellMat);
    shell.scale.set(0.92, 0.96, 1.08);
    const visorGeo = new THREE.CylinderGeometry(0.128, 0.128, 0.065, 12, 1, false, -0.85, 1.7);
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x090d14,
      emissive: 0x102542,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.85,
    });
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.01, 0.02);
    helmetGroup.add(shell, visor);
    bodyGroup.add(helmetGroup);
    resolvedDriverHead = helmetGroup;
    extraDisposables.push(shellGeo, shellMat, visorGeo, visorMat);
  }

  const shadowDisc = createContactShadowMesh(textures, series);
  root.add(shadowDisc);
  extraDisposables.push(shadowDisc.geometry, shadowDisc.material as THREE.Material);

  return {
    root,
    bodyGroup,
    wheels,
    rearFlap,
    frontWing,
    driverHead: resolvedDriverHead,
    steeringWheel,
    rainLightMat,
    brakeGlowMat,
    exhaustGlowMat,
    bodyMat,
    secondaryMat,
    accentMat,
    markingMat,
    shadowDisc,
    series,
    isRealModel: true,
    dispose: () => {
      matCache.forEach((m) => m.dispose());
      extraDisposables.forEach((d) => d.dispose());
    },
  };
}

export function buildFallbackCarRig(
  livery: CarLivery,
  textures: ProceduralTextureSet,
  castShadow: boolean,
  isSoftwareGl: boolean,
  series: CarSeries = 'f1'
): CarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const spec = CAR_SERIES_SPECS[series];
  bodyGroup.scale.set(spec.bodyScale[0], spec.bodyScale[1], spec.bodyScale[2]);

  const paintMat = new THREE.MeshStandardMaterial({
    color: livery.bodyColor,
    roughness: 0.25,
    metalness: 0.35,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: livery.secondaryColor,
    roughness: 0.35,
    metalness: 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: livery.accentColor,
    roughness: 0.28,
    metalness: 0.2,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1b1f25,
    roughness: 0.45,
    metalness: 0.15,
    bumpMap: textures.carbonBump,
    bumpScale: 0.008,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    roughness: 0.9,
  });

  const floorGeo = new THREE.BoxGeometry(1.78, 0.08, 4.6);
  const floor = new THREE.Mesh(floorGeo, carbonMat);
  floor.position.set(0, 0.16, 0.05);
  floor.castShadow = castShadow && !isSoftwareGl;
  bodyGroup.add(floor);

  const tubGeo = new THREE.BoxGeometry(0.75, 0.44, 2.9);
  const tub = new THREE.Mesh(tubGeo, paintMat);
  tub.position.set(0, 0.42, 0.2);
  tub.castShadow = castShadow && !isSoftwareGl;
  bodyGroup.add(tub);

  const noseGeo = new THREE.BoxGeometry(0.42, 0.25, 1.5);
  const nose = new THREE.Mesh(noseGeo, paintMat);
  nose.position.set(0, 0.34, 1.85);
  nose.rotation.x = 0.08;
  bodyGroup.add(nose);

  const frontWingGeo = new THREE.BoxGeometry(series === 'f4' ? 1.48 : 1.84, 0.07, 0.5);
  const frontWing = new THREE.Mesh(frontWingGeo, accentMat);
  frontWing.position.set(0, 0.14, 2.45);
  bodyGroup.add(frontWing);

  const rearWingGeo = new THREE.BoxGeometry(series === 'f4' ? 0.88 : 1.1, 0.08, 0.38);
  const rearWing = new THREE.Mesh(rearWingGeo, secondaryMat);
  rearWing.position.set(0, 0.96, -2.15);
  bodyGroup.add(rearWing);

  const wheels: WheelRig[] = [];
  const wheelCoords: Array<[number, number, number, boolean]> = [
    [-0.8, 0.35, 1.7, true],
    [0.8, 0.35, 1.7, true],
    [-0.75, 0.355, -1.7, false],
    [0.75, 0.355, -1.7, false],
  ];
  const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.32, 16);
  tireGeo.rotateZ(Math.PI / 2);

  wheelCoords.forEach(([wx, wy, wz, isFront], i) => {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, wy, wz);
    const spinNode = new THREE.Mesh(tireGeo, tireMat);
    spinNode.castShadow = castShadow && !isSoftwareGl;
    steerPivot.add(spinNode);
    bodyGroup.add(steerPivot);
    wheels.push({
      steerPivot,
      spinNode,
      isFront,
      baseY: wy,
      radius: 0.35,
      phase: i * 1.57,
    });
  });

  const shadowDisc = createContactShadowMesh(textures, series);
  root.add(shadowDisc);

  return {
    root,
    bodyGroup,
    wheels,
    rearFlap: spec.hasDrs ? rearWing : null,
    frontWing,
    driverHead: null,
    steeringWheel: null,
    rainLightMat: null,
    brakeGlowMat: null,
    exhaustGlowMat: null,
    bodyMat: paintMat,
    secondaryMat,
    accentMat,
    markingMat: accentMat,
    shadowDisc,
    series,
    isRealModel: false,
    dispose: () => {
      [floorGeo, tubGeo, noseGeo, frontWingGeo, rearWingGeo, tireGeo, shadowDisc.geometry].forEach((g) =>
        g.dispose()
      );
      [paintMat, secondaryMat, accentMat, carbonMat, tireMat, shadowDisc.material as THREE.Material].forEach(
        (m) => m.dispose()
      );
    },
  };
}

export function updateCarRigAnimation(
  rig: CarRig,
  speedMs: number,
  steerAngle: number,
  aLong: number,
  aLat: number,
  drsActive: boolean,
  braking: boolean,
  roughSurface: boolean,
  dt: number,
  elapsed: number,
  brakeGlow = 0,
  frontWingDamage = 0,
  impactJolt = 0,
  detachedWheels?: [boolean, boolean, boolean, boolean]
): void {
  const absSpeed = Math.abs(speedMs);
  const flDetached = detachedWheels?.[0] ?? false;
  const frDetached = detachedWheels?.[1] ?? false;
  const anyWheelDetached = flDetached || frDetached || (detachedWheels?.[2] ?? false) || (detachedWheels?.[3] ?? false);

  for (let i = 0; i < rig.wheels.length; i++) {
    const w = rig.wheels[i];
    const isDetached = detachedWheels?.[i] ?? false;
    w.steerPivot.visible = !isDetached;
    if (isDetached) continue;

    w.spinNode.rotation.x += (speedMs * dt) / w.radius;
    if (w.isFront) {
      w.steerPivot.rotation.y = steerAngle;
    }
    // Dynamic suspension compression under cornering load + high-speed downforce + kerb/crash vibration
    const sideSign = w.steerPivot.position.x >= 0 ? 1 : -1;
    const rollDeflection = Math.max(-0.016, Math.min(0.016, aLat * 0.00055 * sideSign));
    const aeroSquat = -Math.min(0.014, (absSpeed / 95) * (absSpeed / 95) * 0.014);
    const vib =
      (roughSurface && absSpeed > 4) || impactJolt > 0.1
        ? Math.sin(elapsed * 38 + w.phase) *
          (0.022 * Math.min(1, absSpeed / 38) + impactJolt * 0.032)
        : 0;
    const targetY = w.baseY + rollDeflection + aeroSquat + vib;
    w.steerPivot.position.y += (targetY - w.steerPivot.position.y) * Math.min(1, dt * 18);
  }

  // Expressive chassis pitch (dive under braking, squat on launch, drop onto broken axle when wheel detaches)
  const joltPitch = impactJolt > 0.05 ? Math.sin(elapsed * 45) * impactJolt * 0.045 : 0;
  const joltRoll = impactJolt > 0.05 ? Math.cos(elapsed * 52) * impactJolt * 0.055 : 0;
  const brokenPitchOffset = flDetached || frDetached ? 0.055 : 0;
  const brokenRollOffset = (frDetached ? -0.075 : 0) + (flDetached ? 0.075 : 0);
  const targetBodyY = anyWheelDetached ? -0.095 : 0;
  const targetPitch = Math.max(-0.048, Math.min(0.048, -aLong * 0.0016)) + joltPitch + brokenPitchOffset;
  const targetRoll = Math.max(-0.055, Math.min(0.055, -aLat * 0.0015)) + joltRoll + brokenRollOffset;
  const damp = Math.min(1, dt * 12);
  rig.bodyGroup.position.y += (targetBodyY - rig.bodyGroup.position.y) * damp;
  rig.bodyGroup.rotation.x += (targetPitch - rig.bodyGroup.rotation.x) * damp;
  rig.bodyGroup.rotation.z += (targetRoll - rig.bodyGroup.rotation.z) * damp;

  // Driver helmet leans into corners, turns toward the apex, and jolts under collision G-load
  if (rig.driverHead) {
    const headYaw = Math.max(-0.38, Math.min(0.38, steerAngle * 1.15));
    const headRoll = Math.max(-0.24, Math.min(0.24, steerAngle * 0.45 - aLat * 0.004)) + joltRoll * 1.6;
    const headPitch = Math.max(-0.18, Math.min(0.18, -aLong * 0.003)) + joltPitch * 1.8;
    rig.driverHead.rotation.y += (headYaw - rig.driverHead.rotation.y) * damp;
    rig.driverHead.rotation.z += (headRoll - rig.driverHead.rotation.z) * damp;
    rig.driverHead.rotation.x += (headPitch - rig.driverHead.rotation.x) * damp;
  }

  if (rig.steeringWheel) {
    rig.steeringWheel.rotation.z = -steerAngle * 3.2;
  }

  if (rig.frontWing) {
    // Subtle aero flex at 250+ km/h + visible tilt/flutter when front wing is damaged in a crash
    const aeroFlex = Math.min(0.035, (absSpeed / 92) * (absSpeed / 92) * 0.035);
    const dmgDroop = frontWingDamage * 0.085;
    const dmgTiltZ =
      frontWingDamage > 0.1
        ? frontWingDamage * 0.095 +
          Math.sin(elapsed * 44) * frontWingDamage * 0.018 * Math.min(1, absSpeed / 35)
        : 0;
    rig.frontWing.rotation.x += (aeroFlex + dmgDroop - rig.frontWing.rotation.x) * damp;
    rig.frontWing.rotation.z += (dmgTiltZ - rig.frontWing.rotation.z) * damp;
  }

  if (rig.rearFlap) {
    const targetFlap = drsActive ? -0.48 : 0;
    rig.rearFlap.rotation.x += (targetFlap - rig.rearFlap.rotation.x) * Math.min(1, dt * 15);
  }

  if (rig.rainLightMat) {
    if (braking) {
      rig.rainLightMat.emissiveIntensity = 3.4;
    } else {
      rig.rainLightMat.emissiveIntensity = Math.sin(elapsed * 16) > 0 ? 1.8 : 0.25;
    }
  }

  if (rig.brakeGlowMat) {
    rig.brakeGlowMat.emissiveIntensity = brakeGlow * 3.8;
  }

  if (rig.exhaustGlowMat) {
    // Glow warm orange when decelerating from high speed (overrun flames) or under full-load power
    const overrunPulse =
      braking && absSpeed > 35
        ? 1.8 + Math.max(0, Math.sin(elapsed * 42)) * 2.2
        : absSpeed > 55
        ? 0.65
        : 0.1;
    rig.exhaustGlowMat.emissiveIntensity = overrunPulse;
  }
}
