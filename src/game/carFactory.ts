import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CarLivery } from './liveries';
import type { TireCompound } from './physics';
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

const TIRE_COMPOUND_RING_HEX: Record<TireCompound, number> = {
  soft: 0xef4444,
  medium: 0xfacc15,
  hard: 0xf8fafc,
};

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
  exhaustFlameMesh: THREE.Mesh | null;
  exhaustFlameMat: THREE.MeshBasicMaterial | null;
  vortexGroup: THREE.Group | null;
  vortexMat: THREE.MeshBasicMaterial | null;
  tireStripeMat: THREE.MeshStandardMaterial | null;
  bodyMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  secondaryMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  accentMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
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
  const geo = new THREE.PlaneGeometry(2.45 * spec.bodyScale[0], 5.45 * spec.bodyScale[2]);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.82,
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
        roughness: 0.22,
        metalness: 0.40,
        envMapIntensity: 1.35,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      name: 'body',
      color: livery.bodyColor,
      roughness: 0.19,
      metalness: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.95,
      envMapIntensity: 1.68,
    });
  }

  if (name === 'secondary') {
    if (isSoftwareGl) {
      return new THREE.MeshStandardMaterial({
        name: 'secondary',
        color: livery.secondaryColor,
        roughness: 0.30,
        metalness: 0.28,
        envMapIntensity: 1.15,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      name: 'secondary',
      color: livery.secondaryColor,
      roughness: 0.28,
      metalness: 0.32,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.42,
    });
  }

  if (name === 'accent') {
    if (isSoftwareGl) {
      return new THREE.MeshStandardMaterial({
        name: 'accent',
        color: livery.accentColor,
        roughness: 0.24,
        metalness: 0.22,
        envMapIntensity: 1.2,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      name: 'accent',
      color: livery.accentColor,
      roughness: 0.20,
      metalness: 0.26,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.48,
    });
  }

  if (name === 'carbon') {
    if (isSoftwareGl) {
      return new THREE.MeshStandardMaterial({
        name: 'carbon',
        color: 0xffffff,
        map: textures.carbonAlbedo,
        roughness: 0.42,
        metalness: 0.18,
        bumpMap: textures.carbonBump,
        bumpScale: 0.009,
        envMapIntensity: 1.0,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      name: 'carbon',
      color: 0xffffff,
      map: textures.carbonAlbedo,
      normalMap: textures.carbonNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.36,
      metalness: 0.20,
      clearcoat: 0.48,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.28,
    });
  }

  if (name === 'tire') {
    return new THREE.MeshStandardMaterial({
      name: 'tire',
      color: 0x14161a,
      roughness: 0.84,
      metalness: 0.05,
      normalMap: isSoftwareGl ? null : textures.tireNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      bumpMap: isSoftwareGl ? textures.tireBump : null,
      bumpScale: 0.012,
      envMapIntensity: 0.52,
    });
  }

  if (name === 'rim') {
    return new THREE.MeshStandardMaterial({
      name: 'rim',
      color: 0x2a303a,
      roughness: 0.24,
      metalness: 0.88,
      envMapIntensity: 1.55,
    });
  }

  if (name === 'metal') {
    return new THREE.MeshStandardMaterial({
      name: 'metal',
      color: 0xbac3cf,
      roughness: 0.18,
      metalness: 0.94,
      envMapIntensity: 1.68,
    });
  }

  if (name === 'glass') {
    if (isSoftwareGl) {
      return new THREE.MeshStandardMaterial({
        name: 'glass',
        color: 0x121923,
        roughness: 0.08,
        metalness: 0.45,
        transparent: true,
        opacity: 0.74,
        envMapIntensity: 1.5,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      name: 'glass',
      color: 0x0d1522,
      roughness: 0.05,
      metalness: 0.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.85,
      iridescenceIOR: 1.36,
      transparent: true,
      opacity: 0.78,
      envMapIntensity: 1.85,
    });
  }

  if (name === 'marking') {
    return new THREE.MeshStandardMaterial({
      name: 'marking',
      color: livery.accentColor,
      roughness: 0.30,
      metalness: 0.15,
      envMapIntensity: 1.15,
    });
  }

  if (name === 'interior') {
    return new THREE.MeshStandardMaterial({
      name: 'interior',
      color: 0x101318,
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

export function applyTireCompoundToCarRig(rig: CarRig, compound: TireCompound): void {
  if (!rig.tireStripeMat) return;
  const hex = TIRE_COMPOUND_RING_HEX[compound] ?? 0xef4444;
  rig.tireStripeMat.color.setHex(hex);
  rig.tireStripeMat.emissive.setHex(hex);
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
  series: CarSeries = 'f1',
  tireCompound: TireCompound = 'soft',
  enableVortices = false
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
  let secondaryMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  let accentMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  let markingMat: THREE.MeshStandardMaterial | null = null;

  model.traverse((obj) => {
    if (obj.name === 'RearFlap') {
      rearFlap = spec.hasDrs ? obj : null;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = castShadow && !isSoftwareGl;
      mesh.receiveShadow = !isSoftwareGl;
      if (mesh.material && !Array.isArray(mesh.material)) {
        const key = mesh.material.name || mesh.material.uuid;
        let upgraded = matCache.get(key);
        if (!upgraded) {
          upgraded = upgradeCarMaterial(mesh.material, livery, textures, isSoftwareGl);
          matCache.set(key, upgraded);
          const lower = key.toLowerCase();
          if (lower === 'body') bodyMat = upgraded as THREE.MeshPhysicalMaterial;
          else if (lower === 'secondary') secondaryMat = upgraded as THREE.MeshPhysicalMaterial;
          else if (lower === 'accent') accentMat = upgraded as THREE.MeshPhysicalMaterial;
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
    const hoopMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, metalness: 0.72, roughness: 0.32 });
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

  // Pirelli-style sidewall compound color stripe ring (Red=Soft, Yellow=Medium, White=Hard)
  const stripeHex = TIRE_COMPOUND_RING_HEX[tireCompound] ?? 0xef4444;
  const stripeGeo = new THREE.TorusGeometry(0.255, 0.013, 6, 28);
  stripeGeo.rotateY(Math.PI / 2);
  const tireStripeMat = new THREE.MeshStandardMaterial({
    color: stripeHex,
    emissive: stripeHex,
    emissiveIntensity: 0.35,
    roughness: 0.42,
    metalness: 0.08,
  });
  extraDisposables.push(stripeGeo, tireStripeMat);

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

    // Outer tire sidewall compound stripe ring
    const sideOutward = steerPivot.position.x >= 0 ? 0.162 : -0.162;
    const stripeMesh = new THREE.Mesh(stripeGeo, tireStripeMat);
    stripeMesh.position.set(sideOutward, 0, 0);
    wheelNode.add(stripeMesh);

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

  // Glowing HDR carbon brake rotors tucked inside wheel hubs
  const rotorGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.032, 16);
  rotorGeo.rotateZ(Math.PI / 2);
  const brakeGlowMat = new THREE.MeshStandardMaterial({
    color: 0x26120c,
    emissive: 0xff4500,
    emissiveIntensity: 0,
    roughness: 0.42,
    metalness: 0.5,
  });
  extraDisposables.push(rotorGeo, brakeGlowMat);
  for (let i = 0; i < wheels.length; i++) {
    const rotor = new THREE.Mesh(rotorGeo, brakeGlowMat);
    const sideInward = wheels[i].steerPivot.position.x > 0 ? -0.055 : 0.055;
    rotor.position.set(sideInward, 0, 0);
    wheels[i].steerPivot.add(rotor);
  }

  // FIA rear rain/ERS light on rear crash structure (-Z) tuned for HDR bloom
  const rainLightGeo = new THREE.BoxGeometry(0.085, 0.115, 0.045);
  const rainLightMat = new THREE.MeshStandardMaterial({
    color: 0x330000,
    emissive: 0xff1a1a,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  const rainLight = new THREE.Mesh(rainLightGeo, rainLightMat);
  rainLight.position.set(0, 0.34 * spec.bodyScale[1], -2.35 * spec.bodyScale[2]);
  bodyGroup.add(rainLight);
  extraDisposables.push(rainLightGeo, rainLightMat);

  // Rear central turbo exhaust pipe with dynamic afterburner/overrun glow + additive flame cone
  const exhaustGeo = new THREE.CylinderGeometry(0.058, 0.064, 0.14, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustGlowMat = new THREE.MeshStandardMaterial({
    color: 0x1e2229,
    emissive: 0xff6a1a,
    emissiveIntensity: 0,
    roughness: 0.32,
    metalness: 0.82,
  });
  const exhaustMesh = new THREE.Mesh(exhaustGeo, exhaustGlowMat);
  exhaustMesh.position.set(0, 0.52 * spec.bodyScale[1], -2.26 * spec.bodyScale[2]);
  bodyGroup.add(exhaustMesh);
  extraDisposables.push(exhaustGeo, exhaustGlowMat);

  const flameGeo = new THREE.ConeGeometry(0.055, 0.42, 10, 1, true);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.21);
  const exhaustFlameMat = new THREE.MeshBasicMaterial({
    color: 0xff9233,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const exhaustFlameMesh = new THREE.Mesh(flameGeo, exhaustFlameMat);
  exhaustFlameMesh.position.set(0, 0.52 * spec.bodyScale[1], -2.31 * spec.bodyScale[2]);
  exhaustFlameMesh.visible = false;
  bodyGroup.add(exhaustFlameMesh);
  extraDisposables.push(flameGeo, exhaustFlameMat);

  // High-speed rear wingtip condensation vortices (translucent additive aero trails at 240+ km/h)
  let vortexGroup: THREE.Group | null = null;
  let vortexMat: THREE.MeshBasicMaterial | null = null;
  if (enableVortices && !isSoftwareGl) {
    vortexGroup = new THREE.Group();
    const vortexGeo = new THREE.CylinderGeometry(0.008, 0.048, 2.35, 8, 1, true);
    vortexGeo.rotateX(Math.PI / 2);
    vortexGeo.translate(0, 0, -1.18);
    vortexMat = new THREE.MeshBasicMaterial({
      color: 0xdbeeff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wingHalfX = 0.54 * spec.bodyScale[0];
    const wingY = 0.94 * spec.bodyScale[1];
    const wingZ = -2.22 * spec.bodyScale[2];
    const vLeft = new THREE.Mesh(vortexGeo, vortexMat);
    vLeft.position.set(-wingHalfX, wingY, wingZ);
    const vRight = new THREE.Mesh(vortexGeo, vortexMat);
    vRight.position.set(wingHalfX, wingY, wingZ);
    vortexGroup.add(vLeft, vRight);
    vortexGroup.visible = false;
    bodyGroup.add(vortexGroup);
    extraDisposables.push(vortexGeo, vortexMat);
  }

  // Animated 3D Driver Helmet inside cockpit if not already present in GLB
  let resolvedDriverHead: THREE.Object3D | null = driverHead;
  if (!resolvedDriverHead) {
    const helmetGroup = new THREE.Group();
    helmetGroup.position.set(0, 0.64 * spec.bodyScale[1], -0.08 * spec.bodyScale[2]);
    const shellGeo = new THREE.SphereGeometry(0.135, 16, 14);
    const shellMat = isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: livery.accentColor,
          roughness: 0.16,
          metalness: 0.35,
        })
      : new THREE.MeshPhysicalMaterial({
          color: livery.accentColor,
          roughness: 0.12,
          metalness: 0.38,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.6,
        });
    const shell = new THREE.Mesh(shellGeo, shellMat);
    shell.scale.set(0.92, 0.96, 1.08);
    const visorGeo = new THREE.CylinderGeometry(0.128, 0.128, 0.065, 14, 1, false, -0.85, 1.7);
    const visorMat = isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: 0x090d14,
          emissive: 0x102542,
          emissiveIntensity: 0.35,
          roughness: 0.08,
          metalness: 0.85,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0x070c14,
          emissive: 0x102a4a,
          emissiveIntensity: 0.3,
          roughness: 0.04,
          metalness: 0.88,
          clearcoat: 1.0,
          iridescence: 0.95,
          iridescenceIOR: 1.42,
          envMapIntensity: 1.9,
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
    exhaustFlameMesh,
    exhaustFlameMat,
    vortexGroup,
    vortexMat,
    tireStripeMat,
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
  series: CarSeries = 'f1',
  tireCompound: TireCompound = 'soft'
): CarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const spec = CAR_SERIES_SPECS[series];
  bodyGroup.scale.set(spec.bodyScale[0], spec.bodyScale[1], spec.bodyScale[2]);

  const paintMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: livery.bodyColor,
        roughness: 0.24,
        metalness: 0.38,
      })
    : new THREE.MeshPhysicalMaterial({
        color: livery.bodyColor,
        roughness: 0.2,
        metalness: 0.4,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.6,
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
    color: 0xffffff,
    map: textures.carbonAlbedo,
    roughness: 0.42,
    metalness: 0.18,
    normalMap: isSoftwareGl ? null : textures.carbonNormal,
    bumpMap: isSoftwareGl ? textures.carbonBump : null,
    bumpScale: 0.008,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    roughness: 0.86,
  });
  const stripeHex = TIRE_COMPOUND_RING_HEX[tireCompound] ?? 0xef4444;
  const tireStripeMat = new THREE.MeshStandardMaterial({
    color: stripeHex,
    emissive: stripeHex,
    emissiveIntensity: 0.3,
    roughness: 0.45,
  });

  const floorGeo = new THREE.BoxGeometry(1.78, 0.08, 4.6);
  const floor = new THREE.Mesh(floorGeo, carbonMat);
  floor.position.set(0, 0.16, 0.05);
  floor.castShadow = castShadow && !isSoftwareGl;
  floor.receiveShadow = !isSoftwareGl;
  bodyGroup.add(floor);

  const tubGeo = new THREE.BoxGeometry(0.75, 0.44, 2.9);
  const tub = new THREE.Mesh(tubGeo, paintMat);
  tub.position.set(0, 0.42, 0.2);
  tub.castShadow = castShadow && !isSoftwareGl;
  tub.receiveShadow = !isSoftwareGl;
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
    exhaustFlameMesh: null,
    exhaustFlameMat: null,
    vortexGroup: null,
    vortexMat: null,
    tireStripeMat,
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
      [
        paintMat,
        secondaryMat,
        accentMat,
        carbonMat,
        tireMat,
        tireStripeMat,
        shadowDisc.material as THREE.Material,
      ].forEach((m) => m.dispose());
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
  detachedWheels?: [boolean, boolean, boolean, boolean],
  ersActive = false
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
      rig.rainLightMat.emissiveIntensity = 4.4;
    } else {
      rig.rainLightMat.emissiveIntensity = Math.sin(elapsed * 16) > 0 ? 2.4 : 0.3;
    }
  }

  if (rig.brakeGlowMat) {
    rig.brakeGlowMat.emissiveIntensity = brakeGlow * 5.2;
  }

  if (rig.exhaustGlowMat) {
    const overrunPulse =
      braking && absSpeed > 32
        ? 2.2 + Math.max(0, Math.sin(elapsed * 44)) * 2.8
        : ersActive && absSpeed > 25
        ? 2.6 + Math.sin(elapsed * 52) * 0.7
        : absSpeed > 55
        ? 0.85
        : 0.12;
    rig.exhaustGlowMat.emissiveIntensity = overrunPulse;
  }

  // Dynamic additive exhaust flame cone on overrun downshifts & ERS full-power boost
  if (rig.exhaustFlameMesh && rig.exhaustFlameMat) {
    const overrunBurst = braking && absSpeed > 34 ? Math.max(0, Math.sin(elapsed * 46)) : 0;
    const ersFlame = ersActive && absSpeed > 22 ? 0.65 + 0.35 * Math.sin(elapsed * 58) : 0;
    const flameIntensity = Math.max(overrunBurst, ersFlame * 0.85);
    if (flameIntensity > 0.08) {
      rig.exhaustFlameMesh.visible = true;
      rig.exhaustFlameMat.opacity = Math.min(0.92, flameIntensity * 0.85);
      rig.exhaustFlameMat.color.setHex(ersActive && !braking ? 0x66ccff : 0xff8c2b);
      const lenScale = 0.65 + flameIntensity * 1.15;
      rig.exhaustFlameMesh.scale.set(0.85 + flameIntensity * 0.3, 0.85 + flameIntensity * 0.3, lenScale);
    } else {
      rig.exhaustFlameMesh.visible = false;
    }
  }

  // High-speed wingtip condensation vortices above ~240 km/h (66.7 m/s)
  if (rig.vortexGroup && rig.vortexMat) {
    const speedFactor = Math.max(0, (absSpeed - 65) / 28);
    const cornerBoost = Math.min(1, Math.abs(aLat) / 28) * 0.5;
    const vortexAlpha = Math.min(0.28, speedFactor * (0.14 + cornerBoost) * (drsActive ? 0.45 : 1.0));
    if (vortexAlpha > 0.015) {
      rig.vortexGroup.visible = true;
      rig.vortexMat.opacity = vortexAlpha;
      const pulse = 0.92 + Math.sin(elapsed * 24) * 0.08;
      rig.vortexGroup.scale.set(1, 1, (0.75 + speedFactor * 0.55) * pulse);
    } else {
      rig.vortexGroup.visible = false;
    }
  }
}
