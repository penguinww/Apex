import * as THREE from 'three';
import {
  buildInstancedModelBatch,
  cloneModelInstance,
  composeModelMatrix,
  fitModelScale,
  type WorldModelKey,
  type WorldModelLibrary,
  type WorldModelTemplate,
} from './modelRegistry';
import { createVolumetricFloodConeMaterial } from './shaders';
import { createDynamicGantryBanner, type ProceduralTextureSet } from './textures';
import {
  getTrackBounds,
  sampleAt,
  wrapU,
  type TrackData,
  type TrackSample,
} from './track';
import type { TrackCatalogEntry } from './tracksCatalog';

export interface GlbWorldSceneryInput {
  group: THREE.Group;
  track: TrackData;
  catalog: TrackCatalogEntry;
  textures: ProceduralTextureSet;
  models: WorldModelLibrary;
  samples: TrackSample[];
  groundY: number;
  startU: number;
  kerbOuter: number;
  vergeOuter: number;
  isStreet: boolean;
  isNight: boolean;
  isDesert: boolean;
  isLowDetail: boolean;
  isSoftwareGl: boolean;
  quality: 'medium' | 'high' | 'ultra';
  castSceneryShadows: boolean;
  enableVolumetricFloods: boolean;
  disposables: Array<{ dispose: () => void }>;
  floodlightPositions: Array<{ x: number; y: number; z: number }>;
}

export interface GlbWorldSceneryResult {
  lightPodMats: THREE.MeshStandardMaterial[];
  setFloodlights: (intensity: number) => void;
  updateFloods: (elapsed: number) => void;
}

function bankedY(s: TrackSample, lat: number, yOffset: number): number {
  const bank = s.bank ?? 0;
  return s.y + (bank !== 0 ? lat * Math.sin(bank) : 0) + yOffset;
}

function isInsidePitWindow(u: number, pitEntryU: number, pitExitU: number): boolean {
  if (pitEntryU > pitExitU) {
    return u >= pitEntryU || u <= pitExitU;
  }
  return u >= pitEntryU && u <= pitExitU;
}

/**
 * Builds the entire discrete 3D trackside world (gantries, pit garages, race control,
 * grandstands, barriers, tyre stacks, catch fences, floodlights, broadcast towers,
 * medical/paddock vehicles, urban skylines, palms, alpine conifers, deciduous trees,
 * and trackside shrubs) strictly from pre-made CC0 .glb models batched via InstancedMesh.
 */
export function buildPreMadeGlbWorldProps(input: GlbWorldSceneryInput): GlbWorldSceneryResult {
  const {
    group,
    track,
    catalog,
    textures,
    models,
    samples,
    groundY,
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
  } = input;

  const nSeg = samples.length;
  const trackLen = track.trackLength;
  const bounds = getTrackBounds(track);
  const s0 = sampleAt(startU, track);
  const startHeading = Math.atan2(s0.tx, s0.tz);
  const pitEntryU = track.pitEntryU ?? 0.945;
  const pitExitU = track.pitExitU ?? 0.055;
  const barrierLat = isStreet ? kerbOuter + 0.85 : track.barrierOffset;

  // Track clearance helper so structures, trees, and buildings never overlap another track loop or pit lane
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

  // Helper to collect batched matrices per GLB key and flush cleanly in 1 pass
  const batchMap = new Map<
    WorldModelKey,
    { matrices: THREE.Matrix4[]; colors?: THREE.Color[]; castShadow: boolean; tintHex?: number }
  >();
  const pushBatch = (
    key: WorldModelKey,
    mat: THREE.Matrix4,
    castShadow = false,
    color?: THREE.Color,
    tintHex?: number
  ) => {
    if (!models.has(key)) return;
    let bucket = batchMap.get(key);
    if (!bucket) {
      bucket = { matrices: [], colors: color ? [] : undefined, castShadow, tintHex };
      batchMap.set(key, bucket);
    }
    bucket.matrices.push(mat);
    if (color) {
      if (!bucket.colors) {
        bucket.colors = bucket.matrices.slice(0, -1).map(() => new THREE.Color(0xffffff));
      }
      bucket.colors.push(color.clone());
    } else if (bucket.colors) {
      bucket.colors.push(new THREE.Color(0xffffff));
    }
  };

  const getTpl = (key: WorldModelKey): WorldModelTemplate | null => models.get(key);

  // =========================================================================
  // 1. FIA Start / Finish GLB Gantry + Dynamic Circuit Banner + 5 Live Start Light Pods
  // =========================================================================
  const gantryGroup = new THREE.Group();
  gantryGroup.name = 'GLB_StartFinishGantry';
  gantryGroup.position.set(s0.x, s0.y, s0.z);
  gantryGroup.rotation.y = startHeading;

  const gantrySpan = Math.max(22.5, kerbOuter * 2 + 5.0);
  const gantryTpl = getTpl('gantry_lights') ?? getTpl('gantry_overhead');
  if (gantryTpl) {
    const gClone = cloneModelInstance(gantryTpl, {
      castShadow: !isSoftwareGl,
      receiveShadow: true,
      isNight,
      disposables,
    });
    if (gClone) {
      const sc = fitModelScale(gantryTpl, { width: gantrySpan, height: 9.2, depth: 2.2 });
      gClone.scale.copy(sc);
      gantryGroup.add(gClone);
    }
  }

  // Dynamic circuit-branded overhead fascia banner mounted on the GLB gantry beam
  const bannerTex =
    typeof document !== 'undefined'
      ? createDynamicGantryBanner(track.circuitName, catalog.city, isNight)
      : textures.sponsorAlbedo;
  const bannerGeo = new THREE.PlaneGeometry(Math.min(18.5, gantrySpan - 4.2), 1.75);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.44,
    emissive: isNight ? new THREE.Color(0x1e2e44) : new THREE.Color(0x000000),
    emissiveMap: isNight ? bannerTex : null,
    emissiveIntensity: isNight ? 0.95 : 0,
    side: THREE.DoubleSide,
  });
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 7.6, -1.18);
  bannerFront.rotation.y = Math.PI;
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 7.6, 1.18);
  gantryGroup.add(bannerFront, bannerBack);
  if (typeof document !== 'undefined') disposables.push(bannerTex);

  // 5 Live Red/Green FIA Start Light Pods suspended cleanly under the GLB gantry arch
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    roughness: 0.38,
    metalness: 0.78,
  });
  const podHousingGeo = new THREE.BoxGeometry(0.68, 1.32, 0.5);
  const lensGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.12, 16);
  lensGeo.rotateX(Math.PI / 2);
  const lightPodMats: THREE.MeshStandardMaterial[] = [];

  for (let i = 0; i < 5; i++) {
    const px = -2.8 + i * 1.4;
    const housing = new THREE.Mesh(podHousingGeo, steelMat);
    // Beam underside is at Y = 7.20m; mount 1.32m housing at Y = 6.52m so top meets beam flush
    housing.position.set(px, 6.52, 0);
    gantryGroup.add(housing);

    const lensMat = new THREE.MeshStandardMaterial({
      color: 0x200808,
      emissive: 0xff1616,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    lightPodMats.push(lensMat);

    const lensLow = new THREE.Mesh(lensGeo, lensMat);
    lensLow.position.set(px, 6.27, -0.26);
    const lensHigh = new THREE.Mesh(lensGeo, lensMat);
    lensHigh.position.set(px, 6.77, -0.26);
    gantryGroup.add(lensLow, lensHigh);
  }
  group.add(gantryGroup);
  disposables.push(bannerGeo, bannerMat, steelMat, podHousingGeo, lensGeo, ...lightPodMats);

  // =========================================================================
  // 2. Pre-Made GLB Pit Complex, Race Control Office, Pit Apron Props & Team Transporters
  // =========================================================================
  const pitS = sampleAt(wrapU(startU + 0.014), track);
  const pitCenterX = pitS.x + pitS.rx * 31;
  const pitCenterZ = pitS.z + pitS.rz * 31;
  const pitFaceTrackRot = Math.atan2(-pitS.rx, -pitS.rz); // local +Z faces track, local +X runs along track tangent
  const pitHeading = Math.atan2(pitS.tx, pitS.tz);
  const pitLen = isStreet ? 82 : 108;
  const pitBayCount = isStreet ? 7 : 10;
  const bayWidth = pitLen / pitBayCount;

  const garageOpenTpl = getTpl('pit_garage');
  const garageClosedTpl = getTpl('pit_garage_closed');
  const pitOfficeTpl = getTpl('pit_office');
  const pitOfficeRoofTpl = getTpl('pit_office_roof');
  const toolCartTpl = getTpl('ph_tool_cart');
  const generatorTpl = getTpl('ph_generator');
  const truckTpl = getTpl('paddock_truck');
  const tentLongTpl = getTpl('tent_long');
  const coneTpl = getTpl('racing_cone');
  const flagTpl = getTpl('flag_checkered');
  const radarTpl = getTpl('radar_tower');

  // Pit lane spans [barrierOffset + 0.8 .. barrierOffset + 9.0], garages start at ~23.75m
  const pitWallConeLat = track.barrierOffset + 0.55;
  const pitApronToolLat = Math.max(23.1, track.barrierOffset + 9.25);

  for (let b = 0; b < pitBayCount; b++) {
    const zOff = -pitLen * 0.5 + (b + 0.5) * bayWidth;
    const gx = pitCenterX + pitS.tx * zOff;
    const gz = pitCenterZ + pitS.tz * zOff;
    const gy = pitS.y;

    const useClosed = b === 0 || b === pitBayCount - 1;
    const gKey: WorldModelKey = useClosed ? 'pit_garage_closed' : 'pit_garage';
    const gTpl = useClosed ? garageClosedTpl : garageOpenTpl;
    if (gTpl) {
      const gScale = fitModelScale(gTpl, { width: bayWidth * 1.01, height: 8.6, depth: 14.5 });
      pushBatch(gKey, composeModelMatrix(gx, gy, gz, pitFaceTrackRot, gScale), castSceneryShadows);
    }

    // Second-story Paddock Club hospitality deck sitting cleanly above every 2nd garage bay
    if (pitOfficeTpl && b > 0 && b < pitBayCount - 1) {
      const oScale = fitModelScale(pitOfficeTpl, { width: bayWidth * 0.98, height: 4.8, depth: 12.2 });
      pushBatch(
        'pit_office',
        composeModelMatrix(gx, gy + 8.5, gz, pitFaceTrackRot, oScale),
        castSceneryShadows
      );
    }

    // Photorealistic Poly Haven scanned Tool Carts & Generators on the pit lane apron outside the fast lane
    if (toolCartTpl && !useClosed && (!isLowDetail || b % 2 === 0)) {
      const ax = pitS.x + pitS.rx * pitApronToolLat + pitS.tx * (zOff + 1.4);
      const az = pitS.z + pitS.rz * pitApronToolLat + pitS.tz * (zOff + 1.4);
      const tcScale = fitModelScale(toolCartTpl, { uniformHeight: 1.18 });
      pushBatch(
        'ph_tool_cart',
        composeModelMatrix(ax, gy, az, pitFaceTrackRot + ((b % 3) - 1) * 0.25, tcScale),
        false
      );
    }
    if (generatorTpl && b % 3 === 1 && !isLowDetail) {
      const ax = pitS.x + pitS.rx * (pitApronToolLat + 0.35) + pitS.tx * (zOff - 2.2);
      const az = pitS.z + pitS.rz * (pitApronToolLat + 0.35) + pitS.tz * (zOff - 2.2);
      const genScale = fitModelScale(generatorTpl, { uniformHeight: 0.95 });
      pushBatch(
        'ph_generator',
        composeModelMatrix(ax, gy, az, pitFaceTrackRot + 0.4, genScale),
        false
      );
    }
    if (coneTpl && b % 2 === 0) {
      const cx = pitS.x + pitS.rx * pitWallConeLat + pitS.tx * zOff;
      const cz = pitS.z + pitS.rz * pitWallConeLat + pitS.tz * zOff;
      const cScale = fitModelScale(coneTpl, { uniformHeight: 0.72 });
      pushBatch('racing_cone', composeModelMatrix(cx, gy, cz, pitHeading, cScale), false);
    }
  }

  // Multi-Story GLB Race Control Tower placed cleanly past the north end of the pit garage bays (no overlap!)
  if (pitOfficeTpl && pitOfficeRoofTpl) {
    const rcx = pitCenterX + pitS.tx * (pitLen * 0.5 + 7.2) - pitS.rx * 1.5;
    const rcz = pitCenterZ + pitS.tz * (pitLen * 0.5 + 7.2) - pitS.rz * 1.5;
    const baseSc = fitModelScale(pitOfficeTpl, { width: 10.5, height: 11.5, depth: 10.5 });
    pushBatch('pit_office', composeModelMatrix(rcx, pitS.y, rcz, pitFaceTrackRot, baseSc), castSceneryShadows);
    const roofSc = fitModelScale(pitOfficeRoofTpl, { width: 11.5, height: 6.5, depth: 11.5 });
    pushBatch('pit_office_roof', composeModelMatrix(rcx, pitS.y + 11.4, rcz, pitFaceTrackRot, roofSc), castSceneryShadows);
    if (radarTpl) {
      const radSc = fitModelScale(radarTpl, { uniformHeight: 4.8 });
      pushBatch('radar_tower', composeModelMatrix(rcx, pitS.y + 17.8, rcz, pitFaceTrackRot, radSc), false);
    }
  }

  // Checkered flags flanking Start/Finish line
  if (flagTpl) {
    const flagSc = fitModelScale(flagTpl, { uniformHeight: 6.2 });
    [-1, 1].forEach((sd) => {
      const fx = s0.x + s0.rx * (sd * (kerbOuter + 3.2));
      const fz = s0.z + s0.rz * (sd * (kerbOuter + 3.2));
      pushBatch('flag_checkered', composeModelMatrix(fx, s0.y, fz, startHeading, flagSc), false);
    });
  }

  // Team Hospitality Pavilions & Transporter Trucks behind the Pit Complex
  const pitBaseU = wrapU(startU + 0.014);
  for (let mh = 0; mh < 6; mh++) {
    const mz = -pitLen * 0.42 + mh * (pitLen * 0.168);
    const mhWorldX = pitS.x + pitS.rx * 48.5 + pitS.tx * mz;
    const mhWorldZ = pitS.z + pitS.rz * 48.5 + pitS.tz * mz;
    if (tentLongTpl && isClearOfOtherTrackLoops(mhWorldX, mhWorldZ, pitBaseU, 28, 0.06)) {
      const tSc = fitModelScale(tentLongTpl, { width: 13.5, height: 5.4, depth: 8.5 });
      pushBatch('tent_long', composeModelMatrix(mhWorldX, pitS.y, mhWorldZ, pitFaceTrackRot, tSc), false);
    }
    const trWorldX = pitS.x + pitS.rx * 63.0 + pitS.tx * mz;
    const trWorldZ = pitS.z + pitS.rz * 63.0 + pitS.tz * mz;
    if (truckTpl && isClearOfOtherTrackLoops(trWorldX, trWorldZ, pitBaseU, 30, 0.06)) {
      const trSc = fitModelScale(truckTpl, { width: 2.8, height: 3.9, depth: 11.8 });
      pushBatch(
        'paddock_truck',
        composeModelMatrix(trWorldX, pitS.y, trWorldZ, pitFaceTrackRot, trSc),
        false
      );
    }
  }

  // =========================================================================
  // 3. Pre-Made GLB Stadium Grandstands Around the Circuit + Spectator Crowd Tiers
  // =========================================================================
  const gsCoveredTpl = getTpl('grandstand_covered');
  const gsAwningTpl = getTpl('grandstand_awning');
  const gsLat = isStreet ? 19.5 : 22.5;
  const candidateStands: Array<{ uPos: number; lateralDist: number; lengthZ: number; side: -1 | 1 }> = [
    { uPos: startU - 0.025, lateralDist: -gsLat, lengthZ: isStreet ? 54 : 68, side: -1 },
    { uPos: startU + 0.006, lateralDist: -gsLat, lengthZ: isStreet ? 52 : 66, side: -1 },
    { uPos: startU - 0.056, lateralDist: gsLat, lengthZ: isStreet ? 48 : 60, side: 1 },
    { uPos: startU + 0.052, lateralDist: gsLat, lengthZ: isStreet ? 48 : 60, side: 1 },
    { uPos: startU + 0.068, lateralDist: -gsLat, lengthZ: 52, side: -1 },
    { uPos: 0.12, lateralDist: -gsLat, lengthZ: 50, side: -1 },
    { uPos: 0.18, lateralDist: gsLat, lengthZ: 54, side: 1 },
    { uPos: 0.27, lateralDist: -gsLat, lengthZ: 58, side: -1 },
    { uPos: 0.34, lateralDist: gsLat, lengthZ: 52, side: 1 },
    { uPos: 0.43, lateralDist: gsLat, lengthZ: 52, side: 1 },
    { uPos: 0.50, lateralDist: -gsLat, lengthZ: 50, side: -1 },
    { uPos: 0.58, lateralDist: -gsLat, lengthZ: 56, side: -1 },
    { uPos: 0.66, lateralDist: gsLat, lengthZ: 50, side: 1 },
    { uPos: 0.74, lateralDist: gsLat, lengthZ: 54, side: 1 },
    { uPos: 0.81, lateralDist: -gsLat, lengthZ: 52, side: -1 },
    { uPos: 0.88, lateralDist: -gsLat, lengthZ: 58, side: -1 },
  ];

  // Instanced spectator crowd planes seated inside every grandstand module
  const crowdPlaneGeo = new THREE.PlaneGeometry(1, 1);
  const crowdMat = new THREE.MeshStandardMaterial({
    map: textures.crowdAlbedo,
    roughness: 0.78,
    metalness: 0.04,
    emissive: isNight ? new THREE.Color(0x1e293b) : new THREE.Color(0x000000),
    emissiveMap: isNight ? textures.crowdAlbedo : null,
    emissiveIntensity: isNight ? 0.35 : 0,
    side: THREE.DoubleSide,
  });
  const crowdMatrices: THREE.Matrix4[] = [];
  const crowdDummy = new THREE.Object3D();
  disposables.push(crowdPlaneGeo, crowdMat);

  for (let i = 0; i < candidateStands.length; i++) {
    const sp = candidateStands[i];
    const uw = wrapU(sp.uPos);
    const gs = sampleAt(uw, track);
    const wx = gs.x + gs.rx * sp.lateralDist;
    const wz = gs.z + gs.rz * sp.lateralDist;
    if (!isClearOfOtherTrackLoops(wx, wz, uw, 24, 0.055)) continue;

    const useCovered = i % 3 !== 2;
    const tpl = useCovered ? gsCoveredTpl ?? gsAwningTpl : gsAwningTpl ?? gsCoveredTpl;
    const key: WorldModelKey = useCovered ? 'grandstand_covered' : 'grandstand_awning';
    if (!tpl) continue;

    // Tile 3–4 real GLB grandstand modules smoothly along the track tangent!
    const modules = Math.max(2, Math.round(sp.lengthZ / 16));
    const modWidth = sp.lengthZ / modules;
    const faceTrackRot = Math.atan2(-sp.side * gs.rx, -sp.side * gs.rz);
    const modScale = fitModelScale(tpl, {
      width: modWidth * 0.99,
      height: useCovered ? 11.2 : 10.4,
      depth: 13.5,
    });

    for (let m = 0; m < modules; m++) {
      const tOff = -sp.lengthZ * 0.5 + (m + 0.5) * modWidth;
      const mx = wx + gs.tx * tOff;
      const mz = wz + gs.tz * tOff;
      pushBatch(key, composeModelMatrix(mx, gs.y, mz, faceTrackRot, modScale), castSceneryShadows);

      // Sloped spectator crowd tier plane inside the grandstand bowl
      crowdDummy.position.set(mx - sp.side * gs.rx * 0.6, gs.y + 4.3, mz - sp.side * gs.rz * 0.6);
      crowdDummy.rotation.set(0, faceTrackRot, 0);
      crowdDummy.rotateX(-0.62);
      crowdDummy.scale.set(modWidth * 0.92, 7.6, 1);
      crowdDummy.updateMatrix();
      crowdMatrices.push(crowdDummy.matrix.clone());
    }
  }
  if (crowdMatrices.length > 0) {
    const crowdInst = new THREE.InstancedMesh(crowdPlaneGeo, crowdMat, crowdMatrices.length);
    for (let c = 0; c < crowdMatrices.length; c++) {
      crowdInst.setMatrixAt(c, crowdMatrices[c]);
    }
    crowdInst.instanceMatrix.needsUpdate = true;
    crowdInst.computeBoundingSphere();
    group.add(crowdInst);
  }

  // =========================================================================
  // 4. Over-Track GLB Sponsor / Timing Bridges & Broadcast Towers
  // =========================================================================
  const bridgeLat = isStreet ? kerbOuter + 1.8 : track.barrierOffset + 1.4;
  const overheadTpl = getTpl('gantry_overhead') ?? getTpl('gantry_lights');
  if (overheadTpl) {
    const spanW = bridgeLat * 2 + 4.4;
    const ovScale = fitModelScale(overheadTpl, { width: spanW, height: 8.8, depth: 2.8 });
    [0.14, 0.24, 0.37, 0.51, 0.63, 0.77, 0.84].forEach((bu) => {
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
      pushBatch(
        'gantry_overhead',
        composeModelMatrix(bs.x, bs.y, bs.z, Math.atan2(bs.tx, bs.tz), ovScale),
        castSceneryShadows
      );
    });
  }

  // Trackside GLB Double Billboards / Jumbotrons & Banner Pylons
  const billboardTpl = getTpl('billboard_double');
  const bannerTowerTpl = getTpl('banner_tower');
  const sponsorCount = isLowDetail ? 36 : 56;
  const sponsorLat = isStreet ? kerbOuter + 2.1 : track.barrierOffset + 2.2;
  for (let i = 0; i < sponsorCount; i++) {
    const su = (i / sponsorCount) % 1;
    const ss = sampleAt(su, track);
    const inPit = isInsidePitWindow(su, pitEntryU, pitExitU);
    const sd: -1 | 1 = inPit ? -1 : i % 2 === 0 ? 1 : -1;
    const spOff = sd * sponsorLat;
    const spx = ss.x + ss.rx * spOff;
    const spz = ss.z + ss.rz * spOff;
    const spy = bankedY(ss, spOff, 0);
    if (!isClearOfOtherTrackLoops(spx, spz, su, 17, 0.025)) continue;
    const faceRot = Math.atan2(-sd * ss.rx, -sd * ss.rz);

    if (i % 5 === 0 && bannerTowerTpl) {
      const btSc = fitModelScale(bannerTowerTpl, { uniformHeight: 7.4 });
      pushBatch('banner_tower', composeModelMatrix(spx, spy, spz, faceRot, btSc), false);
    } else if (billboardTpl) {
      const bbSc = fitModelScale(billboardTpl, { width: 7.4, height: 3.1, depth: 1.4 });
      pushBatch('billboard_double', composeModelMatrix(spx, spy, spz, faceRot, bbSc), false);
    }
  }

  // Broadcast TV Camera Towers & Perimeter Telemetry Radar Towers
  const tvCamTpl = getTpl('tv_camera_tower');
  if (tvCamTpl) {
    const tvCount = isLowDetail ? 8 : 12;
    const tvLat = isStreet ? kerbOuter + 4.2 : track.barrierOffset + 4.8;
    const tvSc = fitModelScale(tvCamTpl, { uniformHeight: 7.8 });
    for (let t = 0; t < tvCount; t++) {
      const tu = wrapU(0.05 + t / tvCount);
      const ts = sampleAt(tu, track);
      const sd: -1 | 1 = t % 2 === 0 ? 1 : -1;
      const tvOff = sd * tvLat;
      const tx = ts.x + ts.rx * tvOff;
      const tz = ts.z + ts.rz * tvOff;
      if (!isClearOfOtherTrackLoops(tx, tz, tu, 19, 0.03)) continue;
      const faceRot = Math.atan2(-sd * ts.rx, -sd * ts.rz);
      pushBatch('tv_camera_tower', composeModelMatrix(tx, bankedY(ts, tvOff, 0), tz, faceRot, tvSc), false);
    }
  }
  if (radarTpl) {
    const radSc = fitModelScale(radarTpl, { uniformHeight: 14.5 });
    const tDist = isStreet ? kerbOuter + 40 : track.barrierOffset + 52;
    for (let i = 0; i < 8; i++) {
      const tu = wrapU(0.06 + i / 8);
      const ts = sampleAt(tu, track);
      const sd: -1 | 1 = i % 2 === 0 ? 1 : -1;
      const tx = ts.x + ts.rx * (sd * tDist);
      const tz = ts.z + ts.rz * (sd * tDist);
      if (!isClearOfOtherTrackLoops(tx, tz, tu, 34, 0.05)) continue;
      pushBatch('radar_tower', composeModelMatrix(tx, Math.max(groundY, ts.y - 0.35), tz, Math.atan2(ts.tx, ts.tz), radSc), false);
    }
  }

  // =========================================================================
  // 5. Trackside GLB Floodlights & Street Lamps + Volumetric Night Stadium Cones
  // =========================================================================
  const floodUs = isNight
    ? Array.from({ length: isLowDetail ? 24 : 36 }, (_, idx) => idx / (isLowDetail ? 24 : 36))
    : Array.from({ length: isLowDetail ? 14 : 20 }, (_, idx) => idx / (isLowDetail ? 14 : 20));
  const floodMax = floodUs.length * 2;
  const floodLat = isStreet ? kerbOuter + 2.4 : track.barrierOffset + 2.6;

  const streetLampTpl = getTpl('ph_street_lamp');
  const qLampTpl = getTpl('q_streetlight_double');
  const stadiumLightTpl = getTpl('light_post_large');

  let floodCones: THREE.InstancedMesh | null = null;
  let floodConeCtrl: ReturnType<typeof createVolumetricFloodConeMaterial> | null = null;
  let floodHalos: THREE.InstancedMesh | null = null;
  let floodHaloMat: THREE.MeshBasicMaterial | null = null;
  const dummy = new THREE.Object3D();

  if (enableVolumetricFloods) {
    const coneGeo = new THREE.ConeGeometry(6.8, 16.0, 16, 1, true);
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

  let fli = 0;
  floodUs.forEach((uu, idx) => {
    const fs = sampleAt(uu, track);
    ([-1, 1] as const).forEach((sd) => {
      const flOff = sd * floodLat;
      const px = fs.x + fs.rx * flOff;
      const pz = fs.z + fs.rz * flOff;
      const py = bankedY(fs, flOff, 0);

      const faceRot = Math.atan2(-sd * fs.rx, -sd * fs.rz);
      let bulbHeight = 11.4;
      // Showcase high-poly scanned ph_street_lamp on hero pit-straight/start zone; use fast GLB double lamps around circuit
      if (isStreet && streetLampTpl && idx < 4) {
        const sc = fitModelScale(streetLampTpl, { uniformHeight: 9.8 });
        pushBatch('ph_street_lamp', composeModelMatrix(px, py, pz, faceRot, sc), false);
        bulbHeight = 8.35;
      } else if (qLampTpl && (isStreet || idx % 2 === 1)) {
        const sc = fitModelScale(qLampTpl, { uniformHeight: 10.6 });
        pushBatch('q_streetlight_double', composeModelMatrix(px, py, pz, faceRot, sc), false);
        bulbHeight = 9.25;
      } else if (stadiumLightTpl) {
        const sc = fitModelScale(stadiumLightTpl, { uniformHeight: 12.2 });
        pushBatch('light_post_large', composeModelMatrix(px, py, pz, faceRot, sc), false);
        bulbHeight = 11.4;
      }

      floodlightPositions.push({ x: px, y: py + bulbHeight, z: pz });

      if (floodCones && floodHalos) {
        dummy.position.set(px, py + bulbHeight, pz);
        dummy.lookAt(fs.x, fs.y + 0.5, fs.z);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        floodCones.setMatrixAt(fli, dummy.matrix);
        dummy.translateZ(0.42);
        dummy.updateMatrix();
        floodHalos.setMatrixAt(fli, dummy.matrix);
      }
      fli++;
    });
  });

  if (floodCones && floodHalos) {
    floodCones.count = fli;
    floodHalos.count = fli;
    floodCones.instanceMatrix.needsUpdate = true;
    floodHalos.instanceMatrix.needsUpdate = true;
    floodCones.computeBoundingSphere();
    floodHalos.computeBoundingSphere();
    group.add(floodCones, floodHalos);
  }

  // =========================================================================
  // 6. Pre-Made GLB Safety Barriers, Poly Haven Concrete Walls, Tyre Stacks & Catch Fencing
  // =========================================================================
  const phBarrierTpl = getTpl('ph_concrete_barrier');
  const redBarrierTpl = getTpl('barrier_red');
  const whiteBarrierTpl = getTpl('barrier_white');
  const wallBarrierTpl = getTpl('barrier_wall');
  const fenceTpl = getTpl('fence_straight');
  const phTyreTpl = getTpl('ph_tyre_stack');

  const segStep = isLowDetail ? 9.6 : 6.8;
  const wallSegCount = Math.max(40, Math.floor(trackLen / segStep));
  const wallHeight = isStreet ? 1.85 : 1.15;

  const phBarrierScale = phBarrierTpl
    ? fitModelScale(phBarrierTpl, { width: segStep * 1.03, height: wallHeight, depth: 0.72 })
    : null;
  const redBarrierScale = redBarrierTpl
    ? fitModelScale(redBarrierTpl, { width: segStep * 1.02, height: wallHeight, depth: 0.72 })
    : null;
  const whiteBarrierScale = whiteBarrierTpl
    ? fitModelScale(whiteBarrierTpl, { width: segStep * 1.02, height: wallHeight, depth: 0.72 })
    : null;
  const wallBarrierScale = wallBarrierTpl
    ? fitModelScale(wallBarrierTpl, { width: segStep * 1.03, height: wallHeight, depth: 0.62 })
    : null;
  const fenceScale = fenceTpl
    ? fitModelScale(fenceTpl, { width: segStep * 1.02, height: 2.45, depth: 0.25 })
    : null;

  // Budget high-poly 24k-tri scanned concrete barriers to hero pit-straight & periodic corner accents (~32 max)
  // so street circuits stay <1M barrier tris instead of 41M tris!
  let phBarrierPlaced = 0;
  const phBarrierCap = isLowDetail ? 12 : quality === 'ultra' ? 32 : 20;

  for (let i = 0; i < wallSegCount; i++) {
    const wu = i / wallSegCount;
    const ws = sampleAt(wu, track);
    const inPitWindow = isInsidePitWindow(wu, pitEntryU, pitExitU);

    ([-1, 1] as const).forEach((sd) => {
      if (sd > 0 && inPitWindow) return;
      const off = sd * barrierLat;
      const wx = ws.x + ws.rx * off;
      const wz = ws.z + ws.rz * off;
      const wy = bankedY(ws, off, 0);
      const faceRot = Math.atan2(-sd * ws.rx, -sd * ws.rz);

      if (
        isStreet &&
        phBarrierScale &&
        phBarrierPlaced < phBarrierCap &&
        (inPitWindow || i % 24 === 0)
      ) {
        // Photorealistic scanned concrete barriers on hero pit-straight & showcase zones
        pushBatch('ph_concrete_barrier', composeModelMatrix(wx, wy, wz, faceRot, phBarrierScale), false);
        phBarrierPlaced++;
      } else if (i % 5 === 0 && redBarrierScale) {
        pushBatch('barrier_red', composeModelMatrix(wx, wy, wz, faceRot, redBarrierScale), false);
      } else if (i % 5 === 1 && whiteBarrierScale) {
        pushBatch('barrier_white', composeModelMatrix(wx, wy, wz, faceRot, whiteBarrierScale), false);
      } else if (wallBarrierScale) {
        pushBatch('barrier_wall', composeModelMatrix(wx, wy, wz, faceRot, wallBarrierScale), false);
      }

      if (fenceScale && (isStreet || i % 2 === 0 || inPitWindow)) {
        pushBatch(
          'fence_straight',
          composeModelMatrix(wx, wy + wallHeight * 0.94, wz, faceRot, fenceScale),
          false
        );
      }
    });
  }

  // Real scanned Poly Haven 3-High FIA Tyre Barrier Stacks + Red/White TecPro at every corner!
  if (!isStreet && phTyreTpl) {
    const tyreScale = fitModelScale(phTyreTpl, { uniformFootprint: 1.05 });
    const tyreStackStep = phTyreTpl.size.y * tyreScale.y * 0.95;
    const cornerTecRedSc = redBarrierTpl
      ? fitModelScale(redBarrierTpl, { width: 3.1, height: 1.0, depth: 0.72 })
      : null;
    const cornerTecWhiteSc = whiteBarrierTpl
      ? fitModelScale(whiteBarrierTpl, { width: 3.1, height: 1.0, depth: 0.72 })
      : null;

    track.corners.forEach((c) => {
      const uw = wrapU(c.u);
      const s = sampleAt(uw, track);
      ([-1, 1] as const).forEach((sd) => {
        if (sd > 0 && isInsidePitWindow(uw, pitEntryU, pitExitU)) return;
        const bOff = sd * (track.barrierOffset - 0.95);
        const bx = s.x + s.rx * bOff;
        const bz = s.z + s.rz * bOff;
        const by = bankedY(s, bOff, 0);
        if (!isClearOfOtherTrackLoops(bx, bz, uw, 15, 0.025)) return;

        for (let lvl = 0; lvl < 3; lvl++) {
          pushBatch(
            'ph_tyre_stack',
            composeModelMatrix(bx, by + lvl * tyreStackStep, bz, lvl * 0.8, tyreScale),
            false
          );
        }

        // Flanking red/white TecPro barrier blocks
        for (let seg = -1; seg <= 1; seg++) {
          const su = wrapU(c.u + (seg * 3.2) / trackLen);
          if (sd > 0 && isInsidePitWindow(su, pitEntryU, pitExitU)) continue;
          const ss = sampleAt(su, track);
          const tbOff = sd * (track.barrierOffset - 0.52);
          const tbx = ss.x + ss.rx * tbOff;
          const tbz = ss.z + ss.rz * tbOff;
          const tby = bankedY(ss, tbOff, 0);
          if (!isClearOfOtherTrackLoops(tbx, tbz, su, 15, 0.025)) continue;
          const fRot = Math.atan2(-sd * ss.rx, -sd * ss.rz);
          if (seg % 2 === 0 && cornerTecRedSc) {
            pushBatch('barrier_red', composeModelMatrix(tbx, tby, tbz, fRot, cornerTecRedSc), false);
          } else if (cornerTecWhiteSc) {
            pushBatch('barrier_white', composeModelMatrix(tbx, tby, tbz, fRot, cornerTecWhiteSc), false);
          }
        }
      });
    });
  }

  // =========================================================================
  // 7. Trackside GLB FIA Medical / Safety Intervention Bays & Marshal Posts
  // =========================================================================
  const ambTpl = getTpl('medical_ambulance');
  const suvTpl = getTpl('safety_suv');
  const tentRoofTpl = getTpl('tent_roof');
  const bayLat = isStreet ? kerbOuter + 6.4 : track.barrierOffset + 6.6;

  for (let b = 0; b < 6; b++) {
    const bu = wrapU(0.09 + b / 6);
    const bs = sampleAt(bu, track);
    const sd: -1 | 1 = b % 2 === 0 ? -1 : 1;
    const bx = bs.x + bs.rx * (sd * bayLat);
    const bz = bs.z + bs.rz * (sd * bayLat);
    if (!isClearOfOtherTrackLoops(bx, bz, bu, 22, 0.035)) continue;
    const bh = Math.atan2(bs.tx, bs.tz);

    if (b % 2 === 0 && ambTpl) {
      const aSc = fitModelScale(ambTpl, { width: 2.2, height: 2.55, depth: 5.4 });
      pushBatch('medical_ambulance', composeModelMatrix(bx, bs.y, bz, bh, aSc), false);
    } else if (suvTpl) {
      const sSc = fitModelScale(suvTpl, { width: 2.05, height: 1.75, depth: 4.8 });
      pushBatch('safety_suv', composeModelMatrix(bx, bs.y, bz, bh, sSc), false);
    }
    if (tentRoofTpl) {
      const trSc = fitModelScale(tentRoofTpl, { width: 6.4, height: 4.2, depth: 8.6 });
      pushBatch('tent_roof', composeModelMatrix(bx, bs.y, bz, bh, trSc), false);
    }
  }

  // =========================================================================
  // 8. Seeded PRNG for Urban Skylines & Regional Biome Organic Vegetation
  // =========================================================================
  let seed = 4219 + catalog.round * 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 8A. Pre-Made GLB City Skylines, Skyscrapers & Trackside Architecture
  {
    const skyKeys: WorldModelKey[] = [
      'skyscraper_a',
      'skyscraper_b',
      'skyscraper_c',
      'skyscraper_d',
      'skyscraper_e',
    ];
    const cityKeys: WorldModelKey[] = [
      'city_building_a',
      'city_building_b',
      'city_building_c',
      'city_building_d',
      'q_building_large',
      'q_building_med',
    ];

    const isSkylineCity =
      catalog.slug === 'singapore' ||
      catalog.slug === 'las-vegas' ||
      catalog.slug === 'baku' ||
      catalog.slug === 'melbourne' ||
      catalog.slug === 'jeddah' ||
      catalog.slug === 'miami';

    const densityMult = isLowDetail ? 0.56 : quality === 'ultra' ? 1.15 : 1.0;
    const maxBldgs = Math.round(
      (catalog.hasStreetWalls ? 210 : catalog.isSemiUrban ? 135 : 82) * densityMult
    );
    const minClear = catalog.hasStreetWalls
      ? Math.max(25, vergeOuter + 4.5)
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
    let bGuard = 0;
    const col = new THREE.Color();

    while (bPlaced < maxBldgs && bGuard++ < 6500) {
      let x: number;
      let z: number;
      let heading = 0;
      let localBldgY = groundY;
      if (rand() < 0.84) {
        const s = samples[Math.floor(rand() * nSeg)];
        const side = rand() > 0.5 ? 1 : -1;
        const offset = minClear + 10 + rand() * (isStreet ? 62 : 98);
        x = s.x + s.rx * side * offset;
        z = s.z + s.rz * side * offset;
        localBldgY = Math.max(groundY, s.y - 0.38);
        heading = Math.atan2(s.tx, s.tz) + (Math.floor(rand() * 4) * Math.PI) / 2;
      } else {
        x = bounds.centerX + (rand() - 0.5) * searchSpan;
        z = bounds.centerZ + (rand() - 0.5) * searchSpan;
        heading = rand() * Math.PI * 2;
      }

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
      if (ok && Math.hypot(x - pitCenterX, z - pitCenterZ) < 68) ok = false;
      if (ok && Math.hypot(x - s0.x, z - s0.z) < 58) ok = false;
      if (!ok) continue;

      const pickSky = (isSkylineCity && rand() < 0.62) || (isStreet && rand() < 0.35);
      const pool = pickSky ? skyKeys : cityKeys;
      const bKey = pool[Math.floor(rand() * pool.length)];
      const tpl = getTpl(bKey);
      if (!tpl) continue;

      const bw = pickSky ? 16 + rand() * 18 : 14 + rand() * 18;
      const bd = pickSky ? 16 + rand() * 18 : 14 + rand() * 18;
      const bh = pickSky
        ? isSkylineCity
          ? 34 + rand() * 58
          : 24 + rand() * 34
        : isStreet || catalog.isSemiUrban
        ? 14 + rand() * 22
        : 10 + rand() * 14;

      const bScale = fitModelScale(tpl, { width: bw, height: bh, depth: bd });

      // Subtle architectural tint preserving pre-made GLB colormap detail
      if (isNight) {
        col.setRGB(0.84 + rand() * 0.16, 0.88 + rand() * 0.14, 0.96 + rand() * 0.08);
      } else if (isWarmEuro) {
        col.setRGB(0.98 + rand() * 0.06, 0.93 + rand() * 0.06, 0.86 + rand() * 0.08);
      } else {
        const l = 0.88 + rand() * 0.16;
        col.setRGB(l, l, l + 0.02);
      }

      pushBatch(bKey, composeModelMatrix(x, localBldgY, z, heading, bScale), false, col);
      bPlaced++;
    }
  }

  // 8B. Regional Coastal/Desert Pre-Made GLB Palm Boulevards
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
    const palmCount = isLowDetail ? 46 : 88;
    const pLat = isStreet ? kerbOuter + 6.5 : track.barrierOffset + 7.2;
    const palmTall = getTpl('k_palm_tall');
    const palmBend = getTpl('k_palm_bend');

    for (let i = 0; i < palmCount; i++) {
      const pu = wrapU((i + 0.3) / palmCount);
      const ps = sampleAt(pu, track);
      const sd = i % 2 === 0 ? 1 : -1;
      const dist = pLat + (i % 3) * 4.6;
      const pOff = sd * dist;
      const px = ps.x + ps.rx * pOff;
      const pz = ps.z + ps.rz * pOff;
      const py = bankedY(ps, pOff, -0.15);
      if (!isClearOfOtherTrackLoops(px, pz, pu, 20, 0.03)) continue;

      const useBend = i % 3 === 0 && Boolean(palmBend);
      const tpl = useBend ? palmBend : palmTall ?? palmBend;
      if (!tpl) continue;
      const targetH = 9.2 + rand() * 4.4;
      const sc = fitModelScale(tpl, { uniformHeight: targetH });
      pushBatch(
        useBend ? 'k_palm_bend' : 'k_palm_tall',
        composeModelMatrix(px, py, pz, rand() * Math.PI * 2, sc),
        castSceneryShadows
      );
    }
  }

  // 8C. Pre-Made GLB Organic Broadleaf Forests, Alpine Conifers & Poly Haven PBR Shrubs
  {
    const densityMult = isLowDetail ? 0.56 : quality === 'ultra' ? 1.2 : 1.0;
    const treeCount = Math.round((isDesert ? 120 : isStreet ? 165 : 390) * densityMult);
    const pineCount = Math.round((isDesert ? 32 : isStreet ? 55 : 165) * densityMult);
    const broadleafKeys: WorldModelKey[] = ['q_birch_1', 'q_birch_2', 'k_tree_oak', 'k_tree_detailed'];
    const pineKeys: WorldModelKey[] = ['k_pine_tall_a', 'k_pine_tall_b'];

    const treeSearchSpan = Math.max(1150, bounds.span * 1.32);
    const minTreeClear = Math.max(25, vergeOuter + 3.5);
    const minTreeClearSq = minTreeClear * minTreeClear;
    const minPitClearSq = 28 * 28;

    let placed = 0;
    let pinePlaced = 0;
    let guard = 0;
    const foliageTint = new THREE.Color();

    while ((placed < treeCount || pinePlaced < pineCount) && guard++ < 9800) {
      let x: number;
      let z: number;
      let localY = groundY;
      if (rand() < 0.78) {
        const s = samples[Math.floor(rand() * nSeg)];
        const side = rand() > 0.5 ? 1 : -1;
        const distOut = minTreeClear + 2 + Math.pow(rand(), 1.35) * 92;
        x = s.x + s.rx * side * distOut;
        z = s.z + s.rz * side * distOut;
        localY = Math.max(groundY, s.y - 0.45);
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
      if (ok && Math.hypot(x - pitCenterX, z - pitCenterZ) < 62) ok = false;
      if (!ok) continue;

      const yaw = rand() * Math.PI * 2;
      const isPineHere = pinePlaced < pineCount && (placed >= treeCount || rand() < 0.3);

      if (isDesert) {
        foliageTint.setRGB(0.95 + rand() * 0.1, 0.88 + rand() * 0.1, 0.72 + rand() * 0.1);
      } else {
        const shade = 0.84 + rand() * 0.24;
        foliageTint.setRGB(shade, shade * (0.96 + rand() * 0.08), shade * 0.94);
      }

      if (isPineHere) {
        const pKey = pineKeys[Math.floor(rand() * pineKeys.length)];
        const tpl = getTpl(pKey);
        if (tpl) {
          const targetH = (isDesert ? 7.5 : 10.5) + rand() * 7.5;
          const sc = fitModelScale(tpl, { uniformHeight: targetH });
          pushBatch(pKey, composeModelMatrix(x, localY, z, yaw, sc), castSceneryShadows, foliageTint);
          pinePlaced++;
        }
      } else {
        const bKey = broadleafKeys[Math.floor(rand() * broadleafKeys.length)];
        const tpl = getTpl(bKey);
        if (tpl) {
          const targetH = (isDesert ? 6.2 : 8.8) + rand() * 6.8;
          const sc = fitModelScale(tpl, { uniformHeight: targetH });
          pushBatch(bKey, composeModelMatrix(x, localY, z, yaw, sc), castSceneryShadows, foliageTint);
          placed++;
        }
      }
    }

    // Trackside Photorealistic Poly Haven Scanned PBR Shrubs (capped hero count) + fast Quaternius/Kenney Bushes
    if (!isStreet) {
      const bushCount = isLowDetail ? 70 : quality === 'ultra' ? 185 : 130;
      const fastBushKeys: WorldModelKey[] = ['k_bush_detailed', 'q_bush_1'];
      const bushBaseLat = track.barrierOffset + 4.4;
      let phShrubPlaced = 0;
      const phShrubCap = isLowDetail ? 4 : quality === 'ultra' ? 16 : 10;
      for (let i = 0; i < bushCount; i++) {
        const bu = wrapU((i + rand() * 0.7) / bushCount);
        const bs = sampleAt(bu, track);
        const sd = i % 2 === 0 ? 1 : -1;
        const dist = bushBaseLat + rand() * 14.5;
        const bOff = sd * dist;
        const bx = bs.x + bs.rx * bOff;
        const bz = bs.z + bs.rz * bOff;
        const by = bankedY(bs, bOff, -0.12);
        if (!isClearOfOtherTrackLoops(bx, bz, bu, 17, 0.03)) continue;

        const useHeroShrub = dist < bushBaseLat + 4.5 && phShrubPlaced < phShrubCap && i % 6 === 0;
        const bKey: WorldModelKey = useHeroShrub ? 'ph_shrub' : fastBushKeys[i % fastBushKeys.length];
        if (useHeroShrub) phShrubPlaced++;
        const tpl = getTpl(bKey);
        if (!tpl) continue;
        const sc = fitModelScale(tpl, { uniformHeight: 1.15 + rand() * 1.15 });
        pushBatch(bKey, composeModelMatrix(bx, by, bz, rand() * Math.PI * 2, sc), false);
      }
    }
  }

  // =========================================================================
  // 9. Flush all collected pre-made GLB batches into InstancedMeshes!
  // =========================================================================
  const lampEmissiveMats: THREE.MeshStandardMaterial[] = [];

  for (const [key, bucket] of batchMap.entries()) {
    const tpl = getTpl(key);
    if (!tpl || bucket.matrices.length === 0) continue;
    const created = buildInstancedModelBatch(group, tpl, bucket.matrices, {
      colors: bucket.colors,
      castShadow: bucket.castShadow,
      receiveShadow: true,
      isNight,
      tintHex: bucket.tintHex,
      disposables,
    });
    // Replace Kenney's cartoonish "TankCo" banner texture on pit garages & billboards with official F1 sponsor banners
    if (key === 'pit_garage' || key === 'pit_garage_closed' || key === 'billboard_double') {
      created.forEach((im) => {
        const m = im.material;
        const lowerMat = m instanceof THREE.MeshStandardMaterial ? (m.name || '').toLowerCase() : '';
        if (
          m instanceof THREE.MeshStandardMaterial &&
          (lowerMat.includes('banner') || lowerMat.includes('tankco'))
        ) {
          m.map = textures.paddockSponsorBanner;
          m.color.setHex(0xffffff);
          m.needsUpdate = true;
        }
      });
    }
    if (key === 'ph_street_lamp' || key === 'q_streetlight_double' || key === 'light_post_large') {
      created.forEach((im) => {
        const m = im.material;
        if (m instanceof THREE.MeshStandardMaterial && m.emissiveIntensity > 0.2) {
          lampEmissiveMats.push(m);
        }
      });
    }
  }

  return {
    lightPodMats,
    setFloodlights: (intensity: number) => {
      for (const m of lampEmissiveMats) {
        m.emissiveIntensity = Math.max(0.2, intensity);
      }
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
    },
    updateFloods: (elapsed: number) => {
      if (floodConeCtrl) {
        floodConeCtrl.update(elapsed);
      }
    },
  };
}
