import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import { getTrackBounds, sampleAt, type TrackData } from './track';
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
): { x: number; z: number; heading: number } {
  const s = sampleAt(preferredU, track);
  const heading = Math.atan2(s.tx, s.tz);
  const minClearSq = minClearance * minClearance;
  const samples = track.samples;

  for (let extra = 0; extra <= 160; extra += 14) {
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
      return { x, z, heading };
    }
  }
  const fallbackDist = preferredDist + 170;
  return {
    x: s.x + s.rx * sideSign * fallbackDist,
    z: s.z + s.rz * sideSign * fallbackDist,
    heading,
  };
}

/**
 * Builds realistic multi-part PBR circuit-specific landmarks (Silverstone Wing,
 * Suzuka Ferris Wheel, Singapore Marina Bay Sands, Las Vegas Sphere, Yas Marina LED Hotel,
 * COTA Observation Tower, Harbor Superyachts, Timing Towers & VIP Hospitality Pavilions).
 * Designed with low draw calls for fast mobile GPU performance (Realme 7i).
 */
export function buildCircuitLandmarks(
  parent: THREE.Group,
  track: TrackData,
  catalog: TrackCatalogEntry,
  textures: ProceduralTextureSet,
  groundY: number,
  disposables: Array<{ dispose: () => void }>,
  castShadows = false
): (elapsed: number) => void {
  const landmarkGroup = new THREE.Group();
  landmarkGroup.name = `Landmarks_${catalog.slug}`;
  parent.add(landmarkGroup);

  const animators: Array<(elapsed: number) => void> = [];
  const bounds = getTrackBounds(track);
  const isNight = catalog.kit === 'night';
  const slug = catalog.slug;

  // Shared high-contrast PBR materials (reused across sub-parts for low draw overhead)
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd1d8e0,
    roughness: 0.24,
    metalness: 0.86,
    envMapIntensity: 1.4,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1d232d,
    roughness: 0.34,
    metalness: 0.76,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1e3a5f : 0x3b6c94,
    emissive: isNight ? new THREE.Color(0x38bdf8) : new THREE.Color(0x0b1622),
    emissiveIntensity: isNight ? 1.15 : 0.14,
    roughness: 0.08,
    metalness: 0.68,
    envMapIntensity: 1.6,
  });
  const accentRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc0700,
    roughness: 0.28,
    metalness: 0.28,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xd4d9df,
    roughness: 0.84,
    metalness: 0.06,
  });
  disposables.push(steelMat, darkSteelMat, glassMat, accentRedMat, concreteMat);

  // 1. FIA Race Control & Timing Tower near Start/Finish straight (every circuit)
  const towerAnchor = findClearLandmarkAnchor(track, (track.startLineU ?? 0) + 0.022, -1, 36, 26);
  const tower = new THREE.Group();
  tower.position.set(towerAnchor.x, groundY, towerAnchor.z);
  tower.rotation.y = towerAnchor.heading;

  const coreGeo = new THREE.BoxGeometry(5.6, 22, 5.6);
  const core = new THREE.Mesh(coreGeo, concreteMat);
  core.position.y = 11;
  tower.add(core);

  const podGeo = new THREE.BoxGeometry(8.2, 4.4, 7.6);
  const pod = new THREE.Mesh(podGeo, glassMat);
  pod.position.y = 20.5;
  tower.add(pod);

  const roofGeo = new THREE.BoxGeometry(9.4, 0.7, 8.6);
  const roof = new THREE.Mesh(roofGeo, darkSteelMat);
  roof.position.y = 23.0;
  tower.add(roof);

  // Illuminated LED leaderboard strip on the timing tower
  const ledGeo = new THREE.BoxGeometry(2.6, 14.5, 0.35);
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x0c1118,
    emissive: new THREE.Color(isNight ? 0x00e5ff : 0xff3024),
    emissiveIntensity: isNight ? 1.8 : 0.85,
    roughness: 0.2,
  });
  const ledPanel = new THREE.Mesh(ledGeo, ledMat);
  ledPanel.position.set(0, 10.5, 2.9);
  tower.add(ledPanel);

  const mastGeo = new THREE.CylinderGeometry(0.12, 0.22, 6.5, 8);
  const mast = new THREE.Mesh(mastGeo, steelMat);
  mast.position.y = 26.5;
  tower.add(mast);

  landmarkGroup.add(tower);
  disposables.push(coreGeo, podGeo, roofGeo, ledGeo, ledMat, mastGeo);

  // 2. Circuit-Specific Iconic Architectural Landmarks
  if (slug === 'suzuka') {
    // Iconic Suzuka Ferris Wheel (composite steel A-frame, outer rim, spokes, gondolas)
    const wheelAnchor = findClearLandmarkAnchor(track, 0.14, 1, 95, 58);
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(wheelAnchor.x, groundY, wheelAnchor.z);
    wheelGroup.rotation.y = wheelAnchor.heading + Math.PI * 0.35;

    const wheelHub = new THREE.Group();
    wheelHub.name = 'AnimatedLandmark_SuzukaWheel';
    wheelHub.position.y = 33;
    wheelGroup.add(wheelHub);

    const rimGeo = new THREE.TorusGeometry(28, 1.05, 10, 36);
    const rim = new THREE.Mesh(rimGeo, steelMat);
    wheelHub.add(rim);

    const innerRimGeo = new THREE.TorusGeometry(21, 0.55, 8, 28);
    const innerRim = new THREE.Mesh(innerRimGeo, accentRedMat);
    wheelHub.add(innerRim);

    const spokeGeo = new THREE.CylinderGeometry(0.24, 0.24, 56, 6);
    for (let k = 0; k < 8; k++) {
      const spoke = new THREE.Mesh(spokeGeo, steelMat);
      spoke.rotation.z = (k / 8) * Math.PI;
      wheelHub.add(spoke);
    }

    const legGeo = new THREE.CylinderGeometry(0.75, 1.35, 36, 8);
    const legL = new THREE.Mesh(legGeo, darkSteelMat);
    legL.position.set(-10, 17, 3.2);
    legL.rotation.z = -0.28;
    const legR = new THREE.Mesh(legGeo, darkSteelMat);
    legR.position.set(10, 17, 3.2);
    legR.rotation.z = 0.28;
    const legLB = legL.clone();
    legLB.position.z = -3.2;
    const legRB = legR.clone();
    legRB.position.z = -3.2;
    wheelGroup.add(legL, legR, legLB, legRB);

    // Instanced passenger gondolas around the Ferris wheel rim
    const cabinGeo = new THREE.BoxGeometry(2.2, 2.4, 2.0);
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.3,
      metalness: 0.25,
    });
    const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, 18);
    const dummy = new THREE.Object3D();
    for (let c = 0; c < 18; c++) {
      const ang = (c / 18) * Math.PI * 2;
      dummy.position.set(Math.cos(ang) * 28, Math.sin(ang) * 28, 0);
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
    landmarkGroup.add(wheelGroup);
    disposables.push(rimGeo, innerRimGeo, spokeGeo, legGeo, cabinGeo, cabinMat);
  } else if (slug === 'singapore') {
    // Iconic Marina Bay Sands 3-Tower Hotel + Cantilevered SkyPark Boat Deck
    const mbsAnchor = findClearLandmarkAnchor(track, 0.34, 1, 130, 72);
    const mbs = new THREE.Group();
    mbs.position.set(mbsAnchor.x, groundY, mbsAnchor.z);
    mbs.rotation.y = mbsAnchor.heading;

    const towerGeo = new THREE.BoxGeometry(16, 78, 22);
    const towerMat = new THREE.MeshStandardMaterial({
      map: textures.buildingNightAlbedo,
      emissive: new THREE.Color(0xbae6fd),
      emissiveMap: textures.buildingNightAlbedo,
      emissiveIntensity: 1.05,
      roughness: 0.35,
      metalness: 0.5,
    });
    for (let t = -1; t <= 1; t++) {
      const tw = new THREE.Mesh(towerGeo, towerMat);
      tw.position.set(t * 25, 39, 0);
      mbs.add(tw);
    }
    const deckGeo = new THREE.BoxGeometry(92, 6.5, 25);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x1c2536,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.65,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(6, 81, 0);
    mbs.add(deck);
    landmarkGroup.add(mbs);
    disposables.push(towerGeo, towerMat, deckGeo, deckMat);
  } else if (slug === 'las-vegas') {
    // Iconic Las Vegas Illuminated Sphere Dome
    const spAnchor = findClearLandmarkAnchor(track, 0.28, -1, 115, 65);
    const sphereGroup = new THREE.Group();
    sphereGroup.position.set(spAnchor.x, groundY, spAnchor.z);

    const domeGeo = new THREE.SphereGeometry(36, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.68);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: new THREE.Color(0x00d4ff),
      emissiveIntensity: 1.45,
      roughness: 0.22,
      metalness: 0.45,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = 14;
    sphereGroup.add(dome);

    const ringGeo = new THREE.TorusGeometry(36.3, 1.1, 8, 36);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xff2a85,
      emissive: new THREE.Color(0xff2a85),
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 20;
    sphereGroup.add(ring);

    animators.push((elapsed) => {
      domeMat.emissive.setHSL((0.54 + Math.sin(elapsed * 0.25) * 0.14 + 1) % 1, 0.95, 0.52);
      domeMat.emissiveIntensity = 1.65 + Math.sin(elapsed * 1.4) * 0.35;
      ringMat.emissiveIntensity = 2.2 + Math.cos(elapsed * 2.1) * 0.45;
    });

    landmarkGroup.add(sphereGroup);
    disposables.push(domeGeo, domeMat, ringGeo, ringMat);
  } else if (slug === 'cota') {
    // Iconic Circuit of the Americas Red-and-White Observation Tower
    const cotaAnchor = findClearLandmarkAnchor(track, 0.42, 1, 82, 50);
    const obs = new THREE.Group();
    obs.position.set(cotaAnchor.x, groundY, cotaAnchor.z);

    const shaftGeo = new THREE.CylinderGeometry(2.8, 4.4, 58, 12);
    const shaft = new THREE.Mesh(shaftGeo, concreteMat);
    shaft.position.y = 29;
    obs.add(shaft);

    const deckGeo = new THREE.CylinderGeometry(9.5, 6.2, 4.2, 16);
    const deck = new THREE.Mesh(deckGeo, glassMat);
    deck.position.y = 54;
    obs.add(deck);

    // Sweeping red steel ribbon fins
    const finGeo = new THREE.TorusGeometry(18, 0.85, 8, 28, Math.PI * 0.92);
    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(finGeo, accentRedMat);
      fin.position.set(0, 46, (f - 1) * 2.4);
      fin.rotation.z = -0.35;
      obs.add(fin);
    }
    landmarkGroup.add(obs);
    disposables.push(shaftGeo, deckGeo, finGeo);
  } else if (slug === 'yas-marina') {
    // Iconic Illuminated LED Canopy Arch spanning the track
    const sArch = sampleAt(0.76, track);
    const archGroup = new THREE.Group();
    archGroup.position.set(sArch.x, sArch.y, sArch.z);
    archGroup.rotation.y = Math.atan2(sArch.tx, sArch.tz);

    const archGeo = new THREE.TorusGeometry(24, 2.2, 10, 28, Math.PI);
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: new THREE.Color(0x6366f1),
      emissiveIntensity: 1.85,
      roughness: 0.2,
      metalness: 0.6,
    });
    const arch = new THREE.Mesh(archGeo, archMat);
    arch.position.y = 2.5;
    archGroup.add(arch);

    animators.push((elapsed) => {
      archMat.emissive.setHSL((0.68 + Math.sin(elapsed * 0.35) * 0.16 + 1) % 1, 0.92, 0.56);
    });

    const podLGeo = new THREE.BoxGeometry(16, 18, 28);
    const podL = new THREE.Mesh(podLGeo, glassMat);
    podL.position.set(-28, 9, 0);
    const podR = podL.clone();
    podR.position.x = 28;
    archGroup.add(podL, podR);

    landmarkGroup.add(archGroup);
    disposables.push(archGeo, archMat, podLGeo);
  } else if (slug === 'silverstone') {
    // Iconic Silverstone Wing Angled Cantilever Roof Pavilion
    const wingAnchor = findClearLandmarkAnchor(track, 0.04, 1, 56, 36);
    const wing = new THREE.Group();
    wing.position.set(wingAnchor.x, groundY, wingAnchor.z);
    wing.rotation.y = wingAnchor.heading;

    const baseGeo = new THREE.BoxGeometry(18, 12, 74);
    const base = new THREE.Mesh(baseGeo, glassMat);
    base.position.y = 6;
    wing.add(base);

    const roofWingGeo = new THREE.BoxGeometry(24, 1.4, 82);
    const roofWing = new THREE.Mesh(roofWingGeo, steelMat);
    roofWing.position.set(0, 14.5, 0);
    roofWing.rotation.x = 0.06;
    wing.add(roofWing);

    const stripeGeo = new THREE.BoxGeometry(24.2, 0.55, 82.2);
    const stripe = new THREE.Mesh(stripeGeo, accentRedMat);
    stripe.position.set(0, 13.7, 0);
    stripe.rotation.x = 0.06;
    wing.add(stripe);

    landmarkGroup.add(wing);
    disposables.push(baseGeo, roofWingGeo, stripeGeo);
  } else {
    // Signature Paddock VIP Hospitality Pavilion on all other circuits
    const pavAnchor = findClearLandmarkAnchor(track, 0.055, 1, 52, 34);
    const pav = new THREE.Group();
    pav.position.set(pavAnchor.x, groundY, pavAnchor.z);
    pav.rotation.y = pavAnchor.heading;

    const hallGeo = new THREE.BoxGeometry(15, 9.5, 44);
    const hall = new THREE.Mesh(hallGeo, concreteMat);
    hall.position.y = 4.75;
    pav.add(hall);

    const loungeGeo = new THREE.BoxGeometry(16, 4.2, 42);
    const lounge = new THREE.Mesh(loungeGeo, glassMat);
    lounge.position.y = 11.4;
    pav.add(lounge);

    const canopyGeo = new THREE.BoxGeometry(19, 0.8, 48);
    const canopy = new THREE.Mesh(canopyGeo, darkSteelMat);
    canopy.position.y = 14.0;
    pav.add(canopy);

    landmarkGroup.add(pav);
    disposables.push(hallGeo, loungeGeo, canopyGeo);
  }

  // 3. Harbor Superyachts for Waterfront Circuits (Monaco, Miami, Melbourne, Baku, Singapore, Jeddah, Montreal, Yas Marina, Zandvoort)
  if (catalog.hasHarborWater) {
    const outerReach = Math.max(
      Math.hypot(bounds.maxX - bounds.centerX, bounds.maxZ - bounds.centerZ),
      Math.hypot(bounds.minX - bounds.centerX, bounds.minZ - bounds.centerZ)
    );
    const waterStart = Math.max(175, outerReach + 92);
    const yachtCount = 16;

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
