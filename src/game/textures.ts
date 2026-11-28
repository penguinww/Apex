import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/**
 * Converts a grayscale height canvas into a crisp tileable tangent-space Normal Map
 * using a wrapping 3x3 Sobel filter.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  aniso: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [nc, nx] = makeCanvas(w, h);
  const dstImg = nx.createImageData(w, h);
  const dst = dstImg.data;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  nx.putImageData(dstImg, 0, 0);
  const tex = new THREE.CanvasTexture(nc);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = aniso;
  return tex;
}

export interface ProceduralTextureSet {
  asphaltAlbedo: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  grassAlbedo: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  sandAlbedo: THREE.CanvasTexture;
  urbanPlazaAlbedo: THREE.CanvasTexture;
  kerbAlbedo: THREE.CanvasTexture;
  kerbBump: THREE.CanvasTexture;
  kerbNormal: THREE.CanvasTexture;
  gravelAlbedo: THREE.CanvasTexture;
  checkerAlbedo: THREE.CanvasTexture;
  carbonAlbedo: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  carbonNormal: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  tireBump: THREE.CanvasTexture;
  tireNormal: THREE.CanvasTexture;
  tireRoughness: THREE.CanvasTexture;
  brakeRotorAlbedo: THREE.CanvasTexture;
  brakeRotorNormal: THREE.CanvasTexture;
  alcantaraNormal: THREE.CanvasTexture;
  nomexNormal: THREE.CanvasTexture;
  wallAlbedo: THREE.CanvasTexture;
  streetWallAlbedo: THREE.CanvasTexture;
  buildingDayAlbedo: THREE.CanvasTexture;
  buildingNightAlbedo: THREE.CanvasTexture;
  pitFacadeAlbedo: THREE.CanvasTexture;
  concreteAlbedo: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  foliageAlbedo: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  crowdAlbedo: THREE.CanvasTexture;
  sponsorAlbedo: THREE.CanvasTexture;
  paddockSponsorBanner: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  lightHalo: THREE.CanvasTexture;
  dispose: () => void;
}

function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Procedural toolkit: tileable value-noise / fbm, cellular (worley) grids,
// pre-baked low-frequency fields and a per-pixel painter.
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** Fast deterministic integer-lattice hash -> [0,1). */
function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Periodic smooth value noise on a (px x py) lattice. */
function vnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ax = ((x0 % px) + px) % px;
  const ay = ((y0 % py) + py) % py;
  const bx = (ax + 1) % px;
  const by = (ay + 1) % py;
  const a = hash2(ax, ay, seed);
  const b = hash2(bx, ay, seed);
  const c = hash2(ax, by, seed);
  const d = hash2(bx, by, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Tileable fractal Brownian motion; u,v in [0,1), base lattice (fx x fy). Returns ~[0,1]. */
function fbm(u: number, v: number, fx: number, fy: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = fx;
  let py = fy;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u * px, v * py, px, py, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

interface Field {
  w: number;
  h: number;
  d: Float32Array;
}

/** Pre-bakes a (tileable) scalar field on a coarse grid for cheap bilinear lookup. */
function makeField(w: number, h: number, fn: (u: number, v: number) => number): Field {
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      d[y * w + x] = fn((x + 0.5) / w, (y + 0.5) / h);
    }
  }
  return { w, h, d };
}

function sampleField(f: Field, u: number, v: number): number {
  const x = u * f.w - 0.5;
  const y = v * f.h - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const xa = ((x0 % f.w) + f.w) % f.w;
  const ya = ((y0 % f.h) + f.h) % f.h;
  const xb = (xa + 1) % f.w;
  const yb = (ya + 1) % f.h;
  const a = f.d[ya * f.w + xa];
  const b = f.d[ya * f.w + xb];
  const c = f.d[yb * f.w + xa];
  const d = f.d[yb * f.w + xb];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

interface CellHit {
  d1: number;
  d2: number;
  id: number;
  dx: number;
  dy: number;
}

/** Tileable jittered cellular grid (worley) with pre-baked feature points. */
class CellGrid {
  private readonly ox: Float32Array;
  private readonly oy: Float32Array;
  private readonly ids: Float32Array;
  constructor(
    private readonly n: number,
    seed: number,
    jitter = 0.8
  ) {
    this.ox = new Float32Array(n * n);
    this.oy = new Float32Array(n * n);
    this.ids = new Float32Array(n * n);
    for (let gy = 0; gy < n; gy++) {
      for (let gx = 0; gx < n; gx++) {
        const i = gy * n + gx;
        this.ox[i] = 0.5 + (hash2(gx, gy, seed) - 0.5) * jitter;
        this.oy[i] = 0.5 + (hash2(gx, gy, seed + 101) - 0.5) * jitter;
        this.ids[i] = hash2(gx, gy, seed + 7);
      }
    }
  }
  query(u: number, v: number, out: CellHit): void {
    const n = this.n;
    const x = u * n;
    const y = v * n;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let d1 = 9;
    let d2 = 9;
    let bi = 0;
    let bdx = 0;
    let bdy = 0;
    for (let j = -1; j <= 1; j++) {
      const gy = cy + j;
      const wy = gy < 0 ? gy + n : gy >= n ? gy - n : gy;
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i;
        const wx = gx < 0 ? gx + n : gx >= n ? gx - n : gx;
        const idx = wy * n + wx;
        const dx = x - (gx + this.ox[idx]);
        const dy = y - (gy + this.oy[idx]);
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          bi = idx;
          bdx = dx;
          bdy = dy;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    out.d1 = Math.sqrt(d1);
    out.d2 = Math.sqrt(d2);
    out.id = this.ids[bi];
    out.dx = bdx;
    out.dy = bdy;
  }
}

function newHit(): CellHit {
  return { d1: 0, d2: 0, id: 0, dx: 0, dy: 0 };
}

type Px = [number, number, number, number];

/** Per-pixel painter: fn writes RGBA (0-255, auto clamped) into `o` (alpha defaults to 255). */
function paintCanvas(
  w: number,
  h: number,
  fn: (u: number, v: number, x: number, y: number, o: Px) => void
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const [c, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const o: Px = [0, 0, 0, 255];
  let i = 0;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      o[3] = 255;
      fn((x + 0.5) / w, v, x, y, o);
      d[i] = o[0];
      d[i + 1] = o[1];
      d[i + 2] = o[2];
      d[i + 3] = o[3];
      i += 4;
    }
  }
  ctx.putImageData(img, 0, 0);
  return [c, ctx];
}

/** Paints a grayscale height value (0-1) per pixel. */
function paintHeight(
  w: number,
  h: number,
  fn: (u: number, v: number, x: number, y: number) => number
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  return paintCanvas(w, h, (u, v, x, y, o) => {
    const g = fn(u, v, x, y) * 255;
    o[0] = g;
    o[1] = g;
    o[2] = g;
  });
}

/** Offsets needed to draw a shape wrapped across a tile border. */
function wrapOffsets(p: number, size: number, margin: number): number[] {
  if (p < margin) return [0, size];
  if (p > size - margin) return [0, -size];
  return [0];
}

function drawWrapped(
  w: number,
  h: number,
  x: number,
  y: number,
  margin: number,
  draw: (ox: number, oy: number) => void
): void {
  for (const ox of wrapOffsets(x, w, margin)) {
    for (const oy of wrapOffsets(y, h, margin)) {
      draw(ox, oy);
    }
  }
}

function configureTex(
  tex: THREE.CanvasTexture,
  aniso: number,
  opts: { srgb?: boolean; repeat?: [number, number]; wrap?: boolean } = {}
): THREE.CanvasTexture {
  if (opts.wrap) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  if (opts.srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

export function createDynamicGantryBanner(
  circuitName: string,
  city: string,
  isNight: boolean
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(2048, 256);

  // Vibrant royal-blue LED panel (daylight) / deep electric navy (night)
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (isNight) {
    grad.addColorStop(0, '#0a1b44');
    grad.addColorStop(0.5, '#173577');
    grad.addColorStop(1, '#0a1b44');
  } else {
    grad.addColorStop(0, '#1747a8');
    grad.addColorStop(0.5, '#2f6fe0');
    grad.addColorStop(1, '#1747a8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 256);

  // Diagonal speed-sheen sweeps
  for (let i = 0; i < 9; i++) {
    const sx = -200 + i * 270;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.035)';
    ctx.beginPath();
    ctx.moveTo(sx, 256);
    ctx.lineTo(sx + 90, 256);
    ctx.lineTo(sx + 260, 0);
    ctx.lineTo(sx + 170, 0);
    ctx.closePath();
    ctx.fill();
  }

  // LED dot-matrix backing
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 26; y < 232; y += 8) {
    for (let x = 44; x < 2004; x += 8) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  // Frame: team-red (day) / cyan (night) with warm aluminium inner trim
  ctx.fillStyle = isNight ? '#22d3ee' : '#ff2a1a';
  ctx.fillRect(0, 0, 2048, 20);
  ctx.fillRect(0, 236, 2048, 20);
  ctx.fillRect(0, 0, 36, 256);
  ctx.fillRect(2012, 0, 36, 256);

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(36, 20, 1976, 4);
  ctx.fillRect(36, 232, 1976, 4);

  // Chequered corner motif
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 === 0 ? '#ffffff' : '#0b1220';
      ctx.fillRect(48 + i * 14, 36 + j * 14, 14, 14);
      ctx.fillRect(2048 - 48 - (i + 1) * 14, 36 + j * 14, 14, 14);
    }
  }

  ctx.font = 'italic 900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,10,40,0.55)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#ffffff';
  const label = `${circuitName.toUpperCase()}  ·  ${city.toUpperCase()}`;
  ctx.fillText(label.slice(0, 44), 1024, 114);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.font = 'bold 34px sans-serif';
  ctx.fillStyle = isNight ? '#7dd3fc' : '#ffe27a';
  ctx.fillText('APEX GP WORLD CHAMPIONSHIP  ·  OFFICIAL FIA TIMING', 1024, 194);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export function createProceduralTextures(
  maxAnisotropy: number,
  isMobile = false
): ProceduralTextureSet {
  const aniso = isMobile ? Math.min(8, Math.max(1, maxAnisotropy)) : Math.min(16, Math.max(1, maxAnisotropy));
  const rng = createSeededRng(90210);
  const hit = newHit();
  const hit2 = newHit();

  // ======================================================================
  // 1. ASPHALT: fine-grained seamless tileable aggregate (multiplied by #2a2d32
  //    dark-grey matte PBR material; edge lines are separate crisp track meshes)
  // ======================================================================
  const AS = 1024;
  const ak = AS / 1024;
  const aggGrid = new CellGrid(Math.round(210 * ak), 21, 0.88);
  const macroField = makeField(256, 256, (u, v) => fbm(u, v, 4, 4, 4, 11));
  const streakField = makeField(128, 256, (u, v) => fbm(u, v, 16, 4, 3, 31));

  const [ac, ax] = paintCanvas(AS, AS, (u, v, x, y, o) => {
    const macro = sampleField(macroField, u, v);
    aggGrid.query(u, v, hit);
    const edge = clamp01((hit.d2 - hit.d1) * 3.8);

    // Bright neutral aggregate base (~206) so multiplying by #2a2d32 yields crisp dark-grey matte asphalt
    let L = 206 + (macro - 0.5) * 28;
    // Fine crushed basalt/granite chips with micro-crevice darkening
    L += (hit.id - 0.5) * 44 * (0.45 + 0.55 * edge);
    L -= (1 - edge) * 18;
    L += (-hit.dx - hit.dy) * 10;
    const grain = hash2(x, y, 5);
    L += (grain - 0.5) * 22;
    if (grain > 0.985) L += 24;
    else if (grain < 0.015) L -= 18;

    // Subtle longitudinal micro-scuffing
    const streak = sampleField(streakField, u, v);
    L -= (streak - 0.5) * 12;

    const c = clamp01(L / 255) * 255;
    o[0] = c * 0.99;
    o[1] = c * 1.0;
    o[2] = c * 1.02;
  });

  // Subtle fine tar-sealed micro-cracks (seamless tileable look)
  ax.lineJoin = 'round';
  ax.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    let cx = rng() * AS;
    let cy = rng() * AS;
    let ang = rng() * TAU;
    const segs = 6 + Math.floor(rng() * 10);
    ax.strokeStyle = 'rgba(35,38,44,0.28)';
    ax.lineWidth = (0.7 + rng() * 0.9) * ak;
    ax.beginPath();
    ax.moveTo(cx, cy);
    for (let s = 0; s < segs; s++) {
      ang += (rng() - 0.5) * 1.0;
      cx += Math.cos(ang) * 5 * ak;
      cy += Math.sin(ang) * 5 * ak;
      ax.lineTo(cx, cy);
    }
    ax.stroke();
  }
  const asphaltAlbedo = configureTex(new THREE.CanvasTexture(ac), aniso, { srgb: true, wrap: true });

  // Asphalt height field -> Bump + Tangent Normal
  const BS = isMobile ? 512 : 1024;
  const bumpGridBig = new CellGrid(128, 61, 0.85);
  const bumpGridFine = new CellGrid(256, 71, 0.9);
  const [abc] = paintHeight(BS, BS, (u, v, x, y) => {
    bumpGridBig.query(u, v, hit);
    bumpGridFine.query(u, v, hit2);
    const dome = 1 - smooth01(hit.d1 / 0.72);
    const chip = 0.3 + 0.55 * (0.35 + hit.id * 0.65) * dome;
    const sand = 0.24 * (1 - smooth01(hit2.d1 / 0.7)) * (0.5 + hit2.id * 0.5);
    const macro = sampleField(macroField, u, v);
    const grain = hash2(x, y, 9);
    return clamp01(0.12 + chip + sand + (macro - 0.5) * 0.10 + (grain - 0.5) * 0.06);
  });
  const asphaltBump = configureTex(new THREE.CanvasTexture(abc), aniso, { wrap: true });
  const asphaltNormal = heightCanvasToNormalTexture(abc, 1.35, aniso);

  // Roughness (G channel): high-roughness dry matte tarmac (0.90..1.00) so roughness: 0.88 never looks wet/icy
  const [arc] = paintCanvas(BS, BS, (u, v, x, y, o) => {
    aggGrid.query(u, v, hit);
    const streak = sampleField(streakField, u, v);
    let r = 242 - streak * 10;
    r += (hit.id - 0.5) * 14;
    r += (hash2(x, y, 13) - 0.5) * 10;
    r = clamp01(r / 255) * 255;
    o[0] = r;
    o[1] = r;
    o[2] = r;
  });
  const asphaltRoughness = configureTex(new THREE.CanvasTexture(arc), aniso, { wrap: true });

  // ======================================================================
  // 2. GRASS: vivid lush turf: fbm hue patches + soft mowing stripes + blades/clover
  // ======================================================================
  const grassHueField = makeField(128, 128, (u, v) => fbm(u, v, 4, 4, 4, 201));
  const [gc, gx] = paintCanvas(512, 512, (u, v, x, y, o) => {
    const patch = sampleField(grassHueField, u, v);
    // Soft-edged mowing stripes (2 full cycles -> 4 bands, tileable)
    const mow = Math.max(-1, Math.min(1, Math.sin(TAU * 2 * u) * 1.6));
    const blade = fbm(u, v, 96, 24, 2, 211);
    const grain = hash2(x, y, 3);
    // Yellow-green sunlit turf <-> lush emerald turf
    const r = lerp(112, 68, patch);
    const g = lerp(176, 154, patch);
    const b = lerp(52, 54, patch);
    const lum = 1 + mow * 0.075 + (blade - 0.5) * 0.42 + (grain - 0.5) * 0.14;
    o[0] = r * lum;
    o[1] = g * lum;
    o[2] = b * lum;
  });
  // Individual blades (wrapped so the 512 tile stays seamless at repeat 180)
  const bladeTones = ['#9be05a', '#7fcf4a', '#5fb83b', '#b8e86a', '#46a534', '#cdf27a', '#3b9a35'];
  gx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const lean = (rng() - 0.5) * 4;
    const len = 3 + rng() * 6;
    gx.strokeStyle = bladeTones[Math.floor(rng() * bladeTones.length)];
    gx.globalAlpha = 0.28 + rng() * 0.4;
    gx.lineWidth = 0.8 + rng() * 0.7;
    drawWrapped(512, 512, x, y, 12, (ox, oy) => {
      gx.beginPath();
      gx.moveTo(x + ox, y + oy);
      gx.lineTo(x + ox + lean, y + oy - len);
      gx.stroke();
    });
  }
  // Clover clusters + a few daisies / dandelions
  for (let i = 0; i < 70; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 1.6 + rng() * 1.6;
    const a0 = rng();
    drawWrapped(512, 512, x, y, 10, (ox, oy) => {
      for (let k = 0; k < 3; k++) {
        const a = k * (TAU / 3) + a0;
        gx.globalAlpha = 0.78;
        gx.fillStyle = k === 0 ? '#8ee06a' : '#6fcb52';
        gx.beginPath();
        gx.arc(x + ox + Math.cos(a) * r, y + oy + Math.sin(a) * r, r, 0, TAU);
        gx.fill();
      }
      gx.fillStyle = '#c8f59a';
      gx.globalAlpha = 0.6;
      gx.beginPath();
      gx.arc(x + ox, y + oy, r * 0.7, 0, TAU);
      gx.fill();
    });
  }
  for (let i = 0; i < 46; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    gx.globalAlpha = 0.95;
    gx.fillStyle = i % 3 === 0 ? '#ffd83a' : '#fffbe8';
    drawWrapped(512, 512, x, y, 4, (ox, oy) => {
      gx.beginPath();
      gx.arc(x + ox, y + oy, 1, 0, TAU);
      gx.fill();
    });
  }
  gx.globalAlpha = 1;
  const grassAlbedo = configureTex(new THREE.CanvasTexture(gc), aniso, {
    srgb: true,
    wrap: true,
    repeat: [180, 180],
  });

  const [gbc] = paintHeight(256, 256, (u, v, x, y) => {
    const blade = fbm(u, v, 64, 16, 3, 221);
    const clump = fbm(u, v, 8, 8, 3, 231);
    const grain = hash2(x, y, 17);
    return clamp01(0.18 + blade * 0.5 + clump * 0.22 + grain * 0.14);
  });
  const grassBump = configureTex(new THREE.CanvasTexture(gbc), aniso, {
    wrap: true,
    repeat: [180, 180],
  });

  // ======================================================================
  // 2b. DESERT SAND: wind ripples, dune tone drift, quartz glints
  // ======================================================================
  const duneField = makeField(128, 128, (u, v) => fbm(u, v, 3, 3, 4, 301));
  const rippleWarp = makeField(128, 128, (u, v) => fbm(u, v, 5, 5, 3, 311));
  const [sdc, sdx] = paintCanvas(512, 512, (u, v, x, y, o) => {
    const dune = sampleField(duneField, u, v);
    const warp = sampleField(rippleWarp, u, v);
    const phase = TAU * (v * 22 + (warp - 0.5) * 3.2 + Math.sin(TAU * u * 2) * 0.08);
    // Asymmetric ripple profile (steep lee face, gentle stoss)
    const rip = Math.sin(phase) + 0.32 * Math.sin(phase * 2 + 0.9);
    const grain = hash2(x, y, 23);
    // Warm golden <-> rusty orange dune drift
    let r = lerp(240, 222, dune);
    let g = lerp(204, 176, dune);
    let b = lerp(146, 112, dune);
    const lum = 1 + rip * 0.06 + (grain - 0.5) * 0.12;
    r *= lum;
    g *= lum;
    b *= lum;
    if (grain > 0.996) {
      r *= 1.12;
      g *= 1.12;
      b *= 1.12;
    } else if (grain < 0.004) {
      r *= 0.55;
      g *= 0.52;
      b *= 0.5;
    }
    o[0] = r;
    o[1] = g;
    o[2] = b;
  });
  for (let i = 0; i < 90; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 1 + rng() * 2.4;
    drawWrapped(512, 512, x, y, 6, (ox, oy) => {
      sdx.fillStyle = 'rgba(120,98,70,0.45)';
      sdx.beginPath();
      sdx.ellipse(x + ox + 0.6, y + oy + 0.6, r, r * 0.8, 0, 0, TAU);
      sdx.fill();
      sdx.fillStyle = i % 2 === 0 ? 'rgba(236,214,176,0.85)' : 'rgba(196,170,132,0.85)';
      sdx.beginPath();
      sdx.ellipse(x + ox, y + oy, r, r * 0.8, 0, 0, TAU);
      sdx.fill();
    });
  }
  const sandAlbedo = configureTex(new THREE.CanvasTexture(sdc), aniso, {
    srgb: true,
    wrap: true,
    repeat: [160, 160],
  });

  // ======================================================================
  // 2c. URBAN PLAZA: running-bond granite pavers with bevels & grout
  // ======================================================================
  const paverField = makeField(64, 64, (u, v) => fbm(u, v, 8, 8, 3, 401));
  const [upc] = paintCanvas(512, 512, (u, v, x, y, o) => {
    const row = Math.floor(y / 64);
    const xo = row % 2 === 0 ? 0 : 32;
    const xx = (x + xo) % 512;
    const col = Math.floor(xx / 64);
    const lx = xx % 64;
    const ly = y % 64;
    const id = hash2(col, row, 41);
    const id2 = hash2(col, row, 43);
    const d = Math.min(lx, 63 - lx, ly, 63 - ly);
    const tone = sampleField(paverField, u, v);
    const grain = hash2(x, y, 47);
    // Warm light-granite palette: cream / sand-grey / blue-grey slabs
    let r = lerp(188, 206, id2) + (id - 0.5) * 30;
    let g = lerp(186, 194, id2) + (id - 0.5) * 28;
    let b = lerp(190, 176, id2) + (id - 0.5) * 26;
    const lum = 1 + (tone - 0.5) * 0.18 + (grain - 0.5) * 0.1;
    r *= lum;
    g *= lum;
    b *= lum;
    if (grain > 0.985) {
      r *= 0.8;
      g *= 0.8;
      b *= 0.8;
    }
    if (d < 2) {
      // Grout joint with soil/dirt
      const k = 0.62 + (grain - 0.5) * 0.12;
      r = 112 * k;
      g = 108 * k;
      b = 104 * k;
    } else if (d < 3.5) {
      // Chamfer: lit on top-left edges, shaded on bottom-right
      const lit = lx < 3.5 || ly < 3.5 ? 1.1 : 0.86;
      r *= lit;
      g *= lit;
      b *= lit;
    }
    o[0] = r;
    o[1] = g;
    o[2] = b;
  });
  const urbanPlazaAlbedo = configureTex(new THREE.CanvasTexture(upc), aniso, {
    srgb: true,
    wrap: true,
    repeat: [140, 140],
  });

  // ======================================================================
  // 3. FIA KERBS: vivid painted ribs, paint chips, rubber scuffs + Normal
  //    Top half = red, bottom half = white (v axis), 16 ribs per tile.
  // ======================================================================
  const kerbWear = makeField(128, 128, (u, v) => fbm(u, v, 8, 8, 4, 501));
  const [kc, kx] = paintCanvas(512, 512, (u, v, x, y, o) => {
    const red = y < 256;
    const t = (y % 32) / 32;
    const rib = 0.86 + 0.14 * Math.sin(Math.PI * Math.min(1, t * 1.05));
    const groove = t < 0.07 ? 0.72 : 1;
    const wear = sampleField(kerbWear, u, v);
    const grain = hash2(x, y, 53);
    let r: number;
    let g: number;
    let b: number;
    if (red) {
      r = 238;
      g = 20;
      b = 34;
    } else {
      r = 252;
      g = 252;
      b = 254;
    }
    const shade = rib * groove * (0.97 + (grain - 0.5) * 0.08);
    r *= shade;
    g *= shade;
    b *= shade;
    // Chipped paint exposing grey concrete
    const chip = clamp01((wear - 0.62) * 3.2) * (grain > 0.45 ? 1 : 0.25) * (red ? 0.5 : 0.3);
    o[0] = lerp(r, 186, chip);
    o[1] = lerp(g, 182, chip);
    o[2] = lerp(b, 176, chip);
  });
  for (let i = 0; i < 320; i++) {
    kx.fillStyle = i % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(18,18,22,0.09)';
    kx.fillRect(rng() * 440, rng() * 506, 20 + rng() * 70, 2 + rng() * 4);
  }
  const kerbAlbedo = configureTex(new THREE.CanvasTexture(kc), aniso, { srgb: true, wrap: true });

  const [kbc] = paintHeight(256, 256, (_u, _v, x, y) => {
    const t = (y % 16) / 16;
    // Raised plateau rib with rounded shoulders
    const prof = smooth01(t / 0.2) * smooth01((1 - t) / 0.2);
    return clamp01(0.14 + prof * 0.7 + (hash2(x, y, 59) - 0.5) * 0.05);
  });
  const kerbBump = configureTex(new THREE.CanvasTexture(kbc), aniso, { wrap: true });
  const kerbNormal = heightCanvasToNormalTexture(kbc, 3.0, aniso);

  // ======================================================================
  // 4. GRAVEL TRAP: two-scale cellular pebbles over sandy fill
  // ======================================================================
  const pebbleBig = new CellGrid(52, 601, 0.9);
  const pebbleSmall = new CellGrid(140, 611, 0.9);
  const pebblePal: Array<[number, number, number]> = [
    [188, 170, 138],
    [214, 198, 164],
    [150, 136, 112],
    [226, 214, 188],
    [168, 158, 146],
    [200, 160, 118],
  ];
  const [grc] = paintCanvas(512, 512, (u, v, x, y, o) => {
    pebbleBig.query(u, v, hit);
    pebbleSmall.query(u, v, hit2);
    const p = pebblePal[Math.floor(hit.id * pebblePal.length) % pebblePal.length];
    const q = pebblePal[Math.floor(hit2.id * pebblePal.length) % pebblePal.length];
    const gap = smooth01((hit.d2 - hit.d1) * 6);
    const dome = 1 - hit.d1 * hit.d1 * 1.5;
    const light = (0.72 + 0.4 * dome + (-hit.dx - hit.dy) * 0.24) * (0.5 + 0.5 * gap);
    const sm = 0.82 + (hit2.id - 0.5) * 0.4 + (-hit2.dx - hit2.dy) * 0.18;
    const grain = 0.94 + (hash2(x, y, 67) - 0.5) * 0.12;
    const pr = p[0] * light * grain;
    const pg = p[1] * light * grain;
    const pb = p[2] * light * grain;
    const sr = q[0] * sm * 0.8;
    const sg = q[1] * sm * 0.78;
    const sb = q[2] * sm * 0.74;
    o[0] = lerp(sr, pr, gap);
    o[1] = lerp(sg, pg, gap);
    o[2] = lerp(sb, pb, gap);
  });
  const gravelAlbedo = configureTex(new THREE.CanvasTexture(grc), aniso, { srgb: true, wrap: true });

  // ======================================================================
  // 5. START/FINISH CHECKER (16 x 4 squares of 32px)
  // ======================================================================
  const [chc, chx] = paintCanvas(512, 128, (_u, _v, x, y, o) => {
    const dark = (Math.floor(x / 32) + Math.floor(y / 32)) % 2 === 0;
    const grain = hash2(x, y, 71);
    const lx = x % 32;
    const ly = y % 32;
    const bevel = lx < 1 || ly < 1 ? 0.92 : 1;
    const base = dark ? 22 : 252;
    const k = base * bevel * (0.96 + grain * 0.06);
    o[0] = k;
    o[1] = dark ? k * 1.02 : k;
    o[2] = dark ? k * 1.08 : k;
  });
  for (let i = 0; i < 260; i++) {
    chx.fillStyle = i % 3 === 0 ? 'rgba(10,12,16,0.10)' : 'rgba(255,255,255,0.06)';
    chx.fillRect(rng() * 500, rng() * 126, 6 + rng() * 16, 1 + rng() * 2);
  }
  const checkerAlbedo = configureTex(new THREE.CanvasTexture(chc), aniso, { srgb: true });

  // ======================================================================
  // 6. CARBON FIBRE: 256x256 3K 2x2 twill tows with micro-filament striation + Albedo/Height/Normal/Roughness
  // ======================================================================
  const carbonTow = (x: number, y: number): { warp: boolean; h: number; strand: number } => {
    const gxi = Math.floor(x / 8);
    const gyi = Math.floor(y / 8);
    const warp = (gxi + gyi) % 4 < 2;
    const lx = x % 8;
    const ly = y % 8;
    const cross = warp ? ly : lx;
    const along = warp ? lx : ly;
    const across = Math.sin((Math.PI * (cross + 0.5)) / 8);
    const dip = 0.70 + 0.30 * Math.sin((Math.PI * (along + 0.5)) / 8);
    const strand = warp ? hash2(y, gxi, 81) : hash2(x, gyi, 83);
    return { warp, h: across * dip, strand };
  };
  const [cac] = paintCanvas(256, 256, (_u, _v, x, y, o) => {
    const t = carbonTow(x, y);
    let lum = 22 + 94 * t.h * (t.warp ? 1.05 : 0.76) + t.strand * 15;
    if (t.h < 0.28) lum *= 0.58;
    o[0] = lum * 0.92;
    o[1] = lum * 0.99;
    o[2] = lum * 1.12;
  });
  const [cbc] = paintHeight(256, 256, (_u, _v, x, y) => {
    const t = carbonTow(x, y);
    return clamp01(0.08 + t.h * 0.82 + t.strand * 0.08);
  });
  const [crgh] = paintCanvas(256, 256, (_u, _v, x, y, o) => {
    const t = carbonTow(x, y);
    // Tows are smooth clearcoated resin (~0.24), interstices are slightly rougher (~0.48)
    const r = Math.round(clamp01(0.50 - t.h * 0.28 + (t.warp ? 0.0 : 0.04) + t.strand * 0.04) * 255);
    o[0] = r;
    o[1] = r;
    o[2] = r;
  });
  const carbonAlbedo = configureTex(new THREE.CanvasTexture(cac), aniso, {
    srgb: true,
    wrap: true,
    repeat: [14, 14],
  });
  const carbonBump = new THREE.CanvasTexture(cbc);
  carbonBump.wrapS = carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(14, 14);
  const carbonNormal = heightCanvasToNormalTexture(cbc, 2.6, aniso, 14, 14);
  const carbonRoughness = configureTex(new THREE.CanvasTexture(crgh), aniso, {
    wrap: true,
    repeat: [14, 14],
  });

  // ======================================================================
  // 7. F1 DRY SLICK TYRE RUBBER: 256x256 center mould parting line, heat-cycled graining & contact-patch wear
  // ======================================================================
  const rubberField = makeField(64, 64, (u, v) => fbm(u, v, 6, 6, 4, 701));
  const [trc] = paintHeight(256, 256, (u, v, x, y) => {
    // Subtle centre mould seam + lateral graining shear wave (true F1 slick — no road sipes)
    const centerSeam = Math.exp(-Math.pow((u - 0.5) * 48, 2)) * 0.26;
    const shoulderWear = Math.sin(u * Math.PI);
    const microShear = 0.5 + 0.5 * Math.sin(TAU * (v * 32 + Math.sin(u * Math.PI) * 1.4));
    const rubber = sampleField(rubberField, u, v);
    const grain = hash2(x, y, 91);
    return clamp01(0.38 + centerSeam + microShear * 0.14 * shoulderWear + rubber * 0.24 + grain * 0.16);
  });
  const [trrc] = paintCanvas(256, 256, (u, v, x, y, o) => {
    const rubber = sampleField(rubberField, u, v);
    const grain = hash2(x, y, 93);
    // Centre contact band has subtle heat-cycled satin sheen (~0.70), edges are matte scuffed rubber (~0.92)
    const contactBand = Math.sin(u * Math.PI);
    const r = Math.round(clamp01(0.92 - contactBand * 0.20 + (rubber - 0.5) * 0.14 + (grain - 0.5) * 0.08) * 255);
    o[0] = r;
    o[1] = r;
    o[2] = r;
  });
  const tireBump = new THREE.CanvasTexture(trc);
  tireBump.wrapS = tireBump.wrapT = THREE.RepeatWrapping;
  tireBump.repeat.set(2, 8);
  const tireNormal = heightCanvasToNormalTexture(trc, 2.1, aniso, 2, 8);
  const tireRoughness = configureTex(new THREE.CanvasTexture(trrc), aniso, {
    wrap: true,
    repeat: [2, 8],
  });

  // ======================================================================
  // 7B. DRILLED CARBON-CERAMIC BRAKE ROTOR + ALCANTARA SUEDE + NOMEX WEAVE
  // ======================================================================
  const [brc] = paintCanvas(256, 256, (u, v, x, y, o) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const r = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    // Concentric machined carbon-carbon friction tracks
    const groove = 0.5 + 0.5 * Math.sin(r * 190);
    // Spiral cooling drill holes across friction ring (r in 0.42..0.90)
    let hole = 0;
    if (r > 0.44 && r < 0.88) {
      const ringIdx = Math.floor((r - 0.44) / 0.088);
      const ringR = 0.484 + ringIdx * 0.088;
      const spokeCount = 24;
      const spokeAng = ((ang + TAU) % (TAU / spokeCount)) - TAU / (spokeCount * 2);
      const holeSpin = ringIdx * 0.042;
      const da = spokeAng - holeSpin * 0.25;
      const hd = Math.hypot((r - ringR) * 18, da * ringR * 18);
      if (hd < 0.45) hole = 1;
    }
    const grain = hash2(x, y, 712);
    const base = hole ? 14 : 52 + groove * 26 + grain * 10;
    o[0] = base;
    o[1] = base * 0.98;
    o[2] = base * 0.96;
  });
  const [brhc] = paintHeight(256, 256, (u, v, x, y) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const r = Math.hypot(dx, dy);
    const groove = 0.5 + 0.5 * Math.sin(r * 190);
    return clamp01(0.45 + groove * 0.35 + hash2(x, y, 715) * 0.15);
  });
  const brakeRotorAlbedo = configureTex(new THREE.CanvasTexture(brc), aniso, { srgb: true });
  const brakeRotorNormal = heightCanvasToNormalTexture(brhc, 2.2, aniso, 1, 1);

  const alcantaraField = makeField(64, 64, (u, v) => fbm(u, v, 8, 8, 3, 731));
  const [alhc] = paintHeight(128, 128, (u, v, x, y) => {
    const nap = sampleField(alcantaraField, u, v);
    const micro = hash2(x, y, 733);
    return clamp01(0.3 + nap * 0.42 + micro * 0.28);
  });
  const alcantaraNormal = heightCanvasToNormalTexture(alhc, 1.65, aniso, 6, 6);

  const [nmhc] = paintHeight(128, 128, (_u, _v, x, y) => {
    // Diagonal Nomex fireproof twill rib + micro seam texture
    const rib = 0.5 + 0.5 * Math.sin(((x + y) * TAU) / 6);
    const cross = 0.5 + 0.5 * Math.cos(((x - y) * TAU) / 6);
    const grain = hash2(x, y, 739);
    return clamp01(0.32 + rib * 0.36 + cross * 0.18 + grain * 0.14);
  });
  const nomexNormal = heightCanvasToNormalTexture(nmhc, 1.85, aniso, 10, 10);

  // ======================================================================
  // 8. TECPRO BARRIER: gloss white / racing red barrels with seams & bolts
  //    Left half white, right half red.
  // ======================================================================
  const [wc, wx] = paintCanvas(512, 128, (_u, _v, x, y, o) => {
    const left = x < 256;
    let r = left ? 246 : 228;
    let g = left ? 248 : 30;
    let b = left ? 252 : 46;
    let shade: number;
    if (y < 36) shade = 0.88 + 0.12 * Math.sin((Math.PI * y) / 36);
    else if (y < 42) shade = 1.1;
    else if (y < 44) shade = 0.9;
    else if (y < 54) shade = 0.62;
    else if (y < 110) shade = 0.9 + 0.12 * Math.sin((Math.PI * (y - 54)) / 56);
    else shade = 0.7 - ((y - 110) / 18) * 0.2;
    if (x % 128 < 2) shade *= 0.72;
    const grain = hash2(x, y, 97);
    shade *= 0.98 + grain * 0.04;
    r *= shade;
    g *= shade;
    b *= shade;
    if (y >= 110) {
      r = lerp(r, 70, 0.4);
      g = lerp(g, 74, 0.4);
      b = lerp(b, 82, 0.4);
    }
    o[0] = r;
    o[1] = g;
    o[2] = b;
  });
  for (let i = 0; i < 4; i++) {
    for (const by of [24, 82]) {
      const bx = i * 128 + 64;
      wx.fillStyle = 'rgba(40,44,52,0.55)';
      wx.beginPath();
      wx.arc(bx + 0.8, by + 0.8, 3.2, 0, TAU);
      wx.fill();
      wx.fillStyle = 'rgba(210,216,226,0.95)';
      wx.beginPath();
      wx.arc(bx, by, 2.6, 0, TAU);
      wx.fill();
    }
  }
  for (let i = 0; i < 220; i++) {
    wx.fillStyle = i % 3 === 0 ? 'rgba(20,20,24,0.16)' : 'rgba(255,255,255,0.10)';
    wx.fillRect(rng() * 490, 56 + rng() * 52, 10 + rng() * 26, 1 + rng() * 2.5);
  }
  const wallAlbedo = configureTex(new THREE.CanvasTexture(wc), aniso, { srgb: true });

  // 8b. Street kit: concrete barrier + red/white block strip + catch-fence band
  const concreteField = makeField(64, 64, (u, v) => fbm(u, v, 6, 6, 4, 801));
  const [swc] = paintCanvas(512, 256, (u, v, x, y, o) => {
    const grain = hash2(x, y, 103);
    if (y < 112) {
      // Catch fence: steel-blue backdrop, silver diamond mesh, posts and rails
      const t = y / 112;
      let r = lerp(36, 62, t);
      let g = lerp(58, 92, t);
      let b = lerp(92, 132, t);
      const d1 = (x + y) % 12;
      const d2 = (x - y + 1024) % 12;
      if (d1 < 1.6 || d2 < 1.6) {
        r = 196;
        g = 212;
        b = 232;
      }
      if (x % 32 < 5) {
        const s = 0.8 + 0.2 * Math.sin((Math.PI * (x % 32)) / 5);
        r = 170 * s;
        g = 188 * s;
        b = 212 * s;
      }
      if (y < 8 || y > 104) {
        r = 208;
        g = 220;
        b = 238;
      }
      o[0] = r;
      o[1] = g;
      o[2] = b;
      return;
    }
    if (y < 134) {
      // Red / white painted kerb-block strip
      const red = Math.floor(x / 64) % 2 === 0;
      const t = (y - 112) / 22;
      const shade = 0.88 + 0.14 * Math.sin(Math.PI * t) + (x % 64 < 2 ? -0.18 : 0);
      o[0] = (red ? 238 : 250) * shade;
      o[1] = (red ? 24 : 250) * shade;
      o[2] = (red ? 34 : 252) * shade;
      return;
    }
    // Pale concrete jersey barrier with grime toward the base
    const tone = sampleField(concreteField, u, v);
    let L = 192 + (tone - 0.5) * 34 + (grain - 0.5) * 12;
    if (x % 128 < 2) L *= 0.72;
    if (grain > 0.99) L *= 0.74;
    L *= 1 - smooth01((y - 200) / 56) * 0.22;
    o[0] = L * 0.99;
    o[1] = L * 1.0;
    o[2] = L * 1.02;
  });
  const streetWallAlbedo = configureTex(new THREE.CanvasTexture(swc), aniso, { srgb: true });

  // ======================================================================
  // 8c. CITY FACADES (512x1024): daylight sky-mirror glass + night lit windows
  // ======================================================================
  const skyCloud = makeField(64, 128, (u, v) => fbm(u, v, 3, 6, 4, 901));
  const [bdc, bdx] = paintCanvas(512, 1024, (u, v, x, y, o) => {
    // Light warm-white cladding with soft grime streaks toward the base
    const tone = sampleField(concreteField, u, v);
    const grain = hash2(x, y, 107);
    let L = 214 + (tone - 0.5) * 22 + (grain - 0.5) * 8;
    L *= 1 - smooth01((v - 0.7) / 0.3) * 0.1;
    o[0] = L * 0.97;
    o[1] = L * 0.99;
    o[2] = L * 1.03;
  });
  const dayWindowTop: [number, number, number] = [158, 214, 250];
  const dayWindowBot: [number, number, number] = [64, 134, 198];
  for (let y = 24; y < 1004; y += 36) {
    // Floor slab with sunlit lip and cast shadow
    bdx.fillStyle = '#9fb0c4';
    bdx.fillRect(0, y - 7, 512, 6);
    bdx.fillStyle = 'rgba(255,255,255,0.55)';
    bdx.fillRect(0, y - 9, 512, 2);
    bdx.fillStyle = 'rgba(60,84,116,0.20)';
    bdx.fillRect(0, y - 1, 512, 3);
    const ty = y / 1024;
    for (let x = 18; x < 490; x += 38) {
      const roll = rng();
      const cloud = sampleField(skyCloud, (x + 13) / 512, ty);
      const k = ty;
      let top: [number, number, number] = [
        lerp(dayWindowTop[0], dayWindowBot[0], k * 0.7),
        lerp(dayWindowTop[1], dayWindowBot[1], k * 0.7),
        lerp(dayWindowTop[2], dayWindowBot[2], k * 0.7),
      ];
      let bot: [number, number, number] = [
        lerp(dayWindowTop[0], dayWindowBot[0], 0.5 + k * 0.5),
        lerp(dayWindowTop[1], dayWindowBot[1], 0.5 + k * 0.5),
        lerp(dayWindowTop[2], dayWindowBot[2], 0.5 + k * 0.5),
      ];
      if (roll < 0.14) {
        top = [112, 172, 214];
        bot = [48, 104, 160];
      } else if (roll > 0.93) {
        // Drawn blinds / warm interior
        top = [248, 232, 196];
        bot = [226, 196, 150];
      }
      const wGrad = bdx.createLinearGradient(x, y, x, y + 22);
      wGrad.addColorStop(0, `rgb(${top[0] | 0},${top[1] | 0},${top[2] | 0})`);
      wGrad.addColorStop(1, `rgb(${bot[0] | 0},${bot[1] | 0},${bot[2] | 0})`);
      bdx.fillStyle = wGrad;
      bdx.fillRect(x, y, 26, 22);
      // Cloud reflections & sun glint
      const cl = clamp01((cloud - 0.52) * 2.6);
      if (cl > 0) {
        bdx.fillStyle = `rgba(255,255,255,${(cl * 0.7).toFixed(3)})`;
        bdx.fillRect(x, y, 26, 22);
      }
      bdx.fillStyle = 'rgba(255,255,255,0.32)';
      bdx.beginPath();
      bdx.moveTo(x + 2, y + 1);
      bdx.lineTo(x + 12, y + 1);
      bdx.lineTo(x + 5, y + 11);
      bdx.lineTo(x + 2, y + 11);
      bdx.closePath();
      bdx.fill();
      // Frame & mullion
      bdx.strokeStyle = 'rgba(244,248,252,0.95)';
      bdx.lineWidth = 1.5;
      bdx.strokeRect(x + 0.5, y + 0.5, 25, 21);
      bdx.fillStyle = 'rgba(244,248,252,0.85)';
      bdx.fillRect(x + 13, y, 1, 22);
    }
  }
  const buildingDayAlbedo = configureTex(new THREE.CanvasTexture(bdc), aniso, { srgb: true });

  const [bnc, bnx] = makeCanvas(512, 1024);
  const nightFacade = bnx.createLinearGradient(0, 0, 0, 1024);
  nightFacade.addColorStop(0, '#26385c');
  nightFacade.addColorStop(1, '#141f38');
  bnx.fillStyle = nightFacade;
  bnx.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 4000; i++) {
    bnx.fillStyle = i % 2 === 0 ? 'rgba(120,150,200,0.05)' : 'rgba(0,0,0,0.07)';
    bnx.fillRect(rng() * 512, rng() * 1024, 2, 2);
  }
  const nightGlass = ['#ffd98a', '#fff1c8', '#9fd4ff', '#ffc27a', '#c9f2ff', '#ffb98f', '#e8f0ff'];
  for (let y = 24; y < 1004; y += 34) {
    const floorLitBias = rng() > 0.3 ? 0.6 : 0.26;
    for (let x = 16; x < 492; x += 36) {
      const lit = rng() < floorLitBias;
      if (lit) {
        const baseCol = nightGlass[Math.floor(rng() * nightGlass.length)];
        bnx.fillStyle = baseCol;
        bnx.fillRect(x, y, 24, 18);
        // Ceiling light band, blinds and furniture silhouette
        bnx.fillStyle = 'rgba(255,255,255,0.5)';
        bnx.fillRect(x, y, 24, 4);
        bnx.fillStyle = 'rgba(60,40,24,0.20)';
        bnx.fillRect(x + 3 + Math.floor(rng() * 10), y + 11, 8, 7);
      } else {
        const g = bnx.createLinearGradient(x, y, x, y + 18);
        g.addColorStop(0, '#34507a');
        g.addColorStop(1, '#1a2a47');
        bnx.fillStyle = g;
        bnx.fillRect(x, y, 24, 18);
        bnx.fillStyle = 'rgba(180,215,255,0.16)';
        bnx.fillRect(x + 2, y + 2, 9, 3);
      }
    }
  }
  // Neon architectural crown accent stripes
  bnx.fillStyle = '#38d6ff';
  bnx.fillRect(0, 0, 512, 10);
  bnx.fillStyle = '#ff4f7a';
  bnx.fillRect(0, 12, 512, 4);
  const buildingNightAlbedo = configureTex(new THREE.CanvasTexture(bnc), aniso, { srgb: true });

  // ======================================================================
  // 9. PIT COMPLEX FACADE (2048x512): white cladding, team-coloured garages, sky glass
  // ======================================================================
  const [pc, px] = makeCanvas(2048, 512);
  const pGrad = px.createLinearGradient(0, 0, 0, 512);
  pGrad.addColorStop(0, '#d9e1ea');
  pGrad.addColorStop(0.5, '#c3cfdb');
  pGrad.addColorStop(1, '#a6b4c4');
  px.fillStyle = pGrad;
  px.fillRect(0, 0, 2048, 512);
  // Cladding panel seams + subtle brushed streaks
  for (let sx = 0; sx < 2048; sx += 64) {
    px.fillStyle = 'rgba(70,90,116,0.16)';
    px.fillRect(sx, 42, 2, 470);
    px.fillStyle = 'rgba(255,255,255,0.32)';
    px.fillRect(sx + 2, 42, 1, 470);
  }
  for (let i = 0; i < 700; i++) {
    px.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(80,100,128,0.07)';
    px.fillRect(rng() * 2048, 42 + rng() * 470, 40 + rng() * 120, 1);
  }
  // Signature championship red fascia & aluminium trim
  px.fillStyle = '#ee1a0c';
  px.fillRect(0, 0, 2048, 34);
  px.fillStyle = '#fafcff';
  px.fillRect(0, 34, 2048, 8);
  const teamCols = ['#ee1a0c', '#00d2be', '#ff8000', '#2653ff', '#ffd800', '#9b5cff', '#00a9e8', '#22c55e'];
  for (let gx0 = 36; gx0 < 1980; gx0 += 128) {
    const team = teamCols[Math.floor((gx0 - 36) / 128) % teamCols.length];
    // Lower team garage bay: graphite interior, illuminated LED ceiling, team door header
    px.fillStyle = '#2b3442';
    px.fillRect(gx0, 268, 102, 204);
    px.fillStyle = team;
    px.fillRect(gx0, 268, 102, 12);
    px.fillStyle = '#f2fbff';
    px.fillRect(gx0 + 8, 284, 86, 8);
    px.fillStyle = '#4a586c';
    for (let sy = 300; sy < 460; sy += 18) {
      px.fillRect(gx0 + 6, sy, 90, 7);
      px.fillStyle = 'rgba(255,255,255,0.18)';
      px.fillRect(gx0 + 6, sy, 90, 2);
      px.fillStyle = '#4a586c';
    }
    px.fillStyle = 'rgba(255,255,255,0.6)';
    px.fillRect(gx0 - 3, 268, 3, 204);
    px.fillRect(gx0 + 102, 268, 3, 204);
    // Upper paddock club glass suite with sky reflection
    const gGrad = px.createLinearGradient(gx0, 86, gx0, 202);
    gGrad.addColorStop(0, '#9fdcff');
    gGrad.addColorStop(0.6, '#5aa6dc');
    gGrad.addColorStop(1, '#3a76ad');
    px.fillStyle = gGrad;
    px.fillRect(gx0, 86, 102, 116);
    px.fillStyle = 'rgba(255,255,255,0.40)';
    px.beginPath();
    px.moveTo(gx0 + 6, 90);
    px.lineTo(gx0 + 44, 90);
    px.lineTo(gx0 + 14, 196);
    px.lineTo(gx0 + 6, 196);
    px.closePath();
    px.fill();
    px.fillStyle = 'rgba(255,255,255,0.9)';
    px.fillRect(gx0 + 50, 86, 2, 116);
    px.fillRect(gx0, 86, 102, 2);
    // Balcony safety glass rail
    px.fillStyle = 'rgba(255,255,255,0.75)';
    px.fillRect(gx0 - 4, 198, 110, 4);
  }
  px.font = 'bold 44px sans-serif';
  px.textBaseline = 'alphabetic';
  px.textAlign = 'left';
  px.fillStyle = '#12254a';
  px.fillText('FIA PADDOCK CLUB  ·  TEAM GARAGES  ·  RACE CONTROL', 44, 244);
  const pitFacadeAlbedo = configureTex(new THREE.CanvasTexture(pc), aniso, { srgb: true });

  // ======================================================================
  // 9b. ARCHITECTURAL CONCRETE: board-formed panels, tie holes, stains + Bump/Normal
  // ======================================================================
  const stainField = makeField(64, 64, (u, v) => fbm(u, v, 24, 3, 3, 951));
  const [cc, cx] = paintCanvas(512, 512, (u, v, x, y, o) => {
    const tone = sampleField(concreteField, u, v);
    const stain = sampleField(stainField, u, v);
    const grain = hash2(x, y, 113);
    const panel = hash2(Math.floor(x / 128), Math.floor(y / 64), 117);
    let L = 196 + (tone - 0.5) * 30 + (panel - 0.5) * 14 + (grain - 0.5) * 10;
    L -= clamp01((stain - 0.55) * 2.2) * 22;
    if (y % 64 < 2) L *= 0.66;
    if (x % 128 < 2) L *= 0.74;
    if (grain > 0.993) L *= 0.72;
    o[0] = L * 0.99;
    o[1] = L * 1.0;
    o[2] = L * 1.02;
  });
  for (let py = 0; py < 8; py++) {
    for (let pxi = 0; pxi < 4; pxi++) {
      for (const [hx, hy] of [
        [16, 16],
        [112, 16],
        [16, 48],
        [112, 48],
      ]) {
        const cxp = pxi * 128 + hx;
        const cyp = py * 64 + hy;
        cx.fillStyle = 'rgba(255,255,255,0.35)';
        cx.beginPath();
        cx.arc(cxp + 0.8, cyp + 0.8, 3.2, 0, TAU);
        cx.fill();
        cx.fillStyle = 'rgba(52,58,66,0.75)';
        cx.beginPath();
        cx.arc(cxp, cyp, 2.4, 0, TAU);
        cx.fill();
      }
    }
  }
  const concreteAlbedo = configureTex(new THREE.CanvasTexture(cc), aniso, {
    srgb: true,
    wrap: true,
    repeat: [4, 2],
  });

  const [cbc2] = paintHeight(256, 256, (u, v, x, y) => {
    const tone = fbm(u, v, 12, 12, 3, 961);
    const grain = hash2(x, y, 121);
    let h = 0.55 + (tone - 0.5) * 0.3 + (grain - 0.5) * 0.08;
    if (grain > 0.99) h -= 0.2;
    if (y % 32 < 1.6) h = 0.12;
    if (x % 64 < 1.6) h = Math.min(h, 0.2);
    const hx = x % 64;
    const hy = y % 32;
    for (const [tx, ty] of [
      [8, 8],
      [56, 8],
      [8, 24],
      [56, 24],
    ]) {
      const d = Math.hypot(hx - tx, hy - ty);
      if (d < 2.4) h = Math.min(h, 0.16 + d * 0.1);
    }
    return clamp01(h);
  });
  const concreteBump = configureTex(new THREE.CanvasTexture(cbc2), aniso, {
    wrap: true,
    repeat: [4, 2],
  });
  const concreteNormal = heightCanvasToNormalTexture(cbc2, 1.9, aniso, 4, 2);

  // ======================================================================
  // 9c. FOLIAGE: layered sunlit leaf canopy (wrapped), dappled light + BARK
  // ======================================================================
  const [flc, flx] = makeCanvas(256, 256);
  flx.fillStyle = '#2f7d24';
  flx.fillRect(0, 0, 256, 256);
  const drawLeaf = (
    lx: number,
    ly: number,
    len: number,
    wid: number,
    ang: number,
    fill: string,
    alpha: number
  ): void => {
    drawWrapped(256, 256, lx, ly, len, (ox, oy) => {
      flx.save();
      flx.translate(lx + ox, ly + oy);
      flx.rotate(ang);
      flx.globalAlpha = alpha;
      flx.fillStyle = fill;
      flx.beginPath();
      flx.moveTo(0, -len / 2);
      flx.bezierCurveTo(wid, -len / 4, wid, len / 4, 0, len / 2);
      flx.bezierCurveTo(-wid, len / 4, -wid, -len / 4, 0, -len / 2);
      flx.fill();
      flx.globalAlpha = alpha * 0.35;
      flx.strokeStyle = 'rgba(210,245,150,1)';
      flx.lineWidth = 0.7;
      flx.beginPath();
      flx.moveTo(0, -len / 2);
      flx.lineTo(0, len / 2);
      flx.stroke();
      flx.restore();
    });
  };
  const leafLayers: Array<{ cols: string[]; n: number; size: number; alpha: number }> = [
    { cols: ['#1f6a1d', '#2a7a24', '#25701f'], n: 900, size: 15, alpha: 0.9 },
    { cols: ['#3a9a2c', '#48ab33', '#54b538', '#3f9f2e'], n: 1100, size: 12, alpha: 0.88 },
    { cols: ['#7acb48', '#8ed855', '#a4e268', '#6fc23f'], n: 800, size: 9, alpha: 0.85 },
  ];
  for (const layer of leafLayers) {
    for (let i = 0; i < layer.n; i++) {
      drawLeaf(
        rng() * 256,
        rng() * 256,
        layer.size * (0.7 + rng() * 0.7),
        (layer.size * (0.7 + rng() * 0.7)) * 0.32,
        rng() * Math.PI,
        layer.cols[i % layer.cols.length],
        layer.alpha
      );
    }
  }
  flx.globalAlpha = 1;
  // Dappled sunlight / shade modulation
  {
    const img = flx.getImageData(0, 0, 256, 256);
    const d = img.data;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const n = fbm((x + 0.5) / 256, (y + 0.5) / 256, 5, 5, 3, 971);
        const k = 0.8 + n * 0.5;
        const i = (y * 256 + x) * 4;
        d[i] = Math.min(255, d[i] * k * 1.02);
        d[i + 1] = Math.min(255, d[i + 1] * k);
        d[i + 2] = Math.min(255, d[i + 2] * k * 0.95);
      }
    }
    flx.putImageData(img, 0, 0);
  }
  const foliageAlbedo = configureTex(new THREE.CanvasTexture(flc), aniso, { srgb: true, wrap: true });

  const [bkc] = paintCanvas(128, 256, (u, v, x, y, o) => {
    const warp = fbm(u, v, 5, 3, 4, 981);
    const f = Math.abs(Math.sin(TAU * (u * 8 + (warp - 0.5) * 1.8)));
    const ridge = smooth01(f * 1.4);
    const grain = hash2(x, y, 127);
    const moss = clamp01((fbm(u, v, 3, 5, 3, 991) - 0.66) * 4);
    let r = lerp(66, 168, ridge) * (0.94 + grain * 0.12);
    let g = lerp(44, 120, ridge) * (0.94 + grain * 0.12);
    let b = lerp(30, 78, ridge) * (0.94 + grain * 0.12);
    r = lerp(r, 118, moss * 0.55);
    g = lerp(g, 156, moss * 0.55);
    b = lerp(b, 70, moss * 0.55);
    o[0] = r;
    o[1] = g;
    o[2] = b;
  });
  const barkAlbedo = configureTex(new THREE.CanvasTexture(bkc), aniso, { srgb: true, wrap: true });

  // ======================================================================
  // 10. GRANDSTAND CROWD: bright bleachers, colourful fans, caps, flags
  // ======================================================================
  const [crc, crx] = makeCanvas(1024, 128);
  const stand = crx.createLinearGradient(0, 0, 0, 128);
  stand.addColorStop(0, '#9fb2cf');
  stand.addColorStop(1, '#6c7f9d');
  crx.fillStyle = stand;
  crx.fillRect(0, 0, 1024, 128);
  const shirts = [
    '#ee1a0c',
    '#ffffff',
    '#ff8a00',
    '#2b5cff',
    '#ffd400',
    '#00c2b8',
    '#22c55e',
    '#ff3d7f',
    '#a855f7',
    '#38bdf8',
  ];
  const skins = ['#f6c99a', '#e8b07a', '#cf9158', '#a56b3f', '#7a4a2a', '#ffdcb8'];
  const hairs = ['#2a1b12', '#4a3020', '#c99a4a', '#111111', '#7a3b1a', '#d8c27a'];
  for (let row = 0; row < 3; row++) {
    const baseY = 14 + row * 38;
    // Concrete riser lip under each row
    crx.fillStyle = 'rgba(232,240,252,0.55)';
    crx.fillRect(0, baseY + 33, 1024, 3);
    crx.fillStyle = 'rgba(40,56,84,0.30)';
    crx.fillRect(0, baseY + 36, 1024, 2);
    for (let i = 4; i < 1020; i += 9) {
      const hv = hash2(i, row, 131);
      const shirtCol = shirts[Math.floor(hv * shirts.length * 7.3) % shirts.length];
      const ty = baseY + 10 + (i % 5);
      const hy = baseY + 6 + (i % 4);
      const skin = skins[Math.floor(hash2(i, row, 133) * skins.length)];
      // Raised arm (cheering)
      if (hash2(i, row, 137) < 0.14) {
        crx.strokeStyle = skin;
        crx.lineWidth = 1.8;
        crx.beginPath();
        crx.moveTo(i + 6, ty + 3);
        crx.lineTo(i + 8, ty - 7);
        crx.stroke();
      }
      crx.fillStyle = shirtCol;
      crx.beginPath();
      crx.roundRect(i, ty, 7, 22, 2);
      crx.fill();
      crx.fillStyle = 'rgba(255,255,255,0.28)';
      crx.fillRect(i + 1, ty + 1, 2, 18);
      crx.fillStyle = skin;
      crx.beginPath();
      crx.arc(i + 3.5, hy, 3.2, 0, TAU);
      crx.fill();
      if (hash2(i, row, 139) < 0.2) {
        // Team cap
        crx.fillStyle = shirts[Math.floor(hash2(i, row, 141) * shirts.length)];
        crx.beginPath();
        crx.arc(i + 3.5, hy - 0.4, 3.4, Math.PI, TAU);
        crx.fill();
        crx.fillRect(i + 3.5, hy - 0.6, 4, 1.2);
      } else {
        crx.fillStyle = hairs[Math.floor(hash2(i, row, 143) * hairs.length)];
        crx.beginPath();
        crx.arc(i + 3.5, hy - 0.8, 3.3, Math.PI, TAU);
        crx.fill();
      }
      // Occasional flag
      if (hash2(i, row, 147) < 0.03) {
        crx.fillStyle = '#e8eef8';
        crx.fillRect(i - 2, ty - 16, 1, 18);
        crx.fillStyle = shirts[Math.floor(hash2(i, row, 149) * shirts.length)];
        crx.fillRect(i - 1, ty - 16, 8, 5);
      }
    }
  }
  const crowdAlbedo = configureTex(new THREE.CanvasTexture(crc), aniso, { srgb: true });

  // ======================================================================
  // 11. TRACKSIDE ADVERTISING BOARDS: vivid blue LED board with red caps
  // ======================================================================
  const [sc, sx] = makeCanvas(1024, 128);
  const sGrad = sx.createLinearGradient(0, 0, 1024, 0);
  sGrad.addColorStop(0, '#0c3aa8');
  sGrad.addColorStop(0.5, '#2f76ff');
  sGrad.addColorStop(1, '#0c3aa8');
  sx.fillStyle = sGrad;
  sx.fillRect(0, 0, 1024, 128);
  for (let i = 0; i < 12; i++) {
    sx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.03)';
    sx.beginPath();
    sx.moveTo(30 + i * 90, 128);
    sx.lineTo(70 + i * 90, 128);
    sx.lineTo(130 + i * 90, 0);
    sx.lineTo(90 + i * 90, 0);
    sx.closePath();
    sx.fill();
  }
  sx.fillStyle = '#ff2a1a';
  sx.fillRect(0, 0, 28, 128);
  sx.fillRect(996, 0, 28, 128);
  sx.fillStyle = 'rgba(255,255,255,0.7)';
  sx.fillRect(28, 8, 968, 3);
  sx.fillRect(28, 117, 968, 3);
  sx.font = 'italic 900 58px sans-serif';
  sx.textAlign = 'center';
  sx.textBaseline = 'middle';
  sx.shadowColor = 'rgba(0,12,48,0.6)';
  sx.shadowBlur = 6;
  sx.shadowOffsetY = 3;
  sx.fillStyle = '#ffffff';
  sx.fillText('WORLD CHAMPIONSHIP  ·  APEX GP', 512, 66);
  sx.shadowColor = 'transparent';
  sx.shadowBlur = 0;
  sx.shadowOffsetY = 0;
  const sponsorAlbedo = configureTex(new THREE.CanvasTexture(sc), aniso, { srgb: true });

  // Official FIA F1 World Championship Paddock & Billboard Banner (replaces Kenney "TankCo" placeholders)
  const [pbc, pbx] = makeCanvas(512, 256);
  const pbGrad = pbx.createLinearGradient(0, 0, 512, 256);
  pbGrad.addColorStop(0, '#0a0f1d');
  pbGrad.addColorStop(0.5, '#111a2e');
  pbGrad.addColorStop(1, '#070b14');
  pbx.fillStyle = pbGrad;
  pbx.fillRect(0, 0, 512, 256);
  pbx.fillStyle = '#e10600';
  pbx.fillRect(0, 0, 512, 22);
  pbx.fillRect(0, 234, 512, 22);
  pbx.fillStyle = '#facc15';
  pbx.fillRect(0, 22, 512, 5);
  pbx.fillStyle = '#f8fafc';
  pbx.font = 'italic 900 48px "Chakra Petch", sans-serif';
  pbx.textAlign = 'center';
  pbx.textBaseline = 'middle';
  pbx.fillText('APEX GP · FIA 2026', 256, 98);
  pbx.fillStyle = '#38bdf8';
  pbx.font = '700 26px "JetBrains Mono", monospace';
  pbx.fillText('PIRELLI · ARAMCO · DHL · ROLEX', 256, 168);
  const paddockSponsorBanner = configureTex(new THREE.CanvasTexture(pbc), aniso, { srgb: true });

  // ======================================================================
  // 12. CONTACT SHADOW: High-SSAO full-chassis floor + 4-wheel occlusion map (256x512)
  // ======================================================================
  const [shc] = paintCanvas(256, 512, (_u, _v, x, y, o) => {
    // Normalized [-1, 1] across the 2.45m x 5.45m car footprint
    const nx = (x + 0.5 - 128) / 120;
    const ny = (y + 0.5 - 256) / 244;

    // Main underbody + sidepod + wing silhouette ellipse
    const bodyDist = Math.hypot(nx / 0.72, ny / 0.92);
    const bodyCore = bodyDist >= 1 ? 0 : 0.82 * Math.pow(1 - smooth01((bodyDist - 0.20) / 0.80), 1.35);

    // Broad soft ambient penumbra around the car
    const outerDist = Math.hypot(nx / 0.98, ny / 1.0);
    const outerSoft = outerDist >= 1 ? 0 : 0.36 * Math.pow(1 - smooth01(outerDist), 1.6);

    // 4 deep wheel-well / tire contact patches (front & rear axles)
    const wheelPatch = (wx: number, wy: number) => {
      const wd = Math.hypot((nx - wx) / 0.27, (ny - wy) / 0.19);
      return wd >= 1 ? 0 : 0.76 * Math.pow(1 - smooth01(wd), 1.4);
    };
    const wheels = Math.max(
      wheelPatch(-0.62, -0.52),
      wheelPatch(0.62, -0.52),
      wheelPatch(-0.66, 0.54),
      wheelPatch(0.66, 0.54)
    );

    const a = clamp01(Math.max(bodyCore, wheels) + outerSoft * (1 - bodyCore));
    o[0] = 0;
    o[1] = 0;
    o[2] = 0;
    o[3] = a * 255;
  });
  const contactShadow = new THREE.CanvasTexture(shc);

  // ======================================================================
  // 13. SMOKE / DUST PUFF: multi-octave billowed volumetric cloud sprite
  // ======================================================================
  const [smc] = paintCanvas(192, 192, (u, v, _x, _y, o) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const d = Math.hypot(dx, dy);
    const n1 = fbm(u, v, 4, 4, 4, 1001);
    const n2 = fbm(u * 1.6 + 0.27, v * 1.6 - 0.19, 6, 6, 3, 1049);
    const billow = n1 * 0.65 + n2 * 0.35;
    const radial = clamp01(1 - d * (0.94 + (1 - billow) * 0.28));
    const a = smooth01(radial) * (0.28 + 0.92 * billow) * 0.68;
    const topLight = clamp01(0.55 - (dx * 0.45 + dy * 0.65));
    const lit = 0.78 + 0.22 * topLight + (billow - 0.5) * 0.14;
    o[0] = Math.min(255, 252 * lit);
    o[1] = Math.min(255, 253 * lit);
    o[2] = Math.min(255, 255 * lit);
    o[3] = clamp01(a) * 255;
  });
  const smokeSprite = configureTex(new THREE.CanvasTexture(smc), 1, { srgb: true });

  // ======================================================================
  // 14. LIGHT HALO: hot core, warm bloom and soft six-point flare
  // ======================================================================
  const [hlc] = paintCanvas(128, 128, (u, v, _x, _y, o) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const r = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const edge = Math.pow(clamp01(1 - r), 1.6);
    const core = Math.exp(-((r / 0.09) ** 2));
    const bloom = 0.62 * Math.exp(-r * 5.2);
    const ray = 0.34 * Math.exp(-r * 3.6) * Math.pow(Math.abs(Math.cos(ang * 3)), 22);
    const a = clamp01((core + bloom + ray) * edge * 1.15);
    const heat = clamp01(core * 1.4 + bloom * 0.6);
    o[0] = 255;
    o[1] = lerp(226, 252, heat);
    o[2] = lerp(172, 236, heat);
    o[3] = a * 255;
  });
  const lightHalo = configureTex(new THREE.CanvasTexture(hlc), 1, { srgb: true });

  return {
    asphaltAlbedo,
    asphaltBump,
    asphaltNormal,
    asphaltRoughness,
    grassAlbedo,
    grassBump,
    sandAlbedo,
    urbanPlazaAlbedo,
    kerbAlbedo,
    kerbBump,
    kerbNormal,
    gravelAlbedo,
    checkerAlbedo,
    carbonAlbedo,
    carbonBump,
    carbonNormal,
    carbonRoughness,
    tireBump,
    tireNormal,
    tireRoughness,
    brakeRotorAlbedo,
    brakeRotorNormal,
    alcantaraNormal,
    nomexNormal,
    wallAlbedo,
    streetWallAlbedo,
    buildingDayAlbedo,
    buildingNightAlbedo,
    pitFacadeAlbedo,
    concreteAlbedo,
    concreteBump,
    concreteNormal,
    foliageAlbedo,
    barkAlbedo,
    crowdAlbedo,
    sponsorAlbedo,
    paddockSponsorBanner,
    contactShadow,
    smokeSprite,
    lightHalo,
    dispose: () => {
      asphaltAlbedo.dispose();
      asphaltBump.dispose();
      asphaltNormal.dispose();
      asphaltRoughness.dispose();
      grassAlbedo.dispose();
      grassBump.dispose();
      sandAlbedo.dispose();
      urbanPlazaAlbedo.dispose();
      kerbAlbedo.dispose();
      kerbBump.dispose();
      kerbNormal.dispose();
      gravelAlbedo.dispose();
      checkerAlbedo.dispose();
      carbonAlbedo.dispose();
      carbonBump.dispose();
      carbonNormal.dispose();
      carbonRoughness.dispose();
      tireBump.dispose();
      tireNormal.dispose();
      tireRoughness.dispose();
      brakeRotorAlbedo.dispose();
      brakeRotorNormal.dispose();
      alcantaraNormal.dispose();
      nomexNormal.dispose();
      wallAlbedo.dispose();
      streetWallAlbedo.dispose();
      buildingDayAlbedo.dispose();
      buildingNightAlbedo.dispose();
      pitFacadeAlbedo.dispose();
      concreteAlbedo.dispose();
      concreteBump.dispose();
      concreteNormal.dispose();
      foliageAlbedo.dispose();
      barkAlbedo.dispose();
      crowdAlbedo.dispose();
      sponsorAlbedo.dispose();
      paddockSponsorBanner.dispose();
      contactShadow.dispose();
      smokeSprite.dispose();
      lightHalo.dispose();
    },
  };
}

/**
 * Generates a region-authentic painted FIA kerb albedo texture (e.g. Red/White classic,
 * Green/White/Red Monza, Red/Yellow Spa/Barcelona, Black/White Silverstone,
 * Blue/White Yas Marina/Miami, Orange/White Zandvoort, Green/Yellow Interlagos).
 */
export function createRegionKerbTexture(
  colors: string[],
  aniso = 8
): THREE.CanvasTexture {
  const palette = colors.length >= 2 ? colors : ['#d61f1f', '#edf1f5'];
  const [c, ctx] = makeCanvas(256, 512);
  const segCount = palette.length === 3 ? 6 : 4;
  const segH = 512 / segCount;

  for (let i = 0; i < segCount; i++) {
    ctx.fillStyle = palette[i % palette.length];
    ctx.fillRect(0, i * segH, 256, segH + 1);
  }

  // Subtle weathered concrete micro-grain & serrated drainage grooves
  const rng = createSeededRng(palette.join('').length * 997 + 13);
  for (let i = 0; i < 650; i++) {
    const x = rng() * 256;
    const y = rng() * 512;
    const a = 0.03 + rng() * 0.07;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(12,15,20,${a * 1.4})`;
    ctx.fillRect(x, y, 2 + rng() * 5, 2 + rng() * 6);
  }
  ctx.fillStyle = 'rgba(15,18,24,0.22)';
  for (let i = 0; i < segCount; i++) {
    ctx.fillRect(0, i * segH, 256, 4);
  }
  // Longitudinal bevel shadow line along inner crown
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.26)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.75, 'rgba(0,0,0,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  return configureTex(new THREE.CanvasTexture(c), aniso, { srgb: true, wrap: true });
}

/**
 * Generates FIA Grade-1 painted high-friction tarmac run-off chevrons (Yas Marina blue,
 * Bahrain/COTA red-white, Miami teal-coral, Red Bull Ring red-white).
 */
export function createFiaRunoffStripeTexture(
  baseHex: string,
  stripeHex: string,
  aniso = 8
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = stripeHex;
  for (let y = -256; y < 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 96);
    ctx.lineTo(256, y + 124);
    ctx.lineTo(0, y + 28);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle asphalt aggregate grit over painted surface
  const rng = createSeededRng(7331);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(10,14,20,0.08)';
    ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }

  return configureTex(new THREE.CanvasTexture(c), aniso, { srgb: true, wrap: true });
}

/**
 * Asynchronously upgrades a track asphalt MeshStandardMaterial with real 1K CC0 Poly Haven
 * PBR maps (/textures/asphalt_pbr_*.jpg). Procedural maps render immediately on boot so there
 * is zero pop-in or blank frames, and mobile GPUs skip the extra VRAM download automatically.
 */
export function loadExternalAsphaltPbrAsync(
  mat: THREE.MeshStandardMaterial,
  uRepeat: number,
  aniso: number,
  disposables: Array<{ dispose: () => void }>,
  isMobile = false
): void {
  if (typeof window === 'undefined' || isMobile) return;
  let cancelled = false;
  disposables.push({
    dispose: () => {
      cancelled = true;
    },
  });
  const loader = new THREE.TextureLoader();
  // Preserve existing lateral & longitudinal repeat if set on mat.map, otherwise use [2, uRepeat]
  const repX = mat.map ? mat.map.repeat.x : 2;
  const repY = mat.map && mat.map.repeat.y > 1 ? mat.map.repeat.y : uRepeat;

  const applyTex = (
    url: string,
    srgb: boolean,
    assign: (tex: THREE.Texture) => void
  ) => {
    loader.load(
      url,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repX, repY);
        tex.anisotropy = aniso;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        disposables.push(tex);
        assign(tex);
        mat.needsUpdate = true;
      },
      undefined,
      () => {
        // Keep instant procedural asphalt texture on error
      }
    );
  };

  applyTex('/textures/asphalt_pbr_diffuse.jpg', true, (t) => {
    mat.map = t;
    mat.color.setHex(0x646a74); // Neutral calibrated multiplier for dark scanned Poly Haven asphalt
  });
  applyTex('/textures/asphalt_pbr_normal.jpg', false, (t) => {
    mat.normalMap = t;
    mat.normalScale.set(1.05, 1.05);
  });
  applyTex('/textures/asphalt_pbr_roughness.jpg', false, (t) => {
    mat.roughnessMap = t;
  });
}
