import * as THREE from 'three';
import type { CarLivery } from './liveries';
import type { TireCompound } from './physics';
import type { CarSeriesSpec } from './carFactory';

export interface CockpitOledTelemetry {
  speedKmh: number;
  gear: number;
  rpmNorm: number;
  ersBattery: number;
  ersActive: boolean;
  drsActive: boolean;
  inDrsZone: boolean;
  tireCompound: TireCompound;
  tireHealth: number;
  tireTempC?: number;
  lapTimeSec: number;
  bestLapSec?: number | null;
  currentLap?: number;
  totalLaps?: number;
  brakeGlow?: number;
  surface?: string;
  damage?: number;
}

export interface RealisticCockpitRig {
  /** Mounted inside bodyGroup — contains carbon tub walls, headrest, micro-windscreen, steering column, Pitot probes, and wheel pivot. */
  cockpitGroup: THREE.Group;
  /** Rotating butterfly steering wheel + gloved hands + paddles (rotate around local Z). */
  steeringWheel: THREE.Group;
  /** 15 curved-brow sequential RPM shift LED materials (5 green, 5 red, 5 blue). */
  rpmLedMats: THREE.MeshStandardMaterial[];
  /** Update the live 512x256 PCU-8D OLED screen, side FIA flag/DRS/ERS LEDs, and shift paddle click animation. */
  updateTelemetry: (telemetry: CockpitOledTelemetry, dt?: number, elapsed?: number) => void;
  /** Trigger brief physical paddle pull on upshift (+1) or downshift (-1). */
  triggerShiftPaddle: (dir: 1 | -1) => void;
  dispose: () => void;
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * Generates a crisp 512x256 brushed carbon + FIA chassis serial plate texture for the survival cell wall.
 */
function createChassisPlaqueTexture(livery: CarLivery): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#181c24';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, 246, 118);

  // Team accent stripe
  ctx.fillStyle = hexToCss(livery.accentColor);
  ctx.fillRect(10, 10, 236, 14);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('FIA HOMOLOGATION 2026', 16, 46);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`CHASSIS: ${livery.teamName.slice(0, 10).toUpperCase()}-0${livery.carNumber}`, 16, 70);
  ctx.fillText('SURVIVAL CELL: 8860-2026', 16, 92);
  ctx.fillStyle = '#facc15';
  ctx.fillText('ERS HIGH VOLTAGE · 800V', 16, 112);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp high-contrast 512x512 wheel face stencil decal (button labels, rotary ticks, carbon seam lines).
 */
function createWheelFaceplateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 512, 256);

  // Subtle metallic rotary dial tick rings around the 3 central dials (STRAT, DIFF, ENG)
  const dialXs = [176, 256, 336];
  const dialLabels = ['STRAT', 'DIFF', 'ENG'];
  dialXs.forEach((dx, idx) => {
    const dy = 204;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = 2;
    for (let a = 0; a < 10; a++) {
      const ang = -Math.PI * 0.8 + (a / 9) * Math.PI * 1.6;
      ctx.beginPath();
      ctx.moveTo(dx + Math.cos(ang) * 20, dy + Math.sin(ang) * 20);
      ctx.lineTo(dx + Math.cos(ang) * 26, dy + Math.sin(ang) * 26);
      ctx.stroke();
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(dialLabels[idx], dx, dy - 28);
  });

  // Crisp button legends flanking the OLED screen
  const labels: Array<[number, number, string, string]> = [
    [68, 74, 'DRS', '#4ade80'],
    [104, 74, 'OVT', '#38bdf8'],
    [68, 126, 'PIT', '#facc15'],
    [104, 126, 'RAD', '#f8fafc'],
    [68, 176, 'BB-', '#fb923c'],
    [104, 176, '-1', '#cbd5e1'],
    [408, 74, 'N', '#f8fafc'],
    [444, 74, 'BOX', '#f87171'],
    [408, 126, 'STR', '#a78bfa'],
    [444, 126, 'DRK', '#38bdf8'],
    [408, 176, '+10', '#cbd5e1'],
    [444, 176, 'BB+', '#fb923c'],
  ];
  ctx.font = '900 13px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  for (const [lx, ly, txt, col] of labels) {
    ctx.fillStyle = col;
    ctx.fillText(txt, lx, ly);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a live 512x256 PCU-8D F1 steering-wheel OLED display texture matching modern F1 cockpits.
 */
function createPcu8dOledDisplay(
  disposables: Array<{ dispose: () => void }>
): {
  mat: THREE.MeshStandardMaterial;
  update: (t: CockpitOledTelemetry) => void;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 1.15,
    roughness: 0.12,
    metalness: 0.08,
  });
  disposables.push(tex, mat);

  let lastSig = '';

  const render = (t: CockpitOledTelemetry) => {
    const spd = Math.round(Math.max(0, t.speedKmh));
    const gearStr = t.gear < 0 ? 'R' : t.gear === 0 ? 'N' : String(t.gear);
    const rpmVal = Math.round(4000 + Math.max(0, Math.min(1, t.rpmNorm)) * 9200);
    const rpmBucket = Math.round(rpmVal / 50) * 50;
    const ersPct = Math.round(Math.max(0, Math.min(100, t.ersBattery * 100)));
    const tirePct = Math.round(Math.max(0, Math.min(100, t.tireHealth * 100)));
    const tempC = Math.round(t.tireTempC ?? 94);
    const lapTenth = Math.floor(Math.max(0, t.lapTimeSec) * 10);
    const drsState = t.drsActive ? 2 : t.inDrsZone ? 1 : 0;
    const sig = `${spd}|${gearStr}|${rpmBucket}|${ersPct}|${t.ersActive ? 1 : 0}|${drsState}|${t.tireCompound}|${tirePct}|${tempC}|${lapTenth}|${t.currentLap ?? 1}`;
    if (sig === lastSig) return;
    lastSig = sig;

    // Deep OLED black backdrop
    ctx.fillStyle = '#03060c';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle PCU-8D inner frame & dividers
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, 504, 248);

    // ---- TOP MODE STRIP (STRAT / DIFF / BBAL / RPM) ----
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(6, 6, 500, 34);
    ctx.strokeStyle = '#243248';
    ctx.beginPath();
    ctx.moveTo(6, 40);
    ctx.lineTo(506, 40);
    ctx.stroke();

    const modeCells: Array<[number, string, string, string]> = [
      [14, 'STRAT', t.ersActive ? 'OVT' : 'M3', t.ersActive ? '#38bdf8' : '#facc15'],
      [130, 'DIFF', '7', '#e2e8f0'],
      [226, 'BBAL', '56.5', '#fb923c'],
      [348, 'RPM', rpmVal.toLocaleString('en-US'), t.rpmNorm > 0.92 ? '#38bdf8' : '#f8fafc'],
    ];
    ctx.textBaseline = 'middle';
    for (const [cx, k, v, col] of modeCells) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 14px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(k, cx, 23);
      ctx.fillStyle = col;
      ctx.font = '900 18px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(v, cx + (k.length * 10 + 8), 23);
    }

    // ---- LEFT COLUMN: SPEED + 4-WHEEL THERMAL MATRIX ----
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 15px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('KM/H', 18, 60);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(String(spd).padStart(3, ' '), 14, 104);

    // 4-Wheel Tyre Thermal / Wear Telemetry Blocks
    const tireCol =
      tirePct < 25 ? '#ef4444' : tirePct < 55 ? '#f59e0b' : tempC > 112 ? '#fb923c' : '#22c55e';
    const wheelCoords: Array<[number, number, string]> = [
      [20, 142, 'FL'],
      [56, 142, 'FR'],
      [20, 174, 'RL'],
      [56, 174, 'RR'],
    ];
    for (const [wx, wy, wLbl] of wheelCoords) {
      ctx.fillStyle = tireCol;
      ctx.fillRect(wx, wy, 28, 24);
      ctx.fillStyle = '#03060c';
      ctx.font = '900 12px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(wLbl, wx + 14, wy + 13);
    }

    // Compound circle + Tyre health & Temp
    const compChar = t.tireCompound === 'soft' ? 'S' : t.tireCompound === 'medium' ? 'M' : 'H';
    const compHex = t.tireCompound === 'soft' ? '#ef4444' : t.tireCompound === 'medium' ? '#facc15' : '#f8fafc';
    ctx.strokeStyle = compHex;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(114, 156, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = compHex;
    ctx.font = '900 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(compChar, 114, 157);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 17px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`${tirePct}%`, 136, 152);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`${tempC}°C`, 136, 174);

    // ---- CENTER HERO: GIANT PCU-8D GEAR BOX ----
    ctx.fillStyle = '#0a1220';
    ctx.fillRect(190, 50, 132, 148);
    ctx.strokeStyle = t.rpmNorm > 0.93 ? '#38bdf8' : '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(190, 50, 132, 148);

    ctx.fillStyle = t.rpmNorm > 0.93 ? '#38bdf8' : '#ffffff';
    ctx.font = '900 124px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gearStr, 256, 128);

    // ---- RIGHT COLUMN: DRS STATUS + LAP + LIVE TIMER ----
    if (t.drsActive) {
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(340, 52, 154, 42);
      ctx.fillStyle = '#031308';
      ctx.font = '900 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DRS OPEN', 417, 74);
    } else if (t.inDrsZone) {
      ctx.fillStyle = '#1d1906';
      ctx.fillRect(340, 52, 154, 42);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 3;
      ctx.strokeRect(341, 53, 152, 40);
      ctx.fillStyle = '#facc15';
      ctx.font = '900 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DRS ARMED', 417, 74);
    } else {
      ctx.fillStyle = '#0e1523';
      ctx.fillRect(340, 52, 154, 42);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(340, 52, 154, 42);
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DRS', 417, 74);
    }

    const mins = Math.floor(t.lapTimeSec / 60);
    const secs = (t.lapTimeSec % 60).toFixed(1).padStart(4, '0');
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      t.currentLap && t.totalLaps ? `LAP ${t.currentLap}/${t.totalLaps}` : 'CURRENT LAP',
      494,
      118
    );
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 32px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`${mins}:${secs}`, 494, 148);

    // Best lap or surface warning
    const offTrack = t.surface && t.surface !== 'asphalt';
    ctx.fillStyle = offTrack ? '#f59e0b' : '#34d399';
    ctx.font = 'bold 15px ui-monospace, SFMono-Regular, monospace';
    if (offTrack) {
      ctx.fillText(`SURF: ${t.surface!.toUpperCase()}`, 494, 184);
    } else if (t.bestLapSec && t.bestLapSec > 0) {
      const bm = Math.floor(t.bestLapSec / 60);
      const bs = (t.bestLapSec % 60).toFixed(1).padStart(4, '0');
      ctx.fillText(`BEST ${bm}:${bs}`, 494, 184);
    } else {
      ctx.fillText('TRACK GREEN', 494, 184);
    }

    // ---- BOTTOM FULL-WIDTH SEGMENTED ERS BATTERY & MGU-K BAR ----
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(14, 210, 484, 32);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 210, 484, 32);

    const segCount = 24;
    const litSegs = Math.round((ersPct / 100) * segCount);
    const segW = 16;
    const segGap = 3.5;
    for (let s = 0; s < segCount; s++) {
      const sx = 22 + s * (segW + segGap);
      if (s < litSegs) {
        ctx.fillStyle = t.ersActive
          ? '#38bdf8'
          : ersPct < 18
          ? '#ef4444'
          : '#facc15';
      } else {
        ctx.fillStyle = '#141e30';
      }
      ctx.fillRect(sx, 216, segW, 20);
    }

    ctx.fillStyle = t.ersActive ? '#020617' : '#ffffff';
    ctx.font = '900 16px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(t.ersActive ? `MGU-K OVERTAKE  ${ersPct}%` : `ERS SOC  ${ersPct}%`, 28, 227);

    tex.needsUpdate = true;
  };

  render({
    speedKmh: 0,
    gear: 1,
    rpmNorm: 0.22,
    ersBattery: 1.0,
    ersActive: false,
    drsActive: false,
    inDrsZone: false,
    tireCompound: 'soft',
    tireHealth: 1.0,
    tireTempC: 92,
    lapTimeSec: 0,
    currentLap: 1,
    totalLaps: 3,
  });

  return { mat, update: render };
}

/**
 * Builds the extruded real-life F1 butterfly carbon steering wheel chassis shape (meters).
 */
function createButterflyWheelBodyGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  // Contoured F1 butterfly silhouette (width ~0.295m, height ~0.165m)
  s.moveTo(-0.088, 0.082);
  s.quadraticCurveTo(0, 0.092, 0.088, 0.082); // raised OLED & LED brow hood
  s.lineTo(0.132, 0.068);
  s.quadraticCurveTo(0.15, 0.058, 0.148, 0.032); // right upper thumb shoulder
  s.quadraticCurveTo(0.124, 0.012, 0.124, -0.016); // right ergonomic thumb recess
  s.quadraticCurveTo(0.146, -0.044, 0.138, -0.072); // right lower grip wing
  s.quadraticCurveTo(0.118, -0.084, 0.082, -0.076);
  s.quadraticCurveTo(0, -0.066, -0.082, -0.076); // sculpted lower bridge
  s.quadraticCurveTo(-0.118, -0.084, -0.138, -0.072); // left lower grip wing
  s.quadraticCurveTo(-0.146, -0.044, -0.124, -0.016); // left ergonomic thumb recess
  s.quadraticCurveTo(-0.124, 0.012, -0.148, 0.032); // left upper thumb shoulder
  s.quadraticCurveTo(-0.15, 0.058, -0.132, 0.068);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.0055,
    bevelSize: 0.0045,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.translate(0, 0, -0.011);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an ergonomic curved Alcantara/suede steering wheel grip tube along the left or right handle.
 */
function createErgonomicGripGeometry(side: -1 | 1): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.132, 0.062, -0.002),
    new THREE.Vector3(side * 0.142, 0.028, -0.005),
    new THREE.Vector3(side * 0.134, -0.015, -0.007),
    new THREE.Vector3(side * 0.141, -0.054, -0.004),
    new THREE.Vector3(side * 0.124, -0.074, 0.001),
  ]);
  return new THREE.TubeGeometry(curve, 18, 0.0185, 10, false);
}

/**
 * Builds anatomically sculpted 3D F1 racing gloved hand with wrapped fingers, thumb & Nomex suit forearm.
 */
function buildSculptedDriverHand(
  side: -1 | 1,
  gloveMat: THREE.Material,
  palmGripMat: THREE.Material,
  knuckleCarbonMat: THREE.Material,
  suitMat: THREE.Material,
  accentMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const handGroup = new THREE.Group();
  // Car faces +Z so +X is driver's left and -X is driver's right
  handGroup.name = side > 0 ? 'DriverGloveLeft' : 'DriverGloveRight';
  handGroup.position.set(side * 0.146, -0.012, -0.012);

  // Sculpted metacarpal palm / back-of-hand shell (rounded capsule + tapered wrist)
  const palmGeo = new THREE.CapsuleGeometry(0.024, 0.048, 6, 12);
  palmGeo.scale(0.88, 1.0, 1.18);
  const palm = new THREE.Mesh(palmGeo, gloveMat);
  palm.position.set(side * 0.014, 0.0, -0.014);
  palm.rotation.set(0.18, side * 0.16, side * 0.1);
  handGroup.add(palm);

  // Dark silicone palm grip inner bolster pressed against the Alcantara handle
  const innerPalmGeo = new THREE.CapsuleGeometry(0.019, 0.042, 5, 10);
  const innerPalm = new THREE.Mesh(innerPalmGeo, palmGripMat);
  innerPalm.position.set(-side * 0.002, -0.004, 0.002);
  handGroup.add(innerPalm);

  // Carbon-weave racing knuckle guard plate across the back of the glove
  const knuckleGeo = new THREE.BoxGeometry(0.014, 0.068, 0.026);
  const knuckle = new THREE.Mesh(knuckleGeo, knuckleCarbonMat);
  knuckle.position.set(side * 0.031, 0.002, 0.004);
  knuckle.rotation.y = side * 0.24;
  handGroup.add(knuckle);

  // Accent racing stripe along outer glove ridge
  const stripeGeo = new THREE.BoxGeometry(0.008, 0.056, 0.01);
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.set(side * 0.035, 0.002, -0.016);
  handGroup.add(stripe);

  // 4 individually sculpted fingers curling naturally around the front of the wheel grip
  const fingerGeo = new THREE.CapsuleGeometry(0.0085, 0.026, 4, 8);
  fingerGeo.rotateX(Math.PI / 2);
  const tipGeo = new THREE.CapsuleGeometry(0.0078, 0.016, 4, 8);
  tipGeo.rotateZ(Math.PI / 2);
  for (let f = 0; f < 4; f++) {
    const fy = 0.026 - f * 0.0175;
    const fLenScale = f === 1 ? 1.08 : f === 3 ? 0.86 : 1.0;

    const prox = new THREE.Mesh(fingerGeo, gloveMat);
    prox.position.set(side * 0.012, fy, 0.014);
    prox.rotation.y = -side * 0.36;
    prox.scale.set(1, 1, fLenScale);
    handGroup.add(prox);

    const distal = new THREE.Mesh(tipGeo, palmGripMat);
    distal.position.set(-side * 0.008, fy, 0.025);
    distal.rotation.y = side * 0.18;
    handGroup.add(distal);
  }

  // Articulated curved thumb resting naturally on the upper thumb recess next to the rotary encoder
  const thumbBaseGeo = new THREE.CapsuleGeometry(0.0105, 0.026, 4, 8);
  thumbBaseGeo.rotateZ(Math.PI / 2);
  const thumbBase = new THREE.Mesh(thumbBaseGeo, gloveMat);
  thumbBase.position.set(-side * 0.014, 0.034, -0.014);
  thumbBase.rotation.set(0.22, -side * 0.32, -side * 0.25);
  handGroup.add(thumbBase);

  const thumbTipGeo = new THREE.CapsuleGeometry(0.009, 0.018, 4, 8);
  thumbTipGeo.rotateZ(Math.PI / 2);
  const thumbTip = new THREE.Mesh(thumbTipGeo, palmGripMat);
  thumbTip.position.set(-side * 0.032, 0.038, -0.016);
  thumbTip.rotation.set(0.1, -side * 0.15, -side * 0.08);
  handGroup.add(thumbTip);

  // Fireproof Nomex wrist cuff + team colour band
  const cuffGeo = new THREE.CylinderGeometry(0.027, 0.031, 0.068, 12);
  cuffGeo.rotateX(Math.PI / 2);
  const cuff = new THREE.Mesh(cuffGeo, gloveMat);
  cuff.position.set(side * 0.02, -0.024, -0.062);
  cuff.rotation.set(-0.22, -side * 0.16, 0);
  handGroup.add(cuff);

  const wristBandGeo = new THREE.CylinderGeometry(0.0285, 0.0295, 0.014, 12);
  wristBandGeo.rotateX(Math.PI / 2);
  const wristBand = new THREE.Mesh(wristBandGeo, accentMat);
  wristBand.position.set(side * 0.021, -0.028, -0.072);
  wristBand.rotation.set(-0.22, -side * 0.16, 0);
  handGroup.add(wristBand);

  // Sculpted curved racing suit forearm angling naturally downward toward the driver's elbows/shoulders
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.022, -0.032, -0.088),
    new THREE.Vector3(side * 0.056, -0.092, -0.21),
    new THREE.Vector3(side * 0.084, -0.168, -0.35),
  ]);
  const forearmGeo = new THREE.TubeGeometry(armCurve, 12, 0.034, 10, false);
  const forearm = new THREE.Mesh(forearmGeo, suitMat);
  handGroup.add(forearm);

  disposables.push(
    palmGeo,
    innerPalmGeo,
    knuckleGeo,
    stripeGeo,
    fingerGeo,
    tipGeo,
    thumbBaseGeo,
    thumbTipGeo,
    cuffGeo,
    wristBandGeo,
    forearmGeo
  );

  return handGroup;
}

/**
 * Builds the complete photorealistic Formula 1 cockpit interior:
 *  - Extruded 3K carbon butterfly steering wheel with Alcantara grips, PCU-8D live 512x256 OLED,
 *    anti-glare glass, 15 curved RPM shift LEDs, 6 vertical FIA status LEDs, 12 CNC anodized buttons,
 *    3 central rotary switches, 2 thumb encoders, animated magnetic shift & clutch paddles, quick-release hub
 *  - Anatomically sculpted 3D gloved hands, articulated fingers & racing suit forearms
 *  - Carbon survival-cell inner tub bolsters, FIA Confor-foam headrest collar, curved polycarbonate
 *    micro-windscreen with titanium bolts, coiled radio/drink cable, FIA chassis plaque, fire pull-ring,
 *    and forward stainless-steel Pitot airspeed probes!
 */
export function buildRealisticCockpitInterior(
  livery: CarLivery,
  spec: CarSeriesSpec,
  carbonMat: THREE.Material,
  isSoftwareGl: boolean
): RealisticCockpitRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const cockpitGroup = new THREE.Group();
  cockpitGroup.name = 'RealisticF1CockpitInterior';

  const sx = spec.bodyScale[0];
  const sy = spec.bodyScale[1];
  const sz = spec.bodyScale[2];

  // Shared high-realism cockpit materials
  const alcantaraMat = new THREE.MeshStandardMaterial({
    color: 0x14171d,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
  const conforFoamMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    roughness: 0.9,
    metalness: 0.04,
    envMapIntensity: 0.4,
  });
  const cncAluminumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.24,
    metalness: 0.92,
    envMapIntensity: 1.5,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x8e99a8,
    roughness: 0.28,
    metalness: 0.88,
    envMapIntensity: 1.4,
  });
  const anodizedGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd9a038,
    roughness: 0.3,
    metalness: 0.85,
    envMapIntensity: 1.45,
  });
  const crimsonAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0xdc1616,
    roughness: 0.28,
    metalness: 0.55,
    envMapIntensity: 1.2,
  });
  const visorGlassMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.08,
        metalness: 0.2,
        transparent: true,
        opacity: 0.26,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xe2f0ff,
        roughness: 0.04,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        envMapIntensity: 2.1,
      });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: livery.helmetPrimary ?? livery.bodyColor,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.6,
  });
  const palmGripMat = new THREE.MeshStandardMaterial({
    color: 0x101318,
    roughness: 0.92,
    metalness: 0.02,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: livery.bodyColor,
    roughness: 0.74,
    metalness: 0.06,
    envMapIntensity: 0.65,
  });
  const gloveAccentMat = new THREE.MeshStandardMaterial({
    color: livery.accentColor,
    roughness: 0.52,
    metalness: 0.16,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x1c212b,
    roughness: 0.65,
    metalness: 0.22,
  });

  disposables.push(
    alcantaraMat,
    conforFoamMat,
    cncAluminumMat,
    titaniumMat,
    anodizedGoldMat,
    crimsonAnodizedMat,
    visorGlassMat,
    gloveMat,
    palmGripMat,
    suitMat,
    gloveAccentMat,
    cableMat
  );

  // =========================================================================
  // 1. SURVIVAL CELL INTERIOR, FIA HEADREST COLLAR & MICRO-WINDSCREEN
  // =========================================================================
  const tubGroup = new THREE.Group();
  tubGroup.name = 'CockpitSurvivalCell';

  // Inner carbon survival-cell side bolsters & front dashboard bulkhead (closes any light leaks)
  const sideWallGeo = new THREE.BoxGeometry(0.035, 0.22, 0.88);
  const frontBulkheadGeo = new THREE.BoxGeometry(0.46, 0.24, 0.05);
  const dashCowlGeo = new THREE.CylinderGeometry(0.245, 0.265, 0.34, 18, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  // Rotate -PI/2 around X so theta=0 (+Z) maps to +Y (top arch over the steering column)
  dashCowlGeo.rotateX(-Math.PI / 2);
  disposables.push(sideWallGeo, frontBulkheadGeo, dashCowlGeo);

  for (const side of [-1, 1] as const) {
    const wall = new THREE.Mesh(sideWallGeo, carbonMat);
    wall.position.set(side * 0.255 * sx, 0.47 * sy, 0.14 * sz);
    wall.rotation.z = side * 0.08;
    tubGroup.add(wall);
  }

  const bulkhead = new THREE.Mesh(frontBulkheadGeo, carbonMat);
  bulkhead.position.set(0, 0.44 * sy, 0.56 * sz);
  tubGroup.add(bulkhead);

  // Curved anti-glare matte carbon instrument cowl arching above the steering column
  const dashCowl = new THREE.Mesh(dashCowlGeo, alcantaraMat);
  dashCowl.position.set(0, 0.42 * sy, 0.44 * sz);
  dashCowl.scale.set(sx, sy * 0.78, sz);
  tubGroup.add(dashCowl);

  // Sculpted FIA Energy-Absorbing U-Shaped Cockpit Headrest Padding (Confor-foam + quick-release pins)
  const headrestCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.235 * sx, 0.615 * sy, 0.36 * sz),
    new THREE.Vector3(-0.245 * sx, 0.625 * sy, 0.08 * sz),
    new THREE.Vector3(-0.21 * sx, 0.645 * sy, -0.22 * sz),
    new THREE.Vector3(0, 0.665 * sy, -0.32 * sz),
    new THREE.Vector3(0.21 * sx, 0.645 * sy, -0.22 * sz),
    new THREE.Vector3(0.245 * sx, 0.625 * sy, 0.08 * sz),
    new THREE.Vector3(0.235 * sx, 0.615 * sy, 0.36 * sz),
  ]);
  const headrestGeo = new THREE.TubeGeometry(headrestCurve, 28, 0.036, 10, false);
  const headrestMesh = new THREE.Mesh(headrestGeo, conforFoamMat);
  tubGroup.add(headrestMesh);
  disposables.push(headrestGeo);

  // Titanium quick-release headrest locking pins on left & right cockpit rims
  const pinGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.016, 10);
  disposables.push(pinGeo);
  for (const side of [-1, 1]) {
    for (const pz of [0.22, 0.02]) {
      const pin = new THREE.Mesh(pinGeo, titaniumMat);
      pin.position.set(side * 0.245 * sx, 0.652 * sy, pz * sz);
      tubGroup.add(pin);
    }
  }

  // Iconic Curved Clear Polycarbonate Micro-Windscreen (Aero Lip) + 5 Miniature Titanium Bolts
  const screenGeo = new THREE.CylinderGeometry(
    0.22 * sx,
    0.235 * sx,
    0.056 * sy,
    20,
    1,
    true,
    -0.88,
    1.76
  );
  const microWindscreen = new THREE.Mesh(screenGeo, visorGlassMat);
  microWindscreen.position.set(0, 0.632 * sy, 0.38 * sz);
  microWindscreen.rotation.x = -0.22;
  tubGroup.add(microWindscreen);

  const boltGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.009, 6);
  boltGeo.rotateX(Math.PI / 2);
  disposables.push(screenGeo, boltGeo);
  for (let b = -2; b <= 2; b++) {
    const ang = b * 0.34;
    const bolt = new THREE.Mesh(boltGeo, cncAluminumMat);
    bolt.position.set(
      Math.sin(ang) * 0.228 * sx,
      0.612 * sy,
      (0.38 + Math.cos(ang) * 0.228) * sz
    );
    bolt.rotation.y = ang;
    tubGroup.add(bolt);
  }

  // Left-side (+X) Coiled Driver Radio / Drink-Tube Umbilical Cord + Red Fire/Neutral Pull Ring
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const ang = t * Math.PI * 10;
    coilPts.push(
      new THREE.Vector3(
        (0.215 + Math.cos(ang) * 0.008) * sx,
        (0.51 + t * 0.065 + Math.sin(ang) * 0.007) * sy,
        (0.32 - t * 0.24) * sz
      )
    );
  }
  const coilGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 40, 0.0042, 6, false);
  const coilCable = new THREE.Mesh(coilGeo, cableMat);
  tubGroup.add(coilCable);
  disposables.push(coilGeo);

  // Crimson anodized cockpit Fire-Extinguisher / Neutral Safety T-Handle on driver's left inner wall (+X)
  const pullRingGeo = new THREE.TorusGeometry(0.015, 0.0036, 6, 14);
  const pullRing = new THREE.Mesh(pullRingGeo, crimsonAnodizedMat);
  pullRing.position.set(0.222 * sx, 0.565 * sy, 0.36 * sz);
  pullRing.rotation.y = -Math.PI * 0.42;
  tubGroup.add(pullRing);
  disposables.push(pullRingGeo);

  // Driver's right-side (-X) FIA Homologation Chassis Serial Plaque angled visibly toward the driver
  const plaqueTex = createChassisPlaqueTexture(livery);
  if (plaqueTex) {
    const plaqueGeo = new THREE.PlaneGeometry(0.095, 0.048);
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.38,
      metalness: 0.45,
    });
    const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
    plaque.position.set(-0.228 * sx, 0.555 * sy, 0.34 * sz);
    plaque.rotation.y = Math.PI * 0.62;
    tubGroup.add(plaque);
    disposables.push(plaqueTex, plaqueGeo, plaqueMat);
  }

  // Twin Stainless-Steel L-Shaped Nosecone Pitot / Kiel Airspeed Sensor Array ahead of Halo Base!
  const pitotStemGeo = new THREE.CylinderGeometry(0.003, 0.0045, 0.095, 8);
  const pitotTipGeo = new THREE.CylinderGeometry(0.0024, 0.0024, 0.082, 8);
  pitotTipGeo.rotateX(Math.PI / 2);
  const pitotRackGeo = new THREE.BoxGeometry(0.055, 0.006, 0.008);
  disposables.push(pitotStemGeo, pitotTipGeo, pitotRackGeo);

  const pitotGroup = new THREE.Group();
  pitotGroup.name = 'NoseconePitotArray';
  pitotGroup.position.set(0, 0.605 * sy, 0.92 * sz);
  const pStem = new THREE.Mesh(pitotStemGeo, titaniumMat);
  pStem.position.y = 0.045;
  pStem.rotation.x = -0.18;
  const pRack = new THREE.Mesh(pitotRackGeo, titaniumMat);
  pRack.position.set(0, 0.09, -0.008);
  const pTipL = new THREE.Mesh(pitotTipGeo, cncAluminumMat);
  pTipL.position.set(-0.022, 0.092, 0.032);
  const pTipR = new THREE.Mesh(pitotTipGeo, cncAluminumMat);
  pTipR.position.set(0.022, 0.092, 0.032);
  const pTipCenter = new THREE.Mesh(pitotTipGeo, cncAluminumMat);
  pTipCenter.position.set(0, 0.104, 0.038);
  pitotGroup.add(pStem, pRack, pTipL, pTipR, pTipCenter);
  tubGroup.add(pitotGroup);

  // Carbon Steering Column Shaft & Anodized Gold Quick-Release Collar sloping downward into bulkhead
  const columnGeo = new THREE.CylinderGeometry(0.017, 0.019, 0.24, 12);
  columnGeo.rotateX(Math.PI / 2);
  const columnMesh = new THREE.Mesh(columnGeo, carbonMat);
  columnMesh.position.set(0, 0.542 * sy, 0.48 * sz);
  columnMesh.rotation.x = 0.26;
  const qrCollarGeo = new THREE.CylinderGeometry(0.027, 0.029, 0.034, 16);
  qrCollarGeo.rotateX(Math.PI / 2);
  const qrCollar = new THREE.Mesh(qrCollarGeo, anodizedGoldMat);
  qrCollar.position.set(0, 0.562 * sy, 0.405 * sz);
  qrCollar.rotation.x = 0.34;
  tubGroup.add(columnMesh, qrCollar);
  disposables.push(columnGeo, qrCollarGeo);

  cockpitGroup.add(tubGroup);

  // =========================================================================
  // 2. HYPER-DETAILED SCULPTED F1 BUTTERFLY STEERING WHEEL + GLOVED HANDS
  // =========================================================================
  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'RealisticF1SteeringWheel';
  // Positioned in real F1 driver ergonomics (~41cm ahead) tilted +0.34 rad so -Z faceplate aims directly up at driver's eyes!
  steeringWheel.position.set(0, 0.576 * sy, 0.368 * sz);
  steeringWheel.rotation.x = 0.34;

  // Extruded woven-carbon butterfly chassis
  const bodyGeo = createButterflyWheelBodyGeometry();
  const bodyMesh = new THREE.Mesh(bodyGeo, carbonMat);
  steeringWheel.add(bodyMesh);
  disposables.push(bodyGeo);

  // Sculpted upper carbon glare hood brow shielding the OLED & 15 shift LEDs
  const browGeo = new THREE.BoxGeometry(0.185, 0.014, 0.028);
  const browMesh = new THREE.Mesh(browGeo, carbonMat);
  browMesh.position.set(0, 0.084, -0.018);
  browMesh.rotation.x = 0.14;
  steeringWheel.add(browMesh);
  disposables.push(browGeo);

  // Contoured Alcantara suede grips (left & right)
  for (const side of [-1, 1] as const) {
    const gripGeo = createErgonomicGripGeometry(side);
    const gripMesh = new THREE.Mesh(gripGeo, alcantaraMat);
    steeringWheel.add(gripMesh);
    disposables.push(gripGeo);
  }

  // Faceplate stencil decal with rotary tick marks & button legends (rotation.y = PI maps canvas left -> +X screen left)
  const faceplateTex = createWheelFaceplateTexture();
  if (faceplateTex) {
    const fpGeo = new THREE.PlaneGeometry(0.245, 0.135);
    const fpMat = new THREE.MeshBasicMaterial({
      map: faceplateTex,
      transparent: true,
      depthWrite: false,
    });
    const fpMesh = new THREE.Mesh(fpGeo, fpMat);
    fpMesh.position.set(0, -0.008, -0.0175);
    fpMesh.rotation.y = Math.PI;
    steeringWheel.add(fpMesh);
    disposables.push(faceplateTex, fpGeo, fpMat);
  }

  // Recessed PCU-8D Live 512x256 OLED Display + Metallic Bezel + Specular Glass Cover
  const oledHandle = createPcu8dOledDisplay(disposables);
  const bezelGeo = new THREE.BoxGeometry(0.156, 0.082, 0.008);
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    roughness: 0.32,
    metalness: 0.72,
  });
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  bezelMesh.position.set(0, 0.012, -0.0155);
  steeringWheel.add(bezelMesh);

  const oledGeo = new THREE.PlaneGeometry(0.144, 0.072);
  const oledFallbackMat = new THREE.MeshStandardMaterial({
    color: 0x07131e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.9,
    roughness: 0.16,
  });
  const oledMesh = new THREE.Mesh(oledGeo, oledHandle ? oledHandle.mat : oledFallbackMat);
  oledMesh.position.set(0, 0.012, -0.0202);
  oledMesh.rotation.y = Math.PI;
  steeringWheel.add(oledMesh);

  const glassCoverGeo = new THREE.PlaneGeometry(0.148, 0.075);
  const glassCover = new THREE.Mesh(glassCoverGeo, visorGlassMat);
  glassCover.position.set(0, 0.012, -0.0212);
  glassCover.rotation.y = Math.PI;
  steeringWheel.add(glassCover);
  disposables.push(bezelGeo, bezelMat, oledGeo, oledFallbackMat, glassCoverGeo);

  // 15 Physical 3D Curved-Brow Sequential RPM Shift LEDs sweeping LEFT (+X) -> RIGHT (-X)
  const rpmLedMats: THREE.MeshStandardMaterial[] = [];
  const rpmLedGeo = new THREE.SphereGeometry(0.0038, 8, 8);
  const rpmSocketGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.004, 8);
  rpmSocketGeo.rotateX(Math.PI / 2);
  disposables.push(rpmLedGeo, rpmSocketGeo);

  for (let i = 0; i < 15; i++) {
    const frac = (i - 7) / 7; // -1 (leftmost) .. +1 (rightmost)
    const lx = -frac * 0.074; // +X is driver's left, -X is driver's right
    const ly = 0.068 - frac * frac * 0.006; // subtle real-life curved LED brow arc
    const ledHex = i < 5 ? 0x22c55e : i < 10 ? 0xef4444 : 0x38bdf8;

    const socket = new THREE.Mesh(rpmSocketGeo, bezelMat);
    socket.position.set(lx, ly, -0.018);
    steeringWheel.add(socket);

    const mat = new THREE.MeshStandardMaterial({
      color: 0x0b0f16,
      emissive: ledHex,
      emissiveIntensity: 0,
      roughness: 0.16,
    });
    disposables.push(mat);
    rpmLedMats.push(mat);

    const led = new THREE.Mesh(rpmLedGeo, mat);
    led.position.set(lx, ly, -0.0205);
    steeringWheel.add(led);
  }

  // 6 Vertical FIA Track-Status / Marshal Flag / DRS / ERS Side LEDs (3 Driver-Left +X, 3 Driver-Right -X)
  const leftFlagMats: THREE.MeshStandardMaterial[] = [];
  const rightFlagMats: THREE.MeshStandardMaterial[] = [];
  const flagLedGeo = new THREE.BoxGeometry(0.0052, 0.0095, 0.005);
  disposables.push(flagLedGeo);

  for (let row = 0; row < 3; row++) {
    const fy = 0.032 - row * 0.016;
    const lMat = new THREE.MeshStandardMaterial({
      color: 0x0c1018,
      emissive: 0x22c55e,
      emissiveIntensity: 0,
      roughness: 0.18,
    });
    const rMat = new THREE.MeshStandardMaterial({
      color: 0x0c1018,
      emissive: 0x38bdf8,
      emissiveIntensity: 0,
      roughness: 0.18,
    });
    disposables.push(lMat, rMat);
    leftFlagMats.push(lMat);
    rightFlagMats.push(rMat);

    const lLed = new THREE.Mesh(flagLedGeo, lMat);
    lLed.position.set(0.083, fy, -0.019);
    const rLed = new THREE.Mesh(flagLedGeo, rMat);
    rLed.position.set(-0.083, fy, -0.019);
    steeringWheel.add(lLed, rLed);
  }

  // 12 Color-Coded Anodized CNC Tactile Buttons aligned to exact faceplate stencil legends (+X = driver left)
  const btnCapGeo = new THREE.CylinderGeometry(0.0058, 0.0062, 0.007, 10);
  btnCapGeo.rotateX(Math.PI / 2);
  const btnShroudGeo = new THREE.TorusGeometry(0.0072, 0.0014, 6, 12);
  disposables.push(btnCapGeo, btnShroudGeo);

  const buttonLayout: Array<[number, number, number]> = [
    // Driver-left flank (+X): DRS green, OVT cyan, PIT yellow, RAD white, BB- orange, -1 slate
    [0.104, 0.044, 0x22c55e],
    [0.086, 0.044, 0x38bdf8],
    [0.104, 0.016, 0xfacc15],
    [0.086, 0.016, 0xf8fafc],
    [0.104, -0.014, 0xf97316],
    [0.086, -0.014, 0x94a3b8],
    // Driver-right flank (-X): N white, BOX red, STR purple, DRK sky, +10 slate, BB+ orange
    [-0.086, 0.044, 0xf8fafc],
    [-0.104, 0.044, 0xef4444],
    [-0.086, 0.016, 0xa855f7],
    [-0.104, 0.016, 0x0ea5e9],
    [-0.086, -0.014, 0x94a3b8],
    [-0.104, -0.014, 0xf97316],
  ];

  for (const [bx, by, bHex] of buttonLayout) {
    const bMat = new THREE.MeshStandardMaterial({
      color: bHex,
      emissive: bHex,
      emissiveIntensity: 0.14,
      roughness: 0.34,
      metalness: 0.2,
    });
    disposables.push(bMat);
    const cap = new THREE.Mesh(btnCapGeo, bMat);
    cap.position.set(bx, by, -0.0195);
    const shroud = new THREE.Mesh(btnShroudGeo, cncAluminumMat);
    shroud.position.set(bx, by, -0.0182);
    steeringWheel.add(cap, shroud);
  }

  // 3 Central Knurled Metallic Rotary Mode Switches (STRAT left +X / DIFF center / ENG right -X)
  const rotaryBaseGeo = new THREE.CylinderGeometry(0.0125, 0.0135, 0.011, 14);
  rotaryBaseGeo.rotateX(Math.PI / 2);
  const rotaryPointerGeo = new THREE.BoxGeometry(0.0032, 0.013, 0.004);
  disposables.push(rotaryBaseGeo, rotaryPointerGeo);

  const rotarySpecs: Array<[number, number, number]> = [
    [0.044, -0.048, 0xef4444],
    [0, -0.048, 0xfacc15],
    [-0.044, -0.048, 0x38bdf8],
  ];
  for (let r = 0; r < rotarySpecs.length; r++) {
    const [rx, ry, rHex] = rotarySpecs[r];
    const rMat = new THREE.MeshStandardMaterial({
      color: rHex,
      roughness: 0.28,
      metalness: 0.65,
    });
    disposables.push(rMat);
    const knob = new THREE.Mesh(rotaryBaseGeo, rMat);
    knob.position.set(rx, ry, -0.02);
    const ptr = new THREE.Mesh(rotaryPointerGeo, cncAluminumMat);
    ptr.position.set(rx, ry + 0.002, -0.0255);
    ptr.rotation.z = -0.35 + r * 0.4;
    steeringWheel.add(knob, ptr);
  }

  // 2 Recessed Side Thumbwheel Encoders (BBAL / TRQ) tucked beside driver's thumbs
  const thumbWheelGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.007, 14);
  thumbWheelGeo.rotateZ(Math.PI / 2);
  disposables.push(thumbWheelGeo);
  for (const side of [-1, 1]) {
    const tw = new THREE.Mesh(thumbWheelGeo, side > 0 ? anodizedGoldMat : titaniumMat);
    tw.position.set(side * 0.118, 0.036, -0.016);
    steeringWheel.add(tw);
  }

  // Rear Carbon-Fiber Magnetic Downshift (Driver Left +X) / Upshift (Driver Right -X) Rocker Paddles + Dual Clutch Paddles
  const shiftPaddleGeo = new THREE.BoxGeometry(0.056, 0.024, 0.0045);
  const clutchPaddleGeo = new THREE.BoxGeometry(0.052, 0.02, 0.004);
  disposables.push(shiftPaddleGeo, clutchPaddleGeo);

  const leftShiftPivot = new THREE.Group();
  leftShiftPivot.position.set(0.072, 0.016, 0.018);
  const leftShiftMesh = new THREE.Mesh(shiftPaddleGeo, carbonMat);
  leftShiftMesh.position.set(0.028, 0, 0.006);
  leftShiftMesh.rotation.y = -0.18;
  leftShiftPivot.add(leftShiftMesh);

  const rightShiftPivot = new THREE.Group();
  rightShiftPivot.position.set(-0.072, 0.016, 0.018);
  const rightShiftMesh = new THREE.Mesh(shiftPaddleGeo, carbonMat);
  rightShiftMesh.position.set(-0.028, 0, 0.006);
  rightShiftMesh.rotation.y = 0.18;
  rightShiftPivot.add(rightShiftMesh);

  for (const side of [-1, 1]) {
    const clutch = new THREE.Mesh(clutchPaddleGeo, titaniumMat);
    clutch.position.set(side * 0.095, -0.026, 0.022);
    clutch.rotation.y = -side * 0.16;
    steeringWheel.add(clutch);
  }
  steeringWheel.add(leftShiftPivot, rightShiftPivot);

  // Sculpted 3D Driver Gloved Hands & Forearms mounted directly on the steering wheel
  const glovesGroup = new THREE.Group();
  glovesGroup.name = 'DriverGloves';
  const leftHand = buildSculptedDriverHand(
    1,
    gloveMat,
    palmGripMat,
    carbonMat,
    suitMat,
    gloveAccentMat,
    disposables
  );
  const rightHand = buildSculptedDriverHand(
    -1,
    gloveMat,
    palmGripMat,
    carbonMat,
    suitMat,
    gloveAccentMat,
    disposables
  );
  glovesGroup.add(leftHand, rightHand);
  steeringWheel.add(glovesGroup);

  cockpitGroup.add(steeringWheel);

  // Dynamic paddle-click & side FIA status LED animation state
  let paddleAnimLeft = 0;
  let paddleAnimRight = 0;
  let lastGearSeen = 1;

  const triggerShiftPaddle = (dir: 1 | -1) => {
    if (dir > 0) paddleAnimRight = 1.0;
    else paddleAnimLeft = 1.0;
  };

  const updateTelemetry = (t: CockpitOledTelemetry, dt = 0.05, elapsed = 0) => {
    if (oledHandle) {
      oledHandle.update(t);
    }

    // Auto-detect gear changes so shift paddles click physically even if caller only updates telemetry
    if (t.gear > 0 && lastGearSeen > 0 && t.gear !== lastGearSeen) {
      triggerShiftPaddle(t.gear > lastGearSeen ? 1 : -1);
    }
    if (t.gear > 0) lastGearSeen = t.gear;

    // Smooth mechanical spring-return on carbon shift paddles (pull inward toward driver -Z)
    const decay = Math.min(1, dt * 14);
    paddleAnimLeft = Math.max(0, paddleAnimLeft - decay);
    paddleAnimRight = Math.max(0, paddleAnimRight - decay);
    leftShiftPivot.rotation.y = paddleAnimLeft * 0.34;
    rightShiftPivot.rotation.y = -paddleAnimRight * 0.34;

    // Drive Left 3 vertical FIA LEDs: DRS (green) / Off-track warning (amber) / Damage (red)
    const offTrack = Boolean(t.surface && t.surface !== 'asphalt');
    const blink = Math.sin(elapsed * 20) > 0;
    for (let i = 0; i < 3; i++) {
      const lm = leftFlagMats[i];
      if ((t.damage ?? 0) > 55 && blink) {
        lm.emissive.setHex(0xef4444);
        lm.emissiveIntensity = 3.2;
      } else if (offTrack) {
        lm.emissive.setHex(0xf59e0b);
        lm.emissiveIntensity = blink ? 2.8 : 0.6;
      } else if (t.drsActive) {
        lm.emissive.setHex(0x22c55e);
        lm.emissiveIntensity = 3.4;
      } else if (t.inDrsZone && i === 0) {
        lm.emissive.setHex(0xfacc15);
        lm.emissiveIntensity = 2.4;
      } else {
        lm.emissiveIntensity = 0;
      }

      // Right 3 vertical LEDs: ERS Overtake Boost (electric cyan) / High-heat Brake warning (red)
      const rm = rightFlagMats[i];
      if (t.ersActive) {
        rm.emissive.setHex(0x38bdf8);
        rm.emissiveIntensity = 3.4;
      } else if ((t.brakeGlow ?? 0) > 0.65 && i === 2) {
        rm.emissive.setHex(0xef4444);
        rm.emissiveIntensity = 2.6;
      } else if (t.ersBattery < 0.15 && i === 0 && blink) {
        rm.emissive.setHex(0xf59e0b);
        rm.emissiveIntensity = 2.2;
      } else {
        rm.emissiveIntensity = 0;
      }
    }
  };

  return {
    cockpitGroup,
    steeringWheel,
    rpmLedMats,
    updateTelemetry,
    triggerShiftPaddle,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
