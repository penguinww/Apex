import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export interface ProceduralTextureSet {
  asphaltAlbedo: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  grassAlbedo: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  sandAlbedo: THREE.CanvasTexture;
  urbanPlazaAlbedo: THREE.CanvasTexture;
  kerbAlbedo: THREE.CanvasTexture;
  kerbBump: THREE.CanvasTexture;
  gravelAlbedo: THREE.CanvasTexture;
  checkerAlbedo: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  tireBump: THREE.CanvasTexture;
  wallAlbedo: THREE.CanvasTexture;
  streetWallAlbedo: THREE.CanvasTexture;
  buildingDayAlbedo: THREE.CanvasTexture;
  buildingNightAlbedo: THREE.CanvasTexture;
  pitFacadeAlbedo: THREE.CanvasTexture;
  concreteAlbedo: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  foliageAlbedo: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  crowdAlbedo: THREE.CanvasTexture;
  sponsorAlbedo: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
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
  grad.addColorStop(0, isNight ? '#060a12' : '#090e16');
  grad.addColorStop(0.5, isNight ? '#101a2c' : '#151e2c');
  grad.addColorStop(1, isNight ? '#060a12' : '#090e16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 256);

  ctx.fillStyle = isNight ? '#00e5ff' : '#dc0700';
  ctx.fillRect(0, 0, 2048, 20);
  ctx.fillRect(0, 236, 2048, 20);
  ctx.fillRect(0, 0, 36, 256);
  ctx.fillRect(2012, 0, 36, 256);

  // Brushed aluminum rivet frame
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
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

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(16, Math.max(1, maxAnisotropy));
  const rng = createSeededRng(90210);

  // 1. Photorealistic High-Definition Graded Asphalt Albedo + Micro-Aggregate Bump + Roughness Map
  const [ac, ax] = makeCanvas(1024, 1024);
  ax.fillStyle = '#262a2f';
  ax.fillRect(0, 0, 1024, 1024);
  // Subtle rubbered-in dark center racing groove
  const grooveGrad = ax.createLinearGradient(0, 0, 1024, 0);
  grooveGrad.addColorStop(0.0, 'rgba(46,51,58,0.35)');
  grooveGrad.addColorStop(0.22, 'rgba(20,23,27,0.42)');
  grooveGrad.addColorStop(0.5, 'rgba(14,16,20,0.52)');
  grooveGrad.addColorStop(0.78, 'rgba(20,23,27,0.42)');
  grooveGrad.addColorStop(1.0, 'rgba(46,51,58,0.35)');
  ax.fillStyle = grooveGrad;
  ax.fillRect(0, 0, 1024, 1024);
  // Broad bitumen weathering patches
  for (let i = 0; i < 260; i++) {
    const px = rng() * 1024;
    const py = rng() * 1024;
    const rw = 24 + rng() * 120;
    const rh = 40 + rng() * 220;
    ax.fillStyle = i % 2 === 0 ? 'rgba(18,21,25,0.16)' : 'rgba(64,70,78,0.12)';
    ax.fillRect(px, py, rw, rh);
  }
  // Fine crushed granite aggregate stones
  const tones = ['#3e444c', '#1e2226', '#505760', '#171a1e', '#5e6670'];
  for (let i = 0; i < 65000; i++) {
    ax.fillStyle = tones[i % tones.length];
    ax.globalAlpha = 0.1 + rng() * 0.24;
    const s = 1 + Math.floor(rng() * 2.1);
    ax.fillRect(rng() * 1024, rng() * 1024, s, s);
  }
  // Longitudinal tire-rubber marble streaks
  for (let i = 0; i < 240; i++) {
    const sx = 110 + rng() * 804;
    ax.fillStyle = 'rgba(10,12,15,0.22)';
    ax.fillRect(sx, rng() * 1024, 1.5 + rng() * 3.5, 50 + rng() * 180);
  }
  // Crisp FIA white track-edge limit lines
  ax.globalAlpha = 0.88;
  ax.fillStyle = '#eef2f6';
  ax.fillRect(14, 0, 16, 1024);
  ax.fillRect(994, 0, 16, 1024);
  ax.globalAlpha = 1;
  const asphaltAlbedo = new THREE.CanvasTexture(ac);
  asphaltAlbedo.wrapS = asphaltAlbedo.wrapT = THREE.RepeatWrapping;
  asphaltAlbedo.colorSpace = THREE.SRGBColorSpace;
  asphaltAlbedo.anisotropy = aniso;

  const [abc, abx] = makeCanvas(512, 512);
  abx.fillStyle = '#808080';
  abx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 36000; i++) {
    const v = 76 + Math.floor(rng() * 104);
    abx.fillStyle = `rgb(${v},${v},${v})`;
    abx.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  const asphaltBump = new THREE.CanvasTexture(abc);
  asphaltBump.wrapS = asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = aniso;

  const [arc, arx] = makeCanvas(512, 512);
  arx.fillStyle = '#d6d6d6';
  arx.fillRect(0, 0, 512, 512);
  // Rubbered-in racing line smoother (darker = lower roughness)
  const rGrad = arx.createLinearGradient(0, 0, 512, 0);
  rGrad.addColorStop(0.0, 'rgba(235,235,235,0.9)');
  rGrad.addColorStop(0.28, 'rgba(175,175,175,0.9)');
  rGrad.addColorStop(0.5, 'rgba(155,155,155,0.9)');
  rGrad.addColorStop(0.72, 'rgba(175,175,175,0.9)');
  rGrad.addColorStop(1.0, 'rgba(235,235,235,0.9)');
  arx.fillStyle = rGrad;
  arx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const v = 130 + Math.floor(rng() * 105);
    arx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    arx.fillRect(rng() * 512, rng() * 512, 2, 3);
  }
  const asphaltRoughness = new THREE.CanvasTexture(arc);
  asphaltRoughness.wrapS = asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = aniso;

  // 2. Natural Grass Turf (Multi-scale organic meadow + mowing variation + micro-bump)
  const [gc, gx] = makeCanvas(512, 512);
  gx.fillStyle = '#3f6327';
  gx.fillRect(0, 0, 512, 512);
  for (let stripe = 0; stripe < 4; stripe++) {
    gx.fillStyle = stripe % 2 === 0 ? 'rgba(84,126,52,0.22)' : 'rgba(44,74,26,0.22)';
    gx.fillRect(stripe * 128, 0, 128, 512);
  }
  for (let i = 0; i < 120; i++) {
    gx.fillStyle = i % 2 === 0 ? 'rgba(92,110,48,0.16)' : 'rgba(34,58,20,0.18)';
    gx.beginPath();
    gx.arc(rng() * 512, rng() * 512, 10 + rng() * 34, 0, Math.PI * 2);
    gx.fill();
  }
  const gTones = ['#2d4b1b', '#507b33', '#618d3f', '#426629', '#708d47'];
  for (let i = 0; i < 28000; i++) {
    gx.fillStyle = gTones[i % gTones.length];
    gx.globalAlpha = 0.14 + rng() * 0.24;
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
    sdx.fillStyle = y % 20 === 0 ? 'rgba(222,196,154,0.16)' : 'rgba(132,106,72,0.14)';
    sdx.fillRect(0, y, 512, 5);
  }
  const sdTones = ['#ceb084', '#9e8157', '#d8bf95', '#8b7049'];
  for (let i = 0; i < 22000; i++) {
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
  upx.fillStyle = '#383d45';
  upx.fillRect(0, 0, 512, 512);
  upx.strokeStyle = '#292d34';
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
  for (let i = 0; i < 15000; i++) {
    upx.fillStyle = i % 2 === 0 ? '#494f58' : '#2a2e35';
    upx.globalAlpha = 0.16;
    upx.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  upx.globalAlpha = 1;
  const urbanPlazaAlbedo = new THREE.CanvasTexture(upc);
  urbanPlazaAlbedo.wrapS = urbanPlazaAlbedo.wrapT = THREE.RepeatWrapping;
  urbanPlazaAlbedo.repeat.set(140, 140);
  urbanPlazaAlbedo.colorSpace = THREE.SRGBColorSpace;
  urbanPlazaAlbedo.anisotropy = aniso;

  // 3. High-Resolution FIA 3D-Ribbed Painted Kerbs + Rumble Bump Map
  const [kc, kx] = makeCanvas(512, 512);
  kx.fillStyle = '#c81018';
  kx.fillRect(0, 0, 512, 256);
  kx.fillStyle = '#eef2f6';
  kx.fillRect(0, 256, 512, 256);
  // Concrete step bevels and rubber tire scuffs across kerb
  kx.fillStyle = 'rgba(15,17,22,0.26)';
  for (let y = 0; y < 512; y += 32) {
    kx.fillRect(0, y, 512, 5);
  }
  for (let i = 0; i < 900; i++) {
    kx.fillStyle = i % 3 === 0 ? 'rgba(12,14,17,0.26)' : 'rgba(255,255,255,0.09)';
    kx.fillRect(rng() * 460, rng() * 504, 14 + rng() * 42, 3 + rng() * 5);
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
    grad.addColorStop(0, '#484848');
    grad.addColorStop(0.5, '#e2e2e2');
    grad.addColorStop(1, '#484848');
    kbx.fillStyle = grad;
    kbx.fillRect(0, y, 256, 32);
  }
  const kerbBump = new THREE.CanvasTexture(kbc);
  kerbBump.wrapS = kerbBump.wrapT = THREE.RepeatWrapping;
  kerbBump.anisotropy = aniso;

  // 4. Deep Pebble Gravel Trap
  const [grc, grx] = makeCanvas(512, 512);
  grx.fillStyle = '#83755f';
  grx.fillRect(0, 0, 512, 512);
  const grTones = ['#9e8e74', '#655947', '#b0a086', '#766955'];
  for (let i = 0; i < 26000; i++) {
    grx.fillStyle = grTones[i % grTones.length];
    grx.globalAlpha = 0.28;
    const sz = 1.5 + rng() * 3;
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
      chx.fillStyle = (r + c) % 2 === 0 ? '#14171c' : '#eceff3';
      chx.fillRect(c * 32, r * 32, 32, 32);
    }
  }
  for (let i = 0; i < 900; i++) {
    chx.fillStyle = 'rgba(20,22,25,0.16)';
    chx.fillRect(rng() * 512, rng() * 128, 2, 3);
  }
  const checkerAlbedo = new THREE.CanvasTexture(chc);
  checkerAlbedo.colorSpace = THREE.SRGBColorSpace;
  checkerAlbedo.anisotropy = aniso;

  // 6. Carbon Weave Bump Map
  const [cbc, cbx] = makeCanvas(64, 64);
  cbx.fillStyle = '#707070';
  cbx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      cbx.fillStyle = diag ? '#a6a6a6' : '#4a4a4a';
      cbx.fillRect(x, y, 7, 3);
      cbx.fillStyle = diag ? '#4a4a4a' : '#a6a6a6';
      cbx.fillRect(x, y + 4, 7, 3);
    }
  }
  const carbonBump = new THREE.CanvasTexture(cbc);
  carbonBump.wrapS = carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(16, 16);

  // 7. Tyre Rubber Bump Map
  const [trc, trx] = makeCanvas(64, 64);
  trx.fillStyle = '#808080';
  trx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 4) {
    trx.fillStyle = y % 8 === 0 ? '#686868' : '#909090';
    trx.fillRect(0, y, 64, 2);
  }
  const tireBump = new THREE.CanvasTexture(trc);
  tireBump.wrapS = tireBump.wrapT = THREE.RepeatWrapping;
  tireBump.repeat.set(4, 12);

  // 8. Tecpro / Armco Barrier Albedo (Permanent Kit)
  const [wc, wx] = makeCanvas(512, 128);
  wx.fillStyle = '#d5dbe2';
  wx.fillRect(0, 0, 256, 128);
  wx.fillStyle = '#bf1129';
  wx.fillRect(256, 0, 256, 128);
  // Armco metallic ribs & tire rub scuffs
  wx.fillStyle = 'rgba(0,0,0,0.28)';
  wx.fillRect(0, 44, 512, 10);
  wx.fillRect(0, 110, 512, 18);
  wx.fillStyle = 'rgba(255,255,255,0.22)';
  wx.fillRect(0, 36, 512, 6);
  for (let i = 0; i < 400; i++) {
    wx.fillStyle = 'rgba(18,20,24,0.18)';
    wx.fillRect(rng() * 490, 50 + rng() * 60, 12 + rng() * 24, 3);
  }
  const wallAlbedo = new THREE.CanvasTexture(wc);
  wallAlbedo.colorSpace = THREE.SRGBColorSpace;
  wallAlbedo.anisotropy = aniso;

  // 8b. Concrete Street Barrier + Catch Fence Band (Street Kit)
  const [swc, swx] = makeCanvas(512, 256);
  swx.fillStyle = '#8e96a0';
  swx.fillRect(0, 112, 512, 144);
  for (let i = 0; i < 4000; i++) {
    swx.fillStyle = i % 2 === 0 ? 'rgba(60,65,72,0.16)' : 'rgba(220,225,232,0.12)';
    swx.fillRect(rng() * 512, 112 + rng() * 144, 2, 2);
  }
  swx.fillStyle = '#dc0700';
  swx.fillRect(0, 112, 256, 22);
  swx.fillStyle = '#eef2f6';
  swx.fillRect(256, 112, 256, 22);
  swx.fillStyle = '#1f252e';
  swx.fillRect(0, 0, 512, 112);
  swx.fillStyle = '#5f6a78';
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

  // 8c. City Building Day & Night Facades
  const [bdc, bdx] = makeCanvas(256, 512);
  bdx.fillStyle = '#5e6b7a';
  bdx.fillRect(0, 0, 256, 512);
  for (let y = 16; y < 500; y += 28) {
    bdx.fillStyle = '#47525f';
    bdx.fillRect(0, y - 4, 256, 4);
    for (let x = 14; x < 242; x += 30) {
      bdx.fillStyle = rng() > 0.25 ? '#94b5d1' : '#3d4c5e';
      bdx.fillRect(x, y, 18, 16);
      bdx.fillStyle = 'rgba(255,255,255,0.18)';
      bdx.fillRect(x, y, 18, 3);
    }
  }
  const buildingDayAlbedo = new THREE.CanvasTexture(bdc);
  buildingDayAlbedo.colorSpace = THREE.SRGBColorSpace;
  buildingDayAlbedo.anisotropy = aniso;

  const [bnc, bnx] = makeCanvas(256, 512);
  bnx.fillStyle = '#0d1320';
  bnx.fillRect(0, 0, 256, 512);
  const nightGlass = ['#f6d992', '#dceaff', '#9bc2ee', '#ffe6b3'];
  for (let y = 18; y < 498; y += 26) {
    for (let x = 14; x < 242; x += 28) {
      const lit = rng() > 0.52;
      bnx.fillStyle = lit ? nightGlass[Math.floor(rng() * nightGlass.length)] : '#162033';
      bnx.fillRect(x, y, 16, 13);
    }
  }
  bnx.fillStyle = '#2dd4bf';
  bnx.fillRect(0, 0, 256, 7);
  const buildingNightAlbedo = new THREE.CanvasTexture(bnc);
  buildingNightAlbedo.colorSpace = THREE.SRGBColorSpace;
  buildingNightAlbedo.anisotropy = aniso;

  // 9. Pit Complex Architectural Facade
  const [pc, px] = makeCanvas(1024, 256);
  const pGrad = px.createLinearGradient(0, 0, 0, 256);
  pGrad.addColorStop(0, '#2a313c');
  pGrad.addColorStop(1, '#181d24');
  px.fillStyle = pGrad;
  px.fillRect(0, 0, 1024, 256);
  px.fillStyle = '#dc0700';
  px.fillRect(0, 0, 1024, 18);
  px.fillStyle = '#e5e9ef';
  px.fillRect(0, 18, 1024, 4);
  for (let gx0 = 20; gx0 < 980; gx0 += 64) {
    // Lower garage roller shutter with metallic slats
    px.fillStyle = '#0e1218';
    px.fillRect(gx0, 134, 50, 96);
    px.fillStyle = '#2c3440';
    for (let sy = 140; sy < 226; sy += 10) {
      px.fillRect(gx0 + 3, sy, 44, 4);
    }
    // Upper hospitality glass suite with reflection streak
    px.fillStyle = '#365269';
    px.fillRect(gx0, 44, 50, 56);
    px.fillStyle = 'rgba(185,220,255,0.22)';
    px.fillRect(gx0 + 4, 48, 18, 48);
  }
  px.font = 'bold 24px sans-serif';
  px.fillStyle = '#f3f6fa';
  px.fillText('FIA PADDOCK  ·  TEAM GARAGES  ·  RACE CONTROL', 24, 120);
  const pitFacadeAlbedo = new THREE.CanvasTexture(pc);
  pitFacadeAlbedo.colorSpace = THREE.SRGBColorSpace;
  pitFacadeAlbedo.anisotropy = aniso;

  // 9b. Concrete Architecture Albedo + Bump (Grandstands, Retaining Walls)
  const [cc, cx] = makeCanvas(512, 512);
  cx.fillStyle = '#9aa1aa';
  cx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 64) {
    cx.fillStyle = 'rgba(30,34,40,0.22)';
    cx.fillRect(0, y, 512, 2);
  }
  for (let x = 0; x < 512; x += 128) {
    cx.fillStyle = 'rgba(30,34,40,0.16)';
    cx.fillRect(x, 0, 2, 512);
  }
  for (let i = 0; i < 16000; i++) {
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
  for (let i = 0; i < 8000; i++) {
    const v = 86 + Math.floor(rng() * 84);
    cbx2.fillStyle = `rgb(${v},${v},${v})`;
    cbx2.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const concreteBump = new THREE.CanvasTexture(cbc2);
  concreteBump.wrapS = concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.repeat.set(4, 2);
  concreteBump.anisotropy = aniso;

  // 9c. Realistic Foliage Leaf Canopy & Tree Bark
  const [flc, flx] = makeCanvas(256, 256);
  flx.fillStyle = '#335421';
  flx.fillRect(0, 0, 256, 256);
  const leafTones = ['#233e15', '#3e6528', '#4f7a34', '#2b4a1b', '#5d863d'];
  for (let i = 0; i < 2400; i++) {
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
      // Spectator torso
      crx.fillStyle = shirtCol;
      crx.fillRect(i, baseY + 10 + (i % 5), 7, 22);
      // Spectator head / cap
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
  sx.fillStyle = 'rgba(255,255,255,0.18)';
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
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.44)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  shx.fillStyle = grad;
  shx.fillRect(0, 0, 128, 256);
  const contactShadow = new THREE.CanvasTexture(shc);

  return {
    asphaltAlbedo,
    asphaltBump,
    asphaltRoughness,
    grassAlbedo,
    grassBump,
    sandAlbedo,
    urbanPlazaAlbedo,
    kerbAlbedo,
    kerbBump,
    gravelAlbedo,
    checkerAlbedo,
    carbonBump,
    tireBump,
    wallAlbedo,
    streetWallAlbedo,
    buildingDayAlbedo,
    buildingNightAlbedo,
    pitFacadeAlbedo,
    concreteAlbedo,
    concreteBump,
    foliageAlbedo,
    barkAlbedo,
    crowdAlbedo,
    sponsorAlbedo,
    contactShadow,
    dispose: () => {
      asphaltAlbedo.dispose();
      asphaltBump.dispose();
      asphaltRoughness.dispose();
      grassAlbedo.dispose();
      grassBump.dispose();
      sandAlbedo.dispose();
      urbanPlazaAlbedo.dispose();
      kerbAlbedo.dispose();
      kerbBump.dispose();
      gravelAlbedo.dispose();
      checkerAlbedo.dispose();
      carbonBump.dispose();
      tireBump.dispose();
      wallAlbedo.dispose();
      streetWallAlbedo.dispose();
      buildingDayAlbedo.dispose();
      buildingNightAlbedo.dispose();
      pitFacadeAlbedo.dispose();
      concreteAlbedo.dispose();
      concreteBump.dispose();
      foliageAlbedo.dispose();
      barkAlbedo.dispose();
      crowdAlbedo.dispose();
      sponsorAlbedo.dispose();
      contactShadow.dispose();
    },
  };
}
