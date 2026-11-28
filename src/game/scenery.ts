import * as THREE from 'three';
import {
  createHarborWaterMaterial,
  createVolumetricFloodConeMaterial,
  enhanceAsphaltMaterial,
  enhanceKerbMaterial,
  enhanceTerrainMaterial,
  type AsphaltShaderUniforms,
} from './shaders';
import {
  createDynamicGantryBanner,
  createFiaRunoffStripeTexture,
  createRegionKerbTexture,
  loadExternalAsphaltPbrAsync,
  type ProceduralTextureSet,
} from './textures';
import {
  getTrackBounds,
  sampleAt,
  subdivideTrackSamples,
  wrapU,
  type TrackData,
  type TrackSample,
} from './track';
import { buildCircuitLandmarks } from './landmarks';
import type { WorldModelLibrary } from './modelRegistry';
import type { TrackCatalogEntry } from './tracksCatalog';
import { buildPreMadeGlbWorldProps } from './worldSceneryBuilder';

export interface SceneryBuildOptions {
  sceneryShadows?: boolean;
  volumetricFloodCones?: boolean;
  quality?: 'medium' | 'high' | 'ultra';
  isMobile?: boolean;
  /** Preloaded CC0 pre-made 3D GLB model library. When supplied, all discrete world objects use real .glb models. */
  models?: WorldModelLibrary | null;
}

export interface SceneryRig {
  group: THREE.Group;
  floodlightPositions: Array<{ x: number; y: number; z: number }>;
  setStartLights: (redCount: number, isGreen: boolean) => void;
  setFloodlights: (intensity: number) => void;
  setTrackWetness: (wetness: number) => void;
  update: (elapsed: number, sunDir: THREE.Vector3, fogColor: THREE.Color) => void;
  dispose: () => void;
}

function bankedY(s: TrackSample, lat: number, yOffset: number): number {
  const bank = s.bank ?? 0;
  return s.y + (bank !== 0 ? lat * Math.sin(bank) : 0) + yOffset;
}

function buildTrackStrip(
  parent: THREE.Group,
  samples: TrackSample[],
  halfFrom: number,
  halfTo: number,
  yOffset: number,
  mat: THREE.Material,
  vRepeat: number,
  receiveShadow: boolean
): THREE.Mesh {
  const n = samples.length;
  const posArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const ax = s.x + s.rx * halfFrom;
    const az = s.z + s.rz * halfFrom;
    const bx = s.x + s.rx * halfTo;
    const bz = s.z + s.rz * halfTo;
    const ay = bankedY(s, halfFrom, yOffset);
    const by = bankedY(s, halfTo, yOffset);
    posArr.push(ax, ay, az, bx, by, bz);
    const v = (i / n) * vRepeat;
    uvArr.push(0, v, 1, v);
    if (i < n) {
      const k = i * 2;
      idxArr.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setIndex(idxArr);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Builds a 3D beveled FIA serrated kerb strip with a 4-vertex cross-section following track banking:
 * inner trackside base -> slanted inner bevel ramp -> elevated serrated crown -> outer step drop.
 */
function buildBeveledKerbStrip(
  parent: THREE.Group,
  samples: TrackSample[],
  innerLat: number,
  outerLat: number,
  mat: THREE.Material,
  vRepeat: number,
  receiveShadow: boolean
): THREE.Mesh {
  const n = samples.length;
  const posArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];

  // Ensure winding order is counter-clockwise (upward normal) whether left (-X) or right (+X)
  const leftToRight = innerLat < outerLat;
  const l0 = leftToRight ? innerLat : outerLat;
  const l3 = leftToRight ? outerLat : innerLat;
  const l1 = l0 + (l3 - l0) * (leftToRight ? 0.26 : 0.14);
  const l2 = l0 + (l3 - l0) * (leftToRight ? 0.86 : 0.74);

  const y0 = leftToRight ? 0.008 : 0.004;
  const y1 = leftToRight ? 0.072 : 0.058;
  const y2 = leftToRight ? 0.058 : 0.072;
  const y3 = leftToRight ? 0.004 : 0.008;

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const v = (i / n) * vRepeat;
    posArr.push(
      s.x + s.rx * l0,
      bankedY(s, l0, y0),
      s.z + s.rz * l0,
      s.x + s.rx * l1,
      bankedY(s, l1, y1),
      s.z + s.rz * l1,
      s.x + s.rx * l2,
      bankedY(s, l2, y2),
      s.z + s.rz * l2,
      s.x + s.rx * l3,
      bankedY(s, l3, y3),
      s.z + s.rz * l3
    );
    uvArr.push(0, v, 0.25, v, 0.85, v, 1, v);
    if (i < n) {
      const k = i * 4;
      for (let c = 0; c < 3; c++) {
        const a = k + c;
        const b = k + c + 1;
        const d = k + 4 + c;
        const e = k + 4 + c + 1;
        idxArr.push(a, b, d, b, e, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setIndex(idxArr);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Builds an elevation-blended polar terrain heightfield around the track so hilly tracks
 * (Spa, Austria, COTA, Interlagos, Suzuka, Monaco) flow naturally into surrounding hills/dunes
 * while guaranteeing zero terrain poke-through beneath the circuit roadbed.
 */
function buildSculptedTerrainGeometry(
  track: TrackData,
  catalog: TrackCatalogEntry,
  bounds: ReturnType<typeof getTrackBounds>,
  groundRadius: number,
  baseGroundY: number,
  isLowDetail: boolean
): THREE.BufferGeometry {
  const radialRings = isLowDetail ? 22 : 42;
  const angularSegs = isLowDetail ? 56 : 96;
  const samples = track.samples;
  const n = samples.length;
  const stride = 1;

  const isHillyBiome =
    catalog.slug === 'spa' ||
    catalog.slug === 'red-bull-ring' ||
    catalog.slug === 'cota' ||
    catalog.slug === 'suzuka' ||
    catalog.slug === 'interlagos' ||
    catalog.slug === 'barcelona' ||
    catalog.slug === 'hungaroring' ||
    catalog.slug === 'sepang' ||
    catalog.slug === 'monaco';
  const isDuneBiome =
    catalog.slug === 'zandvoort' ||
    catalog.slug === 'bahrain' ||
    catalog.slug === 'lusail';
  const hillAmp = catalog.hasHarborWater
    ? catalog.slug === 'monaco'
      ? 14
      : 1.5
    : isHillyBiome
    ? 22
    : isDuneBiome
    ? 9.5
    : catalog.hasStreetWalls
    ? 1.2
    : 6.5;

  const evalHeight = (wx: number, wz: number, rNorm: number): number => {
    let minD2 = Infinity;
    let nearY = baseGroundY;
    let minCorridorY = Infinity;
    const corridorR2 = 165 * 165;
    for (let i = 0; i < n; i += stride) {
      const s = samples[i];
      const dx = wx - s.x;
      const dz = wz - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearY = s.y;
      }
      if (d2 < corridorR2 && s.y < minCorridorY) {
        minCorridorY = s.y;
      }
    }
    const dist = Math.sqrt(minD2);
    const safeTrackY = minCorridorY < Infinity ? Math.min(nearY, minCorridorY) : nearY;
    const roadFloorY = Math.min(safeTrackY - 1.15, baseGroundY + Math.max(0, safeTrackY - baseGroundY) - 1.15);
    if (dist <= 95) {
      return roadFloorY;
    }

    // Smooth blend from track elevation out to sculpted landscape hills/dunes
    const blend = Math.min(1, (dist - 95) / 160);
    const smoothB = blend * blend * (3 - 2 * blend);
    // Fade terrain smoothly to baseGroundY at harbor shoreline edge so water meets land seamlessly
    const shoreFade = catalog.hasHarborWater ? Math.max(0, 1 - Math.max(0, rNorm - 0.72) / 0.28) : 1.0;

    const undul =
      (Math.sin(wx * 0.0052 + catalog.round) * Math.cos(wz * 0.0048 - catalog.round * 0.4) * 0.55 +
        Math.sin((wx + wz) * 0.0095) * 0.3 +
        Math.cos((wx - wz) * 0.0031) * 0.15 +
        0.45) *
      hillAmp *
      shoreFade;

    const outerTargetY = baseGroundY + Math.max(-1.2, undul);
    return roadFloorY * (1 - smoothB) + outerTargetY * smoothB;
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  // Center vertex (index 0)
  const cy = evalHeight(bounds.centerX, bounds.centerZ, 0);
  pos.push(0, cy - baseGroundY, 0);
  uv.push(0.5, 0.5);

  const uvScale = 1 / Math.max(600, groundRadius * 0.045);

  for (let r = 1; r <= radialRings; r++) {
    // Non-linear radial spacing puts higher triangle density near the circuit footprint!
    const t = r / radialRings;
    const rNorm = Math.pow(t, 1.65);
    const rad = rNorm * groundRadius;
    for (let a = 0; a <= angularSegs; a++) {
      const ang = (a / angularSegs) * Math.PI * 2;
      const lx = Math.cos(ang) * rad;
      const lz = Math.sin(ang) * rad;
      const ly = evalHeight(bounds.centerX + lx, bounds.centerZ + lz, rNorm) - baseGroundY;
      pos.push(lx, ly, lz);
      uv.push(0.5 + lx * uvScale, 0.5 + lz * uvScale);
    }
  }

  const ringStride = angularSegs + 1;
  // Inner fan triangles (counter-clockwise upward normals: center -> a+1 -> a)
  for (let a = 0; a < angularSegs; a++) {
    idx.push(0, 1 + a + 1, 1 + a);
  }
  // Concentric quad rings
  for (let r = 1; r < radialRings; r++) {
    const row0 = 1 + (r - 1) * ringStride;
    const row1 = 1 + r * ringStride;
    for (let a = 0; a < angularSegs; a++) {
      const i00 = row0 + a;
      const i01 = row0 + a + 1;
      const i10 = row1 + a;
      const i11 = row1 + a + 1;
      idx.push(i00, i01, i10, i01, i11, i10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a single merged BufferGeometry for a multi-frond arching tropical palm crown (7 curved fronds),
 * replacing inverted cones while still rendering all circuit palms in 1 single InstancedMesh draw call.
 */
function createPalmCrownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const fronds = 7;
  let vertBase = 0;

  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * Math.PI * 2 + (f % 2) * 0.16;
    const cosA = Math.cos(az);
    const sinA = Math.sin(az);
    const rightX = -sinA;
    const rightZ = cosA;
    const droopScale = 0.85 + (f % 3) * 0.14;
    const segs = 4;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = t * 4.2 * droopScale;
      const height = 0.9 * Math.sin(t * Math.PI * 0.78) - t * t * 1.45;
      const halfW = (0.18 + Math.sin(t * Math.PI) * 0.62) * (1 - t * 0.25);

      const cx = cosA * dist;
      const cz = sinA * dist;
      const lx = cx - rightX * halfW;
      const lz = cz - rightZ * halfW;
      const rx = cx + rightX * halfW;
      const rz = cz + rightZ * halfW;

      pos.push(lx, height - 0.12, lz, cx, height + 0.08, cz, rx, height - 0.12, rz);
      uv.push(0, t, 0.5, t, 1, t);

      if (s < segs) {
        const k = vertBase + s * 3;
        idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
        idx.push(k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
      }
    }
    vertBase += (segs + 1) * 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a single merged 3-tier sculpted alpine conifer geometry (layered pine boughs in 1 draw call).
 */
function createLayeredPineGeometry(): THREE.BufferGeometry {
  const tiers = [
    { rBot: 2.9, yBot: -4.2, yTop: -0.4 },
    { rBot: 2.35, yBot: -1.8, yTop: 1.9 },
    { rBot: 1.65, yBot: 0.6, yTop: 4.6 },
  ];
  const radial = 8;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vBase = 0;

  for (const tier of tiers) {
    // Apex vertex
    pos.push(0, tier.yTop, 0);
    uv.push(0.5, 1);
    for (let s = 0; s <= radial; s++) {
      const ang = (s / radial) * Math.PI * 2;
      const jitter = 0.92 + ((s * 3) % 2) * 0.14;
      pos.push(Math.cos(ang) * tier.rBot * jitter, tier.yBot, Math.sin(ang) * tier.rBot * jitter);
      uv.push(s / radial, 0);
    }
    for (let s = 0; s < radial; s++) {
      idx.push(vBase, vBase + 1 + s + 1, vBase + 1 + s);
    }
    vBase += radial + 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildPitLaneRibbon(
  parent: THREE.Group,
  track: TrackData,
  mat: THREE.Material
): THREE.Mesh | null {
  const pts = track.pitLane;
  if (!pts || pts.length < 2) return null;
  const posArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];
  const halfW = 4.1;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const ax = p.x - p.rx * halfW;
    const az = p.z - p.rz * halfW;
    const bx = p.x + p.rx * halfW;
    const bz = p.z + p.rz * halfW;
    const y = p.y + 0.006;
    posArr.push(ax, y, az, bx, y, bz);
    const v = (i / (pts.length - 1)) * 18;
    uvArr.push(0, v, 1, v);
    if (i < pts.length - 1) {
      const k = i * 2;
      idxArr.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setIndex(idxArr);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function createBoardTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = fg;
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function isInsidePitWindow(u: number, pitEntryU: number, pitExitU: number): boolean {
  if (pitEntryU > pitExitU) {
    return u > pitEntryU || u < pitExitU;
  }
  return u > pitEntryU && u < pitExitU;
}

export function buildTrackScenery(
  scene: THREE.Scene,
  track: TrackData,
  catalog: TrackCatalogEntry,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  options: SceneryBuildOptions = {}
): SceneryRig {
  const group = new THREE.Group();
  group.name = `Scenery_${catalog.slug}`;
  scene.add(group);

  const isMobile = options.isMobile ?? false;
  const quality = options.quality ?? (isMobile ? 'medium' : 'high');
  const isLowDetail = isSoftwareGl || isMobile || quality === 'medium';
  const castSceneryShadows = !isSoftwareGl && (options.sceneryShadows ?? true);
  const enableVolumetricFloods = !isSoftwareGl && (options.volumetricFloodCones ?? true);

  const disposables: Array<{ dispose: () => void }> = [];
  const dummy = new THREE.Object3D();
  const floodlightPositions: Array<{ x: number; y: number; z: number }> = [];
  let updateWater: ((time: number, sunDir: THREE.Vector3, fogColor: THREE.Color) => void) | null = null;
  let asphaltUniforms: AsphaltShaderUniforms | null = null;

  const bounds = getTrackBounds(track);
  const samples = track.samples;
  const nSeg = samples.length;
  // Subdivide track ribbon 2x (880 rings) on desktop High/Ultra for ultra-smooth banked turns; 440 on Medium/Mobile
  const meshSamples = subdivideTrackSamples(track, isLowDetail ? 1 : 2);
  const meshNSeg = meshSamples.length;
  const trackLen = track.trackLength;
  const halfW = track.halfWidth;
  const kerbOuter = track.kerbOuter;
  const isStreet = catalog.kit === 'street' || catalog.hasStreetWalls;
  const isNight = catalog.kit === 'night';
  const isDesert =
    catalog.biome === 'desert' ||
    catalog.biome === 'desert_dusk' ||
    catalog.biome === 'night_desert';

  const GROUND_Y = bounds.minY - 0.38;

  // 1. Elevation-Blended Sculpted Biome Terrain Heightfield
  const groundTex = isStreet
    ? textures.urbanPlazaAlbedo
    : isDesert
    ? textures.sandAlbedo
    : textures.grassAlbedo;

  const outerReach = Math.max(
    Math.hypot(bounds.maxX - bounds.centerX, bounds.maxZ - bounds.centerZ),
    Math.hypot(bounds.minX - bounds.centerX, bounds.minZ - bounds.centerZ)
  );
  const waterInner = Math.max(160, outerReach + 75);

  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    bumpMap: !isStreet && !isDesert ? textures.grassBump : null,
    bumpScale: !isStreet && !isDesert ? 0.045 : 0,
    roughness: isStreet ? 0.88 : 0.96,
    metalness: isStreet ? 0.06 : 0,
  });
  if (!isSoftwareGl) {
    enhanceTerrainMaterial(groundMat, isStreet ? 'urban' : isDesert ? 'sand' : 'grass');
  }
  const groundRadius = catalog.hasHarborWater ? waterInner + 4 : 4400;
  const groundGeo = buildSculptedTerrainGeometry(
    track,
    catalog,
    bounds,
    groundRadius,
    GROUND_Y,
    isLowDetail
  );
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(bounds.centerX, GROUND_Y, bounds.centerZ);
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(groundGeo, groundMat);

  // Animated GLSL coastal harbor water surrounding waterfront circuits without overlapping ground
  if (catalog.hasHarborWater) {
    const waterGeo = new THREE.RingGeometry(waterInner, 4400, 72);
    waterGeo.rotateX(-Math.PI / 2);
    if (!isSoftwareGl) {
      const waterShader = createHarborWaterMaterial(isNight);
      const water = new THREE.Mesh(waterGeo, waterShader.material);
      water.position.set(bounds.centerX, GROUND_Y, bounds.centerZ);
      group.add(water);
      updateWater = waterShader.update;
      disposables.push(waterGeo, waterShader.material);
    } else {
      const waterMat = new THREE.MeshStandardMaterial({
        color: isNight ? 0x0a1c30 : 0x165c85,
        roughness: 0.28,
        metalness: 0.35,
      });
      const water = new THREE.Mesh(waterGeo, waterMat);
      water.position.set(bounds.centerX, GROUND_Y, bounds.centerZ);
      group.add(water);
      disposables.push(waterGeo, waterMat);
    }
  }

  // Smooth banked verge embankments connecting track outer edge cleanly down to sculpted ground
  const vergeInner = isStreet ? kerbOuter + 1.15 : track.barrierOffset + 0.1;
  const vergeOuter = isStreet ? vergeInner + 10.5 : vergeInner + 14.5;
  const buildVergeEmbankment = (sideSign: -1 | 1): THREE.Mesh => {
    const posArr: number[] = [];
    const uvArr: number[] = [];
    const idxArr: number[] = [];
    for (let i = 0; i <= meshNSeg; i++) {
      const s = meshSamples[i % meshNSeg];
      const inner = sideSign * vergeInner;
      const outer = sideSign * vergeOuter;
      const ax = s.x + s.rx * inner;
      const az = s.z + s.rz * inner;
      const bx = s.x + s.rx * outer;
      const bz = s.z + s.rz * outer;
      const ay = bankedY(s, inner, -0.025);
      const by = Math.min(s.y - 0.44, GROUND_Y + Math.max(0, s.y - GROUND_Y) - 0.44);
      if (sideSign < 0) {
        posArr.push(bx, by, bz, ax, ay, az);
      } else {
        posArr.push(ax, ay, az, bx, by, bz);
      }
      const v = (i / meshNSeg) * Math.round(trackLen / 35);
      uvArr.push(0, v, 1, v);
      if (i < meshNSeg) {
        const k = i * 2;
        idxArr.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    geo.setIndex(idxArr);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, groundMat);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const leftVerge = buildVergeEmbankment(-1);
  const rightVerge = buildVergeEmbankment(1);
  disposables.push(leftVerge.geometry, rightVerge.geometry);

  // 2. Banked High-Res Track Surface + 1K CC0 Asphalt PBR Maps + Regional Kerbs & 3D Sausage Kerbs
  const asphaltURepeat = Math.max(4, Math.round((halfW * 2) / 3.0));
  const asphaltVRepeat = Math.max(350, Math.round(trackLen / 6));
  textures.asphaltAlbedo.wrapS = textures.asphaltAlbedo.wrapT = THREE.RepeatWrapping;
  textures.asphaltAlbedo.repeat.set(asphaltURepeat, 1);
  textures.asphaltNormal.wrapS = textures.asphaltNormal.wrapT = THREE.RepeatWrapping;
  textures.asphaltNormal.repeat.set(asphaltURepeat, 1);
  textures.asphaltBump.wrapS = textures.asphaltBump.wrapT = THREE.RepeatWrapping;
  textures.asphaltBump.repeat.set(asphaltURepeat, 1);
  textures.asphaltRoughness.wrapS = textures.asphaltRoughness.wrapT = THREE.RepeatWrapping;
  textures.asphaltRoughness.repeat.set(asphaltURepeat, 1);

  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x2a2d32,
    map: textures.asphaltAlbedo,
    normalMap: isSoftwareGl ? null : textures.asphaltNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    bumpMap: isSoftwareGl ? textures.asphaltBump : null,
    bumpScale: 0.02,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.88,
    metalness: 0.05,
    envMapIntensity: 0.3,
  });
  asphaltUniforms = enhanceAsphaltMaterial(asphaltMat, 0.0);
  loadExternalAsphaltPbrAsync(
    asphaltMat,
    asphaltURepeat,
    isLowDetail ? 4 : 16,
    disposables,
    isMobile || isSoftwareGl
  );
  const asphaltMesh = buildTrackStrip(
    group,
    meshSamples,
    -halfW,
    halfW,
    0,
    asphaltMat,
    asphaltVRepeat,
    true
  );
  disposables.push(asphaltMesh.geometry, asphaltMat);

  const lineMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const leftLine = buildTrackStrip(
    group,
    meshSamples,
    -(halfW + 0.28),
    -halfW,
    0.024,
    lineMat,
    1,
    true
  );
  const rightLine = buildTrackStrip(
    group,
    meshSamples,
    halfW,
    halfW + 0.28,
    0.024,
    lineMat,
    1,
    true
  );
  disposables.push(leftLine.geometry, rightLine.geometry, lineMat);

  // Circuit-authentic regional kerb colors (Black/White Silverstone, Red/Yellow Spa, Tricolore Monza, Orange/White Zandvoort, etc.)
  let kerbMap: THREE.Texture = textures.kerbAlbedo;
  if (typeof document !== 'undefined' && track.kerbColors && track.kerbColors.length >= 2) {
    const regionKerbTex = createRegionKerbTexture(track.kerbColors, isLowDetail ? 4 : 16);
    disposables.push(regionKerbTex);
    kerbMap = regionKerbTex;
  }

  const kerbMat = new THREE.MeshStandardMaterial({
    color: 0xeaecef,
    map: kerbMap,
    normalMap: isSoftwareGl ? null : textures.kerbNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    bumpMap: isSoftwareGl ? textures.kerbBump : null,
    bumpScale: 0.04,
    roughness: 0.75,
    metalness: 0.02,
    envMapIntensity: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  if (!isSoftwareGl) {
    enhanceKerbMaterial(kerbMat);
  }
  const kerbTiles = Math.max(180, Math.round(trackLen / 14));
  const leftKerb = buildBeveledKerbStrip(
    group,
    meshSamples,
    -(halfW + 0.28),
    -kerbOuter,
    kerbMat,
    kerbTiles,
    true
  );
  const rightKerb = buildBeveledKerbStrip(
    group,
    meshSamples,
    halfW + 0.28,
    kerbOuter,
    kerbMat,
    kerbTiles,
    true
  );
  disposables.push(leftKerb.geometry, rightKerb.geometry, kerbMat);

  // 3D Instanced FIA Yellow/Orange Apex Sausage Kerbs on tight chicane/hairpin apexes (kerbL/R === 3)
  {
    const sausagePositions: Array<{ x: number; y: number; z: number; heading: number; bank: number }> = [];
    for (let i = 0; i < nSeg; i++) {
      const s = samples[i];
      if (s.kerbL === 3) {
        const lat = -(halfW + 0.95);
        sausagePositions.push({
          x: s.x + s.rx * lat,
          y: bankedY(s, lat, 0.075),
          z: s.z + s.rz * lat,
          heading: Math.atan2(s.tx, s.tz),
          bank: s.bank ?? 0,
        });
      }
      if (s.kerbR === 3) {
        const lat = halfW + 0.95;
        sausagePositions.push({
          x: s.x + s.rx * lat,
          y: bankedY(s, lat, 0.075),
          z: s.z + s.rz * lat,
          heading: Math.atan2(s.tx, s.tz),
          bank: s.bank ?? 0,
        });
      }
    }
    if (sausagePositions.length > 0) {
      const sausageGeo = new THREE.CylinderGeometry(0.18, 0.22, 3.6, 8);
      sausageGeo.rotateX(Math.PI / 2);
      sausageGeo.scale(1.2, 0.45, 1.0);
      const sausageMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.46,
        metalness: 0.05,
      });
      const sausages = new THREE.InstancedMesh(sausageGeo, sausageMat, sausagePositions.length);
      sausages.receiveShadow = true;
      for (let i = 0; i < sausagePositions.length; i++) {
        const sp = sausagePositions[i];
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(0, sp.heading, -sp.bank);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        sausages.setMatrixAt(i, dummy.matrix);
      }
      sausages.instanceMatrix.needsUpdate = true;
      sausages.computeBoundingSphere();
      group.add(sausages);
      disposables.push(sausageGeo, sausageMat);
    }
  }

  // Painted DRS Activation Lines & Official FIA Sector 1 / Sector 2 Tarmac Lines
  {
    const markingGeo = new THREE.PlaneGeometry(halfW * 2, 0.42);
    markingGeo.rotateX(-Math.PI / 2);
    const drsLineMat = new THREE.MeshBasicMaterial({
      color: 0x38ef7d,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const sectorLineMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const drsList = track.drsZones ?? [];
    for (let d = 0; d < drsList.length; d++) {
      const ds = sampleAt(drsList[d].startU, track);
      const line = new THREE.Mesh(markingGeo, drsLineMat);
      line.position.set(ds.x, ds.y + 0.032, ds.z);
      line.rotation.set(0, Math.atan2(ds.tx, ds.tz), -(ds.bank ?? 0));
      group.add(line);
    }
    const secList = track.sectors ?? [0.33, 0.67];
    for (let si = 0; si < secList.length; si++) {
      const ss = sampleAt(secList[si], track);
      const line = new THREE.Mesh(markingGeo, sectorLineMat);
      line.position.set(ss.x, ss.y + 0.032, ss.z);
      line.rotation.set(0, Math.atan2(ss.tx, ss.tz), -(ss.bank ?? 0));
      group.add(line);
    }
    disposables.push(markingGeo, drsLineMat, sectorLineMat);
  }

  // Run-off zones: street concrete apron, FIA high-friction painted stripe tarmac, or classic gravel trap
  const runoffStyle = track.runoffStyle ?? (isStreet ? 'street_concrete' : 'gravel');
  const isPaintedRunoff =
    runoffStyle === 'fia_blue' || runoffStyle === 'fia_red' || runoffStyle === 'fia_teal';
  if ((isStreet && !isPaintedRunoff) || runoffStyle === 'street_concrete') {
    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x4b515a,
      roughness: 0.92,
    });
    const leftApron = buildTrackStrip(
      group,
      meshSamples,
      -(kerbOuter + 1.15),
      -kerbOuter,
      -0.01,
      apronMat,
      1,
      true
    );
    const rightApron = buildTrackStrip(
      group,
      meshSamples,
      kerbOuter,
      kerbOuter + 1.15,
      -0.01,
      apronMat,
      1,
      true
    );
    disposables.push(leftApron.geometry, rightApron.geometry, apronMat);
  } else {
    let runoffMap: THREE.Texture = textures.gravelAlbedo;
    let runoffColor = isDesert ? 0xd9c7aa : 0xffffff;
    let runoffRough = 0.98;
    if (
      typeof document !== 'undefined' &&
      (runoffStyle === 'fia_blue' || runoffStyle === 'fia_red' || runoffStyle === 'fia_teal')
    ) {
      const palette: [string, string] =
        runoffStyle === 'fia_teal'
          ? ['#0c4a6e', '#06b6d4']
          : runoffStyle === 'fia_red'
          ? ['#3f3f46', '#dc2626']
          : ['#1e3a8a', '#3b82f6'];
      const stripeTex = createFiaRunoffStripeTexture(palette[0], palette[1], isLowDetail ? 4 : 12);
      disposables.push(stripeTex);
      runoffMap = stripeTex;
      runoffColor = 0xdbe2ea;
      runoffRough = 0.86;
    }

    const gravelMat = new THREE.MeshStandardMaterial({
      color: runoffColor,
      map: runoffMap,
      roughness: runoffRough,
    });
    const runoffTiles = Math.max(120, Math.round(trackLen / 22));
    const leftGravel = buildTrackStrip(
      group,
      meshSamples,
      -(track.barrierOffset + 0.1),
      -kerbOuter,
      -0.02,
      gravelMat,
      runoffTiles,
      true
    );
    const rightGravel = buildTrackStrip(
      group,
      meshSamples,
      kerbOuter,
      track.barrierOffset + 0.1,
      -0.02,
      gravelMat,
      runoffTiles,
      true
    );
    disposables.push(leftGravel.geometry, rightGravel.geometry, gravelMat);
  }

  // Parallel Pit Lane Ribbon + Pit Entry / Exit 80 km/h FIA Speed-Limit Boards
  const pitMesh = buildPitLaneRibbon(group, track, asphaltMat);
  if (pitMesh) disposables.push(pitMesh.geometry);
  if (typeof document !== 'undefined' && track.pitLane && track.pitLane.length >= 10) {
    const pitBoardGeo = new THREE.BoxGeometry(1.4, 1.4, 0.16);
    const pitPostGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6);
    const pitPostMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.45, metalness: 0.7 });
    const pit80Tex = createBoardTexture('80', '#f8fafc', '#dc2626');
    const pit80Mat = new THREE.MeshStandardMaterial({ map: pit80Tex, roughness: 0.45 });
    const pStart = track.pitLane[Math.min(5, track.pitLane.length - 1)];
    const pEnd = track.pitLane[Math.max(0, track.pitLane.length - 6)];
    [pStart, pEnd].forEach((pt) => {
      const grp = new THREE.Group();
      grp.position.set(pt.x + pt.rx * 4.8, pt.y, pt.z + pt.rz * 4.8);
      grp.rotation.y = Math.atan2(pt.tx, pt.tz);
      const post = new THREE.Mesh(pitPostGeo, pitPostMat);
      post.position.y = 1.1;
      const sign = new THREE.Mesh(pitBoardGeo, pit80Mat);
      sign.position.y = 2.15;
      grp.add(post, sign);
      group.add(grp);
    });
    disposables.push(pitBoardGeo, pitPostGeo, pitPostMat, pit80Tex, pit80Mat);
  }

  // Painted FIA Team Pit Stop Box (u = 0.012 on parallel pit lane ribbon) + Pit Entry Chevron Guide
  if (!isStreet && track.pitLane && track.pitLane.length >= 10) {
    const pitBoxLat = track.barrierOffset + 4.9;
    const pbSample = sampleAt(0.012, track);
    const pbHeading = Math.atan2(pbSample.tx, pbSample.tz);
    const pbGroup = new THREE.Group();
    pbGroup.position.set(
      pbSample.x + pbSample.rx * pitBoxLat,
      pbSample.y + 0.036,
      pbSample.z + pbSample.rz * pitBoxLat
    );
    pbGroup.rotation.y = pbHeading;

    const boxPadGeo = new THREE.PlaneGeometry(3.4, 6.2);
    boxPadGeo.rotateX(-Math.PI / 2);
    const boxStopGeo = new THREE.PlaneGeometry(3.5, 0.36);
    boxStopGeo.rotateX(-Math.PI / 2);
    const boxRailGeo = new THREE.PlaneGeometry(0.24, 6.2);
    boxRailGeo.rotateX(-Math.PI / 2);

    const boxRedMat = new THREE.MeshBasicMaterial({
      color: 0xdc2626,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const boxYellowMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });

    const boxPad = new THREE.Mesh(boxPadGeo, boxRedMat);
    const stopBar = new THREE.Mesh(boxStopGeo, boxYellowMat);
    stopBar.position.set(0, 0.002, 2.9);
    const leftRail = new THREE.Mesh(boxRailGeo, boxYellowMat);
    leftRail.position.set(-1.65, 0.002, 0);
    const rightRail = new THREE.Mesh(boxRailGeo, boxYellowMat);
    rightRail.position.set(1.65, 0.002, 0);

    pbGroup.add(boxPad, stopBar, leftRail, rightRail);
    group.add(pbGroup);
    disposables.push(boxPadGeo, boxStopGeo, boxRailGeo, boxRedMat, boxYellowMat);
  }

  // 3. Start / Finish Checker Line & 6 FIA Grid Boxes
  const startU = track.startLineU ?? 0;
  const s0 = sampleAt(startU, track);
  const startHeading = Math.atan2(s0.tx, s0.tz);

  const chkGeo = new THREE.PlaneGeometry(halfW * 2, 3.8);
  chkGeo.rotateX(-Math.PI / 2);
  const chkMat = new THREE.MeshStandardMaterial({
    map: textures.checkerAlbedo,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const chkMesh = new THREE.Mesh(chkGeo, chkMat);
  chkMesh.position.set(s0.x, s0.y + 0.032, s0.z);
  chkMesh.rotation.y = startHeading;
  chkMesh.receiveShadow = true;
  group.add(chkMesh);
  disposables.push(chkGeo, chkMat);

  const gridStripGeo = new THREE.PlaneGeometry(2.1, 0.22);
  gridStripGeo.rotateX(-Math.PI / 2);
  const gridSideGeo = new THREE.PlaneGeometry(0.18, 2.6);
  gridSideGeo.rotateX(-Math.PI / 2);
  const gridMat = new THREE.MeshBasicMaterial({
    color: 0xf4f6f8,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  // All 23 FIA staggered starting grid boxes batched into 2 InstancedMeshes (69 draw calls -> 2)
  const gridCount = 23;
  const gridFrontBars = new THREE.InstancedMesh(gridStripGeo, gridMat, gridCount);
  const gridSideBars = new THREE.InstancedMesh(gridSideGeo, gridMat, gridCount * 2);
  let sideBarIdx = 0;
  for (let i = 0; i < gridCount; i++) {
    const distOffset = -11 - i * 7.2;
    const lateralOffset = i % 2 === 0 ? -2.65 : 2.65;
    const gu = wrapU(startU + distOffset / trackLen);
    const gs = sampleAt(gu, track);
    const gHeading = Math.atan2(gs.tx, gs.tz);
    const gx = gs.x + gs.rx * lateralOffset;
    const gy = gs.y + 0.03;
    const gz = gs.z + gs.rz * lateralOffset;
    const sinH = Math.sin(gHeading);
    const cosH = Math.cos(gHeading);

    // Front bar at local (0, 0, 2.75)
    dummy.position.set(gx + sinH * 2.75, gy, gz + cosH * 2.75);
    dummy.rotation.set(0, gHeading, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    gridFrontBars.setMatrixAt(i, dummy.matrix);

    // Left bar at local (+1.0, 0, 1.45) and right bar at local (-1.0, 0, 1.45)
    dummy.position.set(gx + cosH * 1.0 + sinH * 1.45, gy, gz - sinH * 1.0 + cosH * 1.45);
    dummy.updateMatrix();
    gridSideBars.setMatrixAt(sideBarIdx++, dummy.matrix);

    dummy.position.set(gx - cosH * 1.0 + sinH * 1.45, gy, gz + sinH * 1.0 + cosH * 1.45);
    dummy.updateMatrix();
    gridSideBars.setMatrixAt(sideBarIdx++, dummy.matrix);
  }
  gridFrontBars.instanceMatrix.needsUpdate = true;
  gridSideBars.instanceMatrix.needsUpdate = true;
  gridFrontBars.computeBoundingSphere();
  gridSideBars.computeBoundingSphere();
  group.add(gridFrontBars, gridSideBars);
  disposables.push(gridStripGeo, gridSideGeo, gridMat);

  // Universal Braking Distance Boards (150m, 100m, 50m) — always visible for cockpit/FOV braking references
  if (track.brakingBoards.length > 0) {
    const boardGeo = new THREE.BoxGeometry(1.5, 1.4, 0.16);
    const boardPostGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6);
    const boardPostMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.42,
      metalness: 0.72,
    });
    const tex150 = createBoardTexture('150', '#f4f6f8', '#111418');
    const tex100 = createBoardTexture('100', '#f4f6f8', '#111418');
    const tex50 = createBoardTexture('50', '#dc0700', '#ffffff');
    const boardMats: Record<string, THREE.MeshStandardMaterial> = {
      '150': new THREE.MeshStandardMaterial({
        map: tex150,
        roughness: 0.5,
      }),
      '100': new THREE.MeshStandardMaterial({
        map: tex100,
        roughness: 0.5,
      }),
      '50': new THREE.MeshStandardMaterial({
        map: tex50,
        roughness: 0.5,
      }),
    };
    track.brakingBoards.forEach((bb) => {
      const bs = sampleAt(bb.u, track);
      const latBoard = isStreet ? kerbOuter + 1.85 : kerbOuter + 1.45;
      const bOff = bb.side * latBoard;
      const grp = new THREE.Group();
      grp.position.set(bs.x + bs.rx * bOff, bankedY(bs, bOff, 0), bs.z + bs.rz * bOff);
      grp.rotation.y = Math.atan2(bs.tx, bs.tz);
      const post = new THREE.Mesh(boardPostGeo, boardPostMat);
      post.position.y = 0.9;
      const sign = new THREE.Mesh(boardGeo, boardMats[bb.label] ?? boardMats['100']);
      sign.position.y = 1.65;
      grp.add(post, sign);
      group.add(grp);
    });
    disposables.push(
      boardGeo,
      boardPostGeo,
      boardPostMat,
      tex150,
      tex100,
      tex50,
      ...Object.values(boardMats)
    );
  }

  let lightPodMats: THREE.MeshStandardMaterial[] = [];
  let setFloodlightsImpl: (intensity: number) => void = () => {};
  let updateFloodsImpl: (elapsed: number) => void = () => {};
  let updateCrowdImpl: (elapsed: number) => void = () => {};

  if (options.models && options.models.loadedCount > 0) {
    const glbWorld = buildPreMadeGlbWorldProps({
      group,
      track,
      catalog,
      textures,
      models: options.models,
      samples,
      groundY: GROUND_Y,
      startU,
      kerbOuter,
      vergeOuter,
      isStreet,
      isNight,
      isDesert,
      isLowDetail,
      isSoftwareGl,
      quality,
      castSceneryShadows,
      enableVolumetricFloods,
      disposables,
      floodlightPositions,
    });
    lightPodMats = glbWorld.lightPodMats;
    setFloodlightsImpl = glbWorld.setFloodlights;
    updateFloodsImpl = glbWorld.updateFloods;
  } else {
  // 4. FIA Start / Finish Gantry with Dynamic Track Banner & 5 Light Pods (Headless/Preload Fallback)
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(s0.x, s0.y, s0.z);
  gantryGroup.rotation.y = startHeading;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughness: 0.42,
    metalness: 0.72,
  });
  const pillarGeo = new THREE.BoxGeometry(0.8, 8.2, 0.8);
  const leftPillar = new THREE.Mesh(pillarGeo, steelMat);
  leftPillar.position.set(10.2, 4.1, 0);
  leftPillar.castShadow = !isSoftwareGl;
  const rightPillar = new THREE.Mesh(pillarGeo, steelMat);
  rightPillar.position.set(-10.2, 4.1, 0);
  rightPillar.castShadow = !isSoftwareGl;
  gantryGroup.add(leftPillar, rightPillar);

  const bannerTex = createDynamicGantryBanner(track.circuitName, catalog.city, isNight);
  const bannerGeo = new THREE.BoxGeometry(21.2, 2.2, 0.7);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.48,
    emissive: isNight ? new THREE.Color(0x1e2e44) : new THREE.Color(0x000000),
    emissiveMap: isNight ? bannerTex : null,
    emissiveIntensity: isNight ? 0.85 : 0,
  });
  const beam = new THREE.Mesh(bannerGeo, bannerMat);
  beam.position.set(0, 7.1, 0);
  beam.castShadow = !isSoftwareGl;
  gantryGroup.add(beam);

  const podHousingGeo = new THREE.BoxGeometry(0.7, 1.35, 0.55);
  const lensGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.12, 16);
  lensGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 5; i++) {
    const px = -2.8 + i * 1.4;
    const housing = new THREE.Mesh(podHousingGeo, steelMat);
    housing.position.set(px, 5.4, 0);
    gantryGroup.add(housing);

    const lensMat = new THREE.MeshStandardMaterial({
      color: 0x200808,
      emissive: 0xff1616,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    lightPodMats.push(lensMat);

    const lensLow = new THREE.Mesh(lensGeo, lensMat);
    lensLow.position.set(px, 5.15, -0.26);
    const lensHigh = new THREE.Mesh(lensGeo, lensMat);
    lensHigh.position.set(px, 5.65, -0.26);
    gantryGroup.add(lensLow, lensHigh);
  }
  group.add(gantryGroup);
  disposables.push(
    pillarGeo,
    steelMat,
    bannerGeo,
    bannerMat,
    bannerTex,
    podHousingGeo,
    lensGeo,
    ...lightPodMats
  );

  // 5. Realistic Multi-Tier Pit Complex, Paddock Club Rooftop, Race Control Tower & FIA Pit Wall
  const pitS = sampleAt(wrapU(startU + 0.014), track);
  const pitHeading = Math.atan2(pitS.tx, pitS.tz);
  const pitGroup = new THREE.Group();
  pitGroup.position.set(pitS.x + pitS.rx * 31, pitS.y, pitS.z + pitS.rz * 31);
  pitGroup.rotation.y = pitHeading;

  const pitLen = isStreet ? 82 : 108;
  const pitGeo = new THREE.BoxGeometry(14, 10.9, pitLen);
  const pitMat = new THREE.MeshStandardMaterial({
    map: textures.pitFacadeAlbedo,
    roughness: 0.78,
    metalness: 0.12,
    emissive: isNight ? new THREE.Color(0x667b96) : new THREE.Color(0x000000),
    emissiveMap: isNight ? textures.pitFacadeAlbedo : null,
    emissiveIntensity: isNight ? 0.55 : 0,
  });
  const pitEndMat = new THREE.MeshStandardMaterial({
    color: 0x252b33,
    roughness: 0.72,
    metalness: 0.2,
  });
  const pitBuilding = new THREE.Mesh(pitGeo, [
    pitMat,
    pitMat,
    pitEndMat,
    pitEndMat,
    pitEndMat,
    pitEndMat,
  ]);
  pitBuilding.position.set(0, 4.05, 0);
  pitBuilding.receiveShadow = true;
  pitGroup.add(pitBuilding);

  const pitRoofGeo = new THREE.BoxGeometry(19.6, 0.75, pitLen + 6);
  const pitRoofMat = new THREE.MeshStandardMaterial({
    color: 0x1b2027,
    roughness: 0.45,
    metalness: 0.42,
  });
  const pitRoof = new THREE.Mesh(pitRoofGeo, pitRoofMat);
  pitRoof.position.set(1.6, 9.75, 0);
  pitGroup.add(pitRoof);

  // Paddock Club Rooftop Glass Hospitality Pavilion & Cantilevered Tension Canopy Bays
  const paddockClubGlassMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: isNight ? 0x1e3b5c : 0x2a4a6a,
        emissive: isNight ? new THREE.Color(0x60a5fa) : new THREE.Color(0x0d1b2a),
        emissiveIntensity: isNight ? 0.95 : 0.14,
        roughness: 0.14,
        metalness: 0.68,
      })
    : new THREE.MeshPhysicalMaterial({
        color: isNight ? 0x1a3658 : 0x204264,
        emissive: isNight ? new THREE.Color(0x74b4ff) : new THREE.Color(0x0b1a2a),
        emissiveIntensity: isNight ? 1.15 : 0.16,
        roughness: 0.08,
        metalness: 0.48,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.68,
      });
  const canopyWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe6ebf0,
    roughness: 0.55,
    metalness: 0.12,
  });
  const pitClubGeo = new THREE.BoxGeometry(10.5, 3.4, pitLen - 14);
  const pitClub = new THREE.Mesh(pitClubGeo, paddockClubGlassMat);
  pitClub.position.set(-1.2, 11.8, -4);
  pitGroup.add(pitClub);

  const pitCanopyGeo = new THREE.BoxGeometry(14.5, 0.35, pitLen - 10);
  const pitCanopy = new THREE.Mesh(pitCanopyGeo, canopyWhiteMat);
  pitCanopy.position.set(0.4, 13.8, -4);
  pitCanopy.rotation.z = -0.05;
  pitGroup.add(pitCanopy);

  const pitTerraceRailGeo = new THREE.BoxGeometry(0.18, 1.15, pitLen + 2);
  const pitTerraceRail = new THREE.Mesh(pitTerraceRailGeo, paddockClubGlassMat);
  pitTerraceRail.position.set(10.8, 10.65, 0);
  pitGroup.add(pitTerraceRail);

  // Overhead Garage Pit-Stop Boom Arms extending over the pit lane apron (+X points toward track)
  const boomCount = 10;
  const boomArmGeo = new THREE.BoxGeometry(4.4, 0.28, 0.32);
  const boomRibGeo = new THREE.BoxGeometry(15.2, 0.35, 0.42);
  const pitBooms = new THREE.InstancedMesh(boomArmGeo, steelMat, boomCount);
  const canopyRibs = new THREE.InstancedMesh(boomRibGeo, steelMat, boomCount);
  for (let b = 0; b < boomCount; b++) {
    const bz = -pitLen * 0.44 + (b / (boomCount - 1)) * pitLen * 0.88;
    dummy.position.set(9.1, 4.65, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pitBooms.setMatrixAt(b, dummy.matrix);

    dummy.position.set(0.4, 13.55, bz - 2);
    dummy.rotation.set(0, 0, -0.05);
    dummy.updateMatrix();
    canopyRibs.setMatrixAt(b, dummy.matrix);
  }
  pitBooms.instanceMatrix.needsUpdate = true;
  canopyRibs.instanceMatrix.needsUpdate = true;
  pitGroup.add(pitBooms, canopyRibs);

  // Multi-Tier Architectural Race Control Tower (Panoramic Glass Deck, Visor Roof, Radar Dome & Masts)
  const towerGeo = new THREE.BoxGeometry(8.4, 16.5, 9.2);
  const towerMat = new THREE.MeshStandardMaterial({
    color: 0x26313e,
    roughness: 0.42,
    metalness: 0.52,
    emissive: isNight ? new THREE.Color(0x0d2136) : new THREE.Color(0x000000),
    emissiveIntensity: isNight ? 0.55 : 0,
  });
  const towerZ = pitLen * 0.42;
  const tower = new THREE.Mesh(towerGeo, towerMat);
  tower.position.set(1.8, 8.25, towerZ);
  pitGroup.add(tower);

  const towerDeckGeo = new THREE.BoxGeometry(10.6, 3.6, 10.8);
  const towerDeck = new THREE.Mesh(towerDeckGeo, paddockClubGlassMat);
  towerDeck.position.set(2.4, 18.2, towerZ);
  const towerVisorGeo = new THREE.BoxGeometry(12.8, 0.55, 12.6);
  const towerVisor = new THREE.Mesh(towerVisorGeo, pitRoofMat);
  towerVisor.position.set(2.6, 20.25, towerZ);
  const radarDomeGeo = new THREE.SphereGeometry(1.45, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65);
  const radarDome = new THREE.Mesh(radarDomeGeo, canopyWhiteMat);
  radarDome.position.set(1.2, 20.5, towerZ - 1.4);
  const antennaMastGeo = new THREE.CylinderGeometry(0.08, 0.14, 7.5, 6);
  const antenna1 = new THREE.Mesh(antennaMastGeo, steelMat);
  antenna1.position.set(3.2, 24.1, towerZ + 2.2);
  const antenna2 = new THREE.Mesh(antennaMastGeo, steelMat);
  antenna2.position.set(0.4, 23.4, towerZ + 2.6);
  antenna2.scale.y = 0.78;
  pitGroup.add(towerDeck, towerVisor, radarDome, antenna1, antenna2);

  // FIA Pit Wall Concrete Divider & 9 Team Pit-Wall Command Stands (permanent circuits with full pit lane)
  const pitWallParts: Array<{ dispose: () => void }> = [
    paddockClubGlassMat,
    canopyWhiteMat,
    pitClubGeo,
    pitCanopyGeo,
    pitTerraceRailGeo,
    boomArmGeo,
    boomRibGeo,
    towerDeckGeo,
    towerVisorGeo,
    radarDomeGeo,
    antennaMastGeo,
  ];
  if (!isStreet && track.pitLane && track.pitLane.length >= 10) {
    const pitWallLocalX = 31 - Math.max(kerbOuter + 2.6, 13.4);
    const pwDividerGeo = new THREE.BoxGeometry(0.55, 1.15, pitLen - 6);
    const pwDividerMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6de,
      map: textures.concreteAlbedo,
      roughness: 0.85,
    });
    const pwDivider = new THREE.Mesh(pwDividerGeo, pwDividerMat);
    pwDivider.position.set(pitWallLocalX, 0.58, 0);
    pitGroup.add(pwDivider);

    const standCount = 9;
    const standRoofGeo = new THREE.BoxGeometry(2.05, 0.22, 6.2);
    const standBackGeo = new THREE.BoxGeometry(0.18, 2.3, 6.0);
    const standScreenGeo = new THREE.BoxGeometry(0.14, 0.65, 5.1);
    const standScreenMat = new THREE.MeshStandardMaterial({
      color: 0x0b1624,
      emissive: new THREE.Color(isNight ? 0x38bdf8 : 0x0ea5e9),
      emissiveIntensity: isNight ? 1.85 : 0.75,
      roughness: 0.18,
    });
    const pwRoofs = new THREE.InstancedMesh(standRoofGeo, pitRoofMat, standCount);
    const pwBacks = new THREE.InstancedMesh(standBackGeo, steelMat, standCount);
    const pwScreens = new THREE.InstancedMesh(standScreenGeo, standScreenMat, standCount);
    for (let k = 0; k < standCount; k++) {
      const kz = -pitLen * 0.41 + (k / (standCount - 1)) * pitLen * 0.82;
      dummy.position.set(pitWallLocalX - 0.85, 2.85, kz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      pwRoofs.setMatrixAt(k, dummy.matrix);

      dummy.position.set(pitWallLocalX + 0.1, 1.7, kz);
      dummy.updateMatrix();
      pwBacks.setMatrixAt(k, dummy.matrix);

      dummy.position.set(pitWallLocalX - 0.18, 1.95, kz);
      dummy.updateMatrix();
      pwScreens.setMatrixAt(k, dummy.matrix);
    }
    pwRoofs.instanceMatrix.needsUpdate = true;
    pwBacks.instanceMatrix.needsUpdate = true;
    pwScreens.instanceMatrix.needsUpdate = true;
    pitGroup.add(pwRoofs, pwBacks, pwScreens);
    pitWallParts.push(
      pwDividerGeo,
      pwDividerMat,
      standRoofGeo,
      standBackGeo,
      standScreenGeo,
      standScreenMat
    );
  }
  disposables.push(...pitWallParts);
  // Track clearance helper so trackside grandstands, Jumbotrons, paddock trucks & bridges never overlap another loop of the track or pit lane
  const isClearOfOtherTrackLoops = (
    wx: number,
    wz: number,
    localU: number,
    minClearM: number,
    ignoreUWindow = 0.045
  ): boolean => {
    const minSq = minClearM * minClearM;
    for (let i = 0; i < nSeg; i++) {
      const su = i / nSeg;
      let du = Math.abs(su - localU);
      if (du > 0.5) du = 1 - du;
      if (du < ignoreUWindow) continue;
      const dx = samples[i].x - wx;
      const dz = samples[i].z - wz;
      if (dx * dx + dz * dz < minSq) return false;
    }
    if (track.pitLane) {
      for (let i = 0; i < track.pitLane.length; i += 2) {
        const dx = track.pitLane[i].x - wx;
        const dz = track.pitLane[i].z - wz;
        if (dx * dx + dz * dz < 16 * 16) return false;
      }
    }
    return true;
  };

  // 5B. Paddock Team Hospitality Motorhomes & Transporter Trucks behind Pit Complex
  // Note: In pitGroup (rotation.y = atan2(tx, tz)), local -X points in (+rx, +rz) AWAY from the track behind the pit building!
  const motorhomeGeo = new THREE.BoxGeometry(11.5, 6.6, 8.2);
  const motorhomeGlassGeo = new THREE.BoxGeometry(11.8, 2.4, 7.6);
  const truckTrailerGeo = new THREE.BoxGeometry(12.5, 4.1, 2.85);
  const motorhomeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.38,
    metalness: 0.32,
  });
  const motorhomeGlassMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1e3a5f : 0x26466d,
    emissive: isNight ? new THREE.Color(0x38bdf8) : new THREE.Color(0x09131e),
    emissiveIntensity: isNight ? 0.85 : 0.15,
    roughness: 0.15,
    metalness: 0.65,
  });
  const teamAccentColors = [
    0x1e293b, 0xff8000, 0x1e41ff, 0x00d2be, 0x006f62, 0x005aff, 0x2293d1, 0x334155,
  ];
  const pitBaseU = wrapU(startU + 0.014);
  for (let mh = 0; mh < 6; mh++) {
    const mz = -pitLen * 0.42 + mh * (pitLen * 0.168);
    // World coordinates at local (-17.5, 0, mz) => 48.5m outside centerline behind pit building
    const mhWorldX = pitS.x + pitS.rx * 48.5 + pitS.tx * mz;
    const mhWorldZ = pitS.z + pitS.rz * 48.5 + pitS.tz * mz;
    if (isClearOfOtherTrackLoops(mhWorldX, mhWorldZ, pitBaseU, 30, 0.06)) {
      const mhMesh = new THREE.Mesh(motorhomeGeo, motorhomeMat);
      mhMesh.position.set(-17.5, 3.3, mz);
      const mhGlass = new THREE.Mesh(motorhomeGlassGeo, motorhomeGlassMat);
      mhGlass.position.set(-17.5, 4.8, mz);
      pitGroup.add(mhMesh, mhGlass);
    }

    const trWorldX = pitS.x + pitS.rx * 63.5 + pitS.tx * mz;
    const trWorldZ = pitS.z + pitS.rz * 63.5 + pitS.tz * mz;
    if (isClearOfOtherTrackLoops(trWorldX, trWorldZ, pitBaseU, 32, 0.06)) {
      const truckMat = new THREE.MeshStandardMaterial({
        color: teamAccentColors[mh % teamAccentColors.length],
        roughness: 0.35,
        metalness: 0.25,
      });
      const trailerL = new THREE.Mesh(truckTrailerGeo, truckMat);
      trailerL.position.set(-32.5, 2.05, mz - 2.1);
      const trailerR = new THREE.Mesh(truckTrailerGeo, truckMat);
      trailerR.position.set(-32.5, 2.05, mz + 2.1);
      pitGroup.add(trailerL, trailerR);
      disposables.push(truckMat);
    }
  }
  group.add(pitGroup);
  disposables.push(
    pitGeo,
    pitMat,
    pitEndMat,
    pitRoofGeo,
    pitRoofMat,
    towerGeo,
    towerMat,
    motorhomeGeo,
    motorhomeGlassGeo,
    truckTrailerGeo,
    motorhomeMat,
    motorhomeGlassMat
  );

  // 6. Multi-Section Stadium Grandstands Around the Circuit (Batched into 8 InstancedMeshes: ~264 draw calls -> 8!)
  const concMat = new THREE.MeshStandardMaterial({
    color: 0xd0d5dc,
    map: textures.concreteAlbedo,
    normalMap: isSoftwareGl ? null : textures.concreteNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    bumpMap: isSoftwareGl ? textures.concreteBump : null,
    bumpScale: 0.025,
    roughness: 0.88,
  });
  const crowdMat = new THREE.MeshStandardMaterial({ map: textures.crowdAlbedo, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.36, metalness: 0.65 });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xaab6c4,
    roughness: 0.22,
    metalness: 0.65,
    transparent: true,
    opacity: 0.65,
  });
  const vipGlassMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: isNight ? 0x203b5c : 0x2b4b6b,
        emissive: isNight ? new THREE.Color(0x60a5fa) : new THREE.Color(0x0b1622),
        emissiveIntensity: isNight ? 1.15 : 0.14,
        roughness: 0.12,
        metalness: 0.68,
      })
    : new THREE.MeshPhysicalMaterial({
        color: isNight ? 0x1c385a : 0x224668,
        emissive: isNight ? new THREE.Color(0x74b4ff) : new THREE.Color(0x0a1624),
        emissiveIntensity: isNight ? 1.25 : 0.16,
        roughness: 0.08,
        metalness: 0.48,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.65,
      });

  const gsLat = isStreet ? 18.5 : 21.5;
  const candidateStands: Array<{ uPos: number; lateralDist: number; lengthZ: number; facingSign: number }> = [
    { uPos: startU - 0.025, lateralDist: -gsLat, lengthZ: isStreet ? 58 : 72, facingSign: -1 },
    { uPos: startU + 0.006, lateralDist: -gsLat, lengthZ: isStreet ? 56 : 70, facingSign: -1 },
    { uPos: startU - 0.056, lateralDist: gsLat, lengthZ: isStreet ? 52 : 64, facingSign: 1 },
    { uPos: startU + 0.052, lateralDist: gsLat, lengthZ: isStreet ? 52 : 64, facingSign: 1 },
    { uPos: startU + 0.068, lateralDist: -gsLat, lengthZ: 56, facingSign: -1 },
    { uPos: 0.12, lateralDist: -gsLat, lengthZ: 54, facingSign: -1 },
    { uPos: 0.18, lateralDist: gsLat, lengthZ: 58, facingSign: 1 },
    { uPos: 0.27, lateralDist: -gsLat, lengthZ: 62, facingSign: -1 },
    { uPos: 0.34, lateralDist: gsLat, lengthZ: 56, facingSign: 1 },
    { uPos: 0.43, lateralDist: gsLat, lengthZ: 56, facingSign: 1 },
    { uPos: 0.50, lateralDist: -gsLat, lengthZ: 54, facingSign: -1 },
    { uPos: 0.58, lateralDist: -gsLat, lengthZ: 60, facingSign: -1 },
    { uPos: 0.66, lateralDist: gsLat, lengthZ: 54, facingSign: 1 },
    { uPos: 0.74, lateralDist: gsLat, lengthZ: 58, facingSign: 1 },
    { uPos: 0.81, lateralDist: -gsLat, lengthZ: 56, facingSign: -1 },
    { uPos: 0.88, lateralDist: -gsLat, lengthZ: 62, facingSign: -1 },
  ];

  const validStands: Array<{ wx: number; wy: number; wz: number; rotY: number; lengthZ: number }> = [];
  for (let i = 0; i < candidateStands.length; i++) {
    const sp = candidateStands[i];
    const uw = wrapU(sp.uPos);
    const gs = sampleAt(uw, track);
    const wx = gs.x + gs.rx * sp.lateralDist;
    const wz = gs.z + gs.rz * sp.lateralDist;
    if (!isClearOfOtherTrackLoops(wx, wz, uw, 24, 0.055)) continue;
    validStands.push({
      wx,
      wy: gs.y,
      wz,
      rotY: Math.atan2(gs.tx, gs.tz) + (sp.facingSign > 0 ? Math.PI : 0),
      lengthZ: sp.lengthZ,
    });
  }

  const gsCount = validStands.length;
  if (gsCount > 0) {
    const unitStepGeo = new THREE.BoxGeometry(2.6, 1.05, 1);
    const unitSeatGeo = new THREE.BoxGeometry(0.5, 0.85, 1);
    const unitWallGeo = new THREE.BoxGeometry(0.35, 1.15, 1);
    const unitRailGeo = new THREE.BoxGeometry(0.12, 0.8, 1);
    const unitRoofGeo = new THREE.BoxGeometry(17.5, 0.45, 1);
    const unitVipGeo = new THREE.BoxGeometry(2.6, 2.35, 1);
    const unitBackConcourseGeo = new THREE.BoxGeometry(0.95, 6.6, 1);
    const unitFasciaGeo = new THREE.BoxGeometry(0.28, 0.62, 1);
    const colGeo = new THREE.BoxGeometry(0.45, 9.4, 0.45);
    const trussGeo = new THREE.BoxGeometry(16.8, 0.24, 0.24);

    const stepInst = new THREE.InstancedMesh(unitStepGeo, concMat, gsCount * 6);
    stepInst.receiveShadow = true;
    const seatInst = new THREE.InstancedMesh(unitSeatGeo, crowdMat, gsCount * 6);
    const wallInst = new THREE.InstancedMesh(unitWallGeo, concMat, gsCount);
    const railInst = new THREE.InstancedMesh(unitRailGeo, railMat, gsCount);
    const roofInst = new THREE.InstancedMesh(unitRoofGeo, roofMat, gsCount);
    roofInst.castShadow = castSceneryShadows;
    const vipInst = new THREE.InstancedMesh(unitVipGeo, vipGlassMat, gsCount);
    const backConcourseInst = new THREE.InstancedMesh(unitBackConcourseGeo, concMat, gsCount);
    const fasciaInst = new THREE.InstancedMesh(unitFasciaGeo, bannerMat, gsCount);
    const colInst = new THREE.InstancedMesh(colGeo, steelMat, gsCount * 4);
    colInst.castShadow = castSceneryShadows;
    const trussInst = new THREE.InstancedMesh(trussGeo, steelMat, gsCount * 4);

    const standMat4 = new THREE.Matrix4();
    const localMat4 = new THREE.Matrix4();
    const worldMat4 = new THREE.Matrix4();
    const standPos = new THREE.Vector3();
    const standQuat = new THREE.Quaternion();
    const standScale = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const partObj = new THREE.Object3D();

    let rowIdx = 0;
    let colIdx = 0;
    for (let sIdx = 0; sIdx < gsCount; sIdx++) {
      const st = validStands[sIdx];
      const lenZ = st.lengthZ;
      standPos.set(st.wx, st.wy, st.wz);
      standQuat.setFromAxisAngle(yAxis, st.rotY);
      standMat4.compose(standPos, standQuat, standScale);

      const composePart = (
        lx: number,
        ly: number,
        lz: number,
        rz: number,
        sx: number,
        sy: number,
        sz: number
      ) => {
        partObj.position.set(lx, ly, lz);
        partObj.rotation.set(0, 0, rz);
        partObj.scale.set(sx, sy, sz);
        partObj.updateMatrix();
        localMat4.copy(partObj.matrix);
        worldMat4.multiplyMatrices(standMat4, localMat4);
        return worldMat4;
      };

      for (let row = 0; row < 6; row++) {
        stepInst.setMatrixAt(rowIdx, composePart(row * 2.3, 0.52 + row * 1.0, 0, 0, 1, 1, lenZ));
        seatInst.setMatrixAt(rowIdx, composePart(row * 2.3 - 0.9, 1.25 + row * 1.0, 0, 0, 1, 1, lenZ - 1));
        rowIdx++;
      }

      wallInst.setMatrixAt(sIdx, composePart(-1.25, 0.58, 0, 0, 1, 1, lenZ));
      railInst.setMatrixAt(sIdx, composePart(-1.25, 1.48, 0, 0, 1, 1, lenZ));
      roofInst.setMatrixAt(sIdx, composePart(6.5, 9.6, 0, 0.09, 1, 1, lenZ + 2));
      vipInst.setMatrixAt(sIdx, composePart(13.8, 7.6, 0, 0, 1, 1, lenZ - 2));
      backConcourseInst.setMatrixAt(sIdx, composePart(14.7, 3.3, 0, 0, 1, 1, lenZ));
      fasciaInst.setMatrixAt(sIdx, composePart(-2.15, 8.95, 0, 0, 1, 1, lenZ + 1.4));

      const czOffsets = [-lenZ * 0.44, -lenZ * 0.15, lenZ * 0.15, lenZ * 0.44];
      for (let c = 0; c < 4; c++) {
        const cz = czOffsets[c];
        colInst.setMatrixAt(colIdx, composePart(13.2, 4.7, cz, 0, 1, 1, 1));
        trussInst.setMatrixAt(colIdx, composePart(6.4, 9.3, cz, 0.09, 1, 1, 1));
        colIdx++;
      }
    }

    const allGsInst = [
      stepInst,
      seatInst,
      wallInst,
      railInst,
      roofInst,
      vipInst,
      backConcourseInst,
      fasciaInst,
      colInst,
      trussInst,
    ];
    allGsInst.forEach((im) => {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    disposables.push(
      unitStepGeo,
      unitSeatGeo,
      unitWallGeo,
      unitRailGeo,
      unitRoofGeo,
      unitVipGeo,
      unitBackConcourseGeo,
      unitFasciaGeo,
      colGeo,
      trussGeo
    );
  }
  disposables.push(concMat, crowdMat, roofMat, railMat, vipGlassMat);

  // 6B. Over-Track Sponsor & Sector Timing Bridge Gantries (4 Bridges Around the Lap)
  const bridgeLat = isStreet ? kerbOuter + 1.8 : track.barrierOffset + 1.4;
  const bridgePillarGeo = new THREE.BoxGeometry(1.15, 8.6, 1.8);
  const bridgeSpanGeo = new THREE.BoxGeometry(bridgeLat * 2 + 3.2, 2.35, 1.65);
  const bridgeLedGeo = new THREE.BoxGeometry(bridgeLat * 2 - 1.2, 0.28, 1.75);
  const bridgeLedMat = new THREE.MeshStandardMaterial({
    color: 0xdc0700,
    emissive: new THREE.Color(isNight ? 0x00e5ff : 0xdc0700),
    emissiveIntensity: isNight ? 2.4 : 1.2,
    roughness: 0.3,
  });
  [0.14, 0.37, 0.63, 0.84].forEach((bu) => {
    const uw = wrapU(bu);
    const bs = sampleAt(uw, track);
    const pLx = bs.x - bs.rx * bridgeLat;
    const pLz = bs.z - bs.rz * bridgeLat;
    const pRx = bs.x + bs.rx * bridgeLat;
    const pRz = bs.z + bs.rz * bridgeLat;
    if (
      !isClearOfOtherTrackLoops(pLx, pLz, uw, 18, 0.035) ||
      !isClearOfOtherTrackLoops(pRx, pRz, uw, 18, 0.035)
    ) {
      return;
    }
    const bh = Math.atan2(bs.tx, bs.tz);
    const bGrp = new THREE.Group();
    bGrp.position.set(bs.x, bs.y, bs.z);
    bGrp.rotation.y = bh;

    const pL = new THREE.Mesh(bridgePillarGeo, steelMat);
    pL.position.set(-bridgeLat, 4.3, 0);
    pL.castShadow = castSceneryShadows;
    const pR = new THREE.Mesh(bridgePillarGeo, steelMat);
    pR.position.set(bridgeLat, 4.3, 0);
    pR.castShadow = castSceneryShadows;
    const span = new THREE.Mesh(bridgeSpanGeo, bannerMat);
    span.position.set(0, 7.5, 0);
    span.castShadow = castSceneryShadows;
    const ledStrip = new THREE.Mesh(bridgeLedGeo, bridgeLedMat);
    ledStrip.position.set(0, 6.22, 0);

    bGrp.add(pL, pR, span, ledStrip);
    group.add(bGrp);
  });
  disposables.push(bridgePillarGeo, bridgeSpanGeo, bridgeLedGeo, bridgeLedMat);

  // 6B-2. Architectural Enclosed Glass & Steel Pedestrian Overpass Skybridges (3 Full Walkways)
  {
    const skySpanW = bridgeLat * 2 + 5.8;
    const stairTowerGeo = new THREE.BoxGeometry(4.2, 11.4, 5.2);
    const skyDeckGeo = new THREE.BoxGeometry(skySpanW, 0.85, 4.6);
    const skyGlassGeo = new THREE.BoxGeometry(skySpanW - 3.6, 2.85, 4.1);
    const skyRoofGeo = new THREE.BoxGeometry(skySpanW + 1.8, 0.52, 5.4);
    const skyGlassMat = isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: isNight ? 0x264b75 : 0x385e82,
          emissive: isNight ? new THREE.Color(0x93c5fd) : new THREE.Color(0x0b1622),
          emissiveIntensity: isNight ? 0.92 : 0.12,
          roughness: 0.14,
          metalness: 0.65,
        })
      : new THREE.MeshPhysicalMaterial({
          color: isNight ? 0x224a78 : 0x2d5a82,
          emissive: isNight ? new THREE.Color(0x93c5fd) : new THREE.Color(0x0b1622),
          emissiveIntensity: isNight ? 1.05 : 0.14,
          roughness: 0.08,
          metalness: 0.45,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.72,
        });
    const skyTowerMat = new THREE.MeshStandardMaterial({
      map: textures.concreteAlbedo,
      color: 0xd4dae2,
      roughness: 0.84,
      metalness: 0.08,
    });

    [0.24, 0.51, 0.77].forEach((su) => {
      const uw = wrapU(su);
      const ss = sampleAt(uw, track);
      const tLat = bridgeLat + 2.4;
      const tLx = ss.x - ss.rx * tLat;
      const tLz = ss.z - ss.rz * tLat;
      const tRx = ss.x + ss.rx * tLat;
      const tRz = ss.z + ss.rz * tLat;
      if (
        !isClearOfOtherTrackLoops(tLx, tLz, uw, 20, 0.04) ||
        !isClearOfOtherTrackLoops(tRx, tRz, uw, 20, 0.04)
      ) {
        return;
      }
      const skyGrp = new THREE.Group();
      skyGrp.position.set(ss.x, ss.y, ss.z);
      skyGrp.rotation.y = Math.atan2(ss.tx, ss.tz);

      const towerL = new THREE.Mesh(stairTowerGeo, skyTowerMat);
      towerL.position.set(-tLat, 5.7, 0);
      towerL.castShadow = castSceneryShadows;
      const towerR = new THREE.Mesh(stairTowerGeo, skyTowerMat);
      towerR.position.set(tLat, 5.7, 0);
      towerR.castShadow = castSceneryShadows;
      const deck = new THREE.Mesh(skyDeckGeo, steelMat);
      deck.position.set(0, 7.1, 0);
      const walkway = new THREE.Mesh(skyGlassGeo, skyGlassMat);
      walkway.position.set(0, 8.9, 0);
      const roof = new THREE.Mesh(skyRoofGeo, roofMat);
      roof.position.set(0, 10.6, 0);
      roof.castShadow = castSceneryShadows;

      skyGrp.add(towerL, towerR, deck, walkway, roof);
      group.add(skyGrp);
    });
    disposables.push(
      stairTowerGeo,
      skyDeckGeo,
      skyGlassGeo,
      skyRoofGeo,
      skyGlassMat,
      skyTowerMat
    );
  }

  // 6C. Giant Trackside LED Jumbotron Broadcast Screens (6 Screens Facing Track & Grandstands)
  const jumboScreenGeo = new THREE.BoxGeometry(11.5, 6.4, 0.65);
  const jumboFrameGeo = new THREE.BoxGeometry(12.2, 7.0, 0.45);
  const jumboMastGeo = new THREE.CylinderGeometry(0.42, 0.56, 10.5, 8);
  const jumboScreenMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: bannerTex,
    emissiveIntensity: isNight ? 1.35 : 0.65,
    roughness: 0.22,
  });
  [startU - 0.014, 0.19, 0.35, 0.54, 0.71, 0.89].forEach((ju, idx) => {
    const js = sampleAt(wrapU(ju), track);
    const side = idx % 2 === 0 ? 1 : -1;
    const jDist = isStreet ? kerbOuter + 8.5 : track.barrierOffset + 9.5;
    const jx = js.x + js.rx * (side * jDist);
    const jz = js.z + js.rz * (side * jDist);
    if (!isClearOfOtherTrackLoops(jx, jz, wrapU(ju), 18, 0.04)) return;

    const jGrp = new THREE.Group();
    jGrp.position.set(jx, js.y, jz);
    jGrp.rotation.y = Math.atan2(js.tx, js.tz) + (side > 0 ? -Math.PI * 0.72 : Math.PI * 0.72);
    const mast = new THREE.Mesh(jumboMastGeo, steelMat);
    mast.position.y = 5.2;
    const frame = new THREE.Mesh(jumboFrameGeo, roofMat);
    frame.position.set(0, 10.2, 0);
    const screen = new THREE.Mesh(jumboScreenGeo, jumboScreenMat);
    screen.position.set(0, 10.2, 0.25);
    jGrp.add(mast, frame, screen);
    group.add(jGrp);
  });
  disposables.push(jumboScreenGeo, jumboFrameGeo, jumboMastGeo, jumboScreenMat);

  // 6D. Realistic 2-Story Trackside Hospitality Villas, VIP Chalets & Media Pavilions (14 Batched Structures)
  {
    const villaCount = 14;
    const vBaseGeo = new THREE.BoxGeometry(12.5, 4.4, 24.0);
    const vGlassGeo = new THREE.BoxGeometry(11.6, 3.8, 22.8);
    const vRoofGeo = new THREE.BoxGeometry(16.2, 0.65, 27.6);
    const vLouverGeo = new THREE.BoxGeometry(13.2, 0.55, 25.0);

    const vBaseMat = new THREE.MeshStandardMaterial({
      map: textures.concreteAlbedo,
      color: 0xd9dfe6,
      roughness: 0.84,
      metalness: 0.06,
    });
    const vGlassMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x1d3b5c : 0x2a4866,
      emissive: isNight ? new THREE.Color(0xfbbf24) : new THREE.Color(0x0b1622),
      emissiveIntensity: isNight ? 0.75 : 0.12,
      roughness: 0.14,
      metalness: 0.68,
    });
    const vRoofMat = new THREE.MeshStandardMaterial({
      color: 0xeff2f6,
      roughness: 0.48,
      metalness: 0.18,
    });
    const vTimberMat = new THREE.MeshStandardMaterial({
      color: 0x8b6343,
      roughness: 0.72,
      metalness: 0.08,
    });

    const vBases = new THREE.InstancedMesh(vBaseGeo, vBaseMat, villaCount);
    const vGlasses = new THREE.InstancedMesh(vGlassGeo, vGlassMat, villaCount);
    const vRoofs = new THREE.InstancedMesh(vRoofGeo, vRoofMat, villaCount);
    const vLouvers = new THREE.InstancedMesh(vLouverGeo, vTimberMat, villaCount);
    vRoofs.castShadow = castSceneryShadows;

    let vi = 0;
    const villaLat = isStreet ? kerbOuter + 24 : track.barrierOffset + 29;
    for (let i = 0; i < villaCount; i++) {
      const vu = wrapU(0.08 + i / villaCount);
      const vs = sampleAt(vu, track);
      const sd = i % 2 === 0 ? 1 : -1;
      const vx = vs.x + vs.rx * (sd * villaLat);
      const vz = vs.z + vs.rz * (sd * villaLat);
      if (!isClearOfOtherTrackLoops(vx, vz, vu, 30, 0.055)) continue;
      if (Math.hypot(vx - pitGroup.position.x, vz - pitGroup.position.z) < 62) continue;

      const vh = Math.atan2(vs.tx, vs.tz);
      const vy = vs.y;
      dummy.rotation.set(0, vh, 0);
      dummy.scale.setScalar(1);

      dummy.position.set(vx, vy + 2.2, vz);
      dummy.updateMatrix();
      vBases.setMatrixAt(vi, dummy.matrix);

      dummy.position.set(vx, vy + 6.3, vz);
      dummy.updateMatrix();
      vGlasses.setMatrixAt(vi, dummy.matrix);

      dummy.position.set(vx, vy + 8.5, vz);
      dummy.updateMatrix();
      vRoofs.setMatrixAt(vi, dummy.matrix);

      dummy.position.set(vx, vy + 4.45, vz);
      dummy.updateMatrix();
      vLouvers.setMatrixAt(vi, dummy.matrix);
      vi++;
    }

    [vBases, vGlasses, vRoofs, vLouvers].forEach((im) => {
      im.count = vi;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    disposables.push(
      vBaseGeo,
      vGlassGeo,
      vRoofGeo,
      vLouverGeo,
      vBaseMat,
      vGlassMat,
      vRoofMat,
      vTimberMat
    );
  }

  // 7. Instanced Trackside Floodlight Towers + Volumetric Night Stadium Light Cones & Glow Halos
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 12.2, 7);
  const floodHeadGeo = new THREE.BoxGeometry(2.8, 1.05, 0.42);
  const floodHeadMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    emissive: isNight ? 0xfff5dc : 0xfff1c9,
    emissiveIntensity: isNight ? 4.2 : 0.75,
    roughness: 0.25,
  });
  const floodUs = isNight
    ? Array.from({ length: 36 }, (_, idx) => idx / 36)
    : Array.from({ length: 18 }, (_, idx) => idx / 18);
  const floodMax = floodUs.length * 2;
  const floodPoles = new THREE.InstancedMesh(poleGeo, steelMat, floodMax);
  const floodHeads = new THREE.InstancedMesh(floodHeadGeo, floodHeadMat, floodMax);
  floodPoles.castShadow = castSceneryShadows;

  // Soft additive Fresnel-faded GLSL volumetric floodlight beams & glow halos for dramatic night/dusk stadium atmosphere
  let floodCones: THREE.InstancedMesh | null = null;
  let floodConeCtrl: ReturnType<typeof createVolumetricFloodConeMaterial> | null = null;
  let floodHalos: THREE.InstancedMesh | null = null;
  let floodHaloMat: THREE.MeshBasicMaterial | null = null;
  if (enableVolumetricFloods) {
    const coneGeo = new THREE.ConeGeometry(6.8, 16.0, 16, 1, true);
    // Align cone so tip is at origin and opens along +Z (matches dummy.lookAt toward track!)
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, 0, 8.0);
    floodConeCtrl = createVolumetricFloodConeMaterial(isNight);
    floodConeCtrl.setOpacity(isNight ? 0.095 : 0.0);
    floodCones = new THREE.InstancedMesh(coneGeo, floodConeCtrl.material, floodMax);
    floodCones.renderOrder = 4;

    const haloGeo = new THREE.PlaneGeometry(5.6, 5.6);
    floodHaloMat = new THREE.MeshBasicMaterial({
      map: textures.lightHalo,
      color: 0xfff4d8,
      transparent: true,
      opacity: isNight ? 0.72 : 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    floodHalos = new THREE.InstancedMesh(haloGeo, floodHaloMat, floodMax);
    floodHalos.renderOrder = 5;
    disposables.push(coneGeo, floodConeCtrl.material, haloGeo, floodHaloMat);
  }

  const floodLat = isStreet ? kerbOuter + 2.2 : track.barrierOffset + 2.5;
  let fli = 0;
  floodUs.forEach((uu) => {
    const fs = sampleAt(uu, track);
    [-1, 1].forEach((sd) => {
      const px = fs.x + fs.rx * (sd * floodLat);
      const pz = fs.z + fs.rz * (sd * floodLat);
      floodlightPositions.push({ x: px, y: fs.y + 11.8, z: pz });

      dummy.position.set(px, fs.y + 6.1, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      floodPoles.setMatrixAt(fli, dummy.matrix);

      dummy.position.set(px, fs.y + 12.1, pz);
      dummy.lookAt(fs.x, fs.y + 0.5, fs.z);
      dummy.updateMatrix();
      floodHeads.setMatrixAt(fli, dummy.matrix);

      if (floodCones && floodHalos) {
        floodCones.setMatrixAt(fli, dummy.matrix);
        dummy.translateZ(0.42);
        dummy.updateMatrix();
        floodHalos.setMatrixAt(fli, dummy.matrix);
      }
      fli++;
    });
  });
  floodPoles.count = fli;
  floodHeads.count = fli;
  floodPoles.instanceMatrix.needsUpdate = true;
  floodHeads.instanceMatrix.needsUpdate = true;
  floodPoles.computeBoundingSphere();
  floodHeads.computeBoundingSphere();
  group.add(floodPoles, floodHeads);
  if (floodCones && floodHalos) {
    floodCones.count = fli;
    floodHalos.count = fli;
    floodCones.instanceMatrix.needsUpdate = true;
    floodHalos.instanceMatrix.needsUpdate = true;
    floodCones.computeBoundingSphere();
    floodHalos.computeBoundingSphere();
    group.add(floodCones, floodHalos);
  }
  disposables.push(poleGeo, floodHeadGeo, floodHeadMat);

  // 8. Continuous Instanced Safety Barriers (Metallic Armco / Concrete Street Walls) + Overhead FIA Debris Catch Fencing
  const wallHeight = isStreet ? 2.15 : 1.15;
  const wallGeo = new THREE.BoxGeometry(0.48, wallHeight, 7.6);
  const wallMat = new THREE.MeshStandardMaterial({
    map: isStreet ? textures.streetWallAlbedo : textures.wallAlbedo,
    normalMap: isSoftwareGl ? null : textures.concreteNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: isStreet ? 0.52 : 0.34,
    metalness: isStreet ? 0.22 : 0.72,
    envMapIntensity: isStreet ? 0.9 : 1.35,
  });
  const wallSegCount = Math.floor(trackLen / 7.4);
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, wallSegCount * 2);
  walls.receiveShadow = true;
  const barrierLat = isStreet ? kerbOuter + 0.85 : track.barrierOffset;
  const pitEntryU = track.pitEntryU ?? 0.945;
  const pitExitU = track.pitExitU ?? 0.055;

  // Instanced FIA Debris Catch Fence Posts & Mesh Panels above the barriers
  const fencePostGeo = new THREE.CylinderGeometry(0.05, 0.06, 2.5, 5);
  const fencePanelGeo = new THREE.BoxGeometry(0.06, 2.35, 7.5);
  const fencePanelMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x334155 : 0x475569,
    roughness: 0.5,
    metalness: 0.5,
    transparent: true,
    opacity: 0.38,
  });
  const fencePosts = new THREE.InstancedMesh(fencePostGeo, steelMat, wallSegCount * 2);
  const fencePanels = new THREE.InstancedMesh(fencePanelGeo, fencePanelMat, wallSegCount * 2);

  let wi = 0;
  let fci = 0;
  for (let i = 0; i < wallSegCount; i++) {
    const wu = i / wallSegCount;
    const ws = sampleAt(wu, track);
    const h = Math.atan2(ws.tx, ws.tz);
    const inPitWindow = isInsidePitWindow(wu, pitEntryU, pitExitU);
    [-barrierLat, barrierLat].forEach((off) => {
      if (off > 0 && inPitWindow) return;
      const wx = ws.x + ws.rx * off;
      const wz = ws.z + ws.rz * off;
      const wy = bankedY(ws, off, 0);
      dummy.position.set(wx, wy + wallHeight * 0.5, wz);
      dummy.rotation.set(0, h, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      walls.setMatrixAt(wi++, dummy.matrix);

      // Catch fencing along street tracks and along straights/grandstand zones on permanent tracks
      if (isStreet || i % 2 === 0 || inPitWindow) {
        dummy.position.set(wx, wy + wallHeight + 1.15, wz);
        dummy.rotation.set(0, h, 0);
        dummy.updateMatrix();
        fencePanels.setMatrixAt(fci, dummy.matrix);

        dummy.position.set(wx, wy + wallHeight + 1.2, wz);
        dummy.updateMatrix();
        fencePosts.setMatrixAt(fci, dummy.matrix);
        fci++;
      }
    });
  }
  walls.count = wi;
  walls.instanceMatrix.needsUpdate = true;
  walls.computeBoundingSphere();
  fencePanels.count = fci;
  fencePosts.count = fci;
  fencePanels.instanceMatrix.needsUpdate = true;
  fencePosts.instanceMatrix.needsUpdate = true;
  fencePanels.computeBoundingSphere();
  fencePosts.computeBoundingSphere();
  group.add(walls, fencePanels, fencePosts);
  disposables.push(wallGeo, wallMat, fencePostGeo, fencePanelGeo, fencePanelMat);

  // 10. FIA Tecpro Barrier Blocks, Tyre Stacks, 96 Trackside Sponsor Hoardings, 20 Marshal Posts & Recovery Cranes
  if (!isStreet) {
    const tyreGeo = new THREE.TorusGeometry(0.52, 0.23, 8, 16);
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.92 });
    const tecproGeo = new THREE.BoxGeometry(0.68, 0.95, 3.0);
    // Base color MUST be 0xffffff so per-instance red (0xdc0700) and white (0xf8fafc) colors multiply cleanly!
    const tecproMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
    });
    const cornerUs = track.corners.map((c) => c.u);
    const tyreStacks = new THREE.InstancedMesh(tyreGeo, tyreMat, Math.max(1, cornerUs.length * 2 * 3));
    const tecproBlocks = new THREE.InstancedMesh(tecproGeo, tecproMat, Math.max(1, cornerUs.length * 6));
    const tecproCol = new THREE.Color();
    let ti = 0;
    let tpi = 0;
    cornerUs.forEach((u) => {
      const uw = wrapU(u);
      const s = sampleAt(uw, track);
      [-1, 1].forEach((sd) => {
        if (sd > 0 && isInsidePitWindow(uw, pitEntryU, pitExitU)) return;
        const bx = s.x + s.rx * (sd * (track.barrierOffset - 0.85));
        const bz = s.z + s.rz * (sd * (track.barrierOffset - 0.85));
        if (!isClearOfOtherTrackLoops(bx, bz, uw, 15, 0.025)) return;
        for (let lvl = 0; lvl < 3; lvl++) {
          dummy.position.set(bx, s.y + 0.23 + lvl * 0.45, bz);
          dummy.rotation.set(Math.PI / 2, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          tyreStacks.setMatrixAt(ti++, dummy.matrix);
        }
        for (let seg = -1; seg <= 1; seg++) {
          const su = wrapU(u + (seg * 3.2) / trackLen);
          if (sd > 0 && isInsidePitWindow(su, pitEntryU, pitExitU)) continue;
          const ss = sampleAt(su, track);
          const tbx = ss.x + ss.rx * (sd * (track.barrierOffset - 0.45));
          const tbz = ss.z + ss.rz * (sd * (track.barrierOffset - 0.45));
          if (!isClearOfOtherTrackLoops(tbx, tbz, su, 15, 0.025)) continue;
          dummy.position.set(tbx, ss.y + 0.48, tbz);
          dummy.rotation.set(0, Math.atan2(ss.tx, ss.tz), 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          const tecproPalette = [0xdc0700, 0xf8fafc, 0x0284c7, 0xf8fafc];
          tecproCol.setHex(tecproPalette[(tpi + seg + 4) % tecproPalette.length]);
          tecproBlocks.setMatrixAt(tpi, dummy.matrix);
          tecproBlocks.setColorAt(tpi, tecproCol);
          tpi++;
        }
      });
    });
    tyreStacks.count = ti;
    tyreStacks.instanceMatrix.needsUpdate = true;
    tyreStacks.computeBoundingSphere();
    tecproBlocks.count = tpi;
    tecproBlocks.instanceMatrix.needsUpdate = true;
    if (tecproBlocks.instanceColor) tecproBlocks.instanceColor.needsUpdate = true;
    tecproBlocks.computeBoundingSphere();
    group.add(tyreStacks, tecproBlocks);
    disposables.push(tyreGeo, tyreMat, tecproGeo, tecproMat);
  }

  // 96 Dense Trackside Advertising Hoarding Boards lining the circuit
  const sponsorCount = 96;
  const sponsorGeo = new THREE.BoxGeometry(0.32, 1.35, 8.2);
  const sponsorMat = new THREE.MeshStandardMaterial({
    map: textures.sponsorAlbedo,
    roughness: 0.55,
    emissive: isNight ? new THREE.Color(0x283344) : new THREE.Color(0x000000),
    emissiveMap: isNight ? textures.sponsorAlbedo : null,
    emissiveIntensity: isNight ? 0.65 : 0,
  });
  const sponsorLat = isStreet ? kerbOuter + 1.45 : track.barrierOffset + 1.35;
  const sponsors = new THREE.InstancedMesh(sponsorGeo, sponsorMat, sponsorCount);
  const sponsorTint = new THREE.Color();
  const brandTints = [0xffffff, 0xfef08a, 0xbbf7d0, 0xbae6fd, 0xfecaca];
  let spi = 0;
  for (let i = 0; i < sponsorCount; i++) {
    const su = (i / sponsorCount) % 1;
    const ss = sampleAt(su, track);
    const inPit = isInsidePitWindow(su, pitEntryU, pitExitU);
    const sd = inPit ? -1 : i % 2 === 0 ? 1 : -1;
    const spx = ss.x + ss.rx * (sd * sponsorLat);
    const spz = ss.z + ss.rz * (sd * sponsorLat);
    if (!isClearOfOtherTrackLoops(spx, spz, su, 16, 0.025)) continue;
    dummy.position.set(spx, ss.y + 0.82, spz);
    dummy.rotation.set(0, Math.atan2(ss.tx, ss.tz), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    sponsors.setMatrixAt(spi, dummy.matrix);
    sponsorTint.setHex(brandTints[i % brandTints.length]);
    sponsors.setColorAt(spi, sponsorTint);
    spi++;
  }
  sponsors.count = spi;
  sponsors.instanceMatrix.needsUpdate = true;
  if (sponsors.instanceColor) sponsors.instanceColor.needsUpdate = true;
  sponsors.computeBoundingSphere();
  group.add(sponsors);
  disposables.push(sponsorGeo, sponsorMat);

  // 20 Multi-Part FIA Marshal Bunkers (Concrete Shield Wall + Canopy Roof + Orange Cabin + LED Flag Panels + 8 Recovery Cranes)
  const marshalCount = 20;
  const hutGeo = new THREE.BoxGeometry(2.5, 2.35, 2.5);
  const hutBaseGeo = new THREE.BoxGeometry(3.1, 1.05, 3.1);
  const hutRoofGeo = new THREE.BoxGeometry(3.4, 0.24, 3.4);
  const hutMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 });
  const bunkerBaseMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    color: 0xc8cfd8,
    roughness: 0.88,
  });
  const flagPanelGeo = new THREE.BoxGeometry(1.15, 1.35, 0.22);
  const flagPanelMat = new THREE.MeshStandardMaterial({
    color: 0x090d14,
    emissive: new THREE.Color(0x22c55e),
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const craneBoomGeo = new THREE.BoxGeometry(0.55, 0.65, 11.5);
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4, metalness: 0.35 });
  const marshalHuts = new THREE.InstancedMesh(hutGeo, hutMat, marshalCount);
  const marshalBases = new THREE.InstancedMesh(hutBaseGeo, bunkerBaseMat, marshalCount);
  const marshalRoofs = new THREE.InstancedMesh(hutRoofGeo, roofMat, marshalCount);
  const flagPanels = new THREE.InstancedMesh(flagPanelGeo, flagPanelMat, marshalCount);
  const craneBooms = new THREE.InstancedMesh(craneBoomGeo, craneMat, 8);
  const marshalLat = isStreet ? kerbOuter + 3.6 : track.barrierOffset + 3.8;
  let mhi = 0;
  let cri = 0;
  for (let m = 0; m < marshalCount; m++) {
    const mu = (0.025 + m / marshalCount) % 1;
    const ms = sampleAt(mu, track);
    const inPit = isInsidePitWindow(mu, pitEntryU, pitExitU);
    const sd = inPit ? -1 : m % 2 === 0 ? -1 : 1;
    const h = Math.atan2(ms.tx, ms.tz);
    const mx = ms.x + ms.rx * (sd * marshalLat);
    const mz = ms.z + ms.rz * (sd * marshalLat);
    if (!isClearOfOtherTrackLoops(mx, mz, mu, 19, 0.03)) continue;

    dummy.rotation.set(0, h, 0);
    dummy.scale.setScalar(1);

    dummy.position.set(mx, ms.y + 0.52, mz);
    dummy.updateMatrix();
    marshalBases.setMatrixAt(mhi, dummy.matrix);

    dummy.position.set(mx, ms.y + 1.45, mz);
    dummy.updateMatrix();
    marshalHuts.setMatrixAt(mhi, dummy.matrix);

    dummy.position.set(mx, ms.y + 2.75, mz);
    dummy.updateMatrix();
    marshalRoofs.setMatrixAt(mhi, dummy.matrix);

    dummy.position.set(
      ms.x + ms.rx * (sd * (barrierLat + 0.55)),
      ms.y + 2.45,
      ms.z + ms.rz * (sd * (barrierLat + 0.55))
    );
    dummy.rotation.set(0, h, 0);
    dummy.updateMatrix();
    flagPanels.setMatrixAt(mhi, dummy.matrix);
    mhi++;

    if (m % 3 === 0 && cri < 8) {
      const cx = mx + ms.rx * (sd * 2.5);
      const cz = mz + ms.rz * (sd * 2.5);
      if (isClearOfOtherTrackLoops(cx, cz, mu, 21, 0.03)) {
        dummy.position.set(cx, ms.y + 4.4, cz);
        dummy.rotation.set(-0.48, h + (sd > 0 ? -0.4 : 0.4), 0);
        dummy.updateMatrix();
        craneBooms.setMatrixAt(cri++, dummy.matrix);
      }
    }
  }
  [marshalHuts, marshalBases, marshalRoofs, flagPanels].forEach((im) => {
    im.count = mhi;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  });
  craneBooms.count = cri;
  craneBooms.instanceMatrix.needsUpdate = true;
  craneBooms.computeBoundingSphere();
  group.add(marshalBases, marshalHuts, marshalRoofs, flagPanels, craneBooms);
  disposables.push(
    hutGeo,
    hutBaseGeo,
    hutRoofGeo,
    hutMat,
    bunkerBaseMat,
    flagPanelGeo,
    flagPanelMat,
    craneBoomGeo,
    craneMat
  );

  // 10A-2. 6 Trackside FIA Medical & Safety Intervention Bays (Service Pad + Shelter Canopy + Parked Medical SUV + Beacon)
  {
    const bayCount = 6;
    const padGeo = new THREE.BoxGeometry(6.2, 0.16, 10.5);
    const shelterGeo = new THREE.BoxGeometry(5.6, 0.28, 8.8);
    const carBodyGeo = new THREE.BoxGeometry(2.0, 1.05, 4.7);
    const carCabinGeo = new THREE.BoxGeometry(1.75, 0.65, 2.4);
    const lightbarGeo = new THREE.BoxGeometry(1.15, 0.2, 0.35);

    const padMat = new THREE.MeshStandardMaterial({
      map: textures.concreteAlbedo,
      color: 0x9aa3ae,
      roughness: 0.9,
    });
    const medCarMat = new THREE.MeshStandardMaterial({
      color: 0xdc0700,
      roughness: 0.28,
      metalness: 0.22,
    });
    const medCabinMat = new THREE.MeshStandardMaterial({
      color: 0x162230,
      roughness: 0.16,
      metalness: 0.65,
    });
    const medBeaconMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: isNight ? 2.6 : 1.35,
      roughness: 0.2,
    });

    const pads = new THREE.InstancedMesh(padGeo, padMat, bayCount);
    const shelters = new THREE.InstancedMesh(shelterGeo, roofMat, bayCount);
    const cars = new THREE.InstancedMesh(carBodyGeo, medCarMat, bayCount);
    const cabins = new THREE.InstancedMesh(carCabinGeo, medCabinMat, bayCount);
    const beacons = new THREE.InstancedMesh(lightbarGeo, medBeaconMat, bayCount);

    let bi = 0;
    const bayLat = isStreet ? kerbOuter + 6.2 : track.barrierOffset + 6.4;
    for (let b = 0; b < bayCount; b++) {
      const bu = wrapU(0.09 + b / bayCount);
      const bs = sampleAt(bu, track);
      const sd = b % 2 === 0 ? -1 : 1;
      const bx = bs.x + bs.rx * (sd * bayLat);
      const bz = bs.z + bs.rz * (sd * bayLat);
      if (!isClearOfOtherTrackLoops(bx, bz, bu, 22, 0.035)) continue;

      const bh = Math.atan2(bs.tx, bs.tz);
      dummy.rotation.set(0, bh, 0);
      dummy.scale.setScalar(1);

      dummy.position.set(bx, bs.y + 0.08, bz);
      dummy.updateMatrix();
      pads.setMatrixAt(bi, dummy.matrix);

      dummy.position.set(bx, bs.y + 3.45, bz);
      dummy.updateMatrix();
      shelters.setMatrixAt(bi, dummy.matrix);

      dummy.position.set(bx, bs.y + 0.72, bz);
      dummy.updateMatrix();
      cars.setMatrixAt(bi, dummy.matrix);

      dummy.position.set(bx, bs.y + 1.48, bz);
      dummy.updateMatrix();
      cabins.setMatrixAt(bi, dummy.matrix);

      dummy.position.set(bx, bs.y + 1.9, bz);
      dummy.updateMatrix();
      beacons.setMatrixAt(bi, dummy.matrix);
      bi++;
    }

    [pads, shelters, cars, cabins, beacons].forEach((im) => {
      im.count = bi;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    disposables.push(
      padGeo,
      shelterGeo,
      carBodyGeo,
      carCabinGeo,
      lightbarGeo,
      padMat,
      medCarMat,
      medCabinMat,
      medBeaconMat
    );
  }

  // 10B. Instanced Broadcast TV Camera Gantry Towers (10 Towers Around Key Corners — 2 Draw Calls!)
  {
    const tvCount = 10;
    const tvMastGeo = new THREE.CylinderGeometry(0.18, 0.34, 8.8, 6);
    const tvPodGeo = new THREE.BoxGeometry(2.4, 2.2, 2.4);
    const tvMasts = new THREE.InstancedMesh(tvMastGeo, steelMat, tvCount);
    const tvPods = new THREE.InstancedMesh(tvPodGeo, roofMat, tvCount);
    const tvLat = isStreet ? kerbOuter + 4.4 : track.barrierOffset + 5.2;
    let tvi = 0;
    for (let t = 0; t < tvCount; t++) {
      const tu = wrapU(0.05 + t / tvCount);
      const ts = sampleAt(tu, track);
      const sd = t % 2 === 0 ? 1 : -1;
      const tx = ts.x + ts.rx * (sd * tvLat);
      const tz = ts.z + ts.rz * (sd * tvLat);
      if (!isClearOfOtherTrackLoops(tx, tz, tu, 19, 0.03)) continue;

      dummy.position.set(tx, ts.y + 4.4, tz);
      dummy.rotation.set(0, Math.atan2(ts.tx, ts.tz), 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tvMasts.setMatrixAt(tvi, dummy.matrix);

      dummy.position.set(tx, ts.y + 9.4, tz);
      dummy.updateMatrix();
      tvPods.setMatrixAt(tvi, dummy.matrix);
      tvi++;
    }
    tvMasts.count = tvi;
    tvPods.count = tvi;
    tvMasts.instanceMatrix.needsUpdate = true;
    tvPods.instanceMatrix.needsUpdate = true;
    tvMasts.computeBoundingSphere();
    tvPods.computeBoundingSphere();
    group.add(tvMasts, tvPods);
    disposables.push(tvMastGeo, tvPodGeo);
  }

  // Seeded deterministic PRNG per circuit
  let seed = 4219 + catalog.round * 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 11A. Multi-Tier Architectural Buildings (Glazed Podiums + Facade Shafts + Stepped Crowns + Rooftop Spires)
  {
    const podiumGeo = new THREE.BoxGeometry(1.12, 1, 1.12);
    const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
    const crownGeo = new THREE.BoxGeometry(0.68, 1, 0.68);
    const spireGeo = new THREE.CylinderGeometry(0.08, 0.24, 1, 6);
    const useLitFacade = isNight;
    const podiumMat = new THREE.MeshStandardMaterial({
      color: useLitFacade ? 0x1e2d42 : 0x354659,
      roughness: 0.24,
      metalness: 0.62,
      emissive: useLitFacade ? new THREE.Color(0x38bdf8) : new THREE.Color(0x09131e),
      emissiveIntensity: useLitFacade ? 0.45 : 0.08,
    });
    const bldgMat = new THREE.MeshStandardMaterial({
      map: useLitFacade ? textures.buildingNightAlbedo : textures.buildingDayAlbedo,
      color: useLitFacade ? 0xffffff : 0xdbe2ea,
      roughness: 0.62,
      metalness: 0.28,
      emissive: useLitFacade ? new THREE.Color(0xdbeafe) : new THREE.Color(0x000000),
      emissiveMap: useLitFacade ? textures.buildingNightAlbedo : null,
      emissiveIntensity: useLitFacade ? 1.05 : 0,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: useLitFacade ? 0x1e293b : 0x384250,
      roughness: 0.45,
      metalness: 0.52,
      emissive: useLitFacade ? new THREE.Color(0x38bdf8) : new THREE.Color(0x000000),
      emissiveIntensity: useLitFacade ? 0.55 : 0,
    });

    const maxBldgs = catalog.hasStreetWalls ? 245 : catalog.isSemiUrban ? 155 : 96;
    const podiums = new THREE.InstancedMesh(podiumGeo, podiumMat, maxBldgs);
    const buildings = new THREE.InstancedMesh(bldgGeo, bldgMat, maxBldgs);
    const rooftops = new THREE.InstancedMesh(crownGeo, crownMat, maxBldgs);
    const spires = new THREE.InstancedMesh(spireGeo, steelMat, maxBldgs);
    const bldgCol = new THREE.Color();
    const minClear = catalog.hasStreetWalls
      ? Math.max(24, vergeOuter + 4)
      : Math.max(36, vergeOuter + 11);
    const minClearSq = minClear * minClear;
    const searchSpan = Math.max(960, bounds.span * 1.28);

    const isWarmEuro =
      catalog.slug === 'monaco' ||
      catalog.slug === 'barcelona' ||
      catalog.slug === 'madring' ||
      catalog.slug === 'monza' ||
      catalog.slug === 'baku';

    let bPlaced = 0;
    let spirePlaced = 0;
    let bGuard = 0;
    while (bPlaced < maxBldgs && bGuard++ < 7500) {
      let x: number;
      let z: number;
      let heading = 0;
      if (rand() < 0.84) {
        const s = samples[Math.floor(rand() * nSeg)];
        const side = rand() > 0.5 ? 1 : -1;
        const offset = minClear + 9 + rand() * (isStreet ? 58 : 96);
        x = s.x + s.rx * side * offset;
        z = s.z + s.rz * side * offset;
        heading = Math.atan2(s.tx, s.tz);
      } else {
        x = bounds.centerX + (rand() - 0.5) * searchSpan;
        z = bounds.centerZ + (rand() - 0.5) * searchSpan;
        heading = rand() * Math.PI * 2;
      }

      // Check EVERY track sample and pitLane sample so buildings never spawn on or between tracks
      let ok = true;
      for (let i = 0; i < nSeg; i++) {
        const dx = samples[i].x - x;
        const dz = samples[i].z - z;
        if (dx * dx + dz * dz < minClearSq) {
          ok = false;
          break;
        }
      }
      if (ok && track.pitLane) {
        for (let i = 0; i < track.pitLane.length; i++) {
          const dx = track.pitLane[i].x - x;
          const dz = track.pitLane[i].z - z;
          if (dx * dx + dz * dz < minClearSq) {
            ok = false;
            break;
          }
        }
      }
      if (ok && Math.hypot(x - pitGroup.position.x, z - pitGroup.position.z) < 68) {
        ok = false;
      }
      if (ok && Math.hypot(x - s0.x, z - s0.z) < 58) {
        ok = false;
      }
      if (!ok) continue;

      const bw = 15 + rand() * 24;
      const bd = 15 + rand() * 26;
      const bh =
        catalog.slug === 'singapore' ||
        catalog.slug === 'las-vegas' ||
        catalog.slug === 'baku' ||
        catalog.slug === 'melbourne' ||
        catalog.slug === 'jeddah'
          ? 24 + rand() * 64
          : isStreet || catalog.isSemiUrban
          ? 15 + rand() * 36
          : 10 + rand() * 19;

      // Ground-floor architectural lobby/podium base
      const podH = Math.min(5.5, bh * 0.26);
      dummy.position.set(x, podH * 0.5 + GROUND_Y, z);
      dummy.rotation.set(0, heading, 0);
      dummy.scale.set(bw, podH, bd);
      dummy.updateMatrix();
      podiums.setMatrixAt(bPlaced, dummy.matrix);

      // Main architectural facade tower shaft
      dummy.position.set(x, bh * 0.5 + GROUND_Y, z);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      buildings.setMatrixAt(bPlaced, dummy.matrix);

      // Stepped architectural rooftop penthouse / mechanical crown for realistic skyline silhouettes
      const crownH = 2.4 + rand() * 4.8;
      dummy.position.set(x, bh + crownH * 0.5 + GROUND_Y, z);
      dummy.scale.set(bw, crownH, bd);
      dummy.updateMatrix();
      rooftops.setMatrixAt(bPlaced, dummy.matrix);

      // Tall rooftop telecom/architectural spire on skyscrapers & taller tech buildings
      if (bh > 24 && spirePlaced < maxBldgs) {
        const spireH = 6 + rand() * 14;
        dummy.position.set(x, bh + crownH + spireH * 0.5 + GROUND_Y, z);
        dummy.scale.set(1, spireH, 1);
        dummy.updateMatrix();
        spires.setMatrixAt(spirePlaced++, dummy.matrix);
      }

      if (useLitFacade) {
        bldgCol.setHSL(0.55 + rand() * 0.15, 0.22, 0.78 + rand() * 0.22);
      } else if (isWarmEuro) {
        bldgCol.setHSL(0.08 + rand() * 0.05, 0.26, 0.74 + rand() * 0.18);
      } else {
        bldgCol.setHSL(0.58, 0.09, 0.68 + rand() * 0.22);
      }
      buildings.setColorAt(bPlaced, bldgCol);
      bPlaced++;
    }

    podiums.count = bPlaced;
    buildings.count = bPlaced;
    rooftops.count = bPlaced;
    spires.count = spirePlaced;
    [podiums, buildings, rooftops, spires].forEach((im) => {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
    disposables.push(podiumGeo, bldgGeo, crownGeo, spireGeo, podiumMat, bldgMat, crownMat);
  }

  // 11A-1B. 8 Circuit Perimeter Steel Lattice Telecom & FIA Telemetry Relay Towers (with Microwave Dishes & Aviation Beacons)
  {
    const towerCount = 8;
    const tMastGeo = new THREE.CylinderGeometry(0.45, 1.9, 32, 4);
    const tDishGeo = new THREE.CylinderGeometry(1.15, 1.15, 0.55, 10);
    tDishGeo.rotateX(Math.PI / 2);
    const tBeaconGeo = new THREE.SphereGeometry(0.55, 8, 8);
    const tLatticeMat = new THREE.MeshStandardMaterial({
      color: 0xb8c2ce,
      roughness: 0.42,
      metalness: 0.72,
      wireframe: true,
    });
    const tDishMat = new THREE.MeshStandardMaterial({
      color: 0xeff3f8,
      roughness: 0.45,
      metalness: 0.18,
    });
    const tBeaconMat = new THREE.MeshStandardMaterial({
      color: 0xff1e1e,
      emissive: new THREE.Color(0xff1e1e),
      emissiveIntensity: isNight ? 3.2 : 1.4,
      roughness: 0.2,
    });

    const tMasts = new THREE.InstancedMesh(tMastGeo, tLatticeMat, towerCount);
    const tDishes = new THREE.InstancedMesh(tDishGeo, tDishMat, towerCount * 2);
    const tBeacons = new THREE.InstancedMesh(tBeaconGeo, tBeaconMat, towerCount);

    let ti = 0;
    const tDist = isStreet ? kerbOuter + 44 : track.barrierOffset + 58;
    for (let i = 0; i < towerCount; i++) {
      const tu = wrapU(0.06 + i / towerCount);
      const ts = sampleAt(tu, track);
      const sd = i % 2 === 0 ? 1 : -1;
      const tx = ts.x + ts.rx * (sd * tDist);
      const tz = ts.z + ts.rz * (sd * tDist);
      if (!isClearOfOtherTrackLoops(tx, tz, tu, 36, 0.05)) continue;

      const th = Math.atan2(ts.tx, ts.tz);
      dummy.rotation.set(0, th, 0);
      dummy.scale.setScalar(1);

      dummy.position.set(tx, GROUND_Y + 16, tz);
      dummy.updateMatrix();
      tMasts.setMatrixAt(ti, dummy.matrix);

      dummy.position.set(tx, GROUND_Y + 23.5, tz);
      dummy.rotation.set(0, th + 0.5, 0);
      dummy.updateMatrix();
      tDishes.setMatrixAt(ti * 2, dummy.matrix);

      dummy.position.set(tx, GROUND_Y + 27.0, tz);
      dummy.rotation.set(0, th - 0.9, 0);
      dummy.updateMatrix();
      tDishes.setMatrixAt(ti * 2 + 1, dummy.matrix);

      dummy.position.set(tx, GROUND_Y + 32.5, tz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      tBeacons.setMatrixAt(ti, dummy.matrix);
      ti++;
    }
    tMasts.count = ti;
    tDishes.count = ti * 2;
    tBeacons.count = ti;
    [tMasts, tDishes, tBeacons].forEach((im) => {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    disposables.push(
      tMastGeo,
      tDishGeo,
      tBeaconGeo,
      tLatticeMat,
      tDishMat,
      tBeaconMat
    );
  }

  // 11A-2. Regional Coastal/Desert Palm Boulevards (Miami, Monaco, Bahrain, Jeddah, Singapore, Yas Marina, Lusail, Sepang, Melbourne, Vegas)
  const hasPalms =
    catalog.slug === 'miami' ||
    catalog.slug === 'monaco' ||
    catalog.slug === 'bahrain' ||
    catalog.slug === 'jeddah' ||
    catalog.slug === 'singapore' ||
    catalog.slug === 'yas-marina' ||
    catalog.slug === 'lusail' ||
    catalog.slug === 'sepang' ||
    catalog.slug === 'melbourne' ||
    catalog.slug === 'las-vegas';
  if (hasPalms) {
    const palmCount = isLowDetail ? 44 : 84;
    const pTrunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 8.8, 7);
    const pCrownGeo = createPalmCrownGeometry();
    const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5e42, roughness: 0.92 });
    const pCrownMat = new THREE.MeshStandardMaterial({
      color: 0xd8f5c8,
      map: textures.foliageAlbedo,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const palmTrunks = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, palmCount);
    const palmCrowns = new THREE.InstancedMesh(pCrownGeo, pCrownMat, palmCount);
    palmCrowns.castShadow = castSceneryShadows;
    const pLat = isStreet ? kerbOuter + 6.5 : track.barrierOffset + 7.2;
    let pi = 0;
    for (let i = 0; i < palmCount; i++) {
      const pu = wrapU((i + 0.3) / palmCount);
      const ps = sampleAt(pu, track);
      const sd = i % 2 === 0 ? 1 : -1;
      const dist = pLat + (i % 3) * 4.5;
      const px = ps.x + ps.rx * (sd * dist);
      const pz = ps.z + ps.rz * (sd * dist);
      if (!isClearOfOtherTrackLoops(px, pz, pu, 20, 0.03)) continue;

      const sc = 0.85 + rand() * 0.45;
      const lean = (rand() - 0.5) * 0.14;
      dummy.position.set(px, ps.y + 4.2 * sc, pz);
      dummy.rotation.set(lean, rand() * Math.PI * 2, lean * 0.6);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      palmTrunks.setMatrixAt(pi, dummy.matrix);

      dummy.position.set(px + lean * 2.6, ps.y + 8.6 * sc, pz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc * 1.05, sc, sc * 1.05);
      dummy.updateMatrix();
      palmCrowns.setMatrixAt(pi, dummy.matrix);
      pi++;
    }
    palmTrunks.count = pi;
    palmCrowns.count = pi;
    palmTrunks.instanceMatrix.needsUpdate = true;
    palmCrowns.instanceMatrix.needsUpdate = true;
    palmTrunks.computeBoundingSphere();
    palmCrowns.computeBoundingSphere();
    group.add(palmTrunks, palmCrowns);
    disposables.push(pTrunkGeo, pCrownGeo, pTrunkMat, pCrownMat);
  }

  // 11B. Lush Trackside Trees, Layered Alpine Conifers & Trackside Bushes/Shrubs (LOD-scaled for Mobile 60fps!)
  {
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.48, 3.6, 8);
    const leafGeo = new THREE.SphereGeometry(2.85, isLowDetail ? 10 : 14, isLowDetail ? 8 : 10);
    const lp = leafGeo.getAttribute('position');
    for (let vi = 0; vi < lp.count; vi++) {
      const vx = lp.getX(vi);
      const vy = lp.getY(vi);
      const vz = lp.getZ(vi);
      const lump =
        1 +
        0.16 * Math.sin(vx * 1.8 + vz * 1.4) +
        0.11 * Math.cos(vy * 2.2 - vx * 1.5);
      lp.setXYZ(vi, vx * lump, vy * lump * 0.84, vz * lump);
    }
    leafGeo.computeVertexNormals();

    // Multi-tier sculpted alpine conifer silhouette (Spa, Austria, Suzuka, Monza, Silverstone)
    const pineGeo = createLayeredPineGeometry();

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.barkAlbedo,
      roughness: 0.94,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.foliageAlbedo,
      roughness: 0.86,
      metalness: 0.02,
    });
    const densityMult = isLowDetail ? 0.58 : quality === 'ultra' ? 1.22 : 1.0;
    const treeCount = Math.round((isDesert ? 160 : isStreet ? 180 : 420) * densityMult);
    const pineCount = Math.round((isDesert ? 45 : isStreet ? 65 : 155) * densityMult);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount + pineCount);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, treeCount * 2);
    const pines = new THREE.InstancedMesh(pineGeo, leafMat, pineCount);
    leaves.castShadow = castSceneryShadows;
    pines.castShadow = castSceneryShadows;

    let placed = 0;
    let pinePlaced = 0;
    let guard = 0;
    const treeColor = new THREE.Color();
    const treeSearchSpan = Math.max(1150, bounds.span * 1.32);
    const minTreeClear = Math.max(25, vergeOuter + 3.5);
    const minTreeClearSq = minTreeClear * minTreeClear;
    const minPitClearSq = 28 * 28;

    while ((placed < treeCount || pinePlaced < pineCount) && guard++ < 10500) {
      let x: number;
      let z: number;
      let localY = GROUND_Y;
      if (rand() < 0.78) {
        const s = samples[Math.floor(rand() * nSeg)];
        const side = rand() > 0.5 ? 1 : -1;
        const distOut = minTreeClear + 2 + Math.pow(rand(), 1.35) * 90;
        x = s.x + s.rx * side * distOut;
        z = s.z + s.rz * side * distOut;
        localY = Math.max(GROUND_Y, s.y - 0.55);
      } else {
        x = bounds.centerX + (rand() - 0.5) * treeSearchSpan;
        z = bounds.centerZ + (rand() - 0.5) * treeSearchSpan;
      }

      let ok = true;
      for (let i = 0; i < nSeg; i++) {
        const dx = samples[i].x - x;
        const dz = samples[i].z - z;
        if (dx * dx + dz * dz < minTreeClearSq) {
          ok = false;
          break;
        }
      }
      if (ok && track.pitLane) {
        for (let i = 0; i < track.pitLane.length; i++) {
          const dx = track.pitLane[i].x - x;
          const dz = track.pitLane[i].z - z;
          if (dx * dx + dz * dz < minPitClearSq) {
            ok = false;
            break;
          }
        }
      }
      if (ok && Math.hypot(x - pitGroup.position.x, z - pitGroup.position.z) < 62) {
        ok = false;
      }
      if (!ok) continue;

      const sc = isDesert ? 0.8 + rand() * 0.7 : 0.95 + rand() * 1.25;
      const yaw = rand() * Math.PI * 2;
      const isPineHere = pinePlaced < pineCount && (placed >= treeCount || rand() < 0.28);

      const trunkIdx = placed + pinePlaced;
      dummy.position.set(x, 1.7 * sc + localY, z);
      dummy.scale.setScalar(sc);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(trunkIdx, dummy.matrix);

      if (isDesert) {
        treeColor.setHSL(0.19 + rand() * 0.06, 0.25 + rand() * 0.1, 0.72 + rand() * 0.16);
      } else {
        treeColor.setHSL(0.26 + rand() * 0.07, 0.18 + rand() * 0.12, 0.68 + rand() * 0.22);
      }

      if (isPineHere) {
        dummy.position.set(x, 6.2 * sc + localY, z);
        dummy.scale.set(sc * 1.05, sc * 1.15, sc * 1.05);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        pines.setMatrixAt(pinePlaced, dummy.matrix);
        pines.setColorAt(pinePlaced, treeColor);
        pinePlaced++;
      } else {
        dummy.position.set(x, 4.7 * sc + localY, z);
        dummy.scale.set(sc * 1.18, sc * 0.94, sc * 1.18);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        leaves.setMatrixAt(placed * 2, dummy.matrix);

        dummy.position.set(
          x + Math.cos(yaw) * 0.7 * sc,
          6.2 * sc + localY,
          z + Math.sin(yaw) * 0.7 * sc
        );
        dummy.scale.set(sc * 0.88, sc * 0.88, sc * 0.88);
        dummy.rotation.set(0, yaw + 1.1, 0);
        dummy.updateMatrix();
        leaves.setMatrixAt(placed * 2 + 1, dummy.matrix);

        leaves.setColorAt(placed * 2, treeColor);
        leaves.setColorAt(placed * 2 + 1, treeColor);
        placed++;
      }
    }
    trunks.count = placed + pinePlaced;
    leaves.count = placed * 2;
    pines.count = pinePlaced;
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    pines.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    if (pines.instanceColor) pines.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    leaves.computeBoundingSphere();
    pines.computeBoundingSphere();
    group.add(trunks, leaves, pines);
    disposables.push(trunkGeo, leafGeo, pineGeo, trunkMat, leafMat);

    // Desktop High/Ultra trackside low shrubs & dune bushes lining outer verges (1 InstancedMesh draw call)
    if (!isLowDetail && !isStreet) {
      const bushCount = quality === 'ultra' ? 240 : 150;
      const bushGeo = new THREE.DodecahedronGeometry(1.15, 1);
      bushGeo.scale(1.35, 0.72, 1.35);
      const bushes = new THREE.InstancedMesh(bushGeo, leafMat, bushCount);
      const bushColor = new THREE.Color();
      let bi = 0;
      const bushBaseLat = track.barrierOffset + 4.8;
      for (let i = 0; i < bushCount; i++) {
        const bu = wrapU((i + rand() * 0.7) / bushCount);
        const bs = sampleAt(bu, track);
        const sd = i % 2 === 0 ? 1 : -1;
        const dist = bushBaseLat + rand() * 14.0;
        const bx = bs.x + bs.rx * (sd * dist);
        const bz = bs.z + bs.rz * (sd * dist);
        if (!isClearOfOtherTrackLoops(bx, bz, bu, 17, 0.03)) continue;
        const bsc = 0.65 + rand() * 0.9;
        dummy.position.set(bx, bs.y + 0.35 * bsc - 0.15, bz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(bsc);
        dummy.updateMatrix();
        bushes.setMatrixAt(bi, dummy.matrix);
        if (isDesert) {
          bushColor.setHSL(0.14 + rand() * 0.05, 0.32, 0.56 + rand() * 0.14);
        } else {
          bushColor.setHSL(0.28 + rand() * 0.07, 0.28, 0.44 + rand() * 0.18);
        }
        bushes.setColorAt(bi, bushColor);
        bi++;
      }
      bushes.count = bi;
      bushes.instanceMatrix.needsUpdate = true;
      if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
      bushes.computeBoundingSphere();
      group.add(bushes);
      disposables.push(bushGeo);
    }
  }

  // Fallback path floodlights & crowd shimmer bindings
  setFloodlightsImpl = (intensity: number) => {
    floodHeadMat.emissiveIntensity = intensity;
    if (floodConeCtrl && floodCones) {
      const coneAlpha = intensity > 1.5 ? Math.min(0.11, (intensity - 1.5) * 0.042) : 0;
      floodConeCtrl.setOpacity(coneAlpha);
      floodCones.visible = coneAlpha > 0.005;
    }
    if (floodHaloMat && floodHalos) {
      const haloAlpha = intensity > 1.2 ? Math.min(0.76, (intensity - 1.2) * 0.3) : 0;
      floodHaloMat.opacity = haloAlpha;
      floodHalos.visible = haloAlpha > 0.01;
    }
  };
  updateFloodsImpl = (elapsed: number) => {
    if (floodConeCtrl) {
      floodConeCtrl.update(elapsed);
    }
  };
  const animateCrowd = !isLowDetail;
  if (animateCrowd) {
    crowdMat.emissive.setHex(isNight ? 0x26344a : 0x10141a);
    crowdMat.emissiveIntensity = isNight ? 0.35 : 0.04;
    updateCrowdImpl = (elapsed: number) => {
      const flashPulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 5.7) * Math.cos(elapsed * 9.1), 3);
      crowdMat.emissiveIntensity = (isNight ? 0.3 : 0.04) + flashPulse * (isNight ? 0.28 : 0.06);
    };
  }
  } // end else (fallback discrete scenery)

  // 12. Continuous Sculpted Horizon Terrain Ridge Ring (omitted on coastal harbor circuits so the ocean opens to the horizon)
  if (!catalog.hasHarborWater) {
    const ridgeSegs = 96;
    const ridgeInner = Math.max(1150, bounds.span * 0.92);
    const ridgeOuter = ridgeInner + 850;
    const ridgePos: number[] = [];
    const ridgeUv: number[] = [];
    const ridgeIdx: number[] = [];
    for (let i = 0; i <= ridgeSegs; i++) {
      const t = i / ridgeSegs;
      const ang = t * Math.PI * 2;
      const elev =
        42 +
        28 * Math.sin(ang * 5 + catalog.round) +
        16 * Math.cos(ang * 11 - 0.7) +
        9 * Math.sin(ang * 19);
      const midR = ridgeInner + 280;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      ridgePos.push(
        bounds.centerX + cosA * ridgeInner,
        GROUND_Y - 4,
        bounds.centerZ + sinA * ridgeInner,
        bounds.centerX + cosA * midR,
        GROUND_Y + Math.max(12, elev),
        bounds.centerZ + sinA * midR,
        bounds.centerX + cosA * ridgeOuter,
        GROUND_Y - 12,
        bounds.centerZ + sinA * ridgeOuter
      );
      ridgeUv.push(t * 16, 0, t * 16, 0.5, t * 16, 1);
      if (i < ridgeSegs) {
        const k = i * 3;
        ridgeIdx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
        ridgeIdx.push(k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
      }
    }
    const ridgeGeo = new THREE.BufferGeometry();
    ridgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(ridgePos, 3));
    ridgeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(ridgeUv, 2));
    ridgeGeo.setIndex(ridgeIdx);
    ridgeGeo.computeVertexNormals();
    const ridgeMat = new THREE.MeshStandardMaterial({
      map: isDesert ? textures.sandAlbedo : textures.grassAlbedo,
      color: isNight ? 0x3c5278 : isDesert ? 0xf2dfc2 : 0xb8d8a8,
      roughness: 0.94,
    });
    const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
    group.add(ridgeMesh);
    disposables.push(ridgeGeo, ridgeMat);
  }

  // 13. Realistic Multi-Part Circuit Landmarks (Timing Tower, Suzuka Wheel, Marina Bay Sands, Vegas Sphere, Yas Arch, Harbor Superyachts)
  const updateLandmarks = buildCircuitLandmarks(
    group,
    track,
    catalog,
    textures,
    GROUND_Y,
    disposables,
    castSceneryShadows,
    options.models ?? null
  );

  // Freeze transform matrices on all static scenery & landmark nodes to avoid per-frame CPU matrix recomputation
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    if (obj.name.startsWith('AnimatedLandmark_')) return;
    let p: THREE.Object3D | null = obj.parent;
    while (p) {
      if (p.name.startsWith('AnimatedLandmark_')) return;
      p = p.parent;
    }
    obj.matrixAutoUpdate = false;
  });

  return {
    group,
    floodlightPositions,
    setStartLights: (redCount: number, isGreen: boolean) => {
      for (let i = 0; i < lightPodMats.length; i++) {
        const m = lightPodMats[i];
        if (isGreen) {
          m.emissive.setHex(0x22ff55);
          m.emissiveIntensity = 4.5;
        } else if (i < redCount) {
          m.emissive.setHex(0xff1414);
          m.emissiveIntensity = 4.5;
        } else {
          m.emissive.setHex(0xff1414);
          m.emissiveIntensity = 0;
        }
      }
    },
    setFloodlights: (intensity: number) => {
      setFloodlightsImpl(intensity);
    },
    setTrackWetness: (wetness: number) => {
      const clamped = Math.max(0, Math.min(1, wetness));
      if (asphaltUniforms) {
        asphaltUniforms.uWetness.value = clamped;
      }
      // Wet track subtly raises environment reflection intensity on asphalt
      asphaltMat.envMapIntensity = 0.3 + clamped * 0.95;
    },
    update: (elapsed: number, sunDir: THREE.Vector3, fogColor: THREE.Color) => {
      if (asphaltUniforms) {
        asphaltUniforms.uTime.value = elapsed;
      }
      updateCrowdImpl(elapsed);
      if (updateWater) {
        updateWater(elapsed, sunDir, fogColor);
      }
      updateFloodsImpl(elapsed);
      updateLandmarks(elapsed);
    },
    dispose: () => {
      scene.remove(group);
      disposables.forEach((d) => d.dispose());
    },
  };
}
