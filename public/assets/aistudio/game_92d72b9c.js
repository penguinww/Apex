/* ============================================================================
   APEX GP 3D — MERGED GAME (build v1)
   One fully playable game: 25 real tracks, 23 cars (player + 22 rivals),
   career F4 -> F3 -> F2 -> F1, plus quick race.
   ----------------------------------------------------------------------------
   Driving engine: Claude's f1-physics.js (bicycle model, 1/240 s step) for the
   player AND all rivals (one shared step function). Rivals: f1-rivals.js.
   Career: ChatGPT's career.js + seasons.json. Visuals: Gemini's sky dome
   GLSL + 3 kits / 5 lighting biomes / 11 team liveries / 4 series car
   shapes, converted to plain JS. Shell (HUD, rotate, touch, pause) from the
   base f1-game-rework artifact. See ../MERGE_NOTES.md for the full record.
   Loads from static files: no fetch, no ES modules, no server step.
   ============================================================================ */
(function(){
"use strict";

/* Snapshot THREE at script-eval time. If the cdnjs script failed to load, this
   is undefined and every later reference is a safe no-op via apexNoThree().
   This is what protects window.APEX_GAME from killing the whole file below. */
var THREE = (typeof window!=='undefined') ? window.THREE : undefined;

/* ---------- helpers ---------- */
var $=function(id){return document.getElementById(id);};
var clamp=function(v,a,b){return v<a?a:v>b?b:v;};
var lerp=function(a,b,t){return a+(b-a)*t;};
/* F1.fmt treats its argument as SECONDS (m:ss.mmm) — race times are seconds. */
var fmtS=function(s){return (s==null||!isFinite(s))?'--:--.---':F1.fmt(s);};
var fmtMs=function(ms){return fmtS(ms/1000);};
var pad2=function(n){return (n<10?'0':'')+n;};
function fmtRaceTime(t){var m=Math.floor(t/60),s=t-m*60;return m+':'+(s<10?'0':'')+s.toFixed(3);}

/* Visible boot-status line — reports where startup stopped. */
function boot(msg,isErr){
  try{
    var el=document.getElementById('bootStatus');
    if(!el) return;
    el.textContent='Boot: '+msg;
    el.style.color=isErr?'#ff6b6b':'#9aa7b4';
  }catch(e){}
}
/* Shown when Three.js itself is missing so the menu still works. */
function apexNoThree(){
  boot('Three.js failed to load from CDN — 3D disabled, menu still works.',true);
  var gl=document.getElementById('gl');
  if(gl){ gl.innerHTML='<div style="position:absolute;inset:0;display:grid;place-items:center;color:#ff6b6b;font:700 14px/1.5 system-ui;text-align:center;padding:20px;">3D engine unavailable.<br>Three.js (cdnjs) did not load.<br>Check your connection and reload.</div>'; }
}

/* ---------- data (loaded by the <script> tags in index.html) ---------- */
var TRACKS=window.APEX_TRACKS, SEASONS=window.APEX_SEASONS,
    SERIES=window.APEX_SERIES, LIVERIES=window.APEX_LIVERIES,
    Career=window.APEX_Career;

/* ---------- state ---------- */
var selectedTrack='silverstone', selectedSeries='F1', raceLength='short';
var difficulty=1.0;                 /* 0.9 Rookie / 0.97 Pro / 1.0 Legend: multiplies rival skill */
var playerColor='#e10600';
var career=null;                    /* loaded career object or null */
var f1race=null, f1track=null, trackData=null;
var carMeshes=[];                   /* {mesh, rec, spin:[...], frontL, frontR, rw, rain} */
var mode='menu';                    /* menu | racing | paused | finished */
var raceCfg=null;                   /* {trackSlug, series, laps, mode:'quick'|'career', careerRace} */
var boostMeter=1, boosting=false, drsActive=false, drsZoneName='';
var raceFinal=false, careerScored=false, resultsShown=false;
var menuAngle=0, camPos=null, camLook=null;
var quality='high';                 /* high | low (GPU scaling) */
var keys={up:false,down:false,left:false,right:false,boost:false};
var raceTime0=0, frameCount=0;

/* ---------- renderer / scene ---------- */
var renderer, scene, camera, skyDome=null, worldGroup=null, menuGroup=null;
var sunLight, hemiLight, ambLight;
var bounds={minX:-500,maxX:500,minZ:-500,maxZ:500,cx:0,cz:0,span:1000};

/* ---------- Gemini sky dome (shaders.ts createSkyDome, TS -> plain JS) ---------- */
var SKY_VERT=[
'varying vec3 vWorldDir;',
'void main(){',
'  vWorldDir = normalize(position);',
'  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
'}'
].join('\n');
var SKY_FRAG=[
'uniform float uTime;',
'uniform vec3 uSunDir;',
'uniform vec3 uZenithColor;',
'uniform vec3 uMidSkyColor;',
'uniform vec3 uHorizonColor;',
'uniform vec3 uSunColor;',
'uniform vec3 uCloudTint;',
'uniform float uNightFactor;',
'varying vec3 vWorldDir;',
'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
'float noise2D(vec2 p){',
'  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);',
'  float a = hash21(i); float b = hash21(i + vec2(1.0, 0.0));',
'  float c = hash21(i + vec2(0.0, 1.0)); float d = hash21(i + vec2(1.0, 1.0));',
'  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);',
'}',
'float fbm(vec2 p){ float v = 0.0; float amp = 0.5; for (int i = 0; i < 4; i++) { v += amp * noise2D(p); p *= 2.04; amp *= 0.5; } return v; }',
'void main(){',
'  vec3 dir = normalize(vWorldDir);',
'  float h = clamp(dir.y, 0.0, 1.0);',
'  vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));',
'  sky = mix(sky, uZenithColor, smoothstep(0.22, 0.88, h));',
'  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);',
'  float dayWeight = mix(1.0, 0.22, uNightFactor);',
'  float halo = pow(sunDot, 10.0) * 0.36 * dayWeight;',
'  float corona = pow(sunDot, 130.0) * 0.58 * dayWeight;',
'  float disc = smoothstep(0.9991, 0.9996, sunDot) * mix(1.15, 0.55, uNightFactor);',
'  sky += uSunColor * (halo + corona + disc);',
'  if (uNightFactor > 0.05 && dir.y > 0.05) {',
'    vec2 starGrid = dir.xz / (dir.y + 0.35) * 145.0;',
'    vec2 id = floor(starGrid); vec2 gv = fract(starGrid) - 0.5;',
'    float rnd = hash21(id);',
'    if (rnd > 0.965) {',
'      float d = length(gv);',
'      float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + rnd * 40.0);',
'      float star = smoothstep(0.24, 0.02, d) * twinkle * smoothstep(0.05, 0.32, dir.y);',
'      sky += vec3(0.85, 0.92, 1.0) * star * uNightFactor * 0.9;',
'    }',
'  }',
'  if (dir.y > 0.02) {',
'    vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);',
'    float c = fbm(cloudUv);',
'    float cloudMask = smoothstep(0.46, 0.78, c) * smoothstep(0.02, 0.20, dir.y);',
'    vec3 cloudCol = mix(uCloudTint, uSunColor, pow(sunDot, 4.0) * 0.42 * dayWeight);',
'    sky = mix(sky, cloudCol, cloudMask * mix(0.52, 0.22, uNightFactor));',
'  }',
'  gl_FragColor = vec4(sky, 1.0);',
'}'
].join('\n');
function createSkyDome(){
  var uniforms={
    uTime:{value:0},
    uSunDir:{value:new THREE.Vector3(0.55,0.48,0.35).normalize()},
    uZenithColor:{value:new THREE.Color(0x2a5a94)},
    uMidSkyColor:{value:new THREE.Color(0x6d9cc7)},
    uHorizonColor:{value:new THREE.Color(0xbcd3e6)},
    uSunColor:{value:new THREE.Color(0xfff1cf)},
    uCloudTint:{value:new THREE.Color(0xdbe5f2)},
    uNightFactor:{value:0.0}
  };
  var mat=new THREE.ShaderMaterial({uniforms:uniforms,side:THREE.BackSide,depthWrite:false,fog:false,
    vertexShader:SKY_VERT,fragmentShader:SKY_FRAG});
  var mesh=new THREE.Mesh(new THREE.SphereGeometry(5400,32,20),mat);
  mesh.frustumCulled=false;
  return{mesh:mesh,uniforms:uniforms,
    update:function(time,cx,cz){uniforms.uTime.value=time;mesh.position.set(cx,0,cz);},
    setPreset:function(preset){
      var u=uniforms;
      if(preset==='night'){
        u.uSunDir.value.set(-0.45,0.58,-0.45).normalize();
        u.uZenithColor.value.setHex(0x040711);u.uMidSkyColor.value.setHex(0x0c1528);
        u.uHorizonColor.value.setHex(0x1b2842);u.uSunColor.value.setHex(0xb8cff5);
        u.uCloudTint.value.setHex(0x1b263c);u.uNightFactor.value=1.0;
      }else if(preset==='golden'){
        u.uSunDir.value.set(0.75,0.20,-0.58).normalize();
        u.uZenithColor.value.setHex(0x213b66);u.uMidSkyColor.value.setHex(0x7c7b96);
        u.uHorizonColor.value.setHex(0xe2b185);u.uSunColor.value.setHex(0xffc978);
        u.uCloudTint.value.setHex(0xf2cfb3);u.uNightFactor.value=0.0;
      }else if(preset==='desert'){
        u.uSunDir.value.set(0.45,0.72,0.35).normalize();
        u.uZenithColor.value.setHex(0x3a70a8);u.uMidSkyColor.value.setHex(0x9ab3c7);
        u.uHorizonColor.value.setHex(0xe3d1b3);u.uSunColor.value.setHex(0xfff4d4);
        u.uCloudTint.value.setHex(0xf4ead8);u.uNightFactor.value=0.0;
      }else if(preset==='coastal'){
        u.uSunDir.value.set(0.48,0.62,0.42).normalize();
        u.uZenithColor.value.setHex(0x1860a8);u.uMidSkyColor.value.setHex(0x5fa8dc);
        u.uHorizonColor.value.setHex(0xcbe6f6);u.uSunColor.value.setHex(0xfff5db);
        u.uCloudTint.value.setHex(0xeef6fc);u.uNightFactor.value=0.0;
      }else{ /* afternoon */
        u.uSunDir.value.set(0.55,0.48,0.35).normalize();
        u.uZenithColor.value.setHex(0x2a5a94);u.uMidSkyColor.value.setHex(0x6d9cc7);
        u.uHorizonColor.value.setHex(0xbcd3e6);u.uSunColor.value.setHex(0xfff1cf);
        u.uCloudTint.value.setHex(0xdbe5f2);u.uNightFactor.value=0.0;
      }
    }};
}
/* Lighting per Gemini lighting preset (sky preset drives the dome; this drives
   the scene lights + fog so day and night tracks actually feel different). */
var LIGHTING={
  afternoon:{hemiSky:0xbfd9ff,hemiGround:0x3d7a4a,hemi:0.85,sun:0xfff2d9,sunI:1.5,amb:0x2a3438,ambI:0.45,fog:0xbcd3e6},
  coastal:  {hemiSky:0xcfe8ff,hemiGround:0x4a8a5a,hemi:0.9, sun:0xfff5db,sunI:1.55,amb:0x2a3438,ambI:0.45,fog:0xcbe6f6},
  desert:   {hemiSky:0xd8e4f0,hemiGround:0xc2a878,hemi:0.85,sun:0xfff4d4,sunI:1.7, amb:0x3a3428,ambI:0.4, fog:0xe3d1b3},
  golden:   {hemiSky:0x9a8fb0,hemiGround:0x6a5a44,hemi:0.6, sun:0xffc978,sunI:1.25,amb:0x3a2f28,ambI:0.4, fog:0xe2b185},
  night:    {hemiSky:0x1c2f55,hemiGround:0x0e1420,hemi:0.35,sun:0xb8cff5,sunI:0.55,amb:0x1a2438,ambI:0.55,fog:0x1b2842}
};
/* Ground colour per Gemini biome. */
var GROUND={
  temperate:0x359846, parkland:0x2f8a3e, coastal:0x3a9a52, desert:0xc2a878,
  desert_dusk:0xb08a5e, urban_day:0x6a6f75, night_neon:0x1a2027, night_desert:0x2a2118
};

/* ---------- audio (WebAudio synth, same approach as the base game) ---------- */
var AC=null, engOsc=null, engOsc2=null, engGain=null, engFilter=null, audioOn=true;
function initAudio(){
  if(AC) return;
  try{
    AC=new (window.AudioContext||window.webkitAudioContext)();
    engOsc=AC.createOscillator(); engOsc.type='sawtooth'; engOsc.frequency.value=55;
    engOsc2=AC.createOscillator(); engOsc2.type='square'; engOsc2.frequency.value=28;
    engFilter=AC.createBiquadFilter(); engFilter.type='lowpass'; engFilter.frequency.value=900; engFilter.Q.value=2;
    engGain=AC.createGain(); engGain.gain.value=0;
    engOsc.connect(engFilter); engOsc2.connect(engFilter);
    engFilter.connect(engGain); engGain.connect(AC.destination);
    engOsc.start(); engOsc2.start();
  }catch(e){ AC=null; }
}
function beep(freq,dur,type,vol){
  if(!AC||!audioOn) return;
  try{
    var o=AC.createOscillator(),g=AC.createGain();
    o.type=type||'sine'; o.frequency.value=freq;
    g.gain.setValueAtTime(vol||0.15,AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001,AC.currentTime+dur);
    o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime+dur);
  }catch(e){}
}
function setEngineSound(rpmFrac,speed,boostingNow){
  if(!AC||!engOsc) return;
  var f=55+rpmFrac*330+(boostingNow?35:0);
  engOsc.frequency.setTargetAtTime(f,AC.currentTime,0.05);
  engOsc2.frequency.setTargetAtTime(f*0.5+2,AC.currentTime,0.05);
  engFilter.frequency.setTargetAtTime(500+rpmFrac*2600,AC.currentTime,0.08);
  engGain.gain.setTargetAtTime(audioOn?0.05+rpmFrac*0.06+(speed>1?0.02:0):0,AC.currentTime,0.1);
}

/* ---------- input (keyboard + touch buttons in index.html) ---------- */
var KEYMAP={ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ShiftLeft:'boost',ShiftRight:'boost',Space:'boost'};
function bindInput(){
  window.addEventListener('keydown',function(e){
    if(e.code==='KeyT'&&!e.repeat){ toggleRotate(); return; }
    if(e.code==='KeyP'&&!e.repeat){ togglePause(); return; }
    if(e.code==='Escape'&&mode==='racing'){ togglePause(); return; }
    var k=KEYMAP[e.code]; if(k){ keys[k]=true; e.preventDefault(); }
  });
  window.addEventListener('keyup',function(e){ var k=KEYMAP[e.code]; if(k) keys[k]=false; });
  window.addEventListener('blur',function(){ keys.up=keys.down=keys.left=keys.right=keys.boost=false; });
  var bindHold=function(id,key){
    var el=$(id); if(!el) return;
    var on=function(e){ e.preventDefault(); keys[key]=true; el.classList.add('active'); };
    var off=function(e){ e.preventDefault(); keys[key]=false; el.classList.remove('active'); };
    el.addEventListener('pointerdown',on);
    el.addEventListener('pointerup',off); el.addEventListener('pointerleave',off); el.addEventListener('pointercancel',off);
    el.addEventListener('contextmenu',function(e){ e.preventDefault(); });
  };
  bindHold('btnLeft','left'); bindHold('btnRight','right');
  bindHold('btnGas','up'); bindHold('btnBrake','down'); bindHold('btnBoost','boost');
  var isTouch=('ontouchstart' in window)||navigator.maxTouchPoints>0||window.matchMedia('(pointer: coarse)').matches;
  if(isTouch) document.body.classList.add('touch-capable');
  window.addEventListener('touchstart',function(){ document.body.classList.add('touch-capable'); },{once:true,passive:true});
}

/* ---------- rotate (base-game manual rotate: whole #app rotates 90 deg) ---------- */
function toggleRotate(){
  var turned=document.body.classList.toggle('turned');
  var b=$('rotateBtn'); if(b){ b.textContent=turned?'⟲':'↻'; b.setAttribute('aria-pressed',turned?'true':'false'); }
  var b2=$('rotateBtn2'); if(b2) b2.setAttribute('aria-pressed',turned?'true':'false');
}
function bindRotate(){
  var b=$('rotateBtn'); if(b) b.addEventListener('click',function(){ toggleRotate(); });
  var b2=$('rotateBtn2'); if(b2) b2.addEventListener('click',function(){ toggleRotate(); });
  var h1=$('hintTurnBtn'); if(h1) h1.addEventListener('click',function(){ toggleRotate(); });
}


/* ---------- world building ---------- */
function mulberry32(seed){var a=seed>>>0;return function(){a=(a+0x6D2B79F5)>>>0;var t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};}
function hashStr(s){var h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function makeCanvasTex(w,h,draw){
  var c=document.createElement('canvas'); c.width=w; c.height=h;
  draw(c.getContext('2d'),w,h);
  var t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=4;
  return t;
}
function computeBounds(td){
  var minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9;
  for(var i=0;i<td.points.length;i++){var p=td.points[i];
    if(p[0]<minX)minX=p[0]; if(p[0]>maxX)maxX=p[0];
    if(p[1]<minZ)minZ=p[1]; if(p[1]>maxZ)maxZ=p[1];}
  bounds={minX:minX,maxX:maxX,minZ:minZ,maxZ:maxZ,cx:(minX+maxX)/2,cz:(minZ+maxZ)/2,span:Math.max(maxX-minX,maxZ-minZ)};
}
/* Interpolated sample of the F1.Track at arc position s (metres). */
function sampleAt(s){
  var T=f1track,N=T.N,ds=T.ds;
  s=((s%T.len)+T.len)%T.len;
  var f=s/ds,i=Math.floor(f)%N,j=(i+1)%N,a=f-Math.floor(f);
  return{x:lerp(T.cx[i],T.cx[j],a), z:lerp(T.cz[i],T.cz[j],a),
         tx:lerp(T.tx[i],T.tx[j],a), tz:lerp(T.tz[i],T.tz[j],a),
         nx:lerp(T.nx[i],T.nx[j],a), nz:lerp(T.nz[i],T.nz[j],a)};
}
function disposeGroup(g){
  if(!g) return;
  g.traverse(function(o){
    if(o.geometry) o.geometry.dispose();
    if(o.material){ if(o.material.map) o.material.map.dispose(); o.material.dispose(); }
  });
  if(g.parent) g.parent.remove(g);
}
function buildWorld(td){
  computeBounds(td);
  if(worldGroup) disposeGroup(worldGroup);
  worldGroup=new THREE.Group(); scene.add(worldGroup);
  var T=f1track,N=T.N,hw=T.hw,kit=td.kit||'permanent',lighting=td.lighting||'afternoon';
  var L=LIGHTING[lighting]||LIGHTING.afternoon;
  /* lights + fog per preset */
  hemiLight.color.setHex(L.hemiSky); hemiLight.groundColor.setHex(L.hemiGround); hemiLight.intensity=L.hemi;
  sunLight.color.setHex(L.sun); sunLight.intensity=L.sunI;
  var sd=skyDome.uniforms.uSunDir.value; sunLight.position.set(sd.x*300,Math.max(60,sd.y*300),sd.z*300);
  ambLight.color.setHex(L.amb); ambLight.intensity=L.ambI;
  scene.fog=new THREE.Fog(L.fog,250,1500);
  skyDome.setPreset(lighting);
  var isNight=(lighting==='night');
  var rng=mulberry32(hashStr(td.slug));

  /* ground */
  var gcol=GROUND[td.biome]||GROUND.temperate;
  var gsize=Math.max(bounds.span+900,1200);
  var ground=new THREE.Mesh(new THREE.PlaneGeometry(gsize,gsize),
    new THREE.MeshStandardMaterial({color:gcol,roughness:1,metalness:0}));
  ground.rotation.x=-Math.PI/2; ground.position.set(bounds.cx,-0.25,bounds.cz);
  ground.receiveShadow=false; worldGroup.add(ground);

  /* road ribbon (asphalt canvas texture with edge lines + rubbered centre) */
  var asphaltTex=makeCanvasTex(256,256,function(ctx,w,h){
    ctx.fillStyle='#3a3f45'; ctx.fillRect(0,0,w,h);
    for(var i=0;i<900;i++){ ctx.fillStyle='rgba(255,255,255,'+(Math.random()*0.05)+')';
      ctx.fillRect(Math.random()*w,Math.random()*h,2,2); }
    ctx.fillStyle='rgba(0,0,0,0.25)'; ctx.fillRect(w*0.32,0,w*0.36,h); /* rubbered racing line */
    ctx.fillStyle='#e8e8e8'; ctx.fillRect(0,0,7,h); ctx.fillRect(w-7,0,7,h); /* edge lines */
  });
  asphaltTex.repeat.set(Math.max(1,Math.round(T.len/45)),1);
  var pos=[],uv=[],idx=[];
  for(var i=0;i<=N;i++){
    var k=i%N;
    pos.push(T.cx[k]-T.nx[k]*hw,0,T.cz[k]-T.nz[k]*hw, T.cx[k]+T.nx[k]*hw,0,T.cz[k]+T.nz[k]*hw);
    uv.push(0,i/N*asphaltTex.repeat.x, 1,i/N*asphaltTex.repeat.x);
    if(i<N){var a=i*2;idx.push(a,a+1,a+2, a+1,a+3,a+2);}
  }
  var roadGeo=new THREE.BufferGeometry();
  roadGeo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  roadGeo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  roadGeo.setIndex(idx); roadGeo.computeVertexNormals();
  var road=new THREE.Mesh(roadGeo,new THREE.MeshStandardMaterial({map:asphaltTex,roughness:0.94,metalness:0}));
  worldGroup.add(road);

  /* kerbs: inside of corners (|curvature| large), alternating red/white blocks */
  var redPos=[],whitePos=[],redIdx=[],whiteIdx=[];
  var runStart=-1;
  function flushKerbs(a,b){
    if(b-a<2) return;
    var side=(T.k[a]>0)?1:-1; /* inside of the corner */
    var block=0;
    for(var i=a;i<b;i++){
      var k=i%N,k2=(i+1)%N;
      var lat0=side*hw, lat1=side*(hw+1.15);
      var v=[T.cx[k]+T.nx[k]*lat0,0.02,T.cz[k]+T.nz[k]*lat0,
             T.cx[k]+T.nx[k]*lat1,0.02,T.cz[k]+T.nz[k]*lat1,
             T.cx[k2]+T.nx[k2]*lat0,0.02,T.cz[k2]+T.nz[k2]*lat0,
             T.cx[k2]+T.nx[k2]*lat1,0.02,T.cz[k2]+T.nz[k2]*lat1];
      var arr=(Math.floor((i-a)*T.ds/4)%2===0)?redPos:whitePos;
      var idArr=(arr===redPos)?redIdx:whiteIdx;
      var base=arr.length/3;
      for(var q=0;q<12;q++) arr.push(v[q]);
      idArr.push(base,base+1,base+2, base+1,base+3,base+2);
      block++;
    }
  }
  for(var i=0;i<N+1;i++){
    var k=i%N,curv=Math.abs(T.k[k])>0.0045;
    if(curv&&runStart<0) runStart=i;
    if(!curv&&runStart>=0){ flushKerbs(runStart,i); runStart=-1; }
  }
  function kerbMesh(arr,idxArr,color){
    if(!arr.length) return null;
    var g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(arr,3));
    g.setIndex(idxArr); g.computeVertexNormals();
    return new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:color,roughness:0.85,metalness:0}));
  }
  var kr=kerbMesh(redPos,redIdx,0xe10600), kw=kerbMesh(whitePos,whiteIdx,0xf5f5f5);
  if(kr) worldGroup.add(kr); if(kw) worldGroup.add(kw);

  /* barriers: continuous low walls both sides (taller on street circuits) */
  var wallH=(kit==='street')?2.15:(isNight?1.35:1.08);
  function barrierMesh(side){
    var p=[],ix=[];
    for(var i=0;i<=N;i++){
      var k=i%N, lat=side*(hw+1.35);
      p.push(T.cx[k]+T.nx[k]*lat,0,T.cz[k]+T.nz[k]*lat, T.cx[k]+T.nx[k]*lat,wallH,T.cz[k]+T.nz[k]*lat);
      if(i<N){var a=i*2; ix.push(a,a+1,a+2, a+1,a+3,a+2);}
    }
    var g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    g.setIndex(ix); g.computeVertexNormals();
    return new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0xdfe3e6,roughness:0.6,metalness:0.1,side:THREE.DoubleSide}));
  }
  worldGroup.add(barrierMesh(1)); worldGroup.add(barrierMesh(-1));

  /* start/finish checker line + gantry at s=0 */
  var s0=sampleAt(0), ry=Math.atan2(s0.tx,s0.tz);
  var checkerTex=makeCanvasTex(128,32,function(ctx,w,h){
    for(var r=0;r<2;r++)for(var c=0;c<8;c++){ ctx.fillStyle=((r+c)%2===0)?'#111':'#fff'; ctx.fillRect(c*w/8,r*h/2,w/8,h/2); }
  });
  checkerTex.repeat.set(1,1);
  var line=new THREE.Mesh(new THREE.PlaneGeometry(hw*2+2,4),
    new THREE.MeshStandardMaterial({map:checkerTex,roughness:0.8}));
  line.rotation.x=-Math.PI/2; line.rotation.z=ry; line.position.set(s0.x,0.03,s0.z);
  worldGroup.add(line);
  var postMat=new THREE.MeshStandardMaterial({color:0x22262b,roughness:0.5,metalness:0.4});
  [-1,1].forEach(function(side){
    var post=new THREE.Mesh(new THREE.BoxGeometry(0.5,5.2,0.5),postMat);
    post.position.set(s0.x+s0.nx*side*(hw+2.2),2.6,s0.z+s0.nz*side*(hw+2.2));
    worldGroup.add(post);
  });
  var beam=new THREE.Mesh(new THREE.BoxGeometry(hw*2+5,1.3,0.7),
    new THREE.MeshStandardMaterial({color:0xe10600,roughness:0.5,metalness:0.2}));
  beam.position.set(s0.x,5.6,s0.z); beam.rotation.y=ry; worldGroup.add(beam);
  var signTex=makeCanvasTex(1024,128,function(ctx,w,h){
    ctx.fillStyle='#111'; ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#fff'; ctx.font='bold 64px Arial'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText('APEX GP  •  '+(td.circuit||td.name||'').toUpperCase(),w/2,h/2);
  });
  var sign=new THREE.Mesh(new THREE.PlaneGeometry(hw*2+4,1.1),
    new THREE.MeshBasicMaterial({map:signTex}));
  sign.position.set(s0.x,5.6,s0.z+0.4); sign.rotation.y=ry; worldGroup.add(sign);

  /* scenery by kit */
  if(kit==='street') buildStreetScenery(td,rng,isNight);
  else if(kit==='night') buildNightScenery(td,rng);
  else buildPermanentScenery(td,rng,isNight);
  return true;
}
/* Distance from (x,z) to the nearest centreline sample (coarse, every 6th sample). */
function distToTrack(x,z){
  var T=f1track,best=1e9;
  for(var i=0;i<T.N;i+=6){var dx=x-T.cx[i],dz=z-T.cz[i],d=dx*dx+dz*dz; if(d<best)best=d;}
  return Math.sqrt(best);
}
function scatterPoint(rng,margin){
  for(var t=0;t<40;t++){
    var x=bounds.minX-100+rng()*(bounds.span+200), z=bounds.minZ-100+rng()*(bounds.span+200);
    if(distToTrack(x,z)>margin) return{x:x,z:z};
  }
  return null;
}
function buildPermanentScenery(td,rng,isNight){
  var T=f1track,hw=T.hw;
  /* trees (instanced) */
  var count=(quality==='low')?70:200;
  var trunkGeo=new THREE.CylinderGeometry(0.16,0.24,1.8,5);
  var canopyGeo=new THREE.ConeGeometry(1.7,3.6,6);
  var trunkMat=new THREE.MeshStandardMaterial({color:0x6b4a2f,roughness:1});
  var canopyMat=new THREE.MeshStandardMaterial({color:0x2d7a32,roughness:1});
  var trunks=new THREE.InstancedMesh(trunkGeo,trunkMat,count);
  var canopies=new THREE.InstancedMesh(canopyGeo,canopyMat,count);
  var m4=new THREE.Matrix4(), q=new THREE.Quaternion(), sc=new THREE.Vector3(), pv=new THREE.Vector3();
  var col=new THREE.Color();
  var placed=0, guard=0;
  while(placed<count&&guard++<count*6){
    var p=scatterPoint(rng,hw+14); if(!p) break;
    var s=0.8+rng()*0.7;
    pv.set(p.x,0.9*s,p.z); q.setFromAxisAngle(new THREE.Vector3(0,1,0),rng()*Math.PI*2);
    sc.set(s,s,s); m4.compose(pv,q,sc); trunks.setMatrixAt(placed,m4);
    pv.set(p.x,(1.8+1.6)*s,p.z); m4.compose(pv,q,sc); canopies.setMatrixAt(placed,m4);
    col.setHSL(0.32+rng()*0.04,0.55,0.28+rng()*0.12); canopies.setColorAt(placed,col);
    placed++;
  }
  trunks.count=placed; canopies.count=placed;
  worldGroup.add(trunks); worldGroup.add(canopies);
  /* grandstands along the main straight */
  var standMat=new THREE.MeshStandardMaterial({color:0xe8e8e8,roughness:0.8});
  var roofMat=new THREE.MeshStandardMaterial({color:0xe10600,roughness:0.6});
  for(var gi=0;gi<4;gi++){
    var sm=sampleAt(40+gi*45), side=(gi%2===0)?1:-1;
    var stand=new THREE.Mesh(new THREE.BoxGeometry(26,6,9),standMat);
    stand.position.set(sm.x+sm.nx*side*(hw+16),3,sm.z+sm.nz*side*(hw+16));
    stand.rotation.y=Math.atan2(sm.tx,sm.tz); worldGroup.add(stand);
    var roof=new THREE.Mesh(new THREE.BoxGeometry(26,0.4,10),roofMat);
    roof.position.set(sm.x+sm.nx*side*(hw+16),6.3,sm.z+sm.nz*side*(hw+16));
    roof.rotation.y=Math.atan2(sm.tx,sm.tz); worldGroup.add(roof);
  }
  /* pit building on the inside near the start line */
  var pb=new THREE.Mesh(new THREE.BoxGeometry(64,5,9),
    new THREE.MeshStandardMaterial({color:0x9aa0a6,roughness:0.7}));
  var p0=sampleAt(60);
  pb.position.set(p0.x-p0.nx*(hw+14),2.5,p0.z-p0.nz*(hw+14));
  pb.rotation.y=Math.atan2(p0.tx,p0.tz); worldGroup.add(pb);
  /* tyre stacks at the 6 sharpest corners (outside) */
  var cornerIdx=[];
  for(var i=0;i<T.N;i++) cornerIdx.push(i);
  cornerIdx.sort(function(a,b){return Math.abs(T.k[b])-Math.abs(T.k[a]);});
  var chosen=[], ci=0;
  while(chosen.length<6&&ci<cornerIdx.length){
    var c=cornerIdx[ci++], ok=true;
    for(var j=0;j<chosen.length;j++){ var d=Math.abs(chosen[j]-c); if(d<60||d>T.N-60){ok=false;break;} }
    if(ok) chosen.push(c);
  }
  var tyreGeo=new THREE.CylinderGeometry(0.55,0.55,0.35,10);
  var tyreMat=new THREE.MeshStandardMaterial({color:0x1a1a1a,roughness:1});
  var tyres=new THREE.InstancedMesh(tyreGeo,tyreMat,chosen.length*9);
  var ti=0;
  chosen.forEach(function(c){
    var side=(T.k[c]>0)?-1:1; /* outside of the corner */
    for(var s2=0;s2<3;s2++) for(var h2=0;h2<3;h2++){
      var lat=side*(hw+3+s2*1.3);
      pv.set(T.cx[c]+T.nx[c]*lat,0.18+h2*0.36,T.cz[c]+T.nz[c]*lat);
      q.setFromAxisAngle(new THREE.Vector3(0,1,0),0); sc.set(1,1,1);
      m4.compose(pv,q,sc); tyres.setMatrixAt(ti++,m4);
    }
  });
  tyres.count=ti; worldGroup.add(tyres);
  if(isNight) addFloodlights(td,rng,8);
}
function buildStreetScenery(td,rng,isNight){
  var T=f1track,hw=T.hw;
  /* buildings with lit windows, outside the track */
  var winTex=makeCanvasTex(128,256,function(ctx,w,h){
    ctx.fillStyle='#3a3f46'; ctx.fillRect(0,0,w,h);
    for(var y=8;y<h-8;y+=22) for(var x=8;x<w-8;x+=18){
      ctx.fillStyle=(Math.random()<0.45)?'#ffd98a':'#20242a';
      ctx.fillRect(x,y,12,14);
    }
  });
  var tints=[0x8a94a0,0x7a6a58,0x5a6a7a];
  var mats=tints.map(function(c){return new THREE.MeshStandardMaterial({map:winTex,color:c,roughness:0.9});});
  var count=(quality==='low')?12:26;
  for(var i=0;i<count;i++){
    var p=scatterPoint(rng,hw+20); if(!p) continue;
    var bw=10+rng()*12, bh=8+rng()*22, bd=10+rng()*8;
    var b=new THREE.Mesh(new THREE.BoxGeometry(bw,bh,bd),mats[i%3]);
    b.position.set(p.x,bh/2,p.z); b.rotation.y=rng()*Math.PI; worldGroup.add(b);
  }
  /* a few trees in the gaps */
  var trunkGeo=new THREE.CylinderGeometry(0.16,0.24,1.8,5);
  var canopyGeo=new THREE.ConeGeometry(1.5,3.2,6);
  var trunks=new THREE.InstancedMesh(trunkGeo,new THREE.MeshStandardMaterial({color:0x6b4a2f,roughness:1}),30);
  var canopies=new THREE.InstancedMesh(canopyGeo,new THREE.MeshStandardMaterial({color:0x2d7a32,roughness:1}),30);
  var m4=new THREE.Matrix4(), q=new THREE.Quaternion(), sc=new THREE.Vector3(), pv=new THREE.Vector3();
  var placed=0, guard=0;
  while(placed<30&&guard++<200){
    var p2=scatterPoint(rng,hw+12); if(!p2) break;
    var s=0.8+rng()*0.6;
    pv.set(p2.x,0.9*s,p2.z); q.setFromAxisAngle(new THREE.Vector3(0,1,0),rng()*6); sc.set(s,s,s);
    m4.compose(pv,q,sc); trunks.setMatrixAt(placed,m4);
    pv.set(p2.x,3.2*s,p2.z); m4.compose(pv,q,sc); canopies.setMatrixAt(placed,m4);
    placed++;
  }
  trunks.count=placed; canopies.count=placed;
  worldGroup.add(trunks); worldGroup.add(canopies);
  if(isNight) addFloodlights(td,rng,14);
}
function buildNightScenery(td,rng){
  var T=f1track,hw=T.hw;
  /* floodlights all around the circuit */
  addFloodlights(td,rng,24);
  /* lit buildings in the distance */
  var winTex=makeCanvasTex(128,256,function(ctx,w,h){
    ctx.fillStyle='#2a2e36'; ctx.fillRect(0,0,w,h);
    for(var y=8;y<h-8;y+=20) for(var x=8;x<w-8;x+=16){
      ctx.fillStyle=(Math.random()<0.6)?'#ffd98a':'#14181e';
      ctx.fillRect(x,y,11,13);
    }
  });
  var mat=new THREE.MeshStandardMaterial({map:winTex,color:0x8a94a0,roughness:0.9});
  var count=(quality==='low')?10:20;
  for(var i=0;i<count;i++){
    var p=scatterPoint(rng,hw+40); if(!p) continue;
    var bw=12+rng()*14, bh=14+rng()*30, bd=12+rng()*10;
    var b=new THREE.Mesh(new THREE.BoxGeometry(bw,bh,bd),mat);
    b.position.set(p.x,bh/2,p.z); b.rotation.y=rng()*Math.PI; worldGroup.add(b);
  }
  /* a few palm-style trees near the track */
  var trunkGeo=new THREE.CylinderGeometry(0.14,0.2,2.4,5);
  var canopyGeo=new THREE.ConeGeometry(1.4,2.6,6);
  var trunks=new THREE.InstancedMesh(trunkGeo,new THREE.MeshStandardMaterial({color:0x5a4028,roughness:1}),24);
  var canopies=new THREE.InstancedMesh(canopyGeo,new THREE.MeshStandardMaterial({color:0x2a6a2e,roughness:1}),24);
  var m4=new THREE.Matrix4(), q=new THREE.Quaternion(), sc=new THREE.Vector3(), pv=new THREE.Vector3();
  var placed=0, guard=0;
  while(placed<24&&guard++<160){
    var p2=scatterPoint(rng,hw+10); if(!p2) break;
    var s=0.9+rng()*0.5;
    pv.set(p2.x,1.2*s,p2.z); q.setFromAxisAngle(new THREE.Vector3(0,1,0),rng()*6); sc.set(s,s,s);
    m4.compose(pv,q,sc); trunks.setMatrixAt(placed,m4);
    pv.set(p2.x,3.4*s,p2.z); m4.compose(pv,q,sc); canopies.setMatrixAt(placed,m4);
    placed++;
  }
  trunks.count=placed; canopies.count=placed;
  worldGroup.add(trunks); worldGroup.add(canopies);
}
function addFloodlights(td,rng,count){
  var T=f1track,hw=T.hw;
  var poleMat=new THREE.MeshStandardMaterial({color:0x3a3f45,roughness:0.6,metalness:0.5});
  var headMat=new THREE.MeshBasicMaterial({color:0xfff8d0});
  var poleGeo=new THREE.CylinderGeometry(0.14,0.18,12,6);
  var headGeo=new THREE.BoxGeometry(2.2,0.7,0.4);
  var poles=new THREE.InstancedMesh(poleGeo,poleMat,count);
  var heads=new THREE.InstancedMesh(headGeo,headMat,count);
  var m4=new THREE.Matrix4(), q=new THREE.Quaternion(), sc=new THREE.Vector3(), pv=new THREE.Vector3();
  for(var i=0;i<count;i++){
    var s=(i/count)*T.len, sm=sampleAt(s), side=(i%2===0)?1:-1;
    var x=sm.x+sm.nx*side*(hw+7), z=sm.z+sm.nz*side*(hw+7);
    pv.set(x,6,z); q.setFromAxisAngle(new THREE.Vector3(0,1,0),0); sc.set(1,1,1);
    m4.compose(pv,q,sc); poles.setMatrixAt(i,m4);
    pv.set(x,12.2,z); q.setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(sm.tx,sm.tz));
    m4.compose(pv,q,sc); heads.setMatrixAt(i,m4);
  }
  worldGroup.add(poles); worldGroup.add(heads);
}

/* ---------- cars (primitive F1 car, same approach as Gemini's buildFallbackCarRig:
   series shape from CAR_SERIES_SPECS, livery from SHOWCASE_LIVERIES) ---------- */
function box(parent,mat,sx,sy,sz,x,y,z){
  var m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat);
  m.position.set(x,y,z); parent.add(m); return m;
}
function makeF1Car(livery,series){
  var spec=(SERIES[series]||SERIES.F1).visual;
  var bs=spec.bodyScale, ws=spec.wheelScale, wts=spec.wheelTrackScale;
  var root=new THREE.Group();
  var body=new THREE.Group();
  body.scale.set(bs[0],bs[1],bs[2]);
  root.add(body);
  var bodyMat=new THREE.MeshStandardMaterial({color:livery.body,roughness:0.32,metalness:0.55});
  var secMat=new THREE.MeshStandardMaterial({color:livery.secondary,roughness:0.4,metalness:0.4});
  var accMat=new THREE.MeshStandardMaterial({color:livery.accent,roughness:0.4,metalness:0.3});
  var darkMat=new THREE.MeshStandardMaterial({color:0x141414,roughness:0.9,metalness:0.1});
  var tyreMat=new THREE.MeshStandardMaterial({color:0x0c0c0c,roughness:0.95});
  var hubMat=new THREE.MeshStandardMaterial({color:0xd8d8d8,roughness:0.3,metalness:0.8});
  /* monocoque + nose + wings + engine cover + sidepods (model faces +Z) */
  box(body,bodyMat,0.72,0.22,1.9, 0,0.34,0.1);
  box(body,secMat,0.30,0.12,1.5, 0,0.30,1.35);
  box(body,accMat,1.9,0.05,0.35, 0,0.18,2.15);            /* front wing */
  var rw=box(body,bodyMat,1.7,0.55,0.08, 0,0.72,-2.15);   /* rear wing (DRS flap) */
  box(body,bodyMat,0.5,0.30,1.3, 0,0.50,-0.55);           /* engine cover */
  box(body,secMat,0.35,0.22,1.1, -0.5,0.30,-0.3);         /* sidepods */
  box(body,secMat,0.35,0.22,1.1, 0.5,0.30,-0.3);
  box(body,darkMat,0.5,0.08,0.9, 0,0.24,0.1);             /* floor */
  /* halo (F1/F2/F3) or open roll hoop (F4) */
  var halo=null;
  if(spec.hasHalo){
    halo=new THREE.Mesh(new THREE.TorusGeometry(0.42,0.05,8,20,Math.PI),darkMat);
    halo.rotation.y=Math.PI/2; halo.position.set(0,0.58,0.35); body.add(halo);
  }else{
    var hoop=new THREE.Mesh(new THREE.TorusGeometry(0.24,0.045,8,16,Math.PI),darkMat);
    hoop.position.set(0,0.58,0.05); body.add(hoop);
  }
  /* driver helmet */
  var helmet=new THREE.Mesh(new THREE.SphereGeometry(0.17,12,10),
    new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.25,metalness:0.1}));
  helmet.position.set(0,0.62,0.35); body.add(helmet);
  /* rain light */
  var rain=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.1,0.05),
    new THREE.MeshBasicMaterial({color:0xff2020}));
  rain.position.set(0,0.45,-2.42); body.add(rain);
  /* wheels: steer pivot (front) -> spin group -> cylinder laid on its side */
  var spins=[],frontL=null,frontR=null;
  function wheel(side,front){
    var pivot=new THREE.Group();
    pivot.position.set(side*0.95*wts,0.34*ws[1],(front?1.55:-1.55)*bs[2]);
    root.add(pivot);
    var spin=new THREE.Group(); pivot.add(spin);
    var tyre=new THREE.Mesh(new THREE.CylinderGeometry(0.34,0.34,0.42,14),tyreMat);
    tyre.rotation.z=Math.PI/2; tyre.scale.set(ws[0],ws[1],ws[2]); spin.add(tyre);
    var hub=new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.16,0.44,10),hubMat);
    hub.rotation.z=Math.PI/2; hub.scale.set(ws[0],ws[1],ws[2]); spin.add(hub);
    spins.push(spin);
    return pivot;
  }
  frontL=wheel(-1,true); frontR=wheel(1,true);
  wheel(-1,false); wheel(1,false);
  root.userData={body:body,rw:rw,rain:rain,spins:spins,frontL:frontL,frontR:frontR};
  return root;
}
function liveryFor(team){
  if(!team) return{body:0xe10600,secondary:0xffffff,accent:0x111111};
  var l=LIVERIES[team];
  if(l) return{body:l.body,secondary:l.secondary,accent:l.accent};
  return{body:0xe10600,secondary:0xffffff,accent:0x111111};
}
function buildCarMeshes(){
  /* remove old meshes */
  for(var i=0;i<carMeshes.length;i++) scene.remove(carMeshes[i].mesh);
  carMeshes=[];
  if(!f1race) return;
  var series=raceCfg?raceCfg.series:selectedSeries;
  f1race.recs.forEach(function(rec){
    var liv=rec.isPlayer?{body:new THREE.Color(playerColor).getHex(),secondary:0xffffff,accent:0x111111}:liveryFor(rec.team);
    var mesh=makeF1Car(liv,series);
    scene.add(mesh);
    carMeshes.push({mesh:mesh,rec:rec,body:mesh.userData.body,rw:mesh.userData.rw,
      rain:mesh.userData.rain,spins:mesh.userData.spins,
      frontL:mesh.userData.frontL,frontR:mesh.userData.frontR});
  });
  placeCars(0);
}
function placeCars(dt){
  for(var i=0;i<carMeshes.length;i++){
    var cm=carMeshes[i], rec=cm.rec, car=rec.car;
    cm.mesh.position.set(car.x,0.02,car.z);
    cm.mesh.rotation.y=Math.PI/2-car.psi;
    cm.body.rotation.x=clamp(car.ax*0.0004,-0.02,0.02);
    cm.body.rotation.z=clamp(-car.ay*0.0004,-0.03,0.03);
    var spin=car.speed*dt/0.34;
    for(var w=0;w<cm.spins.length;w++) cm.spins[w].rotation.x+=spin;
    cm.frontL.rotation.y=car.delta; cm.frontR.rotation.y=car.delta;
    if(cm.rw) cm.rw.rotation.x=(rec.isPlayer&&drsActive)?-0.4:0;
    if(cm.rain) cm.rain.visible=(car.brk>0.1||car.speed<3);
  }
}
/* ---------- camera ---------- */
function updateCamera(dt){
  if(!camera) return;
  if(mode==='menu'){
    menuAngle+=dt*0.1;
    var s0=sampleAt(0), r=Math.max(60,bounds.span*0.12);
    var cx=s0.x+Math.cos(menuAngle)*r, cz=s0.z+Math.sin(menuAngle)*r;
    camera.position.set(cx,26,cz);
    camera.lookAt(s0.x,2,s0.z);
    return;
  }
  var pr=f1race?f1race.player:null; if(!pr) return;
  var car=pr.car, fx=Math.cos(car.psi), fz=Math.sin(car.psi);
  var tx=car.x-fx*9.5, tz=car.z-fz*9.5, ty=3.6;
  var lx=car.x+fx*7, lz=car.z+fz*7, ly=1.0;
  if(!camPos){ camPos=new THREE.Vector3(tx,ty,tz); camLook=new THREE.Vector3(lx,ly,lz); }
  var k=1-Math.exp(-dt*6);
  camPos.set(lerp(camPos.x,tx,k),lerp(camPos.y,ty,k),lerp(camPos.z,tz,k));
  camLook.set(lerp(camLook.x,lx,k),lerp(camLook.y,ly,k),lerp(camLook.z,lz,k));
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
/* ---------- menu preview: build the selected track + grid so the menu shows it ---------- */
var worldSlug=null;
function previewTrack(slug){
  var td=TRACKS[slug]; if(!td) return;
  selectedTrack=slug; trackData=td;
  F1.setCarConfig(SERIES[selectedSeries].physics);
  f1track=new F1.Track(td.points.map(function(p){return [p[0],p[1]];}),td.halfWidth,900);
  var opts=F1.Rivals.raceOptions({seed:2026});
  f1race=new F1.Race(f1track,{laps:3,drivers:opts.drivers,makeAI:opts.makeAI,playerSlot:opts.playerSlot});
  raceCfg=null;
  if(worldSlug!==slug){ buildWorld(td); worldSlug=slug; }
  buildCarMeshes();
  updateRaceInfo();
}

/* ---------- screens / messages ---------- */
var msgTimer=null;
function showScreen(name){
  var menu=$('menuScreen'), pause=$('pauseScreen'), fin=$('finishScreen'), hud=$('hud'), touch=$('touch');
  menu.classList.toggle('on',name==='menu');
  pause.classList.toggle('on',name==='pause');
  fin.classList.toggle('on',name==='finish');
  hud.classList.toggle('on',name==='game');
  document.body.classList.toggle('racing',name==='game'||name==='pause');
  if(touch) touch.classList.toggle('racing',name==='game');
  if(name==='menu'){ document.body.classList.remove('portrait-ok'); }
}
function showMsg(msg,sub){
  $('message').textContent=msg||'';
  $('subMessage').textContent=sub||'';
  if(msgTimer) clearTimeout(msgTimer);
  if(msg) msgTimer=setTimeout(function(){ $('message').textContent=''; $('subMessage').textContent=''; },2600);
}
function setLights(on){
  var lights=$('lights').children;
  for(var i=0;i<lights.length;i++) lights[i].classList.toggle('on',i<on);
}
var lastLights=-1;
function updateLights(){
  if(!f1race) return;
  if(f1race.state==='countdown'){
    var elapsed=4-f1race.cd;
    var on=clamp(Math.floor(elapsed/0.8)+1,1,5);
    if(on!==lastLights){ lastLights=on; setLights(on); beep(440,0.08,'square',0.12); }
    $('subMessage').textContent='RACE STARTS IN '+Math.ceil(f1race.cd)+'s';
  }else if(f1race.state==='racing'&&lastLights>=0){
    lastLights=-1; setLights(0);
    showMsg('GO!','LIGHTS OUT — RACE ON'); beep(880,0.25,'square',0.15);
  }
}
/* ---------- DRS ---------- */
function inDrsZone(u){
  var zones=trackData.drsZones||[];
  for(var i=0;i<zones.length;i++){
    var z=zones[i], a=z.startU, b=z.endU;
    var inside=(b>=a)?(u>=a&&u<=b):(u>=a||u<=b); /* wrap-around zones (Monaco) */
    if(inside) return z.name||('DRS Zone '+(i+1));
  }
  return null;
}
function updateDRS(){
  var pr=f1race?f1race.player:null;
  if(!pr||f1race.state!=='racing'){ drsActive=false; setDrsBadge(false); return; }
  var u=pr.s/f1track.len;
  var zone=inDrsZone(u);
  var gapOk=false;
  if(zone){
    var cls=f1race.classification();
    var myPos=cls.findIndex(function(x){return x.name==='You';});
    if(myPos>0){
      var ahead=f1race.recs.find(function(r){return r.name===cls[myPos-1].name;});
      if(ahead) gapOk=((ahead.prog-pr.prog)/Math.max(pr.car.speed,10))<1.0;
    }
  }
  drsActive=!!(zone&&gapOk);
  drsZoneName=zone||'';
  setDrsBadge(drsActive);
}
function setDrsBadge(on){
  var b=$('drsBadge'); if(!b) return;
  b.style.display=on?'inline':'none';
  if(on) b.textContent='DRS • '+drsZoneName;
}
function cornerAt(u){
  var corners=(trackData.corners||[]).filter(function(c){return c.u>0.02;});
  if(!corners.length) return '';
  var cur=null;
  for(var i=0;i<corners.length;i++){ if(corners[i].u<=u) cur=corners[i]; else break; }
  if(!cur) return '';
  return cur.name||'';
}
/* ---------- HUD ---------- */
var lastLapShown=0, topSpeed=0;
function resetHUD(){
  lastLapShown=0; topSpeed=0; lastLights=-1; setLights(0);
  $('speedVal').textContent='0'; $('gear').textContent='N';
  $('lapVal').textContent='1 / '+f1race.laps; $('timeVal').textContent='00:00.000';
  $('lapTimeVal').textContent='--:--.---'; $('bestVal').textContent='--:--';
  $('posVal').textContent='23'; $('gapVal').textContent='—'; $('progLap').textContent='1';
  $('boostFill').style.width='100%'; $('rivalDots').innerHTML=''; $('playerDot').style.left='0%';
  $('cornerVal').textContent=trackData?trackData.circuit:'';
}
function updateHUD(){
  var pr=f1race.player; if(!pr) return;
  var car=pr.car;
  topSpeed=Math.max(topSpeed,car.kmh);
  $('speedVal').textContent=Math.round(car.kmh);
  $('gear').textContent=car.rev?'R':car.gear;
  var rpmFrac=clamp((car.rpm-2000)/7000,0,1);
  $('needle').style.transform='rotate('+(-120+rpmFrac*240)+'deg)';
  $('lapVal').textContent=Math.min(pr.lap+1,f1race.laps)+' / '+f1race.laps;
  $('timeVal').textContent=fmtRaceTime(f1race.t);
  $('lapTimeVal').textContent=fmtS(pr.cur);
  $('bestVal').textContent=fmtS(pr.best);
  $('posVal').textContent=f1race.position(pr);
  var cls=f1race.classification();
  var myPos=cls.findIndex(function(x){return x.name==='You';});
  if(myPos===0) $('gapVal').textContent='LEADER';
  else{
    var ahead=f1race.recs.find(function(r){return r.name===cls[myPos-1].name;});
    if(ahead) $('gapVal').textContent='+'+((ahead.prog-pr.prog)/Math.max(pr.car.speed,5)).toFixed(1)+'s';
  }
  var total=f1race.laps*f1track.len;
  $('progLap').textContent=Math.min(pr.lap+1,f1race.laps);
  var cname=cornerAt(pr.s/f1track.len);
  if(cname) $('cornerVal').textContent=cname;
  $('boostFill').style.width=Math.round(boostMeter*100)+'%';
  var rd='';
  for(var i=0;i<f1race.recs.length;i++){
    var r=f1race.recs[i]; if(r.isPlayer) continue;
    var f=clamp(r.prog/total,0,1);
    rd+='<div class="dot" style="left:'+(f*100)+'%;background:'+(r.color||'#888')+';width:10px;height:10px;"></div>';
  }
  $('rivalDots').innerHTML=rd;
  $('playerDot').style.left=(clamp(pr.prog/total,0,1)*100)+'%';
  if(pr.lap>lastLapShown&&pr.lap<f1race.laps){
    lastLapShown=pr.lap;
    showMsg(pr.lap+1===f1race.laps?'FINAL LAP':'LAP '+(pr.lap+1),'LAP TIME '+fmtS(pr.last));
    beep(660,0.12,'sine',0.12);
  }
}
/* ---------- race setup ---------- */
function setupRace(cfg){
  var td=TRACKS[cfg.trackSlug]; if(!td) return;
  F1.setCarConfig(SERIES[cfg.series].physics);
  f1track=new F1.Track(td.points.map(function(p){return [p[0],p[1]];}),td.halfWidth,900);
  trackData=td;
  var opts=F1.Rivals.raceOptions({seed:2026+Math.floor(Math.random()*9000)});
  opts.drivers.forEach(function(d){
    d.skill=clamp(d.skill*cfg.difficulty,0.80,1.0);
    d.use=1-0.5*(1-d.skill);
  });
  f1race=new F1.Race(f1track,{laps:cfg.laps,drivers:opts.drivers,makeAI:opts.makeAI,playerSlot:opts.playerSlot});
  raceCfg=cfg; raceFinal=false; careerScored=false; resultsShown=false;
  boostMeter=1; boosting=false; drsActive=false;
  if(worldSlug!==cfg.trackSlug){ buildWorld(td); worldSlug=cfg.trackSlug; }
  buildCarMeshes();
  camPos=null; camLook=null;
  initAudio(); if(AC&&AC.state==='suspended') AC.resume();
  showScreen('game'); mode='racing';
  $('posTotal').textContent=' / 23';
  resetHUD();
  showMsg('LIGHTS OUT SOON','GET READY — HOLD W TO ACCELERATE');
}
function startQuickRace(){
  var laps=(raceLength==='full')?TRACKS[selectedTrack].laps:SERIES[selectedSeries].shortLaps;
  setupRace({trackSlug:selectedTrack,series:selectedSeries,laps:laps,mode:'quick',difficulty:difficulty});
}
function startCareerRace(next){
  var td=TRACKS[next.round.track];
  var laps=Career.getRaceLaps(next.series,td.laps,career.raceLength);
  setupRace({trackSlug:next.round.track,series:next.series,laps:laps,mode:'career',careerRace:next,difficulty:difficulty});
}
/* ---------- results + career scoring ---------- */
function showResults(){
  resultsShown=true; mode='finished';
  showScreen('finish');
  var pr=f1race.player;
  var myPos=f1race.position(pr);
  $('finalPos').textContent='P'+myPos;
  var msgs={
    1:'Victory at the '+(trackData.name||'Grand Prix')+'! You beat all 22 rivals.',
    2:'Podium finish! P2 — the win is one clean lap away.',
    3:'Podium finish! P3 — brake later into the slow corners and P1 is yours.'
  };
  $('finalMsg').textContent=msgs[myPos]||('Race complete — P'+myPos+'. Use the full width of the track, save boost for the main straight, and DRS will do the rest.');
  $('statTime').textContent=fmtRaceTime(pr.finishT||f1race.t);
  $('statBest').textContent=fmtS(pr.best);
  $('statTop').textContent=Math.round(topSpeed)+' km/h';
  $('careerNextBtn').style.display=(raceCfg&&raceCfg.mode==='career')?'block':'none';
  refreshResults();
  recordBestLap(myPos);
}
function refreshResults(){
  var cls=f1race.final||f1race.results||f1race.classification();
  var html='';
  cls.forEach(function(x){
    var time=x.time!=null?fmtRaceTime(x.time):(x.laps+' lap'+(x.laps===1?'':'s'));
    html+='<tr'+(x.name==='You'?' style="background:rgba(225,6,0,.18);"':'')+'><td>'+x.pos+'</td><td>'+x.name+(x.number?' <span style="opacity:.6;">#'+x.number+'</span>':'')+'</td><td>'+time+'</td><td>'+fmtS(x.best)+'</td></tr>';
  });
  $('resultsBody').innerHTML=html;
  if(!f1race.final){
    var note=$('resultsNote');
    if(note) note.textContent='Cars still racing — the table updates when the last car takes the flag.';
  }
}
function maybeScoreCareer(){
  if(!raceCfg||raceCfg.mode!=='career'||careerScored||!f1race.final||!career) return;
  careerScored=true;
  var cls=f1race.final;
  var myIdx=cls.findIndex(function(x){return x.name==='You';});
  var myPos=myIdx+1;
  var bestOverall=null;
  cls.forEach(function(x){ if(x.best!=null&&(bestOverall==null||x.best<bestOverall)) bestOverall=x.best; });
  var myBest=cls[myIdx].best;
  var fastest=(myBest!=null&&bestOverall!=null&&Math.abs(myBest-bestOverall)<0.001);
  var table=(raceCfg.careerRace.race.type==='sprint')?Career.SPRINT_POINTS:Career.RACE_POINTS;
  var rivals=[];
  cls.forEach(function(x){
    if(x.name==='You') return;
    var pts=(x.pos<=table.length)?table[x.pos-1]:0;
    if(x.best!=null&&bestOverall!=null&&Math.abs(x.best-bestOverall)<0.001&&x.pos<=10) pts+=1;
    /* id = name: career.js matches rivals by id OR name, and an undefined id
       matches the first entry (undefined === undefined), which would pile
       every rival's points onto one driver. A stable id keeps the standings
       honest. */
    rivals.push({id:x.name,name:x.name,points:pts,position:x.pos});
  });
  try{
    var out=Career.scoreRaceResult(career,{position:myPos,fastestLap:fastest,rivals:rivals},SEASONS);
    Career.saveCareer(career);
    var sum='P'+myPos+' — +'+out.points+' pts.'+(out.seasonFinished?' Season complete — finish the season from the career hub.':' Next: '+(out.currentRace?out.currentRace.round.name+' '+out.currentRace.race.name:'—'));
    var el=$('careerScoreNote'); if(el) el.textContent=sum;
  }catch(e){ console.warn('career scoring failed',e); }
}
function recordBestLap(myPos){
  try{
    var pr=f1race.player; if(!pr||pr.best==null) return;
    var key='apex-gp-best-lap';
    var prev=null; try{ prev=JSON.parse(localStorage.getItem(key)||'null'); }catch(e){}
    if(!prev||pr.best<prev.time){
      localStorage.setItem(key,JSON.stringify({track:trackData.slug,series:raceCfg.series,time:pr.best}));
      updateBestPill();
    }
  }catch(e){}
}
function updateBestPill(){
  try{
    var prev=JSON.parse(localStorage.getItem('apex-gp-best-lap')||'null');
    $('bestPill').textContent=prev?('BEST '+fmtS(prev.time)+' • '+(TRACKS[prev.track]?TRACKS[prev.track].circuit:prev.track)+' ('+prev.series+')'):'BEST —';
  }catch(e){ $('bestPill').textContent='BEST —'; }
}
/* ---------- pause / quit ---------- */
function togglePause(){
  if(mode==='racing'){ mode='paused'; showScreen('pause'); setEngineSound(0,0,false); }
  else if(mode==='paused'){ mode='racing'; showScreen('game'); }
}
function backToMenu(){
  mode='menu'; showScreen('menu');
  renderCareer();
  previewTrack(selectedTrack);
}
/* ---------- career hub ---------- */
function renderCareer(){
  var hub=$('careerHub'), nw=$('careerNew');
  if(career){
    nw.style.display='none'; hub.style.display='block';
    try{
      Career.renderCareerHub(hub,career,SEASONS,{
        onStartRace:function(next){ startCareerRace(next); },
        onFinishSeason:function(){
          try{
            var out=Career.finishSeason(career,SEASONS);
            Career.saveCareer(career);
            showMsg(out.promoted?('PROMOTED TO '+out.nextSeries+'!'):('SEASON COMPLETE — '+out.nextSeries),
              'Super Licence: '+out.licence.total+'/40 pts');
            renderCareer();
          }catch(e){ console.warn('finishSeason failed',e); }
        },
        onSave:function(){ renderCareer(); }
      });
    }catch(e){ hub.innerHTML='<p>Career data could not be loaded.</p>'; }
  }else{
    nw.style.display='block'; hub.style.display='none'; hub.innerHTML='';
  }
}
function loadCareer(){
  try{ career=Career.loadCareer(); }catch(e){ career=null; }
}
/* ---------- menu wiring ---------- */
function updateRaceInfo(){
  var td=TRACKS[selectedTrack];
  if(!td) return;
  var shortLaps=SERIES[selectedSeries].shortLaps;
  $('raceInfo').textContent=td.circuit+' • '+td.lengthKm+' km • '+td.laps+' laps full • '+shortLaps+' laps short ('+selectedSeries+')';
}
function populateTrackSelect(){
  var sel=$('trackSelect');
  sel.innerHTML='';
  var slugs=Object.keys(TRACKS).sort(function(a,b){return (TRACKS[a].round||99)-(TRACKS[b].round||99);});
  slugs.forEach(function(slug){
    var t=TRACKS[slug];
    var o=document.createElement('option');
    o.value=slug;
    o.textContent='Rd '+(t.round||'?')+' • '+t.name+' — '+(t.city||'')+' ('+t.lengthKm+' km)'+(t.bonus?' ★':'');
    sel.appendChild(o);
  });
  sel.value=selectedTrack;
}
function bindSeg(id,attr,cb){
  var seg=$(id); if(!seg) return;
  seg.querySelectorAll('button').forEach(function(b){
    b.addEventListener('click',function(){
      seg.querySelectorAll('button').forEach(function(x){x.classList.remove('sel');});
      b.classList.add('sel');
      cb(b.getAttribute(attr));
    });
  });
}
var COLOR_NAMES={'#e10600':'Scarlet Red — classic race livery','#005aff':'Royal Blue — calm and fast','#00a651':'Emerald Green — stands out on track','#ff6a00':'Sunset Orange — hard to miss','#161616':'Midnight Black — stealth mode','#f5c518':'Champion Yellow — sunshine and speed'};
function bindMenu(){
  populateTrackSelect();
  $('trackSelect').addEventListener('change',function(e){
    selectedTrack=e.target.value; updateRaceInfo(); previewTrack(selectedTrack);
  });
  bindSeg('seriesSeg','data-series',function(v){ selectedSeries=v; updateRaceInfo(); previewTrack(selectedTrack); });
  bindSeg('lengthSeg','data-length',function(v){ raceLength=v; updateRaceInfo(); });
  bindSeg('diffSeg','data-diff',function(v){ difficulty=parseFloat(v)||1; });
  var selDiff=$('diffSeg').querySelector('.sel');
  if(selDiff) difficulty=parseFloat(selDiff.getAttribute('data-diff'))||1;
  var sw=$('swatches');
  sw.querySelectorAll('button').forEach(function(b){
    b.addEventListener('click',function(){
      sw.querySelectorAll('button').forEach(function(x){x.classList.remove('sel');});
      b.classList.add('sel');
      playerColor=b.getAttribute('data-color');
      $('colorName').textContent=COLOR_NAMES[playerColor]||playerColor;
      previewTrack(selectedTrack);
    });
  });
  $('startBtn').addEventListener('click',function(){ initAudio(); startQuickRace(); });
  $('startCareerBtn').addEventListener('click',function(){
    initAudio();
    var name=($('driverName').value||'').trim()||'You';
    try{
      career=Career.createCareer({driverName:name,teamColor:playerColor,team:'APEX GP',seasons:SEASONS,raceLength:'short'});
      Career.saveCareer(career);
    }catch(e){ console.warn('createCareer failed',e); return; }
    renderCareer();
    var next=Career.getCurrentRace(career,SEASONS);
    if(next) startCareerRace(next);
  });
  $('howBtn').addEventListener('click',function(){ var h=$('howCard'); if(h) h.scrollIntoView({behavior:'smooth',block:'nearest'}); });
  $('resetBestBtn').addEventListener('click',function(){
    try{ localStorage.removeItem('apex-gp-best-lap'); }catch(e){}
    updateBestPill(); showMsg('BEST LAP RESET','');
  });
  $('againBtn').addEventListener('click',function(){ if(raceCfg) setupRace(raceCfg); });
  $('menuBtn').addEventListener('click',function(){ backToMenu(); });
  $('careerNextBtn').addEventListener('click',function(){ backToMenu(); });
  $('resumeBtn').addEventListener('click',function(){ togglePause(); });
  $('restartBtn2').addEventListener('click',function(){ if(raceCfg) setupRace(raceCfg); });
  $('quitBtn').addEventListener('click',function(){ backToMenu(); });
  $('pauseBtn').addEventListener('click',function(){ if(mode==='racing'||mode==='paused') togglePause(); });
  $('soundBtn').addEventListener('click',function(){
    audioOn=!audioOn; $('soundBtn').textContent=audioOn?'🔊':'🔇';
    if(!audioOn&&engGain) engGain.gain.setTargetAtTime(0,AC.currentTime,0.05);
  });
  $('fsBtn').addEventListener('click',function(){
    try{
      if(document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen();
    }catch(e){}
  });
  window.addEventListener('keydown',function(e){
    if(e.code==='KeyR'&&mode==='racing'&&raceCfg){ setupRace(raceCfg); }
  });
  updateRaceInfo(); updateBestPill();
}
/* ---------- main loop ---------- */
var lastTs=0;
function loop(ts){
  requestAnimationFrame(loop);
  var dt=Math.min(0.05,((ts-lastTs)/1000)||0.016); lastTs=ts;
  frameCount++;
  if(skyDome) skyDome.update(ts/1000,bounds.cx,bounds.cz);
  if(mode==='racing'&&f1race){
    var inp={throttle:keys.up?1:0,brake:keys.down?1:0,steer:(keys.right?1:0)-(keys.left?1:0),boost:0};
    var wantBoost=keys.boost;
    boosting=false;
    if(wantBoost&&f1race.state==='racing'){
      if(drsActive) boosting=true;
      else if(boostMeter>0.02){ boosting=true; boostMeter=Math.max(0,boostMeter-dt*0.25); }
    }
    if(!boosting&&f1race.state==='racing') boostMeter=Math.min(1,boostMeter+dt*0.06);
    inp.boost=boosting?1:0;
    f1race.update(dt,inp);
    updateDRS();
    placeCars(dt);
    updateHUD();
    updateLights();
    updateCamera(dt);
    var pr=f1race.player;
    if(pr) setEngineSound(clamp(pr.car.rpm/9000,0,1),pr.car.speed,boosting);
    if(f1race.state==='finished'&&!resultsShown) showResults();
    if(f1race.final&&!raceFinal){ raceFinal=true; refreshResults(); maybeScoreCareer(); }
  }else if(mode==='menu'){
    updateCamera(dt);
    if(f1race) placeCars(0);
  }else if(mode==='finished'){
    if(f1race&&!raceFinal){
      f1race.update(dt,{throttle:0,brake:0,steer:0,boost:0});
      placeCars(dt);
      if(f1race.final){ raceFinal=true; refreshResults(); maybeScoreCareer(); }
    }
    updateCamera(dt);
  }
  renderer.render(scene,camera);
}
/* ---------- boot ---------- */
function init(){
  if(window.__apexInit) return; window.__apexInit=true;

  /* ---- STAGE 1: bind the menu/UI FIRST. This must never be skipped. ---- */
  boot('binding UI…');
  try{
    bindInput(); bindRotate(); bindMenu();
    loadCareer(); renderCareer();
    updateRaceInfo(); updateBestPill();
  }catch(e){
    console.warn('UI bind failed',e);
    boot('UI bind failed: '+e.message,true);
    /* Keep going — the 3D block below may still succeed. */
  }
  boot('UI ready — starting 3D…');

  /* ---- STAGE 2: 3D setup, isolated so a failure cannot kill the menu. ---- */
  if(typeof THREE==='undefined'){ apexNoThree(); showScreen('menu'); return; }

  try{
    /* #gl is a holder <div> (index.html + CSS `#gl canvas`), not a canvas —
       passing it as the renderer canvas throws "getContext is not a function"
       in a real browser. Let Three.js create its own canvas and mount it. */
    var holder=$('gl');
    renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    if(holder){ holder.innerHTML=''; if(renderer.domElement) holder.appendChild(renderer.domElement); }
    var gl=renderer.getContext();
    var dbg=gl.getExtension('WEBGL_debug_renderer_info');
    var rendStr=dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):'';
    if(/SwiftShader|llvmpipe|Software|Basic Render/i.test(rendStr)){ quality='low'; renderer.setPixelRatio(1); }
    else renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    scene=new THREE.Scene();
    scene.background=new THREE.Color(0x0b1020);
    camera=new THREE.PerspectiveCamera(62,1,0.1,12000);
    camera.position.set(0,30,80);
    hemiLight=new THREE.HemisphereLight(0xbfd9ff,0x3d7a4a,0.85); scene.add(hemiLight);
    sunLight=new THREE.DirectionalLight(0xfff2d9,1.5); sunLight.position.set(150,220,100); scene.add(sunLight);
    ambLight=new THREE.AmbientLight(0x2a3438,0.45); scene.add(ambLight);
    skyDome=createSkyDome(); scene.add(skyDome.mesh);
    var stage=$('stage');
    function resize(){
      var w=stage.clientWidth||window.innerWidth, h=stage.clientHeight||window.innerHeight;
      renderer.setSize(w,h,false);
      camera.aspect=w/h; camera.updateProjectionMatrix();
    }
    window.addEventListener('resize',resize); resize();
    boot('building track preview…');
    previewTrack(selectedTrack);
    showScreen('menu');
    /* portrait rotate prompt is CSS-driven; the "Play like this" button opts
       out for this race. */
    var hp=$('hintPortraitBtn');
    if(hp) hp.addEventListener('click',function(){ document.body.classList.add('portrait-ok'); });
    boot('3D ready');
    requestAnimationFrame(loop);
  }catch(e){
    console.warn('3D setup failed',e);
    boot('3D failed: '+(e&&e.message?e.message:'unknown error'),true);
    /* Menu is already bound — leave it usable. */
    try{ showScreen('menu'); }catch(_){}
  }
}
window.addEventListener('DOMContentLoaded',init);
if(document.readyState!=='loading') init();

/* ---------- public API (merge + testing) ---------- */
window.APEX_GAME={
  version:'merge-1.1',
  THREE:THREE,   /* may be undefined if CDN failed — callers must check */
  race:function(){return f1race;},
  track:function(){return f1track;},
  trackData:function(){return trackData;},
  career:function(){return career;},
  mode:function(){return mode;},
  startQuick:startQuickRace,
  startCareerRace:startCareerRace,
  preview:previewTrack,
  setupRace:setupRace,
  series:function(){return SERIES;},
  tracks:function(){return TRACKS;}
};
})();