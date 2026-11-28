import * as THREE from 'three';
import {
  buildInstancedModelBatch,
  cloneModelInstance,
  composeModelMatrix,
  fitModelScale,
  type WorldModelKey,
  type WorldModelLibrary,
} from './modelRegistry';
import type { ProceduralTextureSet } from './textures';
import { getTrackBounds, sampleAt, wrapU, type TrackData } from './track';
import type { TrackCatalogEntry } from './tracksCatalog';

/**
 * Finds a safe grounded anchor position well clear of every track sample & pit lane.
 */
function findClearLandmarkAnchor(
  track: TrackData,
  preferredU: number,
  sideSign: -1 | 1,
  preferredDist: number,
  minClearance: number
): { x: number; z: number; y: number; heading: number } {
  const s = sampleAt(wrapU(preferredU), track);
  const heading = Math.atan2(s.tx, s.tz);
  const minClearSq = minClearance * minClearance;
  const samples = track.samples;

  for (let extra = 0; extra <= 210; extra += 14) {
    const d = preferredDist + extra;
    const x = s.x + s.rx * sideSign * d;
    const z = s.z + s.rz * sideSign * d;
    let ok = true;
    for (let i = 0; i < samples.length; i += 2) {
      const dx = samples[i].x - x;
      const dz = samples[i].z - z;
      if (dx * dx + dz * dz < minClearSq) {
        ok = false;
        break;
      }
    }
    if (ok && track.pitLane) {
      for (let i = 0; i < track.pitLane.length; i += 2) {
        const dx = track.pitLane[i].x - x;
        const dz = track.pitLane[i].z - z;
        if (dx * dx + dz * dz < minClearSq) {
          ok = false;
          break;
        }
      }
    }
    if (ok) {
      return { x, z, y: s.y - 0.35, heading };
    }
  }
  const fallbackDist = preferredDist + 220;
  return {
    x: s.x + s.rx * sideSign * fallbackDist,
    z: s.z + s.rz * sideSign * fallbackDist,
    y: s.y - 0.35,
    heading,
  };
}

/**
 * Finds a clear track sample index for an over-track bridge/tunnel whose flanking pillars
 * do not overlap any adjacent loop of the circuit.
 */
function findClearOverTrackSample(
  track: TrackData,
  preferredU: number,
  pillarHalfSpan: number
) {
  const samples = track.samples;
  const minSq = 17 * 17;
  for (let tries = 0; tries < 10; tries++) {
    const u = wrapU(preferredU + tries * 0.025);
    const s = sampleAt(u, track);
    const lx = s.x - s.rx * pillarHalfSpan;
    const lz = s.z - s.rz * pillarHalfSpan;
    const rx = s.x + s.rx * pillarHalfSpan;
    const rz = s.z + s.rz * pillarHalfSpan;
    let ok = true;
    for (let i = 0; i < samples.length; i += 2) {
      const su = i / samples.length;
      let du = Math.abs(su - u);
      if (du > 0.5) du = 1 - du;
      if (du < 0.04) continue;
      const dL = (samples[i].x - lx) ** 2 + (samples[i].z - lz) ** 2;
      const dR = (samples[i].x - rx) ** 2 + (samples[i].z - rz) ** 2;
      if (dL < minSq || dR < minSq) {
        ok = false;
        break;
      }
    }
    if (ok) return s;
  }
  return sampleAt(wrapU(preferredU), track);
}

/**
 * Helper to create a rotating giant Ferris / Observation Wheel (Suzuka, Singapore Flyer, Vegas High Roller).
 */
function addObservationWheel(
  parent: THREE.Group,
  anchor: { x: number; z: number; heading: number },
  groundY: number,
  radius: number,
  animName: string,
  steelMat: THREE.Material,
  accentMat: THREE.Material,
  darkSteelMat: THREE.Material,
  cabinMat: THREE.Material,
  animators: Array<(elapsed: number) => void>,
  disposables: Array<{ dispose: () => void }>
): void {
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(anchor.x, groundY, anchor.z);
  wheelGroup.rotation.y = anchor.heading + Math.PI * 0.32;

  const hubY = radius + 6;
  const wheelHub = new THREE.Group();
  wheelHub.name = animName;
  wheelHub.position.y = hubY;
  wheelGroup.add(wheelHub);

  const rimGeo = new THREE.TorusGeometry(radius, Math.max(0.85, radius * 0.036), 10, 36);
  wheelHub.add(new THREE.Mesh(rimGeo, steelMat));

  const innerRimGeo = new THREE.TorusGeometry(radius * 0.74, Math.max(0.45, radius * 0.02), 8, 28);
  wheelHub.add(new THREE.Mesh(innerRimGeo, accentMat));

  const spokeGeo = new THREE.CylinderGeometry(0.24, 0.24, radius * 2, 6);
  for (let k = 0; k < 8; k++) {
    const spoke = new THREE.Mesh(spokeGeo, steelMat);
    spoke.rotation.z = (k / 8) * Math.PI;
    wheelHub.add(spoke);
  }

  const legLen = hubY * 1.1;
  const legGeo = new THREE.CylinderGeometry(0.7, 1.3, legLen, 8);
  const legSpread = radius * 0.36;
  const legL = new THREE.Mesh(legGeo, darkSteelMat);
  legL.position.set(-legSpread, hubY * 0.5, 3.2);
  legL.rotation.z = -0.28;
  const legR = new THREE.Mesh(legGeo, darkSteelMat);
  legR.position.set(legSpread, hubY * 0.5, 3.2);
  legR.rotation.z = 0.28;
  const legLB = legL.clone();
  legLB.position.z = -3.2;
  const legRB = legR.clone();
  legRB.position.z = -3.2;
  wheelGroup.add(legL, legR, legLB, legRB);

  const cabinCount = 20;
  const cabinGeo = new THREE.BoxGeometry(2.3, 2.5, 2.2);
  const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, cabinCount);
  const dummy = new THREE.Object3D();
  for (let c = 0; c < cabinCount; c++) {
    const ang = (c / cabinCount) * Math.PI * 2;
    dummy.position.set(Math.cos(ang) * radius, Math.sin(ang) * radius, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    cabins.setMatrixAt(c, dummy.matrix);
  }
  cabins.instanceMatrix.needsUpdate = true;
  cabins.computeBoundingSphere();
  wheelHub.add(cabins);

  animators.push((elapsed) => {
    wheelHub.rotation.z = elapsed * 0.085;
  });

  parent.add(wheelGroup);
  disposables.push(rimGeo, innerRimGeo, spokeGeo, legGeo, cabinGeo);
}

/**
 * Builds authentic, circuit-specific real-life architectural landmarks for ALL 25 circuits
 * plus universal real-world F1 paddock infrastructure (FIA Timing Tower, Medical Center &
 * Rescue Helipad, TV Satellite Broadcast Compound, FanZone Hospitality Marquees, and Harbor Superyachts).
 * Engineered with shared PBR materials & InstancedMesh batching for fast mobile GPU performance.
 */
export function buildCircuitLandmarks(
  parent: THREE.Group,
  track: TrackData,
  catalog: TrackCatalogEntry,
  textures: ProceduralTextureSet,
  groundY: number,
  disposables: Array<{ dispose: () => void }>,
  castShadows = false,
  models: WorldModelLibrary | null = null
): (elapsed: number) => void {
  const landmarkGroup = new THREE.Group();
  landmarkGroup.name = `Landmarks_${catalog.slug}`;
  parent.add(landmarkGroup);

  const animators: Array<(elapsed: number) => void> = [];
  const bounds = getTrackBounds(track);
  const isNight = catalog.kit === 'night';
  const slug = catalog.slug;
  const hasGlbModels = Boolean(models && models.loadedCount > 0);

  // Shared high-contrast PBR materials (reused across all landmarks for minimal shader binds)
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd8dfe8,
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.55,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1a202a,
    roughness: 0.34,
    metalness: 0.78,
    envMapIntensity: 1.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1e3a5f : 0x386a94,
    emissive: isNight ? new THREE.Color(0x38bdf8) : new THREE.Color(0x0b1622),
    emissiveIntensity: isNight ? 1.25 : 0.14,
    roughness: 0.08,
    metalness: 0.72,
    envMapIntensity: 1.85,
  });
  const accentRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc0700,
    roughness: 0.26,
    metalness: 0.28,
    envMapIntensity: 1.25,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xd6dce2,
    roughness: 0.82,
    metalness: 0.06,
  });
  const whiteStuccoMat = new THREE.MeshStandardMaterial({
    color: 0xf4f2ec,
    roughness: 0.52,
    metalness: 0.08,
    envMapIntensity: 1.1,
  });
  const warmStoneMat = new THREE.MeshStandardMaterial({
    color: 0xd8c39e,
    roughness: 0.78,
    metalness: 0.05,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe6b44c,
    roughness: 0.22,
    metalness: 0.85,
    envMapIntensity: 1.65,
  });
  const copperDomeMat = new THREE.MeshStandardMaterial({
    color: 0x3b8f84,
    roughness: 0.38,
    metalness: 0.55,
    envMapIntensity: 1.3,
  });
  const nightTowerMat = new THREE.MeshStandardMaterial({
    map: isNight ? textures.buildingNightAlbedo : textures.buildingDayAlbedo,
    emissive: isNight ? new THREE.Color(0xbae6fd) : new THREE.Color(0x000000),
    emissiveMap: isNight ? textures.buildingNightAlbedo : null,
    emissiveIntensity: isNight ? 1.1 : 0,
    roughness: 0.30,
    metalness: 0.55,
    envMapIntensity: 1.4,
  });
  const neonCyanMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: new THREE.Color(0x00e5ff),
    emissiveIntensity: isNight ? 2.4 : 1.0,
    roughness: 0.2,
  });
  const waterPoolMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x083358 : 0x0ea5c6,
    roughness: 0.12,
    metalness: 0.35,
    envMapIntensity: 1.9,
  });

  disposables.push(
    steelMat,
    darkSteelMat,
    glassMat,
    accentRedMat,
    concreteMat,
    whiteStuccoMat,
    warmStoneMat,
    goldMat,
    copperDomeMat,
    nightTowerMat,
    neonCyanMat,
    waterPoolMat
  );

  const startU = track.startLineU ?? 0;

  // =========================================================================
  // 1. UNIVERSAL REAL-LIFE F1 PADDOCK & CIRCUIT INFRASTRUCTURE (Every Track)
  // =========================================================================

  // 1A. FIA Race Control & Illuminated Timing Tower near Start/Finish straight
  {
    const towerAnchor = findClearLandmarkAnchor(track, startU + 0.022, -1, 36, 26);
    const tower = new THREE.Group();
    tower.name = 'Landmark_FIATimingTower';
    tower.position.set(towerAnchor.x, towerAnchor.y, towerAnchor.z);
    tower.rotation.y = towerAnchor.heading;

    const btTpl = hasGlbModels ? models!.get('banner_tower') : null;
    const radTpl = hasGlbModels ? models!.get('radar_tower') : null;
    const offTpl = hasGlbModels ? models!.get('pit_office_roof') : null;

    if (btTpl && offTpl) {
      const baseClone = cloneModelInstance(btTpl, { castShadow: castShadows, isNight, disposables });
      if (baseClone) {
        baseClone.scale.copy(fitModelScale(btTpl, { width: 6.2, height: 19.5, depth: 6.2 }));
        tower.add(baseClone);
      }
      const podClone = cloneModelInstance(offTpl, { castShadow: castShadows, isNight, disposables });
      if (podClone) {
        podClone.scale.copy(fitModelScale(offTpl, { width: 8.8, height: 5.2, depth: 8.2 }));
        podClone.position.y = 19.2;
        tower.add(podClone);
      }
      if (radTpl) {
        const radClone = cloneModelInstance(radTpl, { castShadow: false, isNight, disposables });
        if (radClone) {
          radClone.scale.copy(fitModelScale(radTpl, { uniformHeight: 6.2 }));
          radClone.position.y = 24.3;
          tower.add(radClone);
        }
      }
    } else {
      const coreGeo = new THREE.BoxGeometry(5.6, 23, 5.6);
      const core = new THREE.Mesh(coreGeo, concreteMat);
      core.position.y = 11.5;
      tower.add(core);

      const podGeo = new THREE.BoxGeometry(8.4, 4.6, 7.8);
      const pod = new THREE.Mesh(podGeo, glassMat);
      pod.position.y = 21.2;
      tower.add(pod);

      const roofGeo = new THREE.BoxGeometry(9.6, 0.75, 8.8);
      const roof = new THREE.Mesh(roofGeo, darkSteelMat);
      roof.position.y = 23.8;
      tower.add(roof);

      const ledGeo = new THREE.BoxGeometry(2.6, 15.2, 0.35);
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x0c1118,
        emissive: new THREE.Color(isNight ? 0x00e5ff : 0xff3024),
        emissiveIntensity: isNight ? 1.9 : 0.9,
        roughness: 0.2,
      });
      const ledPanel = new THREE.Mesh(ledGeo, ledMat);
      ledPanel.position.set(0, 11.0, 2.95);
      tower.add(ledPanel);

      const mastGeo = new THREE.CylinderGeometry(0.12, 0.22, 7.2, 8);
      const mast = new THREE.Mesh(mastGeo, steelMat);
      mast.position.y = 27.6;
      tower.add(mast);
      disposables.push(coreGeo, podGeo, roofGeo, ledGeo, ledMat, mastGeo);
    }

    landmarkGroup.add(tower);
  }

  // 1B. FIA Medical Center, Red-Cross Helipad & Intervention Fleet
  {
    const medAnchor = findClearLandmarkAnchor(track, startU - 0.04, 1, 52, 34);
    const medGroup = new THREE.Group();
    medGroup.name = 'Landmark_FIAMedicalHelipad';
    medGroup.position.set(medAnchor.x, medAnchor.y, medAnchor.z);
    medGroup.rotation.y = medAnchor.heading;

    const garTpl = hasGlbModels ? models!.get('pit_garage_closed') : null;
    const ambTpl = hasGlbModels ? models!.get('medical_ambulance') : null;
    const suvTpl = hasGlbModels ? models!.get('safety_suv') : null;

    // Circular Helipad + H marking
    const padGeo = new THREE.CylinderGeometry(7.2, 7.5, 0.35, 24);
    const pad = new THREE.Mesh(padGeo, darkSteelMat);
    pad.position.set(0, 0.18, 9.5);
    medGroup.add(pad);

    const ringGeo = new THREE.RingGeometry(5.6, 6.3, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, goldMat);
    ring.position.set(0, 0.38, 9.5);
    medGroup.add(ring);
    disposables.push(padGeo, ringGeo);

    if (garTpl && ambTpl) {
      const hallClone = cloneModelInstance(garTpl, { castShadow: castShadows, isNight, disposables });
      if (hallClone) {
        hallClone.scale.copy(fitModelScale(garTpl, { width: 16, height: 6.4, depth: 12 }));
        hallClone.position.set(0, 0, -6);
        hallClone.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial) {
            const lower = (mesh.material.name || '').toLowerCase();
            if (lower.includes('tankco') || lower.includes('banner')) {
              mesh.material.map = textures.paddockSponsorBanner ?? textures.sponsorAlbedo;
              mesh.material.color.setHex(0xffffff);
              mesh.material.needsUpdate = true;
            }
          }
        });
        medGroup.add(hallClone);
      }
      const ambClone = cloneModelInstance(ambTpl, { castShadow: castShadows, isNight, disposables });
      if (ambClone) {
        ambClone.scale.copy(fitModelScale(ambTpl, { width: 2.3, height: 2.6, depth: 5.5 }));
        ambClone.position.set(-4.5, 0, 2.5);
        ambClone.rotation.y = 0.25;
        medGroup.add(ambClone);
      }
      if (suvTpl) {
        const suvClone = cloneModelInstance(suvTpl, { castShadow: castShadows, isNight, disposables });
        if (suvClone) {
          suvClone.scale.copy(fitModelScale(suvTpl, { width: 2.1, height: 1.75, depth: 4.8 }));
          suvClone.position.set(4.5, 0, 2.5);
          suvClone.rotation.y = -0.2;
          medGroup.add(suvClone);
        }
      }
    } else {
      const medHallGeo = new THREE.BoxGeometry(16, 6.2, 12);
      const medHall = new THREE.Mesh(medHallGeo, whiteStuccoMat);
      medHall.position.set(0, 3.1, -6);
      medGroup.add(medHall);

      const crossHGeo = new THREE.BoxGeometry(3.4, 1.0, 0.25);
      const crossVGeo = new THREE.BoxGeometry(1.0, 3.4, 0.25);
      const crossH = new THREE.Mesh(crossHGeo, accentRedMat);
      crossH.position.set(0, 4.1, 0.15);
      const crossV = new THREE.Mesh(crossVGeo, accentRedMat);
      crossV.position.set(0, 4.1, 0.15);
      medGroup.add(crossH, crossV);

      const heliBodyGeo = new THREE.BoxGeometry(2.2, 1.9, 5.2);
      const heliBody = new THREE.Mesh(heliBodyGeo, whiteStuccoMat);
      heliBody.position.set(0, 1.6, 9.5);
      const heliCabinGeo = new THREE.BoxGeometry(2.1, 1.1, 2.0);
      const heliCabin = new THREE.Mesh(heliCabinGeo, glassMat);
      heliCabin.position.set(0, 1.85, 11.4);
      const heliTailGeo = new THREE.BoxGeometry(0.45, 0.55, 4.6);
      const heliTail = new THREE.Mesh(heliTailGeo, accentRedMat);
      heliTail.position.set(0, 1.9, 5.4);
      const rotorGeo = new THREE.BoxGeometry(8.6, 0.08, 0.28);
      const rotor1 = new THREE.Mesh(rotorGeo, darkSteelMat);
      rotor1.position.set(0, 2.95, 9.5);
      rotor1.rotation.y = 0.55;
      const rotor2 = new THREE.Mesh(rotorGeo, darkSteelMat);
      rotor2.position.set(0, 2.95, 9.5);
      rotor2.rotation.y = 0.55 + Math.PI / 2;
      medGroup.add(heliBody, heliCabin, heliTail, rotor1, rotor2);
      disposables.push(
        medHallGeo,
        crossHGeo,
        crossVGeo,
        heliBodyGeo,
        heliCabinGeo,
        heliTailGeo,
        rotorGeo
      );
    }

    landmarkGroup.add(medGroup);
  }

  // 1C. International TV Broadcast Compound + Uplink Radar & Production Trucks
  {
    const tvAnchor = findClearLandmarkAnchor(track, startU + 0.075, 1, 58, 34);
    const tvGroup = new THREE.Group();
    tvGroup.name = 'Landmark_BroadcastCompound';
    tvGroup.position.set(tvAnchor.x, tvAnchor.y, tvAnchor.z);
    tvGroup.rotation.y = tvAnchor.heading;

    const truckTpl = hasGlbModels ? models!.get('paddock_truck') : null;
    const radTpl = hasGlbModels ? models!.get('radar_tower') : null;
    const genTpl = hasGlbModels ? models!.get('ph_generator') : null;

    if (truckTpl && radTpl) {
      for (let d = -1; d <= 1; d++) {
        const truckClone = cloneModelInstance(truckTpl, { castShadow: castShadows, isNight, disposables });
        if (truckClone) {
          truckClone.scale.copy(fitModelScale(truckTpl, { width: 3.0, height: 4.1, depth: 12.5 }));
          truckClone.position.set(d * 5.2, 0, 0);
          tvGroup.add(truckClone);
        }
        const radClone = cloneModelInstance(radTpl, { castShadow: false, isNight, disposables });
        if (radClone) {
          radClone.scale.copy(fitModelScale(radTpl, { uniformHeight: 7.4 }));
          radClone.position.set(-8.5, 0, d * 7.2);
          tvGroup.add(radClone);
        }
      }
      if (genTpl) {
        const genClone = cloneModelInstance(genTpl, { castShadow: false, isNight, disposables });
        if (genClone) {
          genClone.scale.copy(fitModelScale(genTpl, { uniformHeight: 1.4 }));
          genClone.position.set(7.5, 0, 5.5);
          tvGroup.add(genClone);
        }
      }
    } else {
      const compoundGeo = new THREE.BoxGeometry(18, 5.4, 24);
      const compound = new THREE.Mesh(compoundGeo, darkSteelMat);
      compound.position.y = 2.7;
      tvGroup.add(compound);

      const dishPedGeo = new THREE.CylinderGeometry(0.35, 0.55, 2.8, 8);
      const dishGeo = new THREE.SphereGeometry(2.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.44);
      for (let d = -1; d <= 1; d++) {
        const ped = new THREE.Mesh(dishPedGeo, steelMat);
        ped.position.set(-4.5, 6.8, d * 7.2);
        const dish = new THREE.Mesh(dishGeo, whiteStuccoMat);
        dish.position.set(-4.5, 8.6, d * 7.2);
        dish.rotation.x = Math.PI * 0.68;
        dish.rotation.z = 0.25;
        tvGroup.add(ped, dish);
      }
      disposables.push(compoundGeo, dishPedGeo, dishGeo);
    }

    landmarkGroup.add(tvGroup);
  }

  // 1D. Instanced Grand Prix FanZone Village & Paddock Hospitality Marquees
  {
    const tentUs = [0.09, 0.21, 0.34, 0.48, 0.62, 0.77, 0.91];
    const tentLongTpl = hasGlbModels ? models!.get('tent_long') : null;
    const tentRoofTpl = hasGlbModels ? models!.get('tent_roof') : null;

    if (tentLongTpl || tentRoofTpl) {
      const longMats: THREE.Matrix4[] = [];
      const roofMats: THREE.Matrix4[] = [];
      const longScale = tentLongTpl ? fitModelScale(tentLongTpl, { width: 10.5, height: 4.8, depth: 7.4 }) : null;
      const roofScale = tentRoofTpl ? fitModelScale(tentRoofTpl, { width: 8.6, height: 4.5, depth: 8.6 }) : null;

      for (let i = 0; i < tentUs.length; i++) {
        const side: -1 | 1 = i % 2 === 0 ? 1 : -1;
        const anchor = findClearLandmarkAnchor(track, tentUs[i], side, 48, 30);
        const cosH = Math.cos(anchor.heading);
        const sinH = Math.sin(anchor.heading);
        for (let k = 0; k < 4; k++) {
          const localX = k % 2 === 0 ? -6.2 : 6.2;
          const localZ = k < 2 ? -6.2 : 6.2;
          const tx = anchor.x + cosH * localX + sinH * localZ;
          const tz = anchor.z - sinH * localX + cosH * localZ;
          if (k % 2 === 0 && longScale) {
            longMats.push(composeModelMatrix(tx, groundY, tz, anchor.heading, longScale));
          } else if (roofScale) {
            roofMats.push(composeModelMatrix(tx, groundY, tz, anchor.heading, roofScale));
          }
        }
      }
      if (tentLongTpl && longMats.length > 0) {
        buildInstancedModelBatch(landmarkGroup, tentLongTpl, longMats, {
          castShadow: castShadows,
          isNight,
          disposables,
        });
      }
      if (tentRoofTpl && roofMats.length > 0) {
        buildInstancedModelBatch(landmarkGroup, tentRoofTpl, roofMats, {
          castShadow: castShadows,
          isNight,
          disposables,
        });
      }
    } else {
      const tentBaseGeo = new THREE.BoxGeometry(7.2, 3.4, 7.2);
      const tentRoofGeo = new THREE.ConeGeometry(5.6, 3.2, 4);
      tentRoofGeo.rotateY(Math.PI / 4);

      const maxTents = tentUs.length * 4;
      const tentBases = new THREE.InstancedMesh(tentBaseGeo, whiteStuccoMat, maxTents);
      const tentRoofs = new THREE.InstancedMesh(tentRoofGeo, whiteStuccoMat, maxTents);
      const roofTint = new THREE.Color();
      const festivalPalette = [0xf8fafc, 0xfef3c7, 0xe0f2fe, 0xfee2e2];
      const dummy = new THREE.Object3D();
      let tCount = 0;

      for (let i = 0; i < tentUs.length; i++) {
        const side: -1 | 1 = i % 2 === 0 ? 1 : -1;
        const anchor = findClearLandmarkAnchor(track, tentUs[i], side, 48, 30);
        const cosH = Math.cos(anchor.heading);
        const sinH = Math.sin(anchor.heading);
        for (let k = 0; k < 4; k++) {
          const localX = k % 2 === 0 ? -5.5 : 5.5;
          const localZ = k < 2 ? -5.5 : 5.5;
          const tx = anchor.x + cosH * localX + sinH * localZ;
          const tz = anchor.z - sinH * localX + cosH * localZ;

          dummy.position.set(tx, groundY + 1.7, tz);
          dummy.rotation.set(0, anchor.heading, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          tentBases.setMatrixAt(tCount, dummy.matrix);

          dummy.position.set(tx, groundY + 5.0, tz);
          dummy.updateMatrix();
          tentRoofs.setMatrixAt(tCount, dummy.matrix);
          roofTint.setHex(festivalPalette[(i + k) % festivalPalette.length]);
          tentRoofs.setColorAt(tCount, roofTint);
          tCount++;
        }
      }
      tentBases.count = tCount;
      tentRoofs.count = tCount;
      tentBases.instanceMatrix.needsUpdate = true;
      tentRoofs.instanceMatrix.needsUpdate = true;
      if (tentRoofs.instanceColor) tentRoofs.instanceColor.needsUpdate = true;
      tentBases.computeBoundingSphere();
      tentRoofs.computeBoundingSphere();
      landmarkGroup.add(tentBases, tentRoofs);
      disposables.push(tentBaseGeo, tentRoofGeo);
    }
  }

  // =========================================================================
  // 2. REAL-LIFE ICONIC ARCHITECTURAL STRUCTURES FOR ALL 25 CIRCUITS
  // =========================================================================
  const heroGroup = new THREE.Group();
  heroGroup.name = `HeroLandmark_${slug}`;
  landmarkGroup.add(heroGroup);

  if (slug === 'melbourne') {
    // Albert Park Lake + Lakeside Rowing Pavilion + Melbourne CBD Skyline with Eureka Gold Crown Tower
    const lakeAnchor = findClearLandmarkAnchor(track, 0.45, -1, 125, 78);
    const lakeGeo = new THREE.CircleGeometry(72, 32);
    lakeGeo.rotateX(-Math.PI / 2);
    const lake = new THREE.Mesh(lakeGeo, waterPoolMat);
    lake.position.set(lakeAnchor.x, lakeAnchor.y + 0.14, lakeAnchor.z);
    heroGroup.add(lake);

    // Lakeside Boatshed Pavilion
    const shedAnchor = findClearLandmarkAnchor(track, 0.36, -1, 64, 38);
    const shed = new THREE.Group();
    shed.position.set(shedAnchor.x, shedAnchor.y, shedAnchor.z);
    shed.rotation.y = shedAnchor.heading;
    const shedBodyGeo = new THREE.BoxGeometry(24, 7.5, 14);
    const shedRoofGeo = new THREE.ConeGeometry(16, 4.5, 4);
    shedRoofGeo.rotateY(Math.PI / 4);
    const sb = new THREE.Mesh(shedBodyGeo, whiteStuccoMat);
    sb.position.y = 3.75;
    const sr = new THREE.Mesh(shedRoofGeo, darkSteelMat);
    sr.position.y = 9.75;
    shed.add(sb, sr);
    heroGroup.add(shed);

    // Melbourne CBD Eureka Gold-Crown Skyscraper Cluster
    const cbdAnchor = findClearLandmarkAnchor(track, 0.16, 1, 145, 76);
    const cbd = new THREE.Group();
    cbd.position.set(cbdAnchor.x, cbdAnchor.y, cbdAnchor.z);
    const eurekaGeo = new THREE.BoxGeometry(22, 118, 22);
    const eureka = new THREE.Mesh(eurekaGeo, glassMat);
    eureka.position.y = 59;
    const crownGeo = new THREE.BoxGeometry(22.6, 14, 22.6);
    const crown = new THREE.Mesh(crownGeo, goldMat);
    crown.position.y = 112;
    const spireGeo = new THREE.CylinderGeometry(0.4, 1.2, 22, 8);
    const spire = new THREE.Mesh(spireGeo, steelMat);
    spire.position.y = 128;
    const flankGeo = new THREE.BoxGeometry(18, 84, 20);
    const f1 = new THREE.Mesh(flankGeo, nightTowerMat);
    f1.position.set(-28, 42, 12);
    const f2 = new THREE.Mesh(flankGeo, nightTowerMat);
    f2.position.set(30, 36, -10);
    cbd.add(eureka, crown, spire, f1, f2);
    heroGroup.add(cbd);
    disposables.push(lakeGeo, shedBodyGeo, shedRoofGeo, eurekaGeo, crownGeo, spireGeo, flankGeo);
  } else if (slug === 'shanghai') {
    // Iconic Twin "Shang" (上) Sweeping Overhead Media Bridges spanning the circuit + Lotus Main Canopy
    const bridgeSpan = track.barrierOffset + 12;
    const archGeo = new THREE.TorusGeometry(bridgeSpan, 2.2, 10, 28, Math.PI);
    const deckGeo = new THREE.BoxGeometry(bridgeSpan * 2 + 8, 3.6, 8.5);
    const pylonGeo = new THREE.BoxGeometry(5.5, 22, 10);

    [0.08, 0.56].forEach((bu) => {
      const s = findClearOverTrackSample(track, bu, bridgeSpan);
      const b = new THREE.Group();
      b.position.set(s.x, s.y, s.z);
      b.rotation.y = Math.atan2(s.tx, s.tz);
      const arch = new THREE.Mesh(archGeo, steelMat);
      arch.position.y = 2;
      const deck = new THREE.Mesh(deckGeo, glassMat);
      deck.position.y = 11.5;
      const pL = new THREE.Mesh(pylonGeo, concreteMat);
      pL.position.set(-bridgeSpan, 11, 0);
      const pR = pL.clone();
      pR.position.x = bridgeSpan;
      b.add(arch, deck, pL, pR);
      heroGroup.add(b);
    });

    // Shanghai Lotus-Petal Main Grandstand Sail Roofs
    const lotusAnchor = findClearLandmarkAnchor(track, 0.94, -1, 66, 40);
    const lotus = new THREE.Group();
    lotus.position.set(lotusAnchor.x, lotusAnchor.y, lotusAnchor.z);
    lotus.rotation.y = lotusAnchor.heading;
    const petalGeo = new THREE.ConeGeometry(14, 18, 6);
    petalGeo.rotateX(Math.PI);
    for (let i = -2; i <= 2; i++) {
      const petal = new THREE.Mesh(petalGeo, whiteStuccoMat);
      petal.position.set(0, 17, i * 20);
      lotus.add(petal);
    }
    heroGroup.add(lotus);
    disposables.push(archGeo, deckGeo, pylonGeo, petalGeo);
  } else if (slug === 'suzuka') {
    // Iconic Rotating Suzuka Ferris Wheel + Motopia Rollercoaster Arches + Dunlop Overpass
    const wheelAnchor = findClearLandmarkAnchor(track, 0.14, 1, 95, 58);
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.25 });
    disposables.push(cabinMat);
    addObservationWheel(
      heroGroup,
      wheelAnchor,
      wheelAnchor.y,
      29,
      'AnimatedLandmark_SuzukaWheel',
      steelMat,
      accentRedMat,
      darkSteelMat,
      cabinMat,
      animators,
      disposables
    );

    // Motopia Theme Park Twin Coaster Loop Arches
    const coasterAnchor = findClearLandmarkAnchor(track, 0.26, 1, 88, 52);
    const coaster = new THREE.Group();
    coaster.position.set(coasterAnchor.x, coasterAnchor.y, coasterAnchor.z);
    coaster.rotation.y = coasterAnchor.heading;
    const loopGeo = new THREE.TorusGeometry(15, 0.95, 8, 28);
    const l1 = new THREE.Mesh(loopGeo, accentRedMat);
    l1.position.set(0, 17, -14);
    const l2 = new THREE.Mesh(loopGeo, steelMat);
    l2.position.set(4, 21, 14);
    coaster.add(l1, l2);
    heroGroup.add(coaster);

    // Architectural Figure-8 Crossover Bridge Piers & Concrete Deck Framing (u ~ 0.800 overpass crossing above u ~ 0.440 underpass)
    const sOver = sampleAt(0.800, track);
    const bridgeGrp = new THREE.Group();
    bridgeGrp.position.set(sOver.x, sOver.y, sOver.z);
    bridgeGrp.rotation.y = Math.atan2(sOver.tx, sOver.tz);
    const spanW = track.barrierOffset + 2.2;
    const deckUnderGeo = new THREE.BoxGeometry(spanW * 2, 1.35, 34);
    const deckUnder = new THREE.Mesh(deckUnderGeo, concreteMat);
    deckUnder.position.set(0, -0.78, 0);
    const pierGeo = new THREE.BoxGeometry(2.6, 10.5, 4.2);
    const parapetGeo = new THREE.BoxGeometry(0.65, 1.85, 34);
    for (const sx of [-spanW + 1.2, spanW - 1.2]) {
      for (const sz of [-13.5, 13.5]) {
        const pier = new THREE.Mesh(pierGeo, concreteMat);
        pier.position.set(sx, -5.8, sz);
        bridgeGrp.add(pier);
      }
      const parapet = new THREE.Mesh(parapetGeo, whiteStuccoMat);
      parapet.position.set(sx, 0.9, 0);
      bridgeGrp.add(parapet);
    }
    bridgeGrp.add(deckUnder);
    heroGroup.add(bridgeGrp);
    disposables.push(loopGeo, deckUnderGeo, pierGeo, parapetGeo);
  } else if (slug === 'bahrain') {
    // Iconic Fluted White Sakhir VIP Tower + Billowing Desert Bedouin Tent Canopies
    const sakhirAnchor = findClearLandmarkAnchor(track, 0.04, 1, 68, 42);
    const sakhir = new THREE.Group();
    sakhir.position.set(sakhirAnchor.x, sakhirAnchor.y, sakhirAnchor.z);

    const baseGeo = new THREE.CylinderGeometry(11, 13.5, 10, 16);
    const base = new THREE.Mesh(baseGeo, whiteStuccoMat);
    base.position.y = 5;
    const shaftGeo = new THREE.CylinderGeometry(6.8, 8.6, 52, 16);
    const shaft = new THREE.Mesh(shaftGeo, glassMat);
    shaft.position.y = 32;
    const finGeo = new THREE.BoxGeometry(1.4, 56, 3.4);
    for (let f = 0; f < 6; f++) {
      const ang = (f / 6) * Math.PI * 2;
      const fin = new THREE.Mesh(finGeo, whiteStuccoMat);
      fin.position.set(Math.cos(ang) * 8.2, 30, Math.sin(ang) * 8.2);
      fin.rotation.y = -ang;
      sakhir.add(fin);
    }
    const crownGeo = new THREE.CylinderGeometry(9.8, 7.2, 6, 16);
    const crown = new THREE.Mesh(crownGeo, goldMat);
    crown.position.y = 60;
    sakhir.add(base, shaft, crown);
    heroGroup.add(sakhir);

    // Desert Bedouin Sail Canopies (4 sweeping tents near paddock)
    const sailAnchor = findClearLandmarkAnchor(track, 0.58, -1, 68, 42);
    const sailGroup = new THREE.Group();
    sailGroup.position.set(sailAnchor.x, sailAnchor.y, sailAnchor.z);
    sailGroup.rotation.y = sailAnchor.heading;
    const sailGeo = new THREE.ConeGeometry(13, 14, 5);
    for (let i = -1; i <= 1; i++) {
      const sMesh = new THREE.Mesh(sailGeo, whiteStuccoMat);
      sMesh.position.set(0, 7, i * 24);
      sailGroup.add(sMesh);
    }
    heroGroup.add(sailGroup);
    disposables.push(baseGeo, shaftGeo, finGeo, crownGeo, sailGeo);
  } else if (slug === 'jeddah') {
    // Red Sea Corniche Glowing LED Lighthouse Tower + Curved Ribbon Media Center
    const lhAnchor = findClearLandmarkAnchor(track, 0.28, -1, 95, 56);
    const lh = new THREE.Group();
    lh.position.set(lhAnchor.x, lhAnchor.y, lhAnchor.z);
    const shaftGeo = new THREE.CylinderGeometry(4.2, 7.8, 86, 16);
    const shaft = new THREE.Mesh(shaftGeo, whiteStuccoMat);
    shaft.position.y = 43;
    const neonBandGeo = new THREE.TorusGeometry(6.2, 0.75, 8, 24);
    neonBandGeo.rotateX(Math.PI / 2);
    for (let b = 0; b < 4; b++) {
      const band = new THREE.Mesh(neonBandGeo, neonCyanMat);
      band.position.y = 22 + b * 18;
      band.scale.setScalar(1 - b * 0.1);
      lh.add(band);
    }
    const beaconGeo = new THREE.SphereGeometry(5.5, 16, 12);
    const beacon = new THREE.Mesh(beaconGeo, neonCyanMat);
    beacon.position.y = 89;
    lh.add(shaft, beacon);
    heroGroup.add(lh);

    // Curved Wave Media Pavilion
    const waveAnchor = findClearLandmarkAnchor(track, 0.68, 1, 68, 40);
    const wave = new THREE.Group();
    wave.position.set(waveAnchor.x, waveAnchor.y, waveAnchor.z);
    wave.rotation.y = waveAnchor.heading;
    const hallGeo = new THREE.BoxGeometry(20, 12, 68);
    const hall = new THREE.Mesh(hallGeo, glassMat);
    hall.position.y = 6;
    const trimGeo = new THREE.BoxGeometry(22, 1.2, 72);
    const trim = new THREE.Mesh(trimGeo, neonCyanMat);
    trim.position.y = 12.6;
    wave.add(hall, trim);
    heroGroup.add(wave);
    disposables.push(shaftGeo, neonBandGeo, beaconGeo, hallGeo, trimGeo);
  } else if (slug === 'miami') {
    // Hard Rock Stadium (Massive Open-Air NFL Bowl + 4 Towering Cable-Stay Spires) + Fake Marina Yachts!
    const stadAnchor = findClearLandmarkAnchor(track, 0.42, 1, 125, 76);
    const stad = new THREE.Group();
    stad.position.set(stadAnchor.x, stadAnchor.y, stadAnchor.z);
    stad.rotation.y = stadAnchor.heading;

    const bowlGeo = new THREE.CylinderGeometry(58, 52, 26, 24, 1, true);
    const bowl = new THREE.Mesh(bowlGeo, whiteStuccoMat);
    bowl.position.y = 13;
    const roofRimGeo = new THREE.TorusGeometry(55, 5.2, 8, 28);
    roofRimGeo.rotateX(Math.PI / 2);
    const roofRim = new THREE.Mesh(roofRimGeo, steelMat);
    roofRim.position.y = 28;
    stad.add(bowl, roofRim);

    // 4 Iconic White Corner Cable-Stay Spires rising 64m above Hard Rock Stadium
    const spireGeo = new THREE.CylinderGeometry(1.0, 2.2, 64, 8);
    const spireOffsets: Array<[number, number]> = [
      [-48, -42],
      [48, -42],
      [-48, 42],
      [48, 42],
    ];
    spireOffsets.forEach(([sx, sz]) => {
      const sp = new THREE.Mesh(spireGeo, whiteStuccoMat);
      sp.position.set(sx, 32, sz);
      stad.add(sp);
    });
    heroGroup.add(stad);

    // Iconic Miami Fake Marina Turquoise Lagoon + Dry-Docked Yachts
    const marinaAnchor = findClearLandmarkAnchor(track, 0.24, -1, 66, 42);
    const marina = new THREE.Group();
    marina.position.set(marinaAnchor.x, marinaAnchor.y, marinaAnchor.z);
    marina.rotation.y = marinaAnchor.heading;
    const poolGeo = new THREE.BoxGeometry(36, 0.3, 62);
    const pool = new THREE.Mesh(poolGeo, waterPoolMat);
    pool.position.y = 0.2;
    const deckGeo = new THREE.BoxGeometry(42, 0.22, 68);
    const deck = new THREE.Mesh(deckGeo, warmStoneMat);
    deck.position.y = 0.1;
    marina.add(deck, pool);

    const boatHullGeo = new THREE.BoxGeometry(4.8, 2.2, 16);
    const boatCabGeo = new THREE.BoxGeometry(3.8, 1.8, 9);
    for (let b = -1; b <= 1; b++) {
      const hull = new THREE.Mesh(boatHullGeo, whiteStuccoMat);
      hull.position.set(b * 10, 1.4, (b % 2) * 8);
      const cab = new THREE.Mesh(boatCabGeo, glassMat);
      cab.position.set(b * 10, 3.0, (b % 2) * 8);
      marina.add(hull, cab);
    }
    heroGroup.add(marina);
    disposables.push(bowlGeo, roofRimGeo, spireGeo, poolGeo, deckGeo, boatHullGeo, boatCabGeo);
  } else if (slug === 'montreal') {
    // Iconic Montreal Biosphere Geodesic Steel Lattice Dome + Olympic Rowing Basin + Wall of Champions Arch
    const bioAnchor = findClearLandmarkAnchor(track, 0.38, -1, 118, 68);
    const bio = new THREE.Group();
    bio.position.set(bioAnchor.x, bioAnchor.y, bioAnchor.z);
    const domeGeo = new THREE.IcosahedronGeometry(34, 2);
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.25,
      metalness: 0.85,
      wireframe: true,
    });
    const innerCoreGeo = new THREE.BoxGeometry(26, 22, 26);
    const dome = new THREE.Mesh(domeGeo, wireMat);
    dome.position.y = 26;
    const innerCore = new THREE.Mesh(innerCoreGeo, concreteMat);
    innerCore.position.y = 11;
    bio.add(dome, innerCore);
    heroGroup.add(bio);

    // Olympic Rowing Basin Water Strip
    const basinAnchor = findClearLandmarkAnchor(track, 0.65, 1, 95, 58);
    const basinGeo = new THREE.BoxGeometry(48, 0.25, 220);
    const basin = new THREE.Mesh(basinGeo, waterPoolMat);
    basin.position.set(basinAnchor.x, basinAnchor.y + 0.16, basinAnchor.z);
    basin.rotation.y = basinAnchor.heading;
    heroGroup.add(basin);
    disposables.push(domeGeo, wireMat, innerCoreGeo, basinGeo);
  } else if (slug === 'monaco') {
    // Iconic Fairmont Tunnel Portal spanning the circuit + Monte Carlo Hillside Apartments + Casino Palace!
    const tunnelHalfW = track.kerbOuter + 3.2;
    const sTun = findClearOverTrackSample(track, 0.60, tunnelHalfW);
    const tunnel = new THREE.Group();
    tunnel.position.set(sTun.x, sTun.y, sTun.z);
    tunnel.rotation.y = Math.atan2(sTun.tx, sTun.tz);

    const tunLen = 92;
    const wallGeo = new THREE.BoxGeometry(2.6, 8.2, tunLen);
    const roofGeo = new THREE.BoxGeometry(tunnelHalfW * 2 + 5.2, 2.8, tunLen);
    const ribGeo = new THREE.BoxGeometry(tunnelHalfW * 2 + 6.4, 1.35, 1.8);
    const hillHotelGeo = new THREE.BoxGeometry(tunnelHalfW * 2 + 12, 16, tunLen - 12);
    const stripGeo = new THREE.BoxGeometry(0.95, 0.25, tunLen - 6);
    const tunLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e7,
      emissive: new THREE.Color(0xffdf99),
      emissiveIntensity: 3.6,
      roughness: 0.2,
    });
    const wL = new THREE.Mesh(wallGeo, concreteMat);
    wL.position.set(-tunnelHalfW, 4.1, 0);
    const wR = wL.clone();
    wR.position.x = tunnelHalfW;
    const rTop = new THREE.Mesh(roofGeo, warmStoneMat);
    rTop.position.set(0, 9.2, 0);
    const hotelAbove = new THREE.Mesh(hillHotelGeo, whiteStuccoMat);
    hotelAbove.position.set(0, 18.4, 0);
    for (let r = -3; r <= 3; r++) {
      const rib = new THREE.Mesh(ribGeo, concreteMat);
      rib.position.set(0, 8.2, r * 13);
      tunnel.add(rib);
    }
    const lStripL = new THREE.Mesh(stripGeo, tunLightMat);
    lStripL.position.set(-tunnelHalfW * 0.45, 7.6, 0);
    const lStripR = lStripL.clone();
    lStripR.position.x = tunnelHalfW * 0.45;
    tunnel.add(wL, wR, rTop, hotelAbove, lStripL, lStripR);
    heroGroup.add(tunnel);

    // Monte Carlo Casino Beaux-Arts Palace with Twin Verdigris Copper Domes
    const casAnchor = findClearLandmarkAnchor(track, 0.28, -1, 56, 36);
    const casino = new THREE.Group();
    casino.position.set(casAnchor.x, casAnchor.y, casAnchor.z);
    casino.rotation.y = casAnchor.heading;
    const mainHallGeo = new THREE.BoxGeometry(36, 16, 24);
    const mainHall = new THREE.Mesh(mainHallGeo, warmStoneMat);
    mainHall.position.y = 8;
    const domeGeo = new THREE.SphereGeometry(5.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const dL = new THREE.Mesh(domeGeo, copperDomeMat);
    dL.position.set(-11, 16, 4);
    const dR = new THREE.Mesh(domeGeo, copperDomeMat);
    dR.position.set(11, 16, 4);
    const pedimentGeo = new THREE.ConeGeometry(10, 5, 4);
    pedimentGeo.rotateY(Math.PI / 4);
    const ped = new THREE.Mesh(pedimentGeo, goldMat);
    ped.position.set(0, 18.5, 5);
    casino.add(mainHall, dL, dR, ped);
    heroGroup.add(casino);
    disposables.push(
      wallGeo,
      roofGeo,
      ribGeo,
      hillHotelGeo,
      stripGeo,
      tunLightMat,
      mainHallGeo,
      domeGeo,
      pedimentGeo
    );
  } else if (slug === 'barcelona') {
    // Iconic Catalunya Multi-Tiered Scoring Tower + Mediterranean Paddock Villas
    const scAnchor = findClearLandmarkAnchor(track, 0.08, 1, 54, 34);
    const tower = new THREE.Group();
    tower.position.set(scAnchor.x, scAnchor.y, scAnchor.z);
    const stemGeo = new THREE.CylinderGeometry(2.6, 3.8, 38, 12);
    const tierGeo = new THREE.BoxGeometry(10, 4.2, 6);
    const stem = new THREE.Mesh(stemGeo, whiteStuccoMat);
    stem.position.y = 19;
    tower.add(stem);
    for (let t = 0; t < 4; t++) {
      const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? accentRedMat : goldMat);
      tier.position.y = 14 + t * 6.5;
      tower.add(tier);
    }
    heroGroup.add(tower);

    // Terraced Catalan Hospitality Pavilion
    const villaAnchor = findClearLandmarkAnchor(track, 0.54, -1, 68, 42);
    const villaGeo = new THREE.BoxGeometry(44, 11, 18);
    const roofGeo = new THREE.BoxGeometry(48, 1.4, 22);
    const villa = new THREE.Group();
    villa.position.set(villaAnchor.x, villaAnchor.y, villaAnchor.z);
    villa.rotation.y = villaAnchor.heading;
    const vb = new THREE.Mesh(villaGeo, warmStoneMat);
    vb.position.y = 5.5;
    const vr = new THREE.Mesh(roofGeo, accentRedMat);
    vr.position.y = 11.7;
    villa.add(vb, vr);
    heroGroup.add(villa);
    disposables.push(stemGeo, tierGeo, villaGeo, roofGeo);
  } else if (slug === 'red-bull-ring') {
    // Monumental Charging Red Bull Sculpture on Concrete Plinth + Voestalpine Sweeping Wing Overpass + Alpine Chalets
    const bullAnchor = findClearLandmarkAnchor(track, 0.45, 1, 74, 46);
    const bull = new THREE.Group();
    bull.position.set(bullAnchor.x, bullAnchor.y, bullAnchor.z);
    bull.rotation.y = bullAnchor.heading;
    const plinthGeo = new THREE.BoxGeometry(24, 3.2, 12);
    const plinth = new THREE.Mesh(plinthGeo, concreteMat);
    plinth.position.y = 1.6;
    const torsoGeo = new THREE.BoxGeometry(16, 7.2, 6.2);
    const torso = new THREE.Mesh(torsoGeo, accentRedMat);
    torso.position.set(0, 9.5, 0);
    torso.rotation.z = -0.14;
    const headGeo = new THREE.BoxGeometry(5.5, 5.2, 5.2);
    const head = new THREE.Mesh(headGeo, accentRedMat);
    head.position.set(9.8, 11.2, 0);
    head.rotation.z = -0.32;
    const hornGeo = new THREE.ConeGeometry(0.65, 4.6, 8);
    const hornL = new THREE.Mesh(hornGeo, goldMat);
    hornL.position.set(11.8, 14.5, 2.0);
    hornL.rotation.z = -0.7;
    const hornR = hornL.clone();
    hornR.position.z = -2.0;
    const legGeo = new THREE.BoxGeometry(2.2, 6.8, 1.8);
    [
      [-5.5, 5.4, 2.2],
      [-5.5, 5.4, -2.2],
      [5.5, 5.4, 2.2],
      [5.5, 5.4, -2.2],
    ].forEach(([lx, ly, lz]) => {
      const leg = new THREE.Mesh(legGeo, accentRedMat);
      leg.position.set(lx, ly, lz);
      bull.add(leg);
    });
    bull.add(plinth, torso, head, hornL, hornR);
    heroGroup.add(bull);

    // Voestalpine Sweeping Silver Wing Overpass Building
    const wSpan = track.barrierOffset + 10;
    const sW = findClearOverTrackSample(track, 0.86, wSpan);
    const wingBridge = new THREE.Group();
    wingBridge.position.set(sW.x, sW.y, sW.z);
    wingBridge.rotation.y = Math.atan2(sW.tx, sW.tz);
    const wingDeckGeo = new THREE.BoxGeometry(wSpan * 2 + 16, 4.2, 13);
    const wingDeck = new THREE.Mesh(wingDeckGeo, steelMat);
    wingDeck.position.set(0, 10.5, 0);
    wingDeck.rotation.z = 0.04;
    const wingGlassGeo = new THREE.BoxGeometry(wSpan * 2 + 12, 2.6, 13.4);
    const wingGlass = new THREE.Mesh(wingGlassGeo, glassMat);
    wingGlass.position.set(0, 10.5, 0);
    wingGlass.rotation.z = 0.04;
    const wPillarGeo = new THREE.BoxGeometry(4.2, 12, 8);
    const wpL = new THREE.Mesh(wPillarGeo, concreteMat);
    wpL.position.set(-wSpan, 6, 0);
    const wpR = wpL.clone();
    wpR.position.x = wSpan;
    wingBridge.add(wingDeck, wingGlass, wpL, wpR);
    heroGroup.add(wingBridge);
    disposables.push(plinthGeo, torsoGeo, headGeo, hornGeo, legGeo, wingDeckGeo, wingGlassGeo, wPillarGeo);
  } else if (slug === 'silverstone') {
    // Iconic Jagged Silverstone Wing Pit Complex + British Airfield Hangars & BRDC Clubhouse
    const wingAnchor = findClearLandmarkAnchor(track, 0.04, 1, 56, 36);
    const wing = new THREE.Group();
    wing.position.set(wingAnchor.x, wingAnchor.y, wingAnchor.z);
    wing.rotation.y = wingAnchor.heading;

    const baseGeo = new THREE.BoxGeometry(18, 12, 86);
    const base = new THREE.Mesh(baseGeo, glassMat);
    base.position.y = 6;
    const roofWingGeo = new THREE.BoxGeometry(25, 1.5, 94);
    const roofWing = new THREE.Mesh(roofWingGeo, steelMat);
    roofWing.position.set(0, 14.5, 0);
    roofWing.rotation.x = 0.07;
    const stripeGeo = new THREE.BoxGeometry(25.2, 0.6, 94.2);
    const stripe = new THREE.Mesh(stripeGeo, accentRedMat);
    stripe.position.set(0, 13.7, 0);
    stripe.rotation.x = 0.07;
    wing.add(base, roofWing, stripe);
    heroGroup.add(wing);

    // Classic RAF Silverstone Curved Airfield Hangars along Hangar Straight
    const hangAnchor = findClearLandmarkAnchor(track, 0.62, -1, 74, 44);
    const hangGroup = new THREE.Group();
    hangGroup.position.set(hangAnchor.x, hangAnchor.y, hangAnchor.z);
    hangGroup.rotation.y = hangAnchor.heading;
    const archHGeo = new THREE.CylinderGeometry(14, 14, 34, 16, 1, false, 0, Math.PI);
    archHGeo.rotateZ(Math.PI / 2);
    archHGeo.rotateY(Math.PI / 2);
    for (let h = -1; h <= 1; h += 2) {
      const hangar = new THREE.Mesh(archHGeo, steelMat);
      hangar.position.set(0, 0, h * 22);
      hangGroup.add(hangar);
    }
    heroGroup.add(hangGroup);
    disposables.push(baseGeo, roofWingGeo, stripeGeo, archHGeo);
  } else if (slug === 'spa') {
    // Iconic Eau Rouge / Raidillon Red-Roofed Ardennes Chalets + Towering Belgian Broadcast Tower
    const chaletAnchor = findClearLandmarkAnchor(track, 0.14, -1, 56, 36);
    const chalets = new THREE.Group();
    chalets.position.set(chaletAnchor.x, chaletAnchor.y, chaletAnchor.z);
    chalets.rotation.y = chaletAnchor.heading;
    const cWallGeo = new THREE.BoxGeometry(24, 9.5, 16);
    const cRoofGeo = new THREE.ConeGeometry(17.5, 6.5, 4);
    cRoofGeo.rotateY(Math.PI / 4);
    for (let i = -1; i <= 1; i++) {
      const w = new THREE.Mesh(cWallGeo, warmStoneMat);
      w.position.set(0, 4.75, i * 24);
      const r = new THREE.Mesh(cRoofGeo, accentRedMat);
      r.position.set(0, 12.6, i * 24);
      chalets.add(w, r);
    }
    heroGroup.add(chalets);

    // Towering Spa-Francorchamps Red-and-White Steel Radio/Timing Tower
    const tAnchor = findClearLandmarkAnchor(track, 0.06, 1, 74, 42);
    const spaTower = new THREE.Group();
    spaTower.position.set(tAnchor.x, tAnchor.y, tAnchor.z);
    const mastGeo = new THREE.CylinderGeometry(2.2, 4.4, 54, 8);
    const mast = new THREE.Mesh(mastGeo, accentRedMat);
    mast.position.y = 27;
    const deckGeo = new THREE.CylinderGeometry(8.2, 6.5, 5, 12);
    const deck = new THREE.Mesh(deckGeo, glassMat);
    deck.position.y = 48;
    spaTower.add(mast, deck);
    heroGroup.add(spaTower);
    disposables.push(cWallGeo, cRoofGeo, mastGeo, deckGeo);
  } else if (slug === 'hungaroring') {
    // Curved White Paddock Pavilion Arch + Budapest Bowl Watchtower
    const archAnchor = findClearLandmarkAnchor(track, 0.06, 1, 58, 36);
    const archGrp = new THREE.Group();
    archGrp.position.set(archAnchor.x, archAnchor.y, archAnchor.z);
    archGrp.rotation.y = archAnchor.heading;
    const hallGeo = new THREE.BoxGeometry(22, 10, 62);
    const hall = new THREE.Mesh(hallGeo, whiteStuccoMat);
    hall.position.y = 5;
    const ribGeo = new THREE.TorusGeometry(15, 0.9, 8, 24, Math.PI);
    ribGeo.rotateY(Math.PI / 2);
    for (let r = -2; r <= 2; r++) {
      const rib = new THREE.Mesh(ribGeo, accentRedMat);
      rib.position.set(0, 10, r * 14);
      archGrp.add(rib);
    }
    archGrp.add(hall);
    heroGroup.add(archGrp);
    disposables.push(hallGeo, ribGeo);
  } else if (slug === 'zandvoort') {
    // Classic Dutch Coastal Windmill with Animated Sails + North Sea Dune Beach Pavilions
    const millAnchor = findClearLandmarkAnchor(track, 0.34, -1, 78, 46);
    const mill = new THREE.Group();
    mill.position.set(millAnchor.x, millAnchor.y, millAnchor.z);
    mill.rotation.y = millAnchor.heading + 0.5;
    const bodyGeo = new THREE.CylinderGeometry(4.2, 7.6, 26, 10);
    const body = new THREE.Mesh(bodyGeo, warmStoneMat);
    body.position.y = 13;
    const capGeo = new THREE.ConeGeometry(4.8, 5.2, 10);
    const cap = new THREE.Mesh(capGeo, darkSteelMat);
    cap.position.y = 28.5;

    const sailHub = new THREE.Group();
    sailHub.name = 'AnimatedLandmark_DutchWindmill';
    sailHub.position.set(0, 23, 5.2);
    const bladeGeo = new THREE.BoxGeometry(2.1, 24, 0.25);
    const b1 = new THREE.Mesh(bladeGeo, whiteStuccoMat);
    const b2 = new THREE.Mesh(bladeGeo, whiteStuccoMat);
    b2.rotation.z = Math.PI / 2;
    sailHub.add(b1, b2);
    animators.push((elapsed) => {
      sailHub.rotation.z = -elapsed * 0.45;
    });
    mill.add(body, cap, sailHub);
    heroGroup.add(mill);

    // Orange Dutch Fan Arena Pavilion
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35, metalness: 0.15 });
    const fanAnchor = findClearLandmarkAnchor(track, 0.72, 1, 62, 38);
    const pavGeo = new THREE.BoxGeometry(20, 10, 56);
    const pav = new THREE.Mesh(pavGeo, orangeMat);
    pav.position.set(fanAnchor.x, fanAnchor.y + 5, fanAnchor.z);
    pav.rotation.y = fanAnchor.heading;
    heroGroup.add(pav);
    disposables.push(bodyGeo, capGeo, bladeGeo, orangeMat, pavGeo);
  } else if (slug === 'monza') {
    // Historic Monza Steep Concrete Sopraelevata Banking Viaduct Bridge spanning the track + Villa di Monza Colonnade!
    const bankSpan = track.barrierOffset + 12;
    const sB = findClearOverTrackSample(track, 0.32, bankSpan);
    const banking = new THREE.Group();
    banking.position.set(sB.x, sB.y, sB.z);
    banking.rotation.y = Math.atan2(sB.tx, sB.tz);
    const deckGeo = new THREE.BoxGeometry(bankSpan * 2 + 28, 2.2, 14);
    const deck = new THREE.Mesh(deckGeo, concreteMat);
    deck.position.set(0, 9.4, 0);
    deck.rotation.x = 0.26; // Iconic steep concrete banked oval!
    const pierGeo = new THREE.BoxGeometry(2.8, 12, 12);
    const pL = new THREE.Mesh(pierGeo, concreteMat);
    pL.position.set(-bankSpan, 5.5, 0);
    const pR = pL.clone();
    pR.position.x = bankSpan;
    banking.add(deck, pL, pR);
    heroGroup.add(banking);

    // Royal Villa di Monza Neoclassical Park Pavilion
    const villaAnchor = findClearLandmarkAnchor(track, 0.68, -1, 78, 46);
    const villa = new THREE.Group();
    villa.position.set(villaAnchor.x, villaAnchor.y, villaAnchor.z);
    villa.rotation.y = villaAnchor.heading;
    const vBodyGeo = new THREE.BoxGeometry(46, 13, 20);
    const vBody = new THREE.Mesh(vBodyGeo, warmStoneMat);
    vBody.position.y = 6.5;
    const colGeo = new THREE.CylinderGeometry(0.65, 0.75, 12, 8);
    for (let c = -3; c <= 3; c++) {
      const col = new THREE.Mesh(colGeo, whiteStuccoMat);
      col.position.set(c * 6, 6, 11);
      villa.add(col);
    }
    const vRoofGeo = new THREE.BoxGeometry(48, 2.2, 23);
    const vRoof = new THREE.Mesh(vRoofGeo, accentRedMat);
    vRoof.position.y = 14.1;
    villa.add(vBody, vRoof);
    heroGroup.add(villa);
    disposables.push(deckGeo, pierGeo, vBodyGeo, colGeo, vRoofGeo);
  } else if (slug === 'madring') {
    // 2026 Circuito IFEMA Madrid Glass Exhibition Halls + Cuatro Torres Skyline Quartet
    const ifemaAnchor = findClearLandmarkAnchor(track, 0.14, 1, 72, 46);
    const ifema = new THREE.Group();
    ifema.position.set(ifemaAnchor.x, ifemaAnchor.y, ifemaAnchor.z);
    ifema.rotation.y = ifemaAnchor.heading;
    const hallGeo = new THREE.BoxGeometry(34, 15, 76);
    const hall = new THREE.Mesh(hallGeo, glassMat);
    hall.position.y = 7.5;
    const archGeo = new THREE.TorusGeometry(22, 1.4, 8, 28, Math.PI);
    const arch = new THREE.Mesh(archGeo, accentRedMat);
    arch.position.set(0, 14, 0);
    ifema.add(hall, arch);
    heroGroup.add(ifema);

    // Madrid Cuatro Torres Business Area 4 Iconic Skyscrapers
    const ctAnchor = findClearLandmarkAnchor(track, 0.62, -1, 148, 76);
    const ct = new THREE.Group();
    ct.position.set(ctAnchor.x, ctAnchor.y, ctAnchor.z);
    ct.rotation.y = ctAnchor.heading;
    const tGeo = new THREE.BoxGeometry(16, 1, 16);
    [98, 114, 108, 92].forEach((h, idx) => {
      const tw = new THREE.Mesh(tGeo, idx % 2 === 0 ? glassMat : steelMat);
      tw.scale.y = h;
      tw.position.set((idx - 1.5) * 26, h * 0.5, 0);
      ct.add(tw);
    });
    heroGroup.add(ct);
    disposables.push(hallGeo, archGeo, tGeo);
  } else if (slug === 'baku') {
    // Iconic Baku Flame Towers (3 Sweeping Curved LED Glass Towers) + Medieval Icherisheher Fortress & Maiden Tower!
    const flameAnchor = findClearLandmarkAnchor(track, 0.42, -1, 138, 74);
    const flames = new THREE.Group();
    flames.position.set(flameAnchor.x, flameAnchor.y, flameAnchor.z);
    flames.rotation.y = flameAnchor.heading;
    const flameGeo = new THREE.ConeGeometry(13, 98, 6);
    const flameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: new THREE.Color(0xff5e1a),
      emissiveIntensity: 1.35,
      roughness: 0.16,
      metalness: 0.72,
    });
    [
      [-26, 42, -8, 0.85],
      [0, 52, 0, 1.08],
      [26, 38, 8, 0.78],
    ].forEach(([fx, fy, fz, sc]) => {
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(fx, fy, fz);
      f.scale.set(sc, sc, sc * 0.65);
      f.rotation.z = fx < 0 ? -0.1 : fx > 0 ? 0.1 : 0;
      flames.add(f);
    });
    animators.push((elapsed) => {
      flameMat.emissive.setHSL((0.05 + Math.sin(elapsed * 0.6) * 0.04 + 1) % 1, 0.96, 0.5);
      flameMat.emissiveIntensity = 1.2 + Math.sin(elapsed * 2.2) * 0.35;
    });
    heroGroup.add(flames);

    // Medieval Icherisheher Old City Stone Fortress Wall + Iconic Maiden Tower Cylinder
    const castleAnchor = findClearLandmarkAnchor(track, 0.24, 1, 46, 30);
    const castle = new THREE.Group();
    castle.position.set(castleAnchor.x, castleAnchor.y, castleAnchor.z);
    castle.rotation.y = castleAnchor.heading;
    const fortWallGeo = new THREE.BoxGeometry(6, 12, 54);
    const fortWall = new THREE.Mesh(fortWallGeo, warmStoneMat);
    fortWall.position.y = 6;
    const maidenGeo = new THREE.CylinderGeometry(6.8, 7.6, 28, 16);
    const maiden = new THREE.Mesh(maidenGeo, warmStoneMat);
    maiden.position.set(4, 14, -18);
    castle.add(fortWall, maiden);
    heroGroup.add(castle);
    disposables.push(flameGeo, flameMat, fortWallGeo, maidenGeo);
  } else if (slug === 'singapore') {
    // Iconic Marina Bay Sands 3-Tower Hotel + Cantilevered SkyPark + Animated Singapore Flyer + ArtScience Lotus!
    const mbsAnchor = findClearLandmarkAnchor(track, 0.34, 1, 130, 72);
    const mbs = new THREE.Group();
    mbs.position.set(mbsAnchor.x, mbsAnchor.y, mbsAnchor.z);
    mbs.rotation.y = mbsAnchor.heading;

    const towerGeo = new THREE.BoxGeometry(16, 82, 22);
    for (let t = -1; t <= 1; t++) {
      const tw = new THREE.Mesh(towerGeo, nightTowerMat);
      tw.position.set(t * 25, 41, 0);
      mbs.add(tw);
    }
    const deckGeo = new THREE.BoxGeometry(96, 6.8, 25);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x1c2536,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.65,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(6, 85, 0);
    mbs.add(deck);

    // ArtScience Museum White Lotus Petals beside Marina Bay Sands
    const lotusGeo = new THREE.ConeGeometry(16, 16, 8);
    lotusGeo.rotateX(Math.PI);
    const lotus = new THREE.Mesh(lotusGeo, whiteStuccoMat);
    lotus.position.set(-56, 11, 22);
    mbs.add(lotus);
    heroGroup.add(mbs);

    // Giant Illuminated Singapore Flyer Observation Wheel
    const flyerAnchor = findClearLandmarkAnchor(track, 0.78, -1, 112, 62);
    const flyerCabinMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.4,
    });
    disposables.push(flyerCabinMat);
    addObservationWheel(
      heroGroup,
      flyerAnchor,
      flyerAnchor.y,
      36,
      'AnimatedLandmark_SingaporeFlyer',
      steelMat,
      neonCyanMat,
      darkSteelMat,
      flyerCabinMat,
      animators,
      disposables
    );
    disposables.push(towerGeo, deckGeo, deckMat, lotusGeo);
  } else if (slug === 'cota') {
    // Iconic 77m COTA Red-and-White Observation Tower + Germania Amphitheater Stage Sail
    const cotaAnchor = findClearLandmarkAnchor(track, 0.42, 1, 82, 50);
    const obs = new THREE.Group();
    obs.position.set(cotaAnchor.x, cotaAnchor.y, cotaAnchor.z);

    const shaftGeo = new THREE.CylinderGeometry(2.8, 4.4, 62, 12);
    const shaft = new THREE.Mesh(shaftGeo, concreteMat);
    shaft.position.y = 31;
    const deckGeo = new THREE.CylinderGeometry(10, 6.4, 4.6, 16);
    const deck = new THREE.Mesh(deckGeo, glassMat);
    deck.position.y = 58;
    obs.add(shaft, deck);

    const finGeo = new THREE.TorusGeometry(20, 0.9, 8, 28, Math.PI * 0.92);
    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(finGeo, accentRedMat);
      fin.position.set(0, 49, (f - 1) * 2.5);
      fin.rotation.z = -0.35;
      obs.add(fin);
    }
    heroGroup.add(obs);

    // Germania Amphitheater Tension-Sail Stage Canopy
    const ampAnchor = findClearLandmarkAnchor(track, 0.56, -1, 72, 44);
    const sailGeo = new THREE.ConeGeometry(22, 14, 6);
    const sail = new THREE.Mesh(sailGeo, whiteStuccoMat);
    sail.position.set(ampAnchor.x, ampAnchor.y + 12, ampAnchor.z);
    sail.scale.set(1.4, 0.65, 1.0);
    heroGroup.add(sail);
    disposables.push(shaftGeo, deckGeo, finGeo, sailGeo);
  } else if (slug === 'mexico-city') {
    // Iconic Foro Sol Baseball Stadium Section flanking the track with vibrant Mexican Fiesta Banners!
    const sForo = findClearOverTrackSample(track, 0.82, track.barrierOffset + 12);
    const foro = new THREE.Group();
    foro.position.set(sForo.x, sForo.y, sForo.z);
    foro.rotation.y = Math.atan2(sForo.tx, sForo.tz);

    const wallGeo = new THREE.BoxGeometry(14, 18, 86);
    const standL = new THREE.Mesh(wallGeo, concreteMat);
    standL.position.set(-(track.barrierOffset + 16), 9, 0);
    const standR = standL.clone();
    standR.position.x = track.barrierOffset + 16;

    const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.4 });
    const trimGeo = new THREE.BoxGeometry(15, 2.2, 88);
    const trimL = new THREE.Mesh(trimGeo, greenMat);
    trimL.position.set(-(track.barrierOffset + 16), 18.8, 0);
    const trimR = new THREE.Mesh(trimGeo, accentRedMat);
    trimR.position.set(track.barrierOffset + 16, 18.8, 0);
    foro.add(standL, standR, trimL, trimR);
    heroGroup.add(foro);
    disposables.push(wallGeo, greenMat, trimGeo);
  } else if (slug === 'interlagos') {
    // São Paulo Dense Terraced High-Rise Backdrop + Interlagos Curved White Control Tower & Green/Yellow Canopies
    const spAnchor = findClearLandmarkAnchor(track, 0.25, -1, 128, 72);
    const skyline = new THREE.Group();
    skyline.position.set(spAnchor.x, spAnchor.y, spAnchor.z);
    skyline.rotation.y = spAnchor.heading;
    const bGeo = new THREE.BoxGeometry(18, 1, 18);
    const heights = [48, 66, 54, 78, 60, 44];
    heights.forEach((h, idx) => {
      const b = new THREE.Mesh(bGeo, idx % 2 === 0 ? concreteMat : warmStoneMat);
      b.scale.y = h;
      b.position.set((idx - 2.5) * 24, h * 0.5, (idx % 2) * 14);
      skyline.add(b);
    });
    heroGroup.add(skyline);

    // Brazilian Green & Gold Carnival Paddock Pavilions
    const brGreenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.35 });
    const brAnchor = findClearLandmarkAnchor(track, 0.72, 1, 64, 38);
    const pavGeo = new THREE.BoxGeometry(20, 9, 52);
    const roofGeo = new THREE.BoxGeometry(24, 1.4, 56);
    const br = new THREE.Group();
    br.position.set(brAnchor.x, brAnchor.y, brAnchor.z);
    br.rotation.y = brAnchor.heading;
    const p1 = new THREE.Mesh(pavGeo, brGreenMat);
    p1.position.y = 4.5;
    const p2 = new THREE.Mesh(roofGeo, goldMat);
    p2.position.y = 9.8;
    br.add(p1, p2);
    heroGroup.add(br);
    disposables.push(bGeo, brGreenMat, pavGeo, roofGeo);
  } else if (slug === 'las-vegas') {
    // Animated Illuminated Las Vegas Sphere + Paris Las Vegas Eiffel Tower + High Roller Wheel!
    const spAnchor = findClearLandmarkAnchor(track, 0.28, -1, 115, 65);
    const sphereGroup = new THREE.Group();
    sphereGroup.position.set(spAnchor.x, spAnchor.y, spAnchor.z);

    const domeGeo = new THREE.SphereGeometry(38, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.68);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: new THREE.Color(0x00d4ff),
      emissiveIntensity: 1.55,
      roughness: 0.22,
      metalness: 0.45,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = 15;
    sphereGroup.add(dome);

    const ringGeo = new THREE.TorusGeometry(38.3, 1.15, 8, 36);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xff2a85,
      emissive: new THREE.Color(0xff2a85),
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 21;
    sphereGroup.add(ring);

    const meridianGeo = new THREE.TorusGeometry(38.4, 0.85, 8, 36, Math.PI);
    const meridian1 = new THREE.Mesh(meridianGeo, ringMat);
    meridian1.name = 'AnimatedLandmark_SphereArc1';
    meridian1.position.y = 15;
    const meridian2 = new THREE.Mesh(meridianGeo, ringMat);
    meridian2.name = 'AnimatedLandmark_SphereArc2';
    meridian2.position.y = 15;
    meridian2.rotation.y = Math.PI / 2;
    sphereGroup.add(meridian1, meridian2);

    animators.push((elapsed) => {
      domeMat.emissive.setHSL((0.54 + Math.sin(elapsed * 0.25) * 0.16 + 1) % 1, 0.95, 0.52);
      domeMat.emissiveIntensity = 1.7 + Math.sin(elapsed * 1.4) * 0.35;
      ringMat.emissive.setHSL((0.92 + Math.cos(elapsed * 0.32) * 0.14 + 1) % 1, 0.95, 0.56);
      ringMat.emissiveIntensity = 2.3 + Math.cos(elapsed * 2.1) * 0.45;
      meridian1.rotation.y = elapsed * 0.28;
      meridian2.rotation.y = -elapsed * 0.22 + Math.PI / 2;
    });
    heroGroup.add(sphereGroup);

    // Paris Las Vegas Illuminated Eiffel Tower Replica along the Strip
    const eifAnchor = findClearLandmarkAnchor(track, 0.64, 1, 95, 54);
    const eiffel = new THREE.Group();
    eiffel.position.set(eifAnchor.x, eifAnchor.y, eifAnchor.z);
    const eifMat = new THREE.MeshStandardMaterial({
      color: 0x785d3c,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.85,
      roughness: 0.35,
      metalness: 0.65,
      wireframe: true,
    });
    const baseConeGeo = new THREE.ConeGeometry(16, 48, 4);
    const topConeGeo = new THREE.ConeGeometry(6.5, 58, 4);
    const deckGeo = new THREE.BoxGeometry(14, 2.2, 14);
    const c1 = new THREE.Mesh(baseConeGeo, eifMat);
    c1.position.y = 24;
    const c2 = new THREE.Mesh(topConeGeo, eifMat);
    c2.position.y = 66;
    const dk = new THREE.Mesh(deckGeo, goldMat);
    dk.position.y = 38;
    eiffel.add(c1, c2, dk);
    heroGroup.add(eiffel);

    // High Roller Observation Wheel
    const hrAnchor = findClearLandmarkAnchor(track, 0.84, -1, 118, 62);
    const hrCabinMat = new THREE.MeshStandardMaterial({
      color: 0xfdf2f8,
      emissive: new THREE.Color(0xf43f5e),
      emissiveIntensity: 1.5,
    });
    disposables.push(hrCabinMat);
    addObservationWheel(
      heroGroup,
      hrAnchor,
      hrAnchor.y,
      32,
      'AnimatedLandmark_VegasWheel',
      steelMat,
      ringMat,
      darkSteelMat,
      hrCabinMat,
      animators,
      disposables
    );
    disposables.push(
      domeGeo,
      domeMat,
      ringGeo,
      ringMat,
      meridianGeo,
      eifMat,
      baseConeGeo,
      topConeGeo,
      deckGeo
    );
  } else if (slug === 'lusail') {
    // Lusail Iconic Twin Curved Crescent Katara Towers (Giant Glowing Scimitar Arch Hotel!)
    const katAnchor = findClearLandmarkAnchor(track, 0.36, 1, 132, 74);
    const katara = new THREE.Group();
    katara.position.set(katAnchor.x, katAnchor.y, katAnchor.z);
    katara.rotation.y = katAnchor.heading;

    const crescentGeo = new THREE.TorusGeometry(42, 7.5, 10, 28, Math.PI * 0.85);
    const crescent = new THREE.Mesh(crescentGeo, glassMat);
    crescent.position.y = 44;
    crescent.rotation.z = Math.PI + 0.24;
    const trimGeo = new THREE.TorusGeometry(42, 1.4, 8, 28, Math.PI * 0.85);
    const trim = new THREE.Mesh(trimGeo, neonCyanMat);
    trim.position.set(0, 44, 7.6);
    trim.rotation.z = Math.PI + 0.24;
    const podiumGeo = new THREE.BoxGeometry(88, 12, 24);
    const podium = new THREE.Mesh(podiumGeo, concreteMat);
    podium.position.y = 6;
    katara.add(podium, crescent, trim);
    heroGroup.add(katara);
    disposables.push(crescentGeo, trimGeo, podiumGeo);
  } else if (slug === 'yas-marina') {
    // Iconic Illuminated W Abu Dhabi Multi-Rib LED Canopy Arch spanning the track + Ferrari World!
    const sArch = findClearOverTrackSample(track, 0.76, 26);
    const archGroup = new THREE.Group();
    archGroup.position.set(sArch.x, sArch.y, sArch.z);
    archGroup.rotation.y = Math.atan2(sArch.tx, sArch.tz);

    const archGeo = new THREE.TorusGeometry(24, 1.65, 10, 28, Math.PI);
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: new THREE.Color(0x6366f1),
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.6,
    });
    for (let rib = -2; rib <= 2; rib++) {
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(0, 2.5, rib * 7.2);
      archGroup.add(arch);
    }

    animators.push((elapsed) => {
      archMat.emissive.setHSL((0.68 + Math.sin(elapsed * 0.35) * 0.18 + 1) % 1, 0.94, 0.56);
      archMat.emissiveIntensity = 1.9 + Math.sin(elapsed * 1.6) * 0.35;
    });

    const podLGeo = new THREE.BoxGeometry(16, 18, 36);
    const podL = new THREE.Mesh(podLGeo, glassMat);
    podL.position.set(-28, 9, 0);
    const podR = podL.clone();
    podR.position.x = 28;
    archGroup.add(podL, podR);
    heroGroup.add(archGroup);

    // Ferrari World Iconic Giant Crimson Tri-Lobe Sculpted Roof Pavilion
    const fwAnchor = findClearLandmarkAnchor(track, 0.24, -1, 138, 76);
    const fw = new THREE.Group();
    fw.position.set(fwAnchor.x, fwAnchor.y, fwAnchor.z);
    const fwRoofGeo = new THREE.ConeGeometry(54, 16, 3);
    const fwRoof = new THREE.Mesh(fwRoofGeo, accentRedMat);
    fwRoof.position.y = 13;
    const fwBaseGeo = new THREE.CylinderGeometry(36, 42, 10, 12);
    const fwBase = new THREE.Mesh(fwBaseGeo, darkSteelMat);
    fwBase.position.y = 5;
    const fwCenterGeo = new THREE.CylinderGeometry(12, 12, 1.5, 16);
    const fwCenter = new THREE.Mesh(fwCenterGeo, goldMat);
    fwCenter.position.y = 20.5;
    fw.add(fwBase, fwRoof, fwCenter);
    heroGroup.add(fw);
    disposables.push(archGeo, archMat, podLGeo, fwRoofGeo, fwBaseGeo, fwCenterGeo);
  } else if (slug === 'sepang') {
    // Iconic Sepang Sweeping Hibiscus-Petal Double-Cantilever Main Roof + Distant Petronas Twin Towers Skyline!
    const sepAnchor = findClearLandmarkAnchor(track, 0.04, 1, 62, 38);
    const sep = new THREE.Group();
    sep.position.set(sepAnchor.x, sepAnchor.y, sepAnchor.z);
    sep.rotation.y = sepAnchor.heading;
    const petalGeo = new THREE.ConeGeometry(16, 9, 5);
    petalGeo.rotateX(Math.PI);
    const colGeo = new THREE.CylinderGeometry(0.9, 1.2, 14, 8);
    for (let p = -2; p <= 2; p++) {
      const petal = new THREE.Mesh(petalGeo, whiteStuccoMat);
      petal.position.set(0, 16, p * 22);
      petal.scale.set(1.3, 0.75, 1.0);
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(0, 7, p * 22);
      sep.add(petal, col);
    }
    heroGroup.add(sep);

    // Kuala Lumpur Petronas Twin Towers with Iconic Skybridge & Dual Spires
    const klAnchor = findClearLandmarkAnchor(track, 0.48, -1, 165, 82);
    const kl = new THREE.Group();
    kl.position.set(klAnchor.x, klAnchor.y, klAnchor.z);
    const pTowerGeo = new THREE.CylinderGeometry(7.2, 9.6, 118, 12);
    const spireGeo = new THREE.ConeGeometry(2.4, 24, 8);
    const bridgeGeo = new THREE.BoxGeometry(24, 3.8, 4.5);
    const tL = new THREE.Mesh(pTowerGeo, steelMat);
    tL.position.set(-14, 59, 0);
    const tR = new THREE.Mesh(pTowerGeo, steelMat);
    tR.position.set(14, 59, 0);
    const sL = new THREE.Mesh(spireGeo, steelMat);
    sL.position.set(-14, 130, 0);
    const sR = new THREE.Mesh(spireGeo, steelMat);
    sR.position.set(14, 130, 0);
    const skyBridge = new THREE.Mesh(bridgeGeo, glassMat);
    skyBridge.position.set(0, 56, 0);
    kl.add(tL, tR, sL, sR, skyBridge);
    heroGroup.add(kl);
    disposables.push(petalGeo, colGeo, pTowerGeo, spireGeo, bridgeGeo);
  } else {
    // Fallback VIP Hospitality Pavilion if an unknown custom track slug is ever added
    const pavAnchor = findClearLandmarkAnchor(track, 0.055, 1, 52, 34);
    const pav = new THREE.Group();
    pav.position.set(pavAnchor.x, pavAnchor.y, pavAnchor.z);
    pav.rotation.y = pavAnchor.heading;
    const hallGeo = new THREE.BoxGeometry(15, 9.5, 44);
    const hall = new THREE.Mesh(hallGeo, concreteMat);
    hall.position.y = 4.75;
    const loungeGeo = new THREE.BoxGeometry(16, 4.2, 42);
    const lounge = new THREE.Mesh(loungeGeo, glassMat);
    lounge.position.y = 11.4;
    const canopyGeo = new THREE.BoxGeometry(19, 0.8, 48);
    const canopy = new THREE.Mesh(canopyGeo, darkSteelMat);
    canopy.position.y = 14.0;
    pav.add(hall, lounge, canopy);
    heroGroup.add(pav);
    disposables.push(hallGeo, loungeGeo, canopyGeo);
  }

  // =========================================================================
  // 3. HARBOR SUPERYACHTS FOR WATERFRONT CIRCUITS
  // =========================================================================
  if (catalog.hasHarborWater) {
    const outerReach = Math.max(
      Math.hypot(bounds.maxX - bounds.centerX, bounds.maxZ - bounds.centerZ),
      Math.hypot(bounds.minX - bounds.centerX, bounds.minZ - bounds.centerZ)
    );
    const waterStart = Math.max(175, outerReach + 92);
    const yachtCount = 18;

    const yachtKeys: WorldModelKey[] = ['yacht_house', 'yacht_speed', 'yacht_sail'];
    const yachtTpls = hasGlbModels ? yachtKeys.map((k) => models!.get(k)) : [];
    const hasGlbYachts = yachtTpls.some(Boolean);

    if (hasGlbYachts) {
      const buckets: THREE.Matrix4[][] = [[], [], []];
      for (let y = 0; y < yachtCount; y++) {
        const ang = (y / yachtCount) * Math.PI * 2 + catalog.round * 0.21;
        const dist = waterStart + 28 + (y % 4) * 32;
        const x = bounds.centerX + Math.cos(ang) * dist;
        const z = bounds.centerZ + Math.sin(ang) * dist;
        const yaw = ang + Math.PI * 0.5 + ((y % 3) - 1) * 0.25;
        const sc = 0.85 + (y % 3) * 0.24;
        const kind = y % 3;
        const tpl = yachtTpls[kind] ?? yachtTpls.find(Boolean)!;
        const targetLen = (kind === 0 ? 22 : kind === 1 ? 16 : 19) * sc;
        const scaleVec = fitModelScale(tpl, { uniformFootprint: targetLen });
        buckets[kind].push(composeModelMatrix(x, groundY - 0.15, z, yaw, scaleVec));
      }
      for (let k = 0; k < 3; k++) {
        const tpl = yachtTpls[k];
        if (tpl && buckets[k].length > 0) {
          buildInstancedModelBatch(landmarkGroup, tpl, buckets[k], {
            castShadow: castShadows,
            isNight,
            disposables,
          });
        }
      }
    } else {
      const hullGeo = new THREE.BoxGeometry(5.8, 2.6, 22);
      const cabinGeo = new THREE.BoxGeometry(4.6, 2.4, 13);
      const hullMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.22, metalness: 0.18 });
      const cabinMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.55 });

      const hulls = new THREE.InstancedMesh(hullGeo, hullMat, yachtCount);
      const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, yachtCount);
      const dummy = new THREE.Object3D();

      for (let y = 0; y < yachtCount; y++) {
        const ang = (y / yachtCount) * Math.PI * 2 + catalog.round * 0.21;
        const dist = waterStart + 28 + (y % 4) * 32;
        const x = bounds.centerX + Math.cos(ang) * dist;
        const z = bounds.centerZ + Math.sin(ang) * dist;
        const yaw = ang + Math.PI * 0.5 + ((y % 3) - 1) * 0.25;
        const sc = 0.85 + (y % 3) * 0.24;

        dummy.position.set(x, groundY + 1.2 * sc, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        hulls.setMatrixAt(y, dummy.matrix);

        dummy.position.set(x, groundY + 3.4 * sc, z);
        dummy.updateMatrix();
        cabins.setMatrixAt(y, dummy.matrix);
      }
      hulls.instanceMatrix.needsUpdate = true;
      cabins.instanceMatrix.needsUpdate = true;
      hulls.computeBoundingSphere();
      cabins.computeBoundingSphere();
      landmarkGroup.add(hulls, cabins);
      disposables.push(hullGeo, cabinGeo, hullMat, cabinMat);
    }
  }

  if (castShadows) {
    landmarkGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).castShadow = true;
      }
    });
  }

  return (elapsed: number) => {
    for (let i = 0; i < animators.length; i++) {
      animators[i](elapsed);
    }
  };
}
