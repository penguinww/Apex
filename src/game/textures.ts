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
  tireBump: THREE.CanvasTexture;
  tireNormal: THREE.CanvasTexture;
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

export function createDynamicGantryBanner(
  circuitName: string,
  city: string,
  isNight: boolean
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(2048, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, isNight ? '#050912' : '#090e16');
  grad.addColorStop(0.5, isNight ? '#111d32' : '#162030');
  grad.addColorStop(1, isNight ? '#050912' : '#090e16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 256);

  // Subtle LED dot-matrix scanline backing
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 24; y < 232; y += 8) {
    ctx.fillRect(40, y, 1968, 2);
  }

  ctx.fillStyle = isNight ? '#00e5ff' : '#dc0700';
  ctx.fillRect(0, 0, 2048, 20);
  ctx.fillRect(0, 236, 2048, 20);
  ctx.fillRect(0, 0, 36, 256);
  ctx.fillRect(2012, 0, 36, 256);

  // Brushed aluminum rivet frame
  ctx.fillStyle = 'rgba(255,255,255,0.26)';
  ctx.fillRect(36, 20, 1976, 4);
  ctx.fillRect(36, 232, 1976, 4);

  ctx.font = 'italic 900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  const label = `${circuitName.toUpperCase()}  ·  ${city.toUpperCase()}`;
  ctx.fillText(label.slice(0, 44), 1024, 114);

  ctx.font = 'bold 34px sans-serif';
  ctx.fillStyle = isNight ? '#38bdf8' : '#f87171';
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
  const aniso = Math.min(isMobile ? 8 : 16, Math.max(1, maxAnisotropy));
  const rng = createSeededRng(90210);

  // 1. High-Definition 1024px Multi-Scale Graded Asphalt Albedo + Tangent Normal + Roughness
  const [ac, ax] = makeCanvas(1024, 1024);
  const aImg = ax.createImageData(1024, 1024);
  const aData = aImg.data;
  for (let y = 0; y < 1024; y++) {
    const rowWave = Math.sin(y * 0.04) * 3.5;
    for (let x = 0; x < 1024; x++) {
      const u = x / 1024;
      const lat = Math.abs(u - 0.5) * 2;
      // Rich dark motorsport asphalt with twin rubbered racing grooves
      const groove =
        Math.exp(-Math.pow((lat - 0.25) * 3.0, 2)) * 15 +
        Math.exp(-Math.pow(lat * 2.2, 2)) * 8;
      // Multi-scale crushed granite mineral speckles
      const r1 = rng();
      const fineGrain = (r1 - 0.5) * 38;
      const sparkle = r1 > 0.962 ? 28 : r1 < 0.03 ? -15 : 0;
      const base = Math.max(14, Math.min(112, 44 - groove + fineGrain + sparkle + rowWave));
      const idx = (y * 1024 + x) * 4;
      aData[idx] = Math.round(base * 0.95);
      aData[idx + 1] = Math.round(base * 0.99);
      aData[idx + 2] = Math.round(base * 1.07);
      aData[idx + 3] = 255;
    }
  }
  ax.putImageData(aImg, 0, 0);

  // Broad bitumen weathering patches & paver seams
  for (let i = 0; i < 240; i++) {
    const px = rng() * 1024;
    const py = rng() * 1024;
    const rw = 26 + rng() * 130;
    const rh = 44 + rng() * 240;
    ax.fillStyle = i % 2 === 0 ? 'rgba(14,17,21,0.18)' : 'rgba(72,78,88,0.12)';
    ax.fillRect(px, py, rw, rh);
  }
  // Subtle longitudinal paver joints
  ax.fillStyle = 'rgba(10,12,15,0.22)';
  ax.fillRect(340, 0, 3, 1024);
  ax.fillRect(682, 0, 3, 1024);
  // Longitudinal tire-rubber marble streaks
  for (let i = 0; i < 320; i++) {
    const sx = 95 + rng() * 834;
    ax.fillStyle = 'rgba(8,10,13,0.24)';
    ax.fillRect(sx, rng() * 1024, 1.5 + rng() * 3.8, 55 + rng() * 210);
  }
  // Crisp FIA white track-edge limit lines with subtle tire scuffing
  ax.globalAlpha = 0.92;
  ax.fillStyle = '#f1f5f9';
  ax.fillRect(14, 0, 16, 1024);
  ax.fillRect(994, 0, 16, 1024);
  for (let i = 0; i < 120; i++) {
    ax.fillStyle = 'rgba(22,25,30,0.22)';
    ax.fillRect(i % 2 === 0 ? 12 : 992, rng() * 1024, 20, 4 + rng() * 10);
  }
  ax.globalAlpha = 1;
  const asphaltAlbedo = new THREE.CanvasTexture(ac);
  asphaltAlbedo.wrapS = asphaltAlbedo.wrapT = THREE.RepeatWrapping;
  asphaltAlbedo.colorSpace = THREE.SRGBColorSpace;
  asphaltAlbedo.anisotropy = aniso;

  // High-detail asphalt micro-aggregate heightmap -> both Bump and Tangent Normal Map
  const [abc, abx] = makeCanvas(512, 512);
  const abImg = abx.createImageData(512, 512);
  const abData = abImg.data;
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const n1 = rng();
      const coarse = Math.sin(x * 0.16) * Math.cos(y * 0.12) * 14;
      const v = Math.max(0, Math.min(255, Math.round(92 + n1 * 124 + coarse)));
      const idx = (y * 512 + x) * 4;
      abData[idx] = v;
      abData[idx + 1] = v;
      abData[idx + 2] = v;
      abData[idx + 3] = 255;
    }
  }
  abx.putImageData(abImg, 0, 0);
  const asphaltBump = new THREE.CanvasTexture(abc);
  asphaltBump.wrapS = asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = aniso;
  const asphaltNormal = heightCanvasToNormalTexture(abc, 2.2, aniso);

  const [arc, arx] = makeCanvas(512, 512);
  arx.fillStyle = '#dcdcdc';
  arx.fillRect(0, 0, 512, 512);
  // Rubbered-in racing line smoother (darker = lower roughness -> sharp floodlight & sun sheen)
  const rGrad = arx.createLinearGradient(0, 0, 512, 0);
  rGrad.addColorStop(0.0, 'rgba(242,242,242,0.95)');
  rGrad.addColorStop(0.24, 'rgba(150,150,150,0.95)');
  rGrad.addColorStop(0.5, 'rgba(132,132,132,0.95)');
  rGrad.addColorStop(0.76, 'rgba(150,150,150,0.95)');
  rGrad.addColorStop(1.0, 'rgba(242,242,242,0.95)');
  arx.fillStyle = rGrad;
  arx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const v = 115 + Math.floor(rng() * 120);
    arx.fillStyle = `rgba(${v},${v},${v},0.26)`;
    arx.fillRect(rng() * 512, rng() * 512, 2, 3);
  }
  const asphaltRoughness = new THREE.CanvasTexture(arc);
  asphaltRoughness.wrapS = asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = aniso;

  // 2. Natural Grass Turf (Multi-scale organic meadow + mowing stripes + micro-bump)
  const [gc, gx] = makeCanvas(512, 512);
  gx.fillStyle = '#3b5f24';
  gx.fillRect(0, 0, 512, 512);
  for (let stripe = 0; stripe < 4; stripe++) {
    gx.fillStyle = stripe % 2 === 0 ? 'rgba(86,132,52,0.24)' : 'rgba(38,68,22,0.24)';
    gx.fillRect(stripe * 128, 0, 128, 512);
  }
  for (let i = 0; i < 140; i++) {
    gx.fillStyle = i % 2 === 0 ? 'rgba(92,114,48,0.17)' : 'rgba(32,56,18,0.19)';
    gx.beginPath();
    gx.arc(rng() * 512, rng() * 512, 10 + rng() * 34, 0, Math.PI * 2);
    gx.fill();
  }
  const gTones = ['#2a4818', '#4e7930', '#608c3d', '#406526', '#718f46'];
  for (let i = 0; i < 30000; i++) {
    gx.fillStyle = gTones[i % gTones.length];
    gx.globalAlpha = 0.14 + rng() * 0.25;
    gx.fillRect(rng() * 512, rng() * 512, 1 + rng() * 2, 2 + rng() * 4);
  }
  gx.globalAlpha = 1;
  const grassAlbedo = new THREE.CanvasTexture(gc);
  grassAlbedo.wrapS = grassAlbedo.wrapT = THREE.RepeatWrapping;
  grassAlbedo.repeat.set(180, 180);
  grassAlbedo.colorSpace = THREE.SRGBColorSpace;
  grassAlbedo.anisotropy = aniso;

  const [gbc, gbx] = makeCanvas(256, 256);
  gbx.fillStyle = '#808080';
  gbx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 12000; i++) {
    const v = 64 + Math.floor(rng() * 128);
    gbx.fillStyle = `rgb(${v},${v},${v})`;
    gbx.fillRect(rng() * 256, rng() * 256, 1, 3);
  }
  const grassBump = new THREE.CanvasTexture(gbc);
  grassBump.wrapS = grassBump.wrapT = THREE.RepeatWrapping;
  grassBump.repeat.set(180, 180);
  grassBump.anisotropy = aniso;

  // 2b. Desert Sand / Wind-Rippled Arid Earth
  const [sdc, sdx] = makeCanvas(512, 512);
  sdx.fillStyle = '#b7986d';
  sdx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 10) {
    sdx.fillStyle = y % 20 === 0 ? 'rgba(224,198,156,0.18)' : 'rgba(130,104,70,0.15)';
    sdx.fillRect(0, y, 512, 5);
  }
  const sdTones = ['#ceb084', '#9e8157', '#d8bf95', '#8b7049'];
  for (let i = 0; i < 24000; i++) {
    sdx.fillStyle = sdTones[i % sdTones.length];
    sdx.globalAlpha = 0.14 + rng() * 0.22;
    sdx.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  sdx.globalAlpha = 1;
  const sandAlbedo = new THREE.CanvasTexture(sdc);
  sandAlbedo.wrapS = sandAlbedo.wrapT = THREE.RepeatWrapping;
  sandAlbedo.repeat.set(160, 160);
  sandAlbedo.colorSpace = THREE.SRGBColorSpace;
  sandAlbedo.anisotropy = aniso;

  // 2c. Urban Plaza / Architectural Paving
  const [upc, upx] = makeCanvas(512, 512);
  upx.fillStyle = '#363b43';
  upx.fillRect(0, 0, 512, 512);
  upx.strokeStyle = '#252930';
  upx.lineWidth = 2;
  for (let g = 0; g <= 512; g += 64) {
    upx.beginPath();
    upx.moveTo(g, 0);
    upx.lineTo(g, 512);
    upx.stroke();
    upx.beginPath();
    upx.moveTo(0, g);
    upx.lineTo(512, g);
    upx.stroke();
  }
  for (let i = 0; i < 16000; i++) {
    upx.fillStyle = i % 2 === 0 ? '#494f58' : '#282c33';
    upx.globalAlpha = 0.16;
    upx.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  upx.globalAlpha = 1;
  const urbanPlazaAlbedo = new THREE.CanvasTexture(upc);
  urbanPlazaAlbedo.wrapS = urbanPlazaAlbedo.wrapT = THREE.RepeatWrapping;
  urbanPlazaAlbedo.repeat.set(140, 140);
  urbanPlazaAlbedo.colorSpace = THREE.SRGBColorSpace;
  urbanPlazaAlbedo.anisotropy = aniso;

  // 3. High-Resolution FIA 3D-Ribbed Painted Kerbs + Tangent Normal Map
  const [kc, kx] = makeCanvas(512, 512);
  kx.fillStyle = '#cc0e18';
  kx.fillRect(0, 0, 512, 256);
  kx.fillStyle = '#f0f4f8';
  kx.fillRect(0, 256, 512, 256);
  // Concrete drainage step bevels & painted edge weathering
  kx.fillStyle = 'rgba(12,15,20,0.32)';
  for (let y = 0; y < 512; y += 32) {
    kx.fillRect(0, y, 512, 6);
  }
  kx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let y = 6; y < 512; y += 32) {
    kx.fillRect(0, y, 512, 3);
  }
  // Black tire rubber scuffs across apex kerbs
  for (let i = 0; i < 1100; i++) {
    kx.fillStyle = i % 3 === 0 ? 'rgba(10,12,16,0.28)' : 'rgba(255,255,255,0.09)';
    kx.fillRect(rng() * 460, rng() * 504, 14 + rng() * 48, 3 + rng() * 5);
  }
  const kerbAlbedo = new THREE.CanvasTexture(kc);
  kerbAlbedo.wrapS = kerbAlbedo.wrapT = THREE.RepeatWrapping;
  kerbAlbedo.colorSpace = THREE.SRGBColorSpace;
  kerbAlbedo.anisotropy = aniso;

  const [kbc, kbx] = makeCanvas(256, 256);
  kbx.fillStyle = '#808080';
  kbx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const grad = kbx.createLinearGradient(0, y, 0, y + 32);
    grad.addColorStop(0, '#323232');
    grad.addColorStop(0.28, '#efefef');
    grad.addColorStop(0.72, '#dcdcdc');
    grad.addColorStop(1, '#323232');
    kbx.fillStyle = grad;
    kbx.fillRect(0, y, 256, 32);
  }
  const kerbBump = new THREE.CanvasTexture(kbc);
  kerbBump.wrapS = kerbBump.wrapT = THREE.RepeatWrapping;
  kerbBump.anisotropy = aniso;
  const kerbNormal = heightCanvasToNormalTexture(kbc, 3.0, aniso);

  // 4. Deep Pebble Gravel Trap
  const [grc, grx] = makeCanvas(512, 512);
  grx.fillStyle = '#82745e';
  grx.fillRect(0, 0, 512, 512);
  const grTones = ['#a19176', '#615543', '#b3a388', '#746753'];
  for (let i = 0; i < 28000; i++) {
    grx.fillStyle = grTones[i % grTones.length];
    grx.globalAlpha = 0.30;
    const sz = 1.5 + rng() * 3.2;
    grx.fillRect(rng() * 512, rng() * 512, sz, sz);
  }
  grx.globalAlpha = 1;
  const gravelAlbedo = new THREE.CanvasTexture(grc);
  gravelAlbedo.wrapS = gravelAlbedo.wrapT = THREE.RepeatWrapping;
  gravelAlbedo.colorSpace = THREE.SRGBColorSpace;
  gravelAlbedo.anisotropy = aniso;

  // 5. Start/Finish Checker Line
  const [chc, chx] = makeCanvas(512, 128);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 16; c++) {
      chx.fillStyle = (r + c) % 2 === 0 ? '#111419' : '#f1f5f9';
      chx.fillRect(c * 32, r * 32, 32, 32);
    }
  }
  for (let i = 0; i < 1100; i++) {
    chx.fillStyle = 'rgba(18,20,24,0.18)';
    chx.fillRect(rng() * 512, rng() * 128, 2, 3);
  }
  const checkerAlbedo = new THREE.CanvasTexture(chc);
  checkerAlbedo.colorSpace = THREE.SRGBColorSpace;
  checkerAlbedo.anisotropy = aniso;

  // 6. Authentic 2x2 Diagonal Twill Motorsport Carbon Fiber Albedo + Height + Normal Map
  const [cac, cax] = makeCanvas(128, 128);
  const [cbc, cbx] = makeCanvas(128, 128);
  cax.fillStyle = '#15181e';
  cax.fillRect(0, 0, 128, 128);
  cbx.fillStyle = '#555555';
  cbx.fillRect(0, 0, 128, 128);
  const cell = 8;
  for (let gy = 0; gy < 16; gy++) {
    for (let gx0 = 0; gx0 < 16; gx0++) {
      const phase = (gx0 + gy) % 4;
      const isWarp = phase < 2;
      const px = gx0 * cell;
      const py = gy * cell;
      if (isWarp) {
        const gA = cax.createLinearGradient(px, py, px + cell, py);
        gA.addColorStop(0, '#14171d');
        gA.addColorStop(0.5, '#2b313c');
        gA.addColorStop(1, '#14171d');
        cax.fillStyle = gA;
        cax.fillRect(px, py, cell, cell - 1);

        const gH = cbx.createLinearGradient(px, py, px + cell, py);
        gH.addColorStop(0, '#444444');
        gH.addColorStop(0.5, '#dadada');
        gH.addColorStop(1, '#444444');
        cbx.fillStyle = gH;
        cbx.fillRect(px, py, cell, cell - 1);
      } else {
        const gA = cax.createLinearGradient(px, py, px, py + cell);
        gA.addColorStop(0, '#101318');
        gA.addColorStop(0.5, '#232933');
        gA.addColorStop(1, '#101318');
        cax.fillStyle = gA;
        cax.fillRect(px, py, cell - 1, cell);

        const gH = cbx.createLinearGradient(px, py, px, py + cell);
        gH.addColorStop(0, '#3a3a3a');
        gH.addColorStop(0.5, '#b6b6b6');
        gH.addColorStop(1, '#3a3a3a');
        cbx.fillStyle = gH;
        cbx.fillRect(px, py, cell - 1, cell);
      }
    }
  }
  const carbonAlbedo = new THREE.CanvasTexture(cac);
  carbonAlbedo.wrapS = carbonAlbedo.wrapT = THREE.RepeatWrapping;
  carbonAlbedo.repeat.set(14, 14);
  carbonAlbedo.colorSpace = THREE.SRGBColorSpace;
  carbonAlbedo.anisotropy = aniso;

  const carbonBump = new THREE.CanvasTexture(cbc);
  carbonBump.wrapS = carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(14, 14);
  const carbonNormal = heightCanvasToNormalTexture(cbc, 2.4, aniso, 14, 14);

  // 7. Slick Tire Rubber Micro-Grain & Tread Seam Bump + Normal Map
  const [trc, trx] = makeCanvas(128, 128);
  trx.fillStyle = '#808080';
  trx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    trx.fillStyle = y % 8 === 0 ? '#686868' : '#969696';
    trx.fillRect(0, y, 128, 2);
  }
  for (let i = 0; i < 2400; i++) {
    const v = 96 + Math.floor(rng() * 64);
    trx.fillStyle = `rgb(${v},${v},${v})`;
    trx.fillRect(rng() * 128, rng() * 128, 2, 1);
  }
  const tireBump = new THREE.CanvasTexture(trc);
  tireBump.wrapS = tireBump.wrapT = THREE.RepeatWrapping;
  tireBump.repeat.set(4, 12);
  const tireNormal = heightCanvasToNormalTexture(trc, 1.8, aniso, 4, 12);

  // 8. Tecpro / Armco Barrier Albedo (Permanent Kit)
  const [wc, wx] = makeCanvas(512, 128);
  wx.fillStyle = '#d8dee6';
  wx.fillRect(0, 0, 256, 128);
  wx.fillStyle = '#c41028';
  wx.fillRect(256, 0, 256, 128);
  wx.fillStyle = 'rgba(0,0,0,0.30)';
  wx.fillRect(0, 44, 512, 10);
  wx.fillRect(0, 110, 512, 18);
  wx.fillStyle = 'rgba(255,255,255,0.24)';
  wx.fillRect(0, 36, 512, 6);
  for (let i = 0; i < 450; i++) {
    wx.fillStyle = 'rgba(18,20,24,0.20)';
    wx.fillRect(rng() * 490, 50 + rng() * 60, 12 + rng() * 24, 3);
  }
  const wallAlbedo = new THREE.CanvasTexture(wc);
  wallAlbedo.colorSpace = THREE.SRGBColorSpace;
  wallAlbedo.anisotropy = aniso;

  // 8b. Concrete Street Barrier + Catch Fence Band (Street Kit)
  const [swc, swx] = makeCanvas(512, 256);
  swx.fillStyle = '#8e96a0';
  swx.fillRect(0, 112, 512, 144);
  for (let i = 0; i < 4500; i++) {
    swx.fillStyle = i % 2 === 0 ? 'rgba(60,65,72,0.16)' : 'rgba(220,225,232,0.12)';
    swx.fillRect(rng() * 512, 112 + rng() * 144, 2, 2);
  }
  swx.fillStyle = '#dc0700';
  swx.fillRect(0, 112, 256, 22);
  swx.fillStyle = '#eef2f6';
  swx.fillRect(256, 112, 256, 22);
  swx.fillStyle = '#1f252e';
  swx.fillRect(0, 0, 512, 112);
  swx.fillStyle = '#647080';
  for (let x = 0; x < 512; x += 24) {
    swx.fillRect(x, 0, 4, 112);
  }
  swx.fillStyle = 'rgba(140,155,175,0.28)';
  for (let y = 16; y < 112; y += 20) {
    swx.fillRect(0, y, 512, 2);
  }
  const streetWallAlbedo = new THREE.CanvasTexture(swc);
  streetWallAlbedo.colorSpace = THREE.SRGBColorSpace;
  streetWallAlbedo.anisotropy = aniso;

  // 8c. High-Resolution Curtain-Wall City Building Day & Night Facades (512x1024)
  const [bdc, bdx] = makeCanvas(512, 1024);
  bdx.fillStyle = '#53606e';
  bdx.fillRect(0, 0, 512, 1024);
  for (let y = 24; y < 1004; y += 36) {
    bdx.fillStyle = '#3a4450';
    bdx.fillRect(0, y - 6, 512, 6);
    bdx.fillStyle = 'rgba(255,255,255,0.08)';
    bdx.fillRect(0, y - 8, 512, 2);
    for (let x = 18; x < 490; x += 38) {
      const wGrad = bdx.createLinearGradient(x, y, x, y + 22);
      const bright = rng() > 0.28;
      wGrad.addColorStop(0, bright ? '#a8cae4' : '#3a4a5c');
      wGrad.addColorStop(1, bright ? '#6d94b5' : '#263342');
      bdx.fillStyle = wGrad;
      bdx.fillRect(x, y, 26, 22);
      // Sky reflection diagonal glint
      bdx.fillStyle = 'rgba(255,255,255,0.20)';
      bdx.fillRect(x + 2, y + 2, 10, 4);
    }
  }
  const buildingDayAlbedo = new THREE.CanvasTexture(bdc);
  buildingDayAlbedo.colorSpace = THREE.SRGBColorSpace;
  buildingDayAlbedo.anisotropy = aniso;

  const [bnc, bnx] = makeCanvas(512, 1024);
  bnx.fillStyle = '#090e1a';
  bnx.fillRect(0, 0, 512, 1024);
  const nightGlass = ['#fde19d', '#dceeff', '#8fc6f8', '#ffdf9e', '#bfefff', '#ffd0a6'];
  for (let y = 24; y < 1004; y += 34) {
    const floorLitBias = rng() > 0.32 ? 0.56 : 0.22;
    for (let x = 16; x < 492; x += 36) {
      const lit = rng() < floorLitBias;
      if (lit) {
        const baseCol = nightGlass[Math.floor(rng() * nightGlass.length)];
        bnx.fillStyle = baseCol;
        bnx.fillRect(x, y, 24, 18);
        // Subtle interior ceiling band & Venetian blind silhouette
        bnx.fillStyle = 'rgba(255,255,255,0.35)';
        bnx.fillRect(x, y, 24, 4);
        bnx.fillStyle = 'rgba(12,18,32,0.22)';
        bnx.fillRect(x, y + 12, 24, 6);
      } else {
        bnx.fillStyle = '#121c30';
        bnx.fillRect(x, y, 24, 18);
      }
    }
  }
  // Neon architectural crown accent stripe
  bnx.fillStyle = '#38bdf8';
  bnx.fillRect(0, 0, 512, 10);
  bnx.fillStyle = '#f43f5e';
  bnx.fillRect(0, 12, 512, 4);
  const buildingNightAlbedo = new THREE.CanvasTexture(bnc);
  buildingNightAlbedo.colorSpace = THREE.SRGBColorSpace;
  buildingNightAlbedo.anisotropy = aniso;

  // 9. High-Definition 2048x512 Pit Complex Architectural Facade
  const [pc, px] = makeCanvas(2048, 512);
  const pGrad = px.createLinearGradient(0, 0, 0, 512);
  pGrad.addColorStop(0, '#2a323e');
  pGrad.addColorStop(0.5, '#1d242e');
  pGrad.addColorStop(1, '#12171e');
  px.fillStyle = pGrad;
  px.fillRect(0, 0, 2048, 512);
  // Signature championship red & brushed aluminum fascia
  px.fillStyle = '#dc0700';
  px.fillRect(0, 0, 2048, 34);
  px.fillStyle = '#edf2f7';
  px.fillRect(0, 34, 2048, 8);
  for (let gx0 = 36; gx0 < 1980; gx0 += 128) {
    // Lower F1 team garage bay with illuminated overhead LED ceiling strip
    px.fillStyle = '#0a0e14';
    px.fillRect(gx0, 268, 102, 204);
    px.fillStyle = '#e0f2fe';
    px.fillRect(gx0 + 8, 274, 86, 8);
    // Garage metallic door slats & pit equipment silhouette
    px.fillStyle = '#252d38';
    for (let sy = 294; sy < 460; sy += 18) {
      px.fillRect(gx0 + 6, sy, 90, 7);
    }
    // Upper Paddock Club glass hospitality suite with interior glow + specular sky reflection
    const gGrad = px.createLinearGradient(gx0, 86, gx0, 202);
    gGrad.addColorStop(0, '#4c7190');
    gGrad.addColorStop(1, '#22364a');
    px.fillStyle = gGrad;
    px.fillRect(gx0, 86, 102, 116);
    px.fillStyle = 'rgba(210,235,255,0.24)';
    px.fillRect(gx0 + 8, 92, 34, 102);
    // Balcony safety glass rail
    px.fillStyle = 'rgba(255,255,255,0.28)';
    px.fillRect(gx0 - 4, 198, 110, 4);
  }
  px.font = 'bold 44px sans-serif';
  px.fillStyle = '#f8fafc';
  px.fillText('FIA PADDOCK CLUB  ·  TEAM GARAGES  ·  RACE CONTROL', 44, 244);
  const pitFacadeAlbedo = new THREE.CanvasTexture(pc);
  pitFacadeAlbedo.colorSpace = THREE.SRGBColorSpace;
  pitFacadeAlbedo.anisotropy = aniso;

  // 9b. Concrete Architecture Albedo + Bump + Tangent Normal Map
  const [cc, cx] = makeCanvas(512, 512);
  cx.fillStyle = '#9ea5ae';
  cx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 64) {
    cx.fillStyle = 'rgba(28,32,38,0.24)';
    cx.fillRect(0, y, 512, 2);
  }
  for (let x = 0; x < 512; x += 128) {
    cx.fillStyle = 'rgba(28,32,38,0.18)';
    cx.fillRect(x, 0, 2, 512);
  }
  for (let i = 0; i < 18000; i++) {
    cx.fillStyle = i % 2 === 0 ? 'rgba(55,60,68,0.14)' : 'rgba(225,230,235,0.12)';
    cx.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  const concreteAlbedo = new THREE.CanvasTexture(cc);
  concreteAlbedo.wrapS = concreteAlbedo.wrapT = THREE.RepeatWrapping;
  concreteAlbedo.repeat.set(4, 2);
  concreteAlbedo.colorSpace = THREE.SRGBColorSpace;
  concreteAlbedo.anisotropy = aniso;

  const [cbc2, cbx2] = makeCanvas(256, 256);
  cbx2.fillStyle = '#808080';
  cbx2.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    cbx2.fillStyle = '#484848';
    cbx2.fillRect(0, y, 256, 2);
  }
  for (let i = 0; i < 9000; i++) {
    const v = 86 + Math.floor(rng() * 84);
    cbx2.fillStyle = `rgb(${v},${v},${v})`;
    cbx2.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const concreteBump = new THREE.CanvasTexture(cbc2);
  concreteBump.wrapS = concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.repeat.set(4, 2);
  concreteBump.anisotropy = aniso;
  const concreteNormal = heightCanvasToNormalTexture(cbc2, 1.9, aniso, 4, 2);

  // 9c. Realistic Foliage Leaf Canopy & Tree Bark
  const [flc, flx] = makeCanvas(256, 256);
  flx.fillStyle = '#31521f';
  flx.fillRect(0, 0, 256, 256);
  const leafTones = ['#213c13', '#3c6326', '#4e7a33', '#294819', '#5e883d'];
  for (let i = 0; i < 2600; i++) {
    flx.fillStyle = leafTones[i % leafTones.length];
    flx.globalAlpha = 0.72;
    flx.beginPath();
    flx.ellipse(
      rng() * 256,
      rng() * 256,
      3 + rng() * 6,
      2 + rng() * 4,
      rng() * Math.PI,
      0,
      Math.PI * 2
    );
    flx.fill();
  }
  flx.globalAlpha = 1;
  const foliageAlbedo = new THREE.CanvasTexture(flc);
  foliageAlbedo.wrapS = foliageAlbedo.wrapT = THREE.RepeatWrapping;
  foliageAlbedo.colorSpace = THREE.SRGBColorSpace;
  foliageAlbedo.anisotropy = aniso;

  const [bkc, bkx] = makeCanvas(128, 256);
  bkx.fillStyle = '#4e3927';
  bkx.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 128; x += 6) {
    bkx.fillStyle = x % 12 === 0 ? '#3a281a' : '#634a34';
    bkx.fillRect(x, 0, 3, 256);
  }
  for (let i = 0; i < 1200; i++) {
    bkx.fillStyle = i % 2 === 0 ? 'rgba(25,18,12,0.28)' : 'rgba(115,92,68,0.2)';
    bkx.fillRect(rng() * 128, rng() * 256, 2, 12 + rng() * 18);
  }
  const barkAlbedo = new THREE.CanvasTexture(bkc);
  barkAlbedo.wrapS = barkAlbedo.wrapT = THREE.RepeatWrapping;
  barkAlbedo.colorSpace = THREE.SRGBColorSpace;
  barkAlbedo.anisotropy = aniso;

  // 10. High-Resolution Grandstand Spectator Crowd
  const [crc, crx] = makeCanvas(1024, 128);
  crx.fillStyle = '#181e26';
  crx.fillRect(0, 0, 1024, 128);
  const shirts = ['#dc0700', '#f8fafc', '#ff7b00', '#1d4ed8', '#facc15', '#00a19b', '#22c55e', '#e11d48'];
  for (let row = 0; row < 3; row++) {
    const baseY = 14 + row * 38;
    for (let i = 4; i < 1020; i += 9) {
      const shirtCol = shirts[((i + row * 19) * 7) % shirts.length];
      crx.fillStyle = shirtCol;
      crx.fillRect(i, baseY + 10 + (i % 5), 7, 22);
      crx.fillStyle = (i + row) % 3 === 0 ? '#dc0700' : '#f1c27d';
      crx.beginPath();
      crx.arc(i + 3.5, baseY + 6 + (i % 4), 3.2, 0, Math.PI * 2);
      crx.fill();
    }
  }
  const crowdAlbedo = new THREE.CanvasTexture(crc);
  crowdAlbedo.colorSpace = THREE.SRGBColorSpace;
  crowdAlbedo.anisotropy = aniso;

  // 11. High-Definition Trackside Advertising Boards
  const [sc, sx] = makeCanvas(1024, 128);
  sx.fillStyle = '#0b121e';
  sx.fillRect(0, 0, 1024, 128);
  sx.fillStyle = '#dc0700';
  sx.fillRect(0, 0, 28, 128);
  sx.fillRect(996, 0, 28, 128);
  sx.fillStyle = 'rgba(255,255,255,0.22)';
  sx.fillRect(28, 8, 968, 3);
  sx.fillRect(28, 117, 968, 3);
  sx.font = 'italic 900 58px sans-serif';
  sx.textAlign = 'center';
  sx.textBaseline = 'middle';
  sx.fillStyle = '#ffffff';
  sx.fillText('WORLD CHAMPIONSHIP  ·  APEX GP', 512, 66);
  const sponsorAlbedo = new THREE.CanvasTexture(sc);
  sponsorAlbedo.colorSpace = THREE.SRGBColorSpace;
  sponsorAlbedo.anisotropy = aniso;

  // 12. Soft Radial Contact Shadow
  const [shc, shx] = makeCanvas(128, 256);
  const grad = shx.createRadialGradient(64, 128, 12, 64, 128, 64);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  grad.addColorStop(0.52, 'rgba(0, 0, 0, 0.46)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  shx.fillStyle = grad;
  shx.fillRect(0, 0, 128, 256);
  const contactShadow = new THREE.CanvasTexture(shc);

  // 13. Soft Volumetric Billowing Smoke / Gravel Dust Puff Sprite
  const [smc, smx] = makeCanvas(128, 128);
  const puffOffsets = [
    [64, 64, 46, 0.42],
    [48, 56, 32, 0.34],
    [78, 58, 30, 0.32],
    [60, 76, 34, 0.30],
    [72, 46, 26, 0.24],
  ];
  for (const [px0, py0, r, alpha] of puffOffsets) {
    const g = smx.createRadialGradient(px0, py0, 2, px0, py0, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.55, `rgba(240,244,248,${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    smx.fillStyle = g;
    smx.beginPath();
    smx.arc(px0, py0, r, 0, Math.PI * 2);
    smx.fill();
  }
  const smokeSprite = new THREE.CanvasTexture(smc);
  smokeSprite.colorSpace = THREE.SRGBColorSpace;

  // 14. Soft Additive Stadium Floodlight Glow Halo Texture
  const [hlc, hlx] = makeCanvas(128, 128);
  const hGrad = hlx.createRadialGradient(64, 64, 2, 64, 64, 62);
  hGrad.addColorStop(0, 'rgba(255, 252, 238, 1.0)');
  hGrad.addColorStop(0.22, 'rgba(255, 240, 200, 0.58)');
  hGrad.addColorStop(0.58, 'rgba(255, 224, 175, 0.14)');
  hGrad.addColorStop(1, 'rgba(255, 220, 160, 0.0)');
  hlx.fillStyle = hGrad;
  hlx.fillRect(0, 0, 128, 128);
  const lightHalo = new THREE.CanvasTexture(hlc);
  lightHalo.colorSpace = THREE.SRGBColorSpace;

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
    tireBump,
    tireNormal,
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
      tireBump.dispose();
      tireNormal.dispose();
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
      contactShadow.dispose();
      smokeSprite.dispose();
      lightHalo.dispose();
    },
  };
}
