import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type WorldModelKey =
  // Poly Haven 1K PBR photorealistic scanned props
  | 'ph_concrete_barrier'
  | 'ph_tyre_stack'
  | 'ph_street_lamp'
  | 'ph_shrub'
  | 'ph_tool_cart'
  | 'ph_generator'
  // Kenney Racing structures, pit lane, grandstands & safety
  | 'grandstand_covered'
  | 'grandstand_awning'
  | 'pit_garage'
  | 'pit_garage_closed'
  | 'pit_office'
  | 'pit_office_roof'
  | 'gantry_lights'
  | 'gantry_overhead'
  | 'banner_tower'
  | 'tv_camera_tower'
  | 'radar_tower'
  | 'light_post_large'
  | 'barrier_red'
  | 'barrier_white'
  | 'barrier_wall'
  | 'fence_straight'
  | 'billboard_double'
  | 'flag_checkered'
  | 'tent_long'
  | 'tent_roof'
  // Kenney Trackside vehicles & props
  | 'medical_ambulance'
  | 'safety_suv'
  | 'paddock_truck'
  | 'racing_cone'
  // Kenney Urban skyline & buildings
  | 'skyscraper_a'
  | 'skyscraper_b'
  | 'skyscraper_c'
  | 'skyscraper_d'
  | 'skyscraper_e'
  | 'city_building_a'
  | 'city_building_b'
  | 'city_building_c'
  | 'city_building_d'
  // Kenney Regional biome nature
  | 'k_tree_oak'
  | 'k_tree_detailed'
  | 'k_pine_tall_a'
  | 'k_pine_tall_b'
  | 'k_palm_tall'
  | 'k_palm_bend'
  | 'k_bush_detailed'
  // Kenney Harbor yachts & watercraft
  | 'yacht_sail'
  | 'yacht_speed'
  | 'yacht_house'
  // Quaternius organic trees, buildings & streetlights
  | 'q_birch_1'
  | 'q_birch_2'
  | 'q_bush_1'
  | 'q_building_large'
  | 'q_building_med'
  | 'q_streetlight_double';

export const WORLD_MODEL_MANIFEST: Record<WorldModelKey, string> = {
  ph_concrete_barrier: '/models/world/ph_concrete_barrier.glb',
  ph_tyre_stack: '/models/world/ph_tyre_stack.glb',
  ph_street_lamp: '/models/world/ph_street_lamp.glb',
  ph_shrub: '/models/world/ph_shrub.glb',
  ph_tool_cart: '/models/world/ph_tool_cart.glb',
  ph_generator: '/models/world/ph_generator.glb',
  grandstand_covered: '/models/world/grandstand_covered.glb',
  grandstand_awning: '/models/world/grandstand_awning.glb',
  pit_garage: '/models/world/pit_garage.glb',
  pit_garage_closed: '/models/world/pit_garage_closed.glb',
  pit_office: '/models/world/pit_office.glb',
  pit_office_roof: '/models/world/pit_office_roof.glb',
  gantry_lights: '/models/world/gantry_lights.glb',
  gantry_overhead: '/models/world/gantry_overhead.glb',
  banner_tower: '/models/world/banner_tower.glb',
  tv_camera_tower: '/models/world/tv_camera_tower.glb',
  radar_tower: '/models/world/radar_tower.glb',
  light_post_large: '/models/world/light_post_large.glb',
  barrier_red: '/models/world/barrier_red.glb',
  barrier_white: '/models/world/barrier_white.glb',
  barrier_wall: '/models/world/barrier_wall.glb',
  fence_straight: '/models/world/fence_straight.glb',
  billboard_double: '/models/world/billboard_double.glb',
  flag_checkered: '/models/world/flag_checkered.glb',
  tent_long: '/models/world/tent_long.glb',
  tent_roof: '/models/world/tent_roof.glb',
  medical_ambulance: '/models/world/medical_ambulance.glb',
  safety_suv: '/models/world/safety_suv.glb',
  paddock_truck: '/models/world/paddock_truck.glb',
  racing_cone: '/models/world/racing_cone.glb',
  skyscraper_a: '/models/world/skyscraper_a.glb',
  skyscraper_b: '/models/world/skyscraper_b.glb',
  skyscraper_c: '/models/world/skyscraper_c.glb',
  skyscraper_d: '/models/world/skyscraper_d.glb',
  skyscraper_e: '/models/world/skyscraper_e.glb',
  city_building_a: '/models/world/city_building_a.glb',
  city_building_b: '/models/world/city_building_b.glb',
  city_building_c: '/models/world/city_building_c.glb',
  city_building_d: '/models/world/city_building_d.glb',
  k_tree_oak: '/models/world/k_tree_oak.glb',
  k_tree_detailed: '/models/world/k_tree_detailed.glb',
  k_pine_tall_a: '/models/world/k_pine_tall_a.glb',
  k_pine_tall_b: '/models/world/k_pine_tall_b.glb',
  k_palm_tall: '/models/world/k_palm_tall.glb',
  k_palm_bend: '/models/world/k_palm_bend.glb',
  k_bush_detailed: '/models/world/k_bush_detailed.glb',
  yacht_sail: '/models/world/yacht_sail.glb',
  yacht_speed: '/models/world/yacht_speed.glb',
  yacht_house: '/models/world/yacht_house.glb',
  q_birch_1: '/models/world/q_birch_1.glb',
  q_birch_2: '/models/world/q_birch_2.glb',
  q_bush_1: '/models/world/q_bush_1.glb',
  q_building_large: '/models/world/q_building_large.glb',
  q_building_med: '/models/world/q_building_med.glb',
  q_streetlight_double: '/models/world/q_streetlight_double.glb',
};

type ModelCategory = 'foliage' | 'building' | 'vehicle' | 'barrier' | 'lamp' | 'yacht' | 'structure';

function classifyModelCategory(key: WorldModelKey): ModelCategory {
  if (
    key.startsWith('k_tree') ||
    key.startsWith('k_pine') ||
    key.startsWith('k_palm') ||
    key.startsWith('k_bush') ||
    key.startsWith('q_birch') ||
    key.startsWith('q_bush') ||
    key === 'ph_shrub'
  ) {
    return 'foliage';
  }
  if (
    key.startsWith('skyscraper_') ||
    key.startsWith('city_building_') ||
    key.startsWith('q_building_')
  ) {
    return 'building';
  }
  if (
    key === 'medical_ambulance' ||
    key === 'safety_suv' ||
    key === 'paddock_truck' ||
    key === 'racing_cone'
  ) {
    return 'vehicle';
  }
  if (key.startsWith('yacht_')) return 'yacht';
  if (
    key === 'ph_concrete_barrier' ||
    key === 'ph_tyre_stack' ||
    key.startsWith('barrier_') ||
    key === 'fence_straight'
  ) {
    return 'barrier';
  }
  if (
    key === 'ph_street_lamp' ||
    key === 'q_streetlight_double' ||
    key === 'light_post_large'
  ) {
    return 'lamp';
  }
  return 'structure';
}

export interface WorldModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  localMatrix: THREE.Matrix4;
  isLightEmissive: boolean;
  isWindowEmissive: boolean;
  isFoliage: boolean;
}

export interface WorldModelTemplate {
  key: WorldModelKey;
  category: ModelCategory;
  parts: WorldModelPart[];
  /** Bounding-box dimensions in native model units (normalized so minY = 0, centered in X/Z). */
  size: THREE.Vector3;
  radius: number;
}

export interface WorldModelLibrary {
  get: (key: WorldModelKey) => WorldModelTemplate | null;
  has: (key: WorldModelKey) => boolean;
  keys: () => WorldModelKey[];
  loadedCount: number;
  totalCount: number;
}

export interface InstancedBatchOptions {
  colors?: THREE.Color[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  isNight?: boolean;
  nightLightHex?: number;
  nightWindowHex?: number;
  tintHex?: number;
  disposables: Array<{ dispose: () => void }>;
}

export interface TargetFitOptions {
  width?: number;
  height?: number;
  depth?: number;
  /** Uniformly scale model so its height equals `uniformHeight`. */
  uniformHeight?: number;
  /** Uniformly scale model so its X width equals `uniformWidth`. */
  uniformWidth?: number;
  /** Uniformly scale model so its max horizontal footprint equals `uniformFootprint`. */
  uniformFootprint?: number;
}

const templateCache = new Map<WorldModelKey, WorldModelTemplate>();
let preloadPromise: Promise<WorldModelLibrary> | null = null;
let cachedLibrary: WorldModelLibrary | null = null;

function createLibraryView(): WorldModelLibrary {
  const totalCount = Object.keys(WORLD_MODEL_MANIFEST).length;
  return {
    get: (key: WorldModelKey) => templateCache.get(key) ?? null,
    has: (key: WorldModelKey) => templateCache.has(key),
    keys: () => Array.from(templateCache.keys()),
    loadedCount: templateCache.size,
    totalCount,
  };
}

export function getLoadedWorldModels(): WorldModelLibrary | null {
  return cachedLibrary && templateCache.size > 0 ? cachedLibrary : null;
}

/**
 * Compute per-axis scale factors to fit a normalized WorldModelTemplate cleanly into
 * real-world circuit dimensions (in meters) regardless of each CC0 kit's native unit scale.
 */
export function fitModelScale(
  template: WorldModelTemplate,
  fit: TargetFitOptions
): THREE.Vector3 {
  const sxNative = Math.max(0.001, template.size.x);
  const syNative = Math.max(0.001, template.size.y);
  const szNative = Math.max(0.001, template.size.z);

  if (fit.uniformHeight !== undefined) {
    const s = fit.uniformHeight / syNative;
    return new THREE.Vector3(s, s, s);
  }
  if (fit.uniformWidth !== undefined) {
    const s = fit.uniformWidth / sxNative;
    return new THREE.Vector3(s, s, s);
  }
  if (fit.uniformFootprint !== undefined) {
    const s = fit.uniformFootprint / Math.max(sxNative, szNative);
    return new THREE.Vector3(s, s, s);
  }

  const sx = fit.width !== undefined ? fit.width / sxNative : fit.height !== undefined ? fit.height / syNative : 1;
  const sy = fit.height !== undefined ? fit.height / syNative : sx;
  const sz = fit.depth !== undefined ? fit.depth / szNative : sx;
  return new THREE.Vector3(sx, sy, sz);
}

const _mPos = new THREE.Vector3();
const _mQuat = new THREE.Quaternion();
const _mScale = new THREE.Vector3();
const _mEuler = new THREE.Euler();

export function composeModelMatrix(
  x: number,
  y: number,
  z: number,
  rotY: number,
  scale: THREE.Vector3,
  rotX = 0,
  rotZ = 0
): THREE.Matrix4 {
  _mPos.set(x, y, z);
  _mEuler.set(rotX, rotY, rotZ, 'YXZ');
  _mQuat.setFromEuler(_mEuler);
  _mScale.copy(scale);
  return new THREE.Matrix4().compose(_mPos, _mQuat, _mScale);
}

/**
 * Upgrade any imported GLTF material so Poly Haven photorealistic scans, Quaternius models,
 * and Kenney kits share a cohesive PBR lighting response under 1K HDRIs and AgX tone mapping.
 */
function upgradeMaterialPbr(
  rawMat: THREE.Material,
  category: ModelCategory,
  isMobile: boolean
): {
  mat: THREE.MeshStandardMaterial;
  isLightEmissive: boolean;
  isWindowEmissive: boolean;
  isFoliage: boolean;
} {
  const matName = (rawMat.name || '').toLowerCase();
  const std: THREE.MeshStandardMaterial =
    rawMat instanceof THREE.MeshStandardMaterial
      ? rawMat.clone()
      : new THREE.MeshStandardMaterial({
          name: rawMat.name,
          color: (rawMat as THREE.MeshBasicMaterial).color?.clone() ?? new THREE.Color(0xd1d5db),
          map: (rawMat as THREE.MeshBasicMaterial).map ?? null,
        });

  // Exclude 'street_lamp_01' cast-iron pole material while matching bulbs/glass and stadium 'pylon' floodlight heads
  const isLightEmissive =
    matName !== 'street_lamp_01' &&
    (matName.includes('light') ||
      matName.includes('bulb') ||
      matName.includes('glow') ||
      matName.includes('emiss') ||
      matName.includes('street_lamp_01_glass') ||
      (category === 'lamp' && matName === 'pylon'));
  const isWindowEmissive =
    !isLightEmissive &&
    (matName.includes('window') ||
      matName.includes('glass') ||
      (category === 'building' &&
        (matName.includes('blue') ||
          matName.includes('cyan') ||
          matName.includes('yellow') ||
          matName === 'colormap')));
  const isFoliage =
    category === 'foliage' &&
    !matName.includes('bark') &&
    !matName.includes('wood') &&
    !matName.includes('trunk') &&
    !matName.includes('white') &&
    !matName.includes('brown');

  const hasPbrMaps = Boolean(std.roughnessMap || std.normalMap || std.metalnessMap);

  if (std.map) {
    std.map.colorSpace = THREE.SRGBColorSpace;
    std.map.anisotropy = isMobile ? 2 : 4;
  }

  if (hasPbrMaps) {
    if (isMobile) {
      // Mobile GPU bandwidth guardrail: keep diffuse albedo + scalar roughness/metalness to save 2 texture fetches/pixel
      if (std.normalMap) {
        std.normalMap.dispose();
        std.normalMap = null;
      }
      if (std.roughnessMap) {
        std.roughnessMap.dispose();
        std.roughnessMap = null;
        std.roughness = category === 'foliage' ? 0.85 : 0.65;
      }
      if (std.metalnessMap) {
        std.metalnessMap.dispose();
        std.metalnessMap = null;
        std.metalness = category === 'lamp' ? 0.5 : 0.1;
      }
    } else {
      if (std.roughnessMap) std.roughness = 1.0;
      if (std.metalnessMap) std.metalness = 1.0;
    }
    // Photorealistic Poly Haven scans already carry calibrated ARM + normal maps
    std.envMapIntensity = category === 'foliage' ? 0.55 : 1.05;
    if (isFoliage) {
      std.side = THREE.DoubleSide;
      if (std.alphaTest === 0 && std.transparent) std.alphaTest = 0.35;
    }
  } else {
    // Cohesive PBR calibration for clean CC0 stylized/low-poly meshes
    switch (category) {
      case 'foliage':
        std.roughness = isFoliage ? 0.8 : 0.9;
        std.metalness = 0.0;
        std.envMapIntensity = 0.52;
        if (isFoliage) {
          // Slightly enrich flat palette foliage greens toward natural outdoor chlorophyll tones
          const hsl = { h: 0, s: 0, l: 0 };
          std.color.getHSL(hsl);
          std.color.setHSL(hsl.h, Math.min(0.62, hsl.s * 0.85), Math.max(0.16, hsl.l * 0.82));
          std.side = THREE.DoubleSide;
        }
        break;
      case 'building':
        std.roughness = isWindowEmissive ? 0.16 : 0.56;
        std.metalness = isWindowEmissive ? 0.62 : 0.14;
        std.envMapIntensity = isWindowEmissive ? 1.45 : 0.88;
        break;
      case 'vehicle':
        std.roughness = 0.3;
        std.metalness = 0.32;
        std.envMapIntensity = 1.25;
        break;
      case 'yacht':
        std.roughness = 0.28;
        std.metalness = 0.22;
        std.envMapIntensity = 1.3;
        break;
      case 'barrier':
        std.roughness = 0.72;
        std.metalness = 0.06;
        std.envMapIntensity = 0.65;
        break;
      case 'lamp':
        std.roughness = isLightEmissive ? 0.18 : 0.34;
        std.metalness = isLightEmissive ? 0.1 : 0.62;
        std.envMapIntensity = 1.15;
        break;
      case 'structure':
      default:
        std.roughness = 0.48;
        std.metalness = 0.26;
        std.envMapIntensity = 0.98;
        break;
    }
  }

  std.needsUpdate = true;
  return { mat: std, isLightEmissive, isWindowEmissive, isFoliage };
}

function extractTemplateFromScene(
  key: WorldModelKey,
  scene: THREE.Object3D,
  isMobile: boolean
): WorldModelTemplate | null {
  if (key === 'ph_tyre_stack') {
    // Poly Haven old_tyre stands upright along Y/X; lay flat horizontally for authentic FIA stacked tyre walls
    scene.rotation.x += Math.PI * 0.5;
  }
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) return null;

  const size = new THREE.Vector3();
  box.getSize(size);
  const center = new THREE.Vector3();
  box.getCenter(center);

  // Normalize so every model rests cleanly at y = 0 and centered in X/Z
  const normOffset = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);
  const category = classifyModelCategory(key);
  const parts: WorldModelPart[] = [];

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const groups = obj.geometry.groups;

    if (rawMats.length > 1 && groups.length > 0) {
      // Split multi-material geometries into separate instancing parts cleanly
      for (let mIdx = 0; mIdx < rawMats.length; mIdx++) {
        const rawMat = rawMats[mIdx];
        if (!rawMat) continue;
        const subGeo = extractMaterialSubGeometry(obj.geometry, mIdx);
        if (!subGeo) continue;
        const upgraded = upgradeMaterialPbr(rawMat, category, isMobile);
        const localMatrix = new THREE.Matrix4().multiplyMatrices(normOffset, obj.matrixWorld);
        parts.push({
          geometry: subGeo,
          material: upgraded.mat,
          localMatrix,
          isLightEmissive: upgraded.isLightEmissive,
          isWindowEmissive: upgraded.isWindowEmissive,
          isFoliage: upgraded.isFoliage,
        });
      }
    } else if (rawMats[0]) {
      const geo = obj.geometry.clone();
      if (!geo.attributes.normal) geo.computeVertexNormals();
      const upgraded = upgradeMaterialPbr(rawMats[0], category, isMobile);
      const localMatrix = new THREE.Matrix4().multiplyMatrices(normOffset, obj.matrixWorld);
      parts.push({
        geometry: geo,
        material: upgraded.mat,
        localMatrix,
        isLightEmissive: upgraded.isLightEmissive,
        isWindowEmissive: upgraded.isWindowEmissive,
        isFoliage: upgraded.isFoliage,
      });
    }
  });

  if (parts.length === 0) return null;

  return {
    key,
    category,
    parts,
    size,
    radius: Math.max(size.x, size.y, size.z) * 0.5,
  };
}

function extractMaterialSubGeometry(
  source: THREE.BufferGeometry,
  materialIndex: number
): THREE.BufferGeometry | null {
  const matching = source.groups.filter((g) => g.materialIndex === materialIndex);
  if (matching.length === 0) return null;

  const srcIndex = source.getIndex();
  const outIndices: number[] = [];

  if (srcIndex) {
    for (const g of matching) {
      const end = Math.min(srcIndex.count, g.start + g.count);
      for (let i = g.start; i < end; i++) {
        outIndices.push(srcIndex.getX(i));
      }
    }
  } else {
    const pos = source.getAttribute('position');
    if (!pos) return null;
    for (const g of matching) {
      const end = Math.min(pos.count, g.start + g.count);
      for (let i = g.start; i < end; i++) {
        outIndices.push(i);
      }
    }
  }

  if (outIndices.length === 0) return null;

  const sub = new THREE.BufferGeometry();
  for (const attrName of Object.keys(source.attributes)) {
    sub.setAttribute(attrName, source.getAttribute(attrName));
  }
  sub.setIndex(outIndices);
  if (!sub.attributes.normal) sub.computeVertexNormals();
  return sub;
}

/**
 * Parallel-preload all curated CC0 pre-made .glb world assets.
 * Safe in Node/headless environments (resolves with empty library when window/fetch unavailable).
 */
export function preloadWorldModels(isMobile = false): Promise<WorldModelLibrary> {
  if (preloadPromise) return preloadPromise;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    cachedLibrary = createLibraryView();
    return Promise.resolve(cachedLibrary);
  }

  const loader = new GLTFLoader();
  // Prioritize compact structural/circuit GLBs first (~15-120 KB) before larger scanned PBR props
  const entries = (Object.entries(WORLD_MODEL_MANIFEST) as Array<[WorldModelKey, string]>).sort(
    ([a], [b]) => (a.startsWith('ph_') ? 1 : 0) - (b.startsWith('ph_') ? 1 : 0)
  );

  preloadPromise = (async () => {
    // Load in bounded parallel batches so the browser doesn't saturate HTTP connections
    const concurrency = isMobile ? 6 : 10;
    let cursor = 0;

    const worker = async () => {
      while (cursor < entries.length) {
        const idx = cursor++;
        const [key, url] = entries[idx];
        if (templateCache.has(key)) continue;
        try {
          const gltf = await loader.loadAsync(url);
          const tpl = extractTemplateFromScene(key, gltf.scene, isMobile);
          if (tpl) {
            templateCache.set(key, tpl);
          }
        } catch {
          // Non-fatal: individual model load error degrades gracefully without breaking the race
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    cachedLibrary = createLibraryView();
    return cachedLibrary;
  })();

  return preloadPromise;
}

const _batchMat = new THREE.Matrix4();

/**
 * Render an array of world transforms using one InstancedMesh per sub-mesh of a pre-made GLB template.
 * Preserves full multi-material pre-made 3D geometry while keeping draw calls minimal.
 */
export function buildInstancedModelBatch(
  parent: THREE.Object3D,
  template: WorldModelTemplate | null,
  matrices: THREE.Matrix4[],
  options: InstancedBatchOptions
): THREE.InstancedMesh[] {
  if (!template || matrices.length === 0) return [];

  const created: THREE.InstancedMesh[] = [];
  const count = matrices.length;
  const castShadow = options.castShadow ?? false;
  const receiveShadow = options.receiveShadow ?? true;

  for (const part of template.parts) {
    let mat = part.material;
    const needsCustomMat =
      Boolean(options.isNight && (part.isLightEmissive || part.isWindowEmissive)) ||
      options.tintHex !== undefined;

    if (needsCustomMat) {
      mat = part.material.clone();
      if (options.tintHex !== undefined && !part.isLightEmissive) {
        mat.color.multiply(new THREE.Color(options.tintHex));
      }
      if (options.isNight && part.isLightEmissive) {
        mat.emissive = new THREE.Color(options.nightLightHex ?? 0xfff3d1);
        mat.emissiveIntensity = 3.2;
      } else if (options.isNight && part.isWindowEmissive) {
        mat.emissive = new THREE.Color(options.nightWindowHex ?? 0xffd599);
        mat.emissiveIntensity = 0.85;
      }
      options.disposables.push(mat);
    }

    const inst = new THREE.InstancedMesh(part.geometry, mat, count);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;

    for (let i = 0; i < count; i++) {
      _batchMat.multiplyMatrices(matrices[i], part.localMatrix);
      inst.setMatrixAt(i, _batchMat);
      if (options.colors && options.colors[i] && !part.isLightEmissive) {
        inst.setColorAt(i, options.colors[i]);
      }
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();

    parent.add(inst);
    options.disposables.push(inst);
    created.push(inst);
  }

  return created;
}

/**
 * Instantiate a single hero placement of a pre-made GLB template (e.g., Start/Finish gantry,
 * Race Control office, or landmark prop) as a THREE.Group sharing the cached geometries.
 */
export function cloneModelInstance(
  template: WorldModelTemplate | null,
  options: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    isNight?: boolean;
    nightLightHex?: number;
    nightWindowHex?: number;
    tintHex?: number;
    disposables: Array<{ dispose: () => void }>;
  }
): THREE.Group | null {
  if (!template) return null;

  const group = new THREE.Group();
  group.name = `GLB_${template.key}`;

  for (const part of template.parts) {
    let mat = part.material;
    const needsClone =
      Boolean(options.isNight && (part.isLightEmissive || part.isWindowEmissive)) ||
      options.tintHex !== undefined;
    if (needsClone) {
      mat = part.material.clone();
      if (options.tintHex !== undefined && !part.isLightEmissive) {
        mat.color.multiply(new THREE.Color(options.tintHex));
      }
      if (options.isNight && part.isLightEmissive) {
        mat.emissive = new THREE.Color(options.nightLightHex ?? 0xfff3d1);
        mat.emissiveIntensity = 3.2;
      } else if (options.isNight && part.isWindowEmissive) {
        mat.emissive = new THREE.Color(options.nightWindowHex ?? 0xffd599);
        mat.emissiveIntensity = 0.85;
      }
      options.disposables.push(mat);
    }

    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(part.localMatrix);
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? true;
    group.add(mesh);
  }

  return group;
}
