import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarLivery } from './liveries';
import type { TireCompound } from './physics';
import type { CarSeriesSpec } from './carFactory';
import type { ProceduralTextureSet } from './textures';

const _bakePos = new THREE.Vector3();
const _bakeEuler = new THREE.Euler();
const _bakeQuat = new THREE.Quaternion();
const _bakeScale = new THREE.Vector3();
const _bakeMat = new THREE.Matrix4();
const _bakeColor = new THREE.Color();

function freezeStatic(obj: THREE.Object3D): void {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
}

/**
 * Clones a primitive geometry into a normalized non-indexed BufferGeometry with baked local transform
 * (and optional uniform vertex color) so multiple static cockpit sub-parts merge into 1 GPU draw call.
 */
function bakeGeometry(
  source: THREE.BufferGeometry,
  px = 0,
  py = 0,
  pz = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  keepUv = false,
  vertexColorHex?: number
): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  _bakePos.set(px, py, pz);
  _bakeEuler.set(rx, ry, rz, 'XYZ');
  _bakeQuat.setFromEuler(_bakeEuler);
  _bakeScale.set(sx, sy, sz);
  _bakeMat.compose(_bakePos, _bakeQuat, _bakeScale);
  g.applyMatrix4(_bakeMat);

  if (!g.attributes.normal) g.computeVertexNormals();
  const posAttr = g.attributes.position;

  // Normalize attribute sets so mergeGeometries never fails across mixed BufferGeometry types
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName === 'position' || attrName === 'normal') continue;
    if (attrName === 'uv' && keepUv) continue;
    g.deleteAttribute(attrName);
  }
  if (keepUv && !g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
  }
  if (vertexColorHex !== undefined) {
    _bakeColor.setHex(vertexColorHex);
    const colors = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      colors[i * 3] = _bakeColor.r;
      colors[i * 3 + 1] = _bakeColor.g;
      colors[i * 3 + 2] = _bakeColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return g;
}

function mergeBakedGeometries(
  parts: THREE.BufferGeometry[],
  disposables: Array<{ dispose: () => void }>
): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) {
    throw new Error('Failed to merge static cockpit BufferGeometries');
  }
  disposables.push(merged);
  return merged;
}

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
  brakeBias?: number;
  inPitLane?: boolean;
  pitLimiterActive?: boolean;
  pitStopTimer?: number;
  flagStatus?: 'green' | 'yellow' | 'blue' | 'black_white';
  drsDetectionArmed?: boolean;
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

  // Subtle metallic rotary dial tick rings around the 3 central dials (STRAT, DIFF, ENG at X = +0.044, 0, -0.044)
  const dialXs = [164, 256, 348];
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

  // Crisp button legends positioned directly above each 3D CNC button outside the OLED bezel
  const labels: Array<[number, number, string, string]> = [
    [39, 13, 'DRS', '#4ade80'],
    [76, 13, 'OVT', '#38bdf8'],
    [39, 67, 'PIT', '#facc15'],
    [76, 67, 'RAD', '#f8fafc'],
    [39, 123, 'BB-', '#fb923c'],
    [76, 123, '-1', '#cbd5e1'],
    [436, 13, 'N', '#f8fafc'],
    [473, 13, 'BOX', '#f87171'],
    [436, 67, 'STR', '#a78bfa'],
    [473, 67, 'DRK', '#38bdf8'],
    [436, 123, '+10', '#cbd5e1'],
    [473, 123, 'BB+', '#fb923c'],
  ];
  ctx.font = '900 12px ui-monospace, SFMono-Regular, monospace';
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
    const bbalStr = ((t.brakeBias ?? 0.56) * 100).toFixed(1);
    const pitStopTenth = Math.round(Math.max(0, t.pitStopTimer ?? 0) * 10);
    const flagStr = t.flagStatus ?? 'green';
    const sig = `${spd}|${gearStr}|${rpmBucket}|${ersPct}|${t.ersActive ? 1 : 0}|${drsState}|${t.tireCompound}|${tirePct}|${tempC}|${lapTenth}|${t.currentLap ?? 1}|${bbalStr}|${t.pitLimiterActive ? 1 : 0}|${pitStopTenth}|${flagStr}`;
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
      [224, 'BBAL', bbalStr, '#fb923c'],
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
    const compChar =
      t.tireCompound === 'soft'
        ? 'S'
        : t.tireCompound === 'medium'
        ? 'M'
        : t.tireCompound === 'inter'
        ? 'I'
        : t.tireCompound === 'wet'
        ? 'W'
        : 'H';
    const compHex =
      t.tireCompound === 'soft'
        ? '#ef4444'
        : t.tireCompound === 'medium'
        ? '#facc15'
        : t.tireCompound === 'inter'
        ? '#22c55e'
        : t.tireCompound === 'wet'
        ? '#0ea5e9'
        : '#f8fafc';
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
    ctx.strokeStyle = t.pitLimiterActive ? '#f59e0b' : t.rpmNorm > 0.93 ? '#38bdf8' : '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(190, 50, 132, 148);

    ctx.fillStyle = t.pitLimiterActive ? '#facc15' : t.rpmNorm > 0.93 ? '#38bdf8' : '#ffffff';
    ctx.font = '900 124px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gearStr, 256, 128);

    // ---- RIGHT COLUMN: PIT / FIA FLAG / DRS STATUS + LAP + LIVE TIMER ----
    if ((t.pitStopTimer ?? 0) > 0) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(340, 52, 154, 42);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`STOP ${(t.pitStopTimer ?? 0).toFixed(1)}s`, 417, 74);
    } else if (t.pitLimiterActive) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(340, 52, 154, 42);
      ctx.fillStyle = '#080c14';
      ctx.font = '900 23px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PIT LIM 80', 417, 74);
    } else if (flagStr === 'yellow') {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(340, 52, 154, 42);
      ctx.fillStyle = '#080c14';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('YLW FLAG', 417, 74);
    } else if (flagStr === 'blue') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(340, 52, 154, 42);
      ctx.fillStyle = '#020617';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BLUE FLAG', 417, 74);
    } else if (t.drsActive) {
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(340, 52, 154, 42);
      ctx.fillStyle = '#031308';
      ctx.font = '900 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DRS OPEN', 417, 74);
    } else if (t.inDrsZone || t.drsDetectionArmed) {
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

  // Batch static same-material glove geometry (palm + 4 proximal fingers + thumb base + wrist cuff -> 1 draw call)
  const gloveParts: THREE.BufferGeometry[] = [];
  const palmGripParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];

  const palmGeo = new THREE.CapsuleGeometry(0.024, 0.048, 5, 10);
  palmGeo.scale(0.88, 1.0, 1.18);
  gloveParts.push(bakeGeometry(palmGeo, side * 0.014, 0.0, -0.014, 0.18, side * 0.16, side * 0.1));
  palmGeo.dispose();

  const innerPalmGeo = new THREE.CapsuleGeometry(0.019, 0.042, 4, 8);
  palmGripParts.push(bakeGeometry(innerPalmGeo, -side * 0.002, -0.004, 0.002));
  innerPalmGeo.dispose();

  // Carbon-weave racing knuckle guard plate across the back of the glove (keeps UV for 3K carbon weave)
  const knuckleGeo = new THREE.BoxGeometry(0.014, 0.068, 0.026);
  const knuckle = new THREE.Mesh(knuckleGeo, knuckleCarbonMat);
  knuckle.position.set(side * 0.031, 0.002, 0.004);
  knuckle.rotation.y = side * 0.24;
  freezeStatic(knuckle);
  handGroup.add(knuckle);
  disposables.push(knuckleGeo);

  // Accent racing stripe + wrist cuff color band merged into 1 draw call
  const stripeGeo = new THREE.BoxGeometry(0.008, 0.056, 0.01);
  accentParts.push(bakeGeometry(stripeGeo, side * 0.035, 0.002, -0.016));
  stripeGeo.dispose();

  // 4 individually sculpted fingers curling naturally around the front of the wheel grip
  const fingerGeo = new THREE.CapsuleGeometry(0.0085, 0.026, 4, 8);
  fingerGeo.rotateX(Math.PI / 2);
  const tipGeo = new THREE.CapsuleGeometry(0.0078, 0.016, 4, 8);
  tipGeo.rotateZ(Math.PI / 2);
  for (let f = 0; f < 4; f++) {
    const fy = 0.026 - f * 0.0175;
    const fLenScale = f === 1 ? 1.08 : f === 3 ? 0.86 : 1.0;
    gloveParts.push(bakeGeometry(fingerGeo, side * 0.012, fy, 0.014, 0, -side * 0.36, 0, 1, 1, fLenScale));
    palmGripParts.push(bakeGeometry(tipGeo, -side * 0.008, fy, 0.025, 0, side * 0.18, 0));
  }
  fingerGeo.dispose();
  tipGeo.dispose();

  // Articulated curved thumb resting naturally on the upper thumb recess next to the rotary encoder
  const thumbBaseGeo = new THREE.CapsuleGeometry(0.0105, 0.026, 4, 8);
  thumbBaseGeo.rotateZ(Math.PI / 2);
  gloveParts.push(bakeGeometry(thumbBaseGeo, -side * 0.014, 0.034, -0.014, 0.22, -side * 0.32, -side * 0.25));
  thumbBaseGeo.dispose();

  const thumbTipGeo = new THREE.CapsuleGeometry(0.009, 0.018, 4, 8);
  thumbTipGeo.rotateZ(Math.PI / 2);
  palmGripParts.push(bakeGeometry(thumbTipGeo, -side * 0.032, 0.038, -0.016, 0.1, -side * 0.15, -side * 0.08));
  thumbTipGeo.dispose();

  // Fireproof Nomex wrist cuff + team colour band
  const cuffGeo = new THREE.CylinderGeometry(0.027, 0.031, 0.068, 10);
  cuffGeo.rotateX(Math.PI / 2);
  gloveParts.push(bakeGeometry(cuffGeo, side * 0.02, -0.024, -0.062, -0.22, -side * 0.16, 0));
  cuffGeo.dispose();

  const wristBandGeo = new THREE.CylinderGeometry(0.0285, 0.0295, 0.014, 10);
  wristBandGeo.rotateX(Math.PI / 2);
  accentParts.push(bakeGeometry(wristBandGeo, side * 0.021, -0.028, -0.072, -0.22, -side * 0.16, 0));
  wristBandGeo.dispose();

  const mergedGloveMesh = new THREE.Mesh(mergeBakedGeometries(gloveParts, disposables), gloveMat);
  const mergedPalmMesh = new THREE.Mesh(mergeBakedGeometries(palmGripParts, disposables), palmGripMat);
  const mergedAccentMesh = new THREE.Mesh(mergeBakedGeometries(accentParts, disposables), accentMat);
  freezeStatic(mergedGloveMesh);
  freezeStatic(mergedPalmMesh);
  freezeStatic(mergedAccentMesh);
  handGroup.add(mergedGloveMesh, mergedPalmMesh, mergedAccentMesh);

  // Sculpted curved racing suit forearm angling naturally downward toward the driver's elbows/shoulders
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.022, -0.032, -0.088),
    new THREE.Vector3(side * 0.056, -0.092, -0.21),
    new THREE.Vector3(side * 0.084, -0.168, -0.35),
  ]);
  const forearmGeo = new THREE.TubeGeometry(armCurve, 10, 0.034, 8, false);
  const forearm = new THREE.Mesh(forearmGeo, suitMat);
  freezeStatic(forearm);
  handGroup.add(forearm);
  disposables.push(forearmGeo);

  freezeStatic(handGroup);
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
  isSoftwareGl: boolean,
  textures?: ProceduralTextureSet
): RealisticCockpitRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const cockpitGroup = new THREE.Group();
  cockpitGroup.name = 'RealisticF1CockpitInterior';

  const sx = spec.bodyScale[0];
  const sy = spec.bodyScale[1];
  const sz = spec.bodyScale[2];

  // Shared high-realism cockpit materials with tactile Alcantara suede & Nomex weave normal maps
  const alcantaraMat = new THREE.MeshStandardMaterial({
    color: 0x14171d,
    roughness: 0.94,
    metalness: 0.02,
    normalMap: !isSoftwareGl && textures?.alcantaraNormal ? textures.alcantaraNormal : null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    envMapIntensity: 0.35,
  });
  const conforFoamMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    roughness: 0.9,
    metalness: 0.04,
    normalMap: !isSoftwareGl && textures?.alcantaraNormal ? textures.alcantaraNormal : null,
    normalScale: new THREE.Vector2(0.45, 0.45),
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
        opacity: 0.14,
        depthWrite: false,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xe2f0ff,
        roughness: 0.04,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        envMapIntensity: 2.1,
      });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: livery.helmetPrimary ?? livery.bodyColor,
    roughness: 0.78,
    metalness: 0.04,
    normalMap: !isSoftwareGl && textures?.nomexNormal ? textures.nomexNormal : null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    envMapIntensity: 0.6,
  });
  const palmGripMat = new THREE.MeshStandardMaterial({
    color: 0x101318,
    roughness: 0.92,
    metalness: 0.02,
    normalMap: !isSoftwareGl && textures?.alcantaraNormal ? textures.alcantaraNormal : null,
    normalScale: new THREE.Vector2(0.65, 0.65),
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: livery.bodyColor,
    roughness: 0.74,
    metalness: 0.06,
    normalMap: !isSoftwareGl && textures?.nomexNormal ? textures.nomexNormal : null,
    normalScale: new THREE.Vector2(0.75, 0.75),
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
  // 1. SURVIVAL CELL INTERIOR, FIA HEADREST COLLAR & MICRO-WINDSCREEN (Merged Static Batches)
  // =========================================================================
  const tubGroup = new THREE.Group();
  tubGroup.name = 'CockpitSurvivalCell';

  // Merge all static carbon survival-cell parts (left/right bolsters + bulkhead + steering column -> 1 draw call)
  const tubCarbonParts: THREE.BufferGeometry[] = [];
  const sideWallGeo = new THREE.BoxGeometry(0.035, 0.22, 0.88);
  const frontBulkheadGeo = new THREE.BoxGeometry(0.46, 0.24, 0.05);
  const columnGeo = new THREE.CylinderGeometry(0.017, 0.019, 0.24, 10);
  columnGeo.rotateX(Math.PI / 2);

  for (const side of [-1, 1] as const) {
    tubCarbonParts.push(
      bakeGeometry(sideWallGeo, side * 0.255 * sx, 0.47 * sy, 0.14 * sz, 0, 0, side * 0.08, 1, 1, 1, true)
    );
  }
  tubCarbonParts.push(bakeGeometry(frontBulkheadGeo, 0, 0.44 * sy, 0.56 * sz, 0, 0, 0, 1, 1, 1, true));
  tubCarbonParts.push(bakeGeometry(columnGeo, 0, 0.542 * sy, 0.48 * sz, 0.26, 0, 0, 1, 1, 1, true));
  sideWallGeo.dispose();
  frontBulkheadGeo.dispose();
  columnGeo.dispose();

  const tubCarbonMesh = new THREE.Mesh(mergeBakedGeometries(tubCarbonParts, disposables), carbonMat);
  freezeStatic(tubCarbonMesh);
  tubGroup.add(tubCarbonMesh);

  // Curved anti-glare matte carbon instrument cowl arching above the steering column forward of the wheel
  const dashCowlGeo = new THREE.CylinderGeometry(0.165, 0.175, 0.22, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  dashCowlGeo.rotateX(-Math.PI / 2);
  const dashCowl = new THREE.Mesh(dashCowlGeo, alcantaraMat);
  dashCowl.position.set(0, 0.405 * sy, 0.50 * sz);
  dashCowl.scale.set(sx, sy * 0.78, sz);
  freezeStatic(dashCowl);
  tubGroup.add(dashCowl);
  disposables.push(dashCowlGeo);

  // Sculpted FIA Energy-Absorbing U-Shaped Cockpit Headrest Padding (Confor-foam)
  const headrestCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.235 * sx, 0.615 * sy, 0.36 * sz),
    new THREE.Vector3(-0.245 * sx, 0.625 * sy, 0.08 * sz),
    new THREE.Vector3(-0.21 * sx, 0.645 * sy, -0.22 * sz),
    new THREE.Vector3(0, 0.665 * sy, -0.32 * sz),
    new THREE.Vector3(0.21 * sx, 0.645 * sy, -0.22 * sz),
    new THREE.Vector3(0.245 * sx, 0.625 * sy, 0.08 * sz),
    new THREE.Vector3(0.235 * sx, 0.615 * sy, 0.36 * sz),
  ]);
  const headrestGeo = new THREE.TubeGeometry(headrestCurve, 24, 0.036, 8, false);
  const headrestMesh = new THREE.Mesh(headrestGeo, conforFoamMat);
  freezeStatic(headrestMesh);
  tubGroup.add(headrestMesh);
  disposables.push(headrestGeo);

  // Merge 4 titanium quick-release headrest locking pins into 1 draw call
  const pinParts: THREE.BufferGeometry[] = [];
  const pinGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.016, 8);
  for (const side of [-1, 1]) {
    for (const pz of [0.22, 0.02]) {
      pinParts.push(bakeGeometry(pinGeo, side * 0.245 * sx, 0.652 * sy, pz * sz));
    }
  }
  pinGeo.dispose();
  const pinsMesh = new THREE.Mesh(mergeBakedGeometries(pinParts, disposables), titaniumMat);
  freezeStatic(pinsMesh);
  tubGroup.add(pinsMesh);

  // Iconic Curved Clear Polycarbonate Micro-Windscreen (Aero Lip) + 5 Merged Titanium Bolts
  const screenGeo = new THREE.CylinderGeometry(
    0.22 * sx,
    0.235 * sx,
    0.042 * sy,
    18,
    1,
    true,
    -0.88,
    1.76
  );
  const microWindscreen = new THREE.Mesh(screenGeo, visorGlassMat);
  microWindscreen.position.set(0, 0.592 * sy, 0.44 * sz);
  microWindscreen.rotation.x = -0.18;
  freezeStatic(microWindscreen);
  tubGroup.add(microWindscreen);
  disposables.push(screenGeo);

  const boltParts: THREE.BufferGeometry[] = [];
  const boltGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.009, 6);
  boltGeo.rotateX(Math.PI / 2);
  for (let b = -2; b <= 2; b++) {
    const ang = b * 0.34;
    boltParts.push(
      bakeGeometry(
        boltGeo,
        Math.sin(ang) * 0.228 * sx,
        0.576 * sy,
        (0.44 + Math.cos(ang) * 0.228) * sz,
        0,
        ang,
        0
      )
    );
  }
  boltGeo.dispose();
  const boltsMesh = new THREE.Mesh(mergeBakedGeometries(boltParts, disposables), cncAluminumMat);
  freezeStatic(boltsMesh);
  tubGroup.add(boltsMesh);

  // Left-side (+X) Coiled Driver Radio / Drink-Tube Umbilical Cord + Red Fire/Neutral Pull Ring
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const ang = t * Math.PI * 10;
    coilPts.push(
      new THREE.Vector3(
        (0.215 + Math.cos(ang) * 0.008) * sx,
        (0.51 + t * 0.065 + Math.sin(ang) * 0.007) * sy,
        (0.32 - t * 0.24) * sz
      )
    );
  }
  const coilGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 32, 0.0042, 6, false);
  const coilCable = new THREE.Mesh(coilGeo, cableMat);
  freezeStatic(coilCable);
  tubGroup.add(coilCable);
  disposables.push(coilGeo);

  // Crimson anodized cockpit Fire-Extinguisher / Neutral Safety T-Handle on driver's left inner wall (+X)
  const pullRingGeo = new THREE.TorusGeometry(0.015, 0.0036, 6, 12);
  const pullRing = new THREE.Mesh(pullRingGeo, crimsonAnodizedMat);
  pullRing.position.set(0.222 * sx, 0.565 * sy, 0.36 * sz);
  pullRing.rotation.y = -Math.PI * 0.42;
  freezeStatic(pullRing);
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
    freezeStatic(plaque);
    tubGroup.add(plaque);
    disposables.push(plaqueTex, plaqueGeo, plaqueMat);
  }

  // Twin Stainless-Steel L-Shaped Nosecone Pitot / Kiel Airspeed Sensor Array (5 parts merged -> 2 draw calls)
  const pitotGroup = new THREE.Group();
  pitotGroup.name = 'NoseconePitotArray';
  pitotGroup.position.set(0, 0.605 * sy, 0.92 * sz);

  const pitotStemGeo = new THREE.CylinderGeometry(0.003, 0.0045, 0.095, 6);
  const pitotRackGeo = new THREE.BoxGeometry(0.055, 0.006, 0.008);
  const pitotTiMesh = new THREE.Mesh(
    mergeBakedGeometries(
      [
        bakeGeometry(pitotStemGeo, 0, 0.045, 0, -0.18, 0, 0),
        bakeGeometry(pitotRackGeo, 0, 0.09, -0.008),
      ],
      disposables
    ),
    titaniumMat
  );
  pitotStemGeo.dispose();
  pitotRackGeo.dispose();

  const pitotTipGeo = new THREE.CylinderGeometry(0.0024, 0.0024, 0.082, 6);
  pitotTipGeo.rotateX(Math.PI / 2);
  const pitotAlMesh = new THREE.Mesh(
    mergeBakedGeometries(
      [
        bakeGeometry(pitotTipGeo, -0.022, 0.092, 0.032),
        bakeGeometry(pitotTipGeo, 0.022, 0.092, 0.032),
        bakeGeometry(pitotTipGeo, 0, 0.104, 0.038),
      ],
      disposables
    ),
    cncAluminumMat
  );
  pitotTipGeo.dispose();

  freezeStatic(pitotTiMesh);
  freezeStatic(pitotAlMesh);
  pitotGroup.add(pitotTiMesh, pitotAlMesh);
  freezeStatic(pitotGroup);
  tubGroup.add(pitotGroup);

  // Anodized Gold Quick-Release Collar
  const qrCollarGeo = new THREE.CylinderGeometry(0.027, 0.029, 0.034, 14);
  qrCollarGeo.rotateX(Math.PI / 2);
  const qrCollar = new THREE.Mesh(qrCollarGeo, anodizedGoldMat);
  qrCollar.position.set(0, 0.562 * sy, 0.405 * sz);
  qrCollar.rotation.x = 0.34;
  freezeStatic(qrCollar);
  tubGroup.add(qrCollar);
  disposables.push(qrCollarGeo);

  freezeStatic(tubGroup);
  cockpitGroup.add(tubGroup);

  // =========================================================================
  // 2. HYPER-DETAILED SCULPTED F1 BUTTERFLY STEERING WHEEL + GLOVED HANDS (Merged Static Hardware)
  // =========================================================================
  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'RealisticF1SteeringWheel';
  // Positioned in real F1 driver ergonomics (~41cm ahead) tilted +0.34 rad so -Z faceplate aims directly up at driver's eyes!
  steeringWheel.position.set(0, 0.576 * sy, 0.368 * sz);
  steeringWheel.rotation.x = 0.34;

  // Extruded woven-carbon butterfly chassis + upper glare hood brow merged into 1 carbon draw call (keeps UV)
  const bodyGeo = createButterflyWheelBodyGeometry();
  const browGeo = new THREE.BoxGeometry(0.185, 0.014, 0.028);
  const wheelCarbonMesh = new THREE.Mesh(
    mergeBakedGeometries(
      [
        bakeGeometry(bodyGeo, 0, 0, 0, 0, 0, 0, 1, 1, 1, true),
        bakeGeometry(browGeo, 0, 0.084, -0.018, 0.14, 0, 0, 1, 1, 1, true),
      ],
      disposables
    ),
    carbonMat
  );
  bodyGeo.dispose();
  browGeo.dispose();
  freezeStatic(wheelCarbonMesh);
  steeringWheel.add(wheelCarbonMesh);

  // Contoured Alcantara suede grips (left & right merged -> 1 draw call)
  const gripL = createErgonomicGripGeometry(-1);
  const gripR = createErgonomicGripGeometry(1);
  const gripsMesh = new THREE.Mesh(
    mergeBakedGeometries([bakeGeometry(gripL), bakeGeometry(gripR)], disposables),
    alcantaraMat
  );
  gripL.dispose();
  gripR.dispose();
  freezeStatic(gripsMesh);
  steeringWheel.add(gripsMesh);

  // Faceplate stencil decal with rotary tick marks & button legends (lit + subtle night backlight)
  const faceplateTex = createWheelFaceplateTexture();
  if (faceplateTex) {
    const fpGeo = new THREE.PlaneGeometry(0.245, 0.135);
    const fpMat = new THREE.MeshStandardMaterial({
      map: faceplateTex,
      emissive: 0xffffff,
      emissiveMap: faceplateTex,
      emissiveIntensity: 0.32,
      roughness: 0.55,
      metalness: 0.1,
      transparent: true,
      depthWrite: false,
    });
    const fpMesh = new THREE.Mesh(fpGeo, fpMat);
    fpMesh.position.set(0, -0.008, -0.0175);
    fpMesh.rotation.y = Math.PI;
    freezeStatic(fpMesh);
    steeringWheel.add(fpMesh);
    disposables.push(faceplateTex, fpGeo, fpMat);
  }

  // Recessed PCU-8D Live 512x256 OLED Display + Specular Glass Cover
  const oledHandle = createPcu8dOledDisplay(disposables);
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    roughness: 0.32,
    metalness: 0.72,
  });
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
  freezeStatic(oledMesh);
  steeringWheel.add(oledMesh);

  const glassCoverGeo = new THREE.PlaneGeometry(0.148, 0.075);
  const glassCover = new THREE.Mesh(glassCoverGeo, visorGlassMat);
  glassCover.position.set(0, 0.012, -0.0212);
  glassCover.rotation.y = Math.PI;
  freezeStatic(glassCover);
  steeringWheel.add(glassCover);
  disposables.push(bezelMat, oledGeo, oledFallbackMat, glassCoverGeo);

  // Merge OLED bezel + all 15 RPM LED sockets into 1 dark-anodized draw call!
  const bezelParts: THREE.BufferGeometry[] = [];
  const bezelGeo = new THREE.BoxGeometry(0.156, 0.082, 0.008);
  bezelParts.push(bakeGeometry(bezelGeo, 0, 0.012, -0.0155));
  bezelGeo.dispose();

  // 15 Physical 3D Curved-Brow Sequential RPM Shift LEDs sweeping LEFT (+X) -> RIGHT (-X)
  const rpmLedMats: THREE.MeshStandardMaterial[] = [];
  const rpmLedGeo = new THREE.SphereGeometry(0.0038, 6, 6);
  const rpmSocketGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.004, 8);
  rpmSocketGeo.rotateX(Math.PI / 2);
  disposables.push(rpmLedGeo);

  for (let i = 0; i < 15; i++) {
    const frac = (i - 7) / 7;
    const lx = -frac * 0.074;
    const ly = 0.068 - frac * frac * 0.006;
    const ledHex = i < 5 ? 0x22c55e : i < 10 ? 0xef4444 : 0x38bdf8;

    bezelParts.push(bakeGeometry(rpmSocketGeo, lx, ly, -0.018));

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
    freezeStatic(led);
    steeringWheel.add(led);
  }
  rpmSocketGeo.dispose();
  const bezelAndSocketsMesh = new THREE.Mesh(mergeBakedGeometries(bezelParts, disposables), bezelMat);
  freezeStatic(bezelAndSocketsMesh);
  steeringWheel.add(bezelAndSocketsMesh);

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
    freezeStatic(lLed);
    const rLed = new THREE.Mesh(flagLedGeo, rMat);
    rLed.position.set(-0.083, fy, -0.019);
    freezeStatic(rLed);
    steeringWheel.add(lLed, rLed);
  }

  // Merge all 12 color-coded CNC button caps into 1 vertex-colored draw call,
  // and merge all 12 aluminum shrouds + 3 rotary pointers into 1 CNC aluminum draw call!
  const btnCapParts: THREE.BufferGeometry[] = [];
  const wheelAlParts: THREE.BufferGeometry[] = [];

  const btnCapGeo = new THREE.CylinderGeometry(0.0058, 0.0062, 0.007, 10);
  btnCapGeo.rotateX(Math.PI / 2);
  const btnShroudGeo = new THREE.TorusGeometry(0.0072, 0.0014, 6, 10);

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
    btnCapParts.push(bakeGeometry(btnCapGeo, bx, by, -0.0195, 0, 0, 0, 1, 1, 1, false, bHex));
    wheelAlParts.push(bakeGeometry(btnShroudGeo, bx, by, -0.0182));
  }
  btnCapGeo.dispose();
  btnShroudGeo.dispose();

  const btnVertexMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.2,
  });
  disposables.push(btnVertexMat);
  const allButtonsMesh = new THREE.Mesh(mergeBakedGeometries(btnCapParts, disposables), btnVertexMat);
  freezeStatic(allButtonsMesh);
  steeringWheel.add(allButtonsMesh);

  // Merge all 3 central knurled metallic rotary switches into 1 vertex-colored metallic draw call!
  const rotaryParts: THREE.BufferGeometry[] = [];
  const rotaryBaseGeo = new THREE.CylinderGeometry(0.0125, 0.0135, 0.011, 12);
  rotaryBaseGeo.rotateX(Math.PI / 2);
  const rotaryPointerGeo = new THREE.BoxGeometry(0.0032, 0.013, 0.004);

  const rotarySpecs: Array<[number, number, number]> = [
    [0.044, -0.048, 0xef4444],
    [0, -0.048, 0xfacc15],
    [-0.044, -0.048, 0x38bdf8],
  ];
  for (let r = 0; r < rotarySpecs.length; r++) {
    const [rx, ry, rHex] = rotarySpecs[r];
    rotaryParts.push(bakeGeometry(rotaryBaseGeo, rx, ry, -0.02, 0, 0, 0, 1, 1, 1, false, rHex));
    wheelAlParts.push(bakeGeometry(rotaryPointerGeo, rx, ry + 0.002, -0.0255, 0, 0, -0.35 + r * 0.4));
  }
  rotaryBaseGeo.dispose();
  rotaryPointerGeo.dispose();

  const rotaryVertexMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.65,
  });
  disposables.push(rotaryVertexMat);
  const allRotariesMesh = new THREE.Mesh(mergeBakedGeometries(rotaryParts, disposables), rotaryVertexMat);
  const allWheelAlMesh = new THREE.Mesh(mergeBakedGeometries(wheelAlParts, disposables), cncAluminumMat);
  freezeStatic(allRotariesMesh);
  freezeStatic(allWheelAlMesh);
  steeringWheel.add(allRotariesMesh, allWheelAlMesh);

  // 2 Recessed Side Thumbwheel Encoders + Dual Titanium Clutch Paddles (merged titanium parts -> 1 draw call)
  const thumbWheelGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.007, 12);
  thumbWheelGeo.rotateZ(Math.PI / 2);
  const clutchPaddleGeo = new THREE.BoxGeometry(0.052, 0.02, 0.004);

  const leftThumbEncoder = new THREE.Mesh(thumbWheelGeo, anodizedGoldMat);
  leftThumbEncoder.position.set(0.118, 0.036, -0.016);
  freezeStatic(leftThumbEncoder);
  steeringWheel.add(leftThumbEncoder);
  disposables.push(thumbWheelGeo);

  const wheelTiParts: THREE.BufferGeometry[] = [
    bakeGeometry(thumbWheelGeo, -0.118, 0.036, -0.016),
    bakeGeometry(clutchPaddleGeo, -0.095, -0.026, 0.022, 0, 0.16, 0),
    bakeGeometry(clutchPaddleGeo, 0.095, -0.026, 0.022, 0, -0.16, 0),
  ];
  clutchPaddleGeo.dispose();
  const wheelTiMesh = new THREE.Mesh(mergeBakedGeometries(wheelTiParts, disposables), titaniumMat);
  freezeStatic(wheelTiMesh);
  steeringWheel.add(wheelTiMesh);

  // Rear Carbon-Fiber Magnetic Downshift (Driver Left +X) / Upshift (Driver Right -X) Rocker Paddles (Animated!)
  const shiftPaddleGeo = new THREE.BoxGeometry(0.056, 0.024, 0.0045);
  disposables.push(shiftPaddleGeo);

  const leftShiftPivot = new THREE.Group();
  leftShiftPivot.position.set(0.072, 0.016, 0.018);
  const leftShiftMesh = new THREE.Mesh(shiftPaddleGeo, carbonMat);
  leftShiftMesh.position.set(0.028, 0, 0.006);
  leftShiftMesh.rotation.y = -0.18;
  freezeStatic(leftShiftMesh);
  leftShiftPivot.add(leftShiftMesh);

  const rightShiftPivot = new THREE.Group();
  rightShiftPivot.position.set(-0.072, 0.016, 0.018);
  const rightShiftMesh = new THREE.Mesh(shiftPaddleGeo, carbonMat);
  rightShiftMesh.position.set(-0.028, 0, 0.006);
  rightShiftMesh.rotation.y = 0.18;
  freezeStatic(rightShiftMesh);
  rightShiftPivot.add(rightShiftMesh);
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
  freezeStatic(glovesGroup);
  steeringWheel.add(glovesGroup);

  cockpitGroup.add(steeringWheel);
  freezeStatic(cockpitGroup);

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

    // Drive Left & Right 3 vertical FIA LEDs: Yellow/Blue Marshal Flags, Pit Limiter, DRS, ERS, Off-track & Damage
    const offTrack = Boolean(t.surface && t.surface !== 'asphalt');
    const blink = Math.sin(elapsed * 20) > 0;
    const isYellowFlag = t.flagStatus === 'yellow';
    const isBlueFlag = t.flagStatus === 'blue';
    for (let i = 0; i < 3; i++) {
      const lm = leftFlagMats[i];
      if (isYellowFlag) {
        lm.emissive.setHex(0xfacc15);
        lm.emissiveIntensity = blink ? 3.8 : 0.4;
      } else if (isBlueFlag) {
        lm.emissive.setHex(0x38bdf8);
        lm.emissiveIntensity = blink ? 3.6 : 0.4;
      } else if (t.pitLimiterActive) {
        lm.emissive.setHex(0xf59e0b);
        lm.emissiveIntensity = (i % 2 === 0 ? blink : !blink) ? 3.4 : 0.2;
      } else if ((t.damage ?? 0) > 55 && blink) {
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

      // Right 3 vertical LEDs: Yellow/Blue Marshal Flags, Pit Limiter, ERS Overtake Boost, Brake warning
      const rm = rightFlagMats[i];
      if (isYellowFlag) {
        rm.emissive.setHex(0xfacc15);
        rm.emissiveIntensity = blink ? 3.8 : 0.4;
      } else if (isBlueFlag) {
        rm.emissive.setHex(0x38bdf8);
        rm.emissiveIntensity = blink ? 3.6 : 0.4;
      } else if (t.pitLimiterActive) {
        rm.emissive.setHex(0xf59e0b);
        rm.emissiveIntensity = (i % 2 === 1 ? blink : !blink) ? 3.4 : 0.2;
      } else if (t.ersActive) {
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
