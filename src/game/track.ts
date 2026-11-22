import rawTrackData from './trackData.generated.json';
import { DEFAULT_TRACK_SLUG, getTrackCatalogEntry } from './tracksCatalog';

export interface TrackSample {
  u: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  curv: number;
  racingOffset: number;
  /** Lateral banking / camber angle in radians (>0 right edge higher, <0 left edge higher) */
  bank?: number;
  /** Left-edge kerb style: 0=none, 1=flat, 2=sawtooth, 3=sausage apex */
  kerbL?: number;
  /** Right-edge kerb style: 0=none, 1=flat, 2=sawtooth, 3=sausage apex */
  kerbR?: number;
}

export type RunoffStyle = 'gravel' | 'fia_blue' | 'fia_red' | 'fia_teal' | 'street_concrete';

export interface CornerMarker {
  u: number;
  name: string;
}

export interface BrakingBoard {
  u: number;
  side: number;
  label: string;
}

export interface PitSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
}

export interface DrsZone {
  name?: string;
  detectionU?: number;
  startU: number;
  endU: number;
}

export interface TrackData {
  slug?: string;
  round?: number;
  grandPrix?: string;
  circuitName: string;
  city?: string;
  country?: string;
  lengthKm?: number;
  laps?: number;
  trackLength: number;
  halfWidth: number;
  kerbOuter: number;
  barrierOffset: number;
  /** Regional painted kerb stripe palette (2 or 3 hex colors) */
  kerbColors?: string[];
  /** Circuit run-off surface theme (classic gravel trap, FIA painted high-friction stripes, or street concrete) */
  runoffStyle?: RunoffStyle;
  /** Official Sector 1 end u and Sector 2 end u */
  sectors?: [number, number];
  sampleCount: number;
  startLineU?: number;
  pitEntryU?: number;
  pitExitU?: number;
  isPlaceholder?: boolean;
  corners: CornerMarker[];
  drsZones?: DrsZone[];
  brakingBoards: BrakingBoard[];
  pitLane: PitSample[];
  samples: TrackSample[];
}

export const TRACK: TrackData = rawTrackData as TrackData;
export const SAMPLES = TRACK.samples;
export const NSEG = SAMPLES.length;
export const TRACK_LEN = TRACK.trackLength;

export type SurfaceType = 'asphalt' | 'kerb' | 'gravel' | 'grass';

export interface SamplePoint {
  u: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  curv: number;
  racingOffset: number;
  bank?: number;
  kerbL?: number;
  kerbR?: number;
}

export interface TrackBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  span: number;
}

export function wrapU(u: number): number {
  const m = u % 1;
  return m < 0 ? m + 1 : m;
}

export interface SurfaceLookupResult {
  idx: number;
  sample: TrackSample;
  lateral: number;
  surface: SurfaceType;
  grip: number;
}

export function sampleAtInto(
  u: number,
  track: TrackData,
  out: SamplePoint
): SamplePoint {
  const samples = track.samples;
  const n = samples.length;
  const uw = wrapU(u);
  const f = uw * n;
  const fl = Math.floor(f);
  const i0 = fl % n;
  const i1 = i0 + 1 < n ? i0 + 1 : 0;
  const t = f - fl;
  const a = samples[i0];
  const b = samples[i1];

  const tx = a.tx + (b.tx - a.tx) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const tLen = Math.hypot(tx, tz) || 1;
  const ntx = tx / tLen;
  const ntz = tz / tLen;

  out.u = uw;
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.tx = ntx;
  out.tz = ntz;
  out.rx = -ntz;
  out.rz = ntx;
  out.curv = a.curv + (b.curv - a.curv) * t;
  out.racingOffset = a.racingOffset + (b.racingOffset - a.racingOffset) * t;
  const ba = a.bank ?? 0;
  const bb = b.bank ?? 0;
  out.bank = ba + (bb - ba) * t;
  out.kerbL = t < 0.5 ? a.kerbL ?? 0 : b.kerbL ?? 0;
  out.kerbR = t < 0.5 ? a.kerbR ?? 0 : b.kerbR ?? 0;
  return out;
}

export function sampleAt(u: number, track: TrackData = TRACK): SamplePoint {
  return sampleAtInto(u, track, {
    u: 0,
    x: 0,
    y: 0,
    z: 0,
    tx: 0,
    tz: 1,
    rx: -1,
    rz: 0,
    curv: 0,
    racingOffset: 0,
    bank: 0,
    kerbL: 0,
    kerbR: 0,
  });
}

export function elevationAtU(u: number, track: TrackData): number {
  const samples = track.samples;
  const n = samples.length;
  const uw = wrapU(u);
  const f = uw * n;
  const fl = Math.floor(f);
  const i0 = fl % n;
  const i1 = i0 + 1 < n ? i0 + 1 : 0;
  const t = f - fl;
  return samples[i0].y + (samples[i1].y - samples[i0].y) * t;
}

/**
 * Returns smoothly interpolated lateral banking angle (radians) at track parameter u.
 */
export function bankAngleAtU(u: number, track: TrackData = TRACK): number {
  const samples = track.samples;
  const n = samples.length;
  if (n < 2) return 0;
  const uw = wrapU(u);
  const f = uw * n;
  const fl = Math.floor(f);
  const i0 = fl % n;
  const i1 = i0 + 1 < n ? i0 + 1 : 0;
  const t = f - fl;
  const b0 = samples[i0].bank ?? 0;
  const b1 = samples[i1].bank ?? 0;
  return b0 + (b1 - b0) * t;
}

/**
 * Smoothly subdivides a track's 440 centerline samples by `factor` (e.g. 2x -> 880)
 * using Catmull-Rom interpolation for ultra-smooth 3D road, kerb, and barrier geometry
 * without altering the core 440-sample physics/JSON array.
 */
export function subdivideTrackSamples(track: TrackData, factor = 2): TrackSample[] {
  const src = track.samples;
  const n = src.length;
  const mult = Math.max(1, Math.min(4, Math.round(factor)));
  if (mult === 1 || n < 4) return src;

  const total = n * mult;
  const out: TrackSample[] = new Array(total);
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
  };

  for (let i = 0; i < n; i++) {
    const p0 = src[(i - 1 + n) % n];
    const p1 = src[i];
    const p2 = src[(i + 1) % n];
    const p3 = src[(i + 2) % n];

    for (let k = 0; k < mult; k++) {
      const idx = i * mult + k;
      if (k === 0) {
        out[idx] = p1;
        continue;
      }
      const t = k / mult;
      const x = cr(p0.x, p1.x, p2.x, p3.x, t);
      const y = cr(p0.y, p1.y, p2.y, p3.y, t);
      const z = cr(p0.z, p1.z, p2.z, p3.z, t);
      const bank = cr(p0.bank ?? 0, p1.bank ?? 0, p2.bank ?? 0, p3.bank ?? 0, t);
      out[idx] = {
        u: idx / total,
        x,
        y,
        z,
        tx: p1.tx,
        tz: p1.tz,
        rx: p1.rx,
        rz: p1.rz,
        curv: p1.curv + (p2.curv - p1.curv) * t,
        racingOffset: p1.racingOffset + (p2.racingOffset - p1.racingOffset) * t,
        bank,
        kerbL: t < 0.5 ? p1.kerbL ?? 0 : p2.kerbL ?? 0,
        kerbR: t < 0.5 ? p1.kerbR ?? 0 : p2.kerbR ?? 0,
      };
    }
  }

  // Recompute smooth unit tangents and right normals on the subdivided ring
  for (let i = 0; i < total; i++) {
    const prev = out[(i - 1 + total) % total];
    const next = out[(i + 1) % total];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    if (i % mult !== 0) {
      out[i].tx = tx;
      out[i].tz = tz;
      out[i].rx = -tz;
      out[i].rz = tx;
    }
  }
  return out;
}

/**
 * Returns local track longitudinal slope (dy / ds, approx sin(grade)) at sample index.
 * Positive = uphill (e.g., Spa Raidillon / COTA Turn 1), Negative = downhill.
 */
export function elevationSlopeAt(idx: number, track: TrackData): number {
  const samples = track.samples;
  const n = samples.length;
  if (n < 3) return 0;
  const safeIdx = ((Math.floor(idx) % n) + n) % n;
  const iPrev = safeIdx > 0 ? safeIdx - 1 : n - 1;
  const iNext = safeIdx + 1 < n ? safeIdx + 1 : 0;
  const dy = samples[iNext].y - samples[iPrev].y;
  const ds = (2 * track.trackLength) / n;
  if (ds <= 0.1) return 0;
  return Math.max(-0.22, Math.min(0.22, dy / ds));
}

export function nearestSampleIndex(
  x: number,
  z: number,
  hintIdx?: number,
  track: TrackData = TRACK
): number {
  const samples = track.samples;
  const n = samples.length;
  let best = 0;
  let bestDistSq = Infinity;

  if (hintIdx !== undefined && hintIdx >= 0) {
    const normHint = ((hintIdx % n) + n) % n;

    // Fast path: car moves <1 sample per substep, so check tight [-3..+3] neighborhood first
    let bestOffset = 0;
    for (let k = -3; k <= 3; k++) {
      const idx = (normHint + k + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = idx;
        bestOffset = k;
      }
    }
    if (bestOffset > -3 && bestOffset < 3 && bestDistSq < 18 * 18) {
      return best;
    }

    // Medium local neighborhood fallback
    for (let k = -24; k <= 24; k++) {
      if (k >= -3 && k <= 3) continue;
      const idx = (normHint + k + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = idx;
      }
    }
    if (bestDistSq < 25 * 25) {
      return best;
    }
  }

  bestDistSq = Infinity;
  for (let i = 0; i < n; i += 6) {
    const s = samples[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = i;
    }
  }
  const coarseBest = best;
  for (let k = -6; k <= 6; k++) {
    const idx = (coarseBest + k + n) % n;
    const s = samples[idx];
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = idx;
    }
  }
  return best;
}

export function cornerNameAt(u: number, track: TrackData = TRACK): string {
  const uw = wrapU(u);
  let name = track.corners[0]?.name ?? 'MAIN STRAIGHT';
  for (let i = 0; i < track.corners.length; i++) {
    if (uw >= track.corners[i].u) {
      name = track.corners[i].name;
    }
  }
  return name;
}

export function curvatureAt(u: number, track: TrackData = TRACK): number {
  const uw = wrapU(u);
  const samples = track.samples;
  const idx = Math.floor(uw * samples.length) % samples.length;
  return Math.abs(samples[idx].curv);
}

export function getSurfaceAtInto(
  x: number,
  z: number,
  hintIdx: number | undefined,
  track: TrackData,
  out: SurfaceLookupResult
): SurfaceLookupResult {
  const idx = nearestSampleIndex(x, z, hintIdx, track);
  const sample = track.samples[idx];
  const dx = x - sample.x;
  const dz = z - sample.z;
  const lateral = dx * sample.rx + dz * sample.rz;
  const absLat = Math.abs(lateral);

  let surface: SurfaceType = 'asphalt';
  let grip = 1.56;
  if (absLat > track.halfWidth && absLat <= track.kerbOuter) {
    surface = 'kerb';
    grip = 1.32;
  } else if (absLat > track.kerbOuter && absLat <= track.barrierOffset - 1.2) {
    surface = 'gravel';
    grip = 0.64;
  } else if (absLat > track.barrierOffset - 1.2) {
    surface = 'grass';
    grip = 0.50;
  }

  out.idx = idx;
  out.sample = sample;
  out.lateral = lateral;
  out.surface = surface;
  out.grip = grip;
  return out;
}

export function getSurfaceAt(
  x: number,
  z: number,
  hintIdx?: number,
  track: TrackData = TRACK
): SurfaceLookupResult {
  return getSurfaceAtInto(x, z, hintIdx, track, {
    idx: 0,
    sample: track.samples[0],
    lateral: 0,
    surface: 'asphalt',
    grip: 1.56,
  });
}

export function getTrackBounds(track: TrackData): TrackBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < track.samples.length; i++) {
    const s = track.samples[i];
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }

  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
    span: Math.max(spanX, spanZ),
  };
}

export interface GridSlotSpec {
  distOffset: number;
  lateralOffset: number;
}

export const GRID_SLOTS: GridSlotSpec[] = [
  { distOffset: -11, lateralOffset: -2.6 },
  { distOffset: -19, lateralOffset: 2.6 },
  { distOffset: -27, lateralOffset: -2.6 },
  { distOffset: -35, lateralOffset: 2.6 },
  { distOffset: -43, lateralOffset: -2.6 },
  { distOffset: -51, lateralOffset: 2.6 },
];

export interface ShowcaseSpot {
  id: string;
  label: string;
  u: number;
}

function titleCaseCorner(name: string): string {
  return name
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

export function getShowcaseSpotsForTrack(track: TrackData): ShowcaseSpot[] {
  const startU = wrapU((track.startLineU ?? 0) - 0.004);
  const spots: ShowcaseSpot[] = [{ id: 'grid', label: 'Start', u: startU }];

  const nonZeroCorners = track.corners.filter((c) => c.u > 0.03 && c.u < 0.96);
  const picks = nonZeroCorners.length <= 4
    ? nonZeroCorners
    : [
        nonZeroCorners[0],
        nonZeroCorners[Math.floor(nonZeroCorners.length * 0.35)],
        nonZeroCorners[Math.floor(nonZeroCorners.length * 0.68)],
        nonZeroCorners[nonZeroCorners.length - 1],
      ];

  picks.forEach((c, idx) => {
    spots.push({
      id: `corner-${idx}`,
      label: titleCaseCorner(c.name),
      u: c.u,
    });
  });

  return spots;
}

export const SHOWCASE_SPOTS: ShowcaseSpot[] = getShowcaseSpotsForTrack(TRACK);

/**
 * Normalizes any Phase 1 drop-in JSON into a complete TrackData structure,
 * computing tangents, normals, curvatures, or pitLane if omitted.
 */
export function normalizeTrackData(rawInput: Partial<TrackData>, slug: string): TrackData {
  const meta = getTrackCatalogEntry(slug);
  const rawSamples = rawInput.samples ?? [];
  const n = rawSamples.length;
  if (n < 12) {
    throw new Error(`Track "${slug}" has insufficient centerline samples (${n})`);
  }

  let computedLen = 0;
  const samples: TrackSample[] = rawSamples.map((pt, i) => {
    const prev = rawSamples[(i - 2 + n) % n];
    const next = rawSamples[(i + 2) % n];
    const nextAdj = rawSamples[(i + 1) % n];
    computedLen += Math.hypot(nextAdj.x - pt.x, nextAdj.z - pt.z);

    let tx = pt.tx;
    let tz = pt.tz;
    if (tx === undefined || tz === undefined) {
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      tx = dx / len;
      tz = dz / len;
    }
    const rx = pt.rx ?? -tz;
    const rz = pt.rz ?? tx;
    return {
      u: pt.u ?? i / n,
      x: pt.x,
      y: pt.y ?? 0,
      z: pt.z,
      tx,
      tz,
      rx,
      rz,
      curv: pt.curv ?? 0,
      racingOffset: pt.racingOffset ?? 0,
      bank: pt.bank ?? 0,
      kerbL: pt.kerbL ?? 0,
      kerbR: pt.kerbR ?? 0,
    };
  });

  const baseTrack: TrackData = {
    slug: rawInput.slug ?? slug,
    round: rawInput.round ?? meta.round,
    grandPrix: rawInput.grandPrix ?? meta.grandPrix,
    circuitName: rawInput.circuitName ?? meta.circuitName,
    city: rawInput.city ?? meta.city,
    country: rawInput.country ?? meta.country,
    lengthKm: rawInput.lengthKm ?? meta.lengthKm,
    laps: rawInput.laps ?? meta.laps,
    trackLength: rawInput.trackLength ?? Math.round(computedLen * 10) / 10,
    halfWidth: rawInput.halfWidth ?? 8.0,
    kerbOuter: rawInput.kerbOuter ?? 9.6,
    barrierOffset: rawInput.barrierOffset ?? 13.6,
    kerbColors: rawInput.kerbColors ?? ['#dc2626', '#f8fafc'],
    runoffStyle: rawInput.runoffStyle ?? 'gravel',
    sectors: rawInput.sectors ?? [0.33, 0.67],
    sampleCount: samples.length,
    startLineU: rawInput.startLineU ?? 0,
    pitEntryU: rawInput.pitEntryU ?? 0.945,
    pitExitU: rawInput.pitExitU ?? 0.055,
    isPlaceholder: rawInput.isPlaceholder ?? true,
    corners: rawInput.corners?.length ? rawInput.corners : [{ u: 0, name: 'MAIN STRAIGHT' }],
    drsZones: rawInput.drsZones ?? [{ name: 'DRS Zone 1', startU: 0.01, endU: 0.1 }],
    brakingBoards: rawInput.brakingBoards ?? [],
    pitLane: rawInput.pitLane ?? [],
    samples,
  };

  if (baseTrack.pitLane.length === 0) {
    const pitEntry = baseTrack.pitEntryU ?? 0.945;
    const pitExit = baseTrack.pitExitU ?? 0.055;
    const span = pitExit >= pitEntry ? pitExit - pitEntry : 1 - pitEntry + pitExit;
    const steps = 40;
    const generatedPit: PitSample[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const s = sampleAt(wrapU(pitEntry + t * span), baseTrack);
      const blend = t < 0.2 ? t / 0.2 : t > 0.8 ? (1 - t) / 0.2 : 1;
      const lat = 18.5 * (blend * blend * (3 - 2 * blend));
      generatedPit.push({
        x: s.x + s.rx * lat,
        y: s.y,
        z: s.z + s.rz * lat,
        tx: s.tx,
        tz: s.tz,
        rx: s.rx,
        rz: s.rz,
      });
    }
    baseTrack.pitLane = generatedPit;
  }

  return baseTrack;
}

const trackCache = new Map<string, TrackData>([[DEFAULT_TRACK_SLUG, TRACK]]);

export async function fetchTrackData(slug: string): Promise<TrackData> {
  const cached = trackCache.get(slug);
  if (cached) return cached;

  const res = await fetch(`/assets/tracks/${encodeURIComponent(slug)}.json`);
  if (!res.ok) {
    throw new Error(`Failed to load track data for "${slug}" (HTTP ${res.status})`);
  }
  const raw = (await res.json()) as Partial<TrackData>;
  const normalized = normalizeTrackData(raw, slug);
  trackCache.set(slug, normalized);
  return normalized;
}
