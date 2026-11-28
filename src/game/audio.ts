export type AudioSampleKey =
  | 'engineIdle'
  | 'engineMid'
  | 'engineHigh'
  | 'engineScream'
  | 'engineLoop'
  | 'turboSpool'
  | 'mgukWhine'
  | 'ersBoost'
  | 'aeroWind'
  | 'gearUpshift'
  | 'gearDownshift'
  | 'kerbHit'
  | 'tireSqueal'
  | 'tireSkidHeavy'
  | 'gravelLoop'
  | 'grassLoop'
  | 'crashLight'
  | 'crashHeavy'
  | 'crashExtreme'
  | 'barrierScrape'
  | 'crashScreech'
  | 'f1Flyby';

export const DOWNLOADED_AUDIO_MANIFEST: Record<AudioSampleKey, string> = {
  engineIdle: '/audio/f1_engine_idle.wav',
  engineMid: '/audio/f1_engine_mid.wav',
  engineHigh: '/audio/f1_engine_high.wav',
  engineScream: '/audio/f1_engine_scream.wav',
  engineLoop: '/audio/f1_engine_loop.wav',
  turboSpool: '/audio/turbo_spool.wav',
  mgukWhine: '/audio/mguk_whine.wav',
  ersBoost: '/audio/ers_boost.wav',
  aeroWind: '/audio/aero_wind.wav',
  gearUpshift: '/audio/gear_upshift.wav',
  gearDownshift: '/audio/gear_downshift.wav',
  kerbHit: '/audio/kerb_hit.wav',
  tireSqueal: '/audio/tire_squeal.wav',
  tireSkidHeavy: '/audio/tire_skid_heavy.wav',
  gravelLoop: '/audio/gravel_loop.wav',
  grassLoop: '/audio/grass_loop.wav',
  crashLight: '/audio/crash_light.wav',
  crashHeavy: '/audio/crash_heavy.wav',
  crashExtreme: '/audio/crash_extreme.wav',
  barrierScrape: '/audio/barrier_scrape.wav',
  crashScreech: '/audio/crash_screech.wav',
  f1Flyby: '/audio/f1_ferrari_f60_flyby.wav',
};

export type AudioCameraMode = 'cockpit' | 'helmet' | 'tcam' | 'nose' | 'chase';

export interface AudioCameraProfile {
  engineMult: number;
  turboMult: number;
  mgukMult: number;
  windMult: number;
  reverbMult: number;
  overrunMult: number;
  flutterMult: number;
  filterBaseHz: number;
  formantBaseHz: number;
  formantSpanHz: number;
  formantQ: number;
  lowpassBaseHz: number;
}

export const AUDIO_CAMERA_PROFILES: Record<AudioCameraMode, AudioCameraProfile> = {
  cockpit: {
    engineMult: 0.96,
    turboMult: 1.32,
    mgukMult: 1.38,
    windMult: 0.94,
    reverbMult: 0.68,
    overrunMult: 0.84,
    flutterMult: 1.28,
    filterBaseHz: 1240,
    formantBaseHz: 440,
    formantSpanHz: 660,
    formantQ: 2.0,
    lowpassBaseHz: 820,
  },
  helmet: {
    engineMult: 0.92,
    turboMult: 1.24,
    mgukMult: 1.46,
    windMult: 1.08,
    reverbMult: 0.56,
    overrunMult: 0.72,
    flutterMult: 1.18,
    filterBaseHz: 980,
    formantBaseHz: 360,
    formantSpanHz: 520,
    formantQ: 2.2,
    lowpassBaseHz: 660,
  },
  tcam: {
    engineMult: 0.86,
    turboMult: 1.4,
    mgukMult: 1.42,
    windMult: 0.84,
    reverbMult: 0.74,
    overrunMult: 0.76,
    flutterMult: 1.35,
    filterBaseHz: 1480,
    formantBaseHz: 520,
    formantSpanHz: 760,
    formantQ: 2.4,
    lowpassBaseHz: 900,
  },
  nose: {
    engineMult: 0.78,
    turboMult: 1.04,
    mgukMult: 0.92,
    windMult: 1.65,
    reverbMult: 0.92,
    overrunMult: 0.68,
    flutterMult: 0.96,
    filterBaseHz: 1380,
    formantBaseHz: 460,
    formantSpanHz: 680,
    formantQ: 1.7,
    lowpassBaseHz: 860,
  },
  chase: {
    engineMult: 1.1,
    turboMult: 0.88,
    mgukMult: 0.85,
    windMult: 1.2,
    reverbMult: 1.25,
    overrunMult: 1.25,
    flutterMult: 0.85,
    filterBaseHz: 1120,
    formantBaseHz: 340,
    formantSpanHz: 580,
    formantQ: 1.5,
    lowpassBaseHz: 720,
  },
};

export interface EngineAudioTelemetry {
  brake?: number;
  brakeGlow?: number;
  brakeLockup?: number;
  revLimiterActive?: boolean;
  pitLimiterActive?: boolean;
  inPitLane?: boolean;
  trackWetness?: number;
  engineLoad?: number;
  downshiftBlip?: boolean;
  shiftCutTimer?: number;
  drsActive?: boolean;
  inDrsZone?: boolean;
  bottoming?: number;
  series?: 'f4' | 'f3' | 'f2' | 'f1';
  dt?: number;
  wheelSurfaces?: readonly [string, string, string, string];
}

export interface SpatialRivalVoiceInput {
  x: number;
  z: number;
  vx: number;
  vz: number;
  speedMs: number;
  active?: boolean;
}

/**
 * Computes physical acoustic Doppler pitch ratio: c / (c + v_radial),
 * where v_radial < 0 when approaching (higher pitch) and > 0 when receding (lower pitch).
 */
export function computeDopplerPitchRatio(
  listenerX: number,
  listenerZ: number,
  listenerVx: number,
  listenerVz: number,
  sourceX: number,
  sourceZ: number,
  sourceVx: number,
  sourceVz: number,
  speedOfSound = 343
): number {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.25) return 1.0;
  const invDist = 1 / dist;
  const vRelRadial = ((sourceVx - listenerVx) * dx + (sourceVz - listenerVz) * dz) * invDist;
  const denom = Math.max(speedOfSound * 0.45, speedOfSound + vRelRadial);
  return Math.max(0.62, Math.min(1.55, speedOfSound / denom));
}

/**
 * Computes stereo pan in [-1 (left), +1 (right)] relative to listener's forward heading.
 * Uses right vector rx = -cos(heading), rz = sin(heading) matching physics.ts.
 */
export function computeSpatialStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerHeading: number,
  sourceX: number,
  sourceZ: number
): number {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.1) return 0;
  const rx = -Math.cos(listenerHeading);
  const rz = Math.sin(listenerHeading);
  const dotRight = (dx * rx + dz * rz) / dist;
  return Math.max(-1, Math.min(1, dotRight));
}

/**
 * Smooth inverse-distance loudness attenuation with graceful cutoff at maxDist.
 */
export function computeDistanceAttenuation(
  distM: number,
  refDist = 6,
  maxDist = 110
): number {
  if (distM >= maxDist) return 0;
  const clampedDist = Math.max(refDist, distM);
  const inv = refDist / clampedDist;
  const edgeFade = 1 - Math.max(0, (distM - maxDist * 0.72) / (maxDist * 0.28));
  return Math.max(0, Math.min(1, inv * edgeFade));
}

interface LoopingSampleChannel {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface PooledRivalVoice {
  oscPrimary: OscillatorNode;
  oscHarmonic: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
}

export class F1AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiterBus: AudioNode | null = null;

  // Spatial wall/tunnel reverb send (skipped on mobile lowPowerMode)
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private environmentReverbTarget = 0.08;

  // Decoded real audio buffers downloaded from internet (/public/audio/*.wav)
  private buffers: Partial<Record<AudioSampleKey, AudioBuffer>> = {};
  private loadingPromise: Promise<void> | null = null;
  private loadedCount = 0;

  // Continuous looping sample channels (multi-RPM engine bands, turbo, MGU-K, surfaces, wind, scrape)
  private loopChannels: Partial<Record<AudioSampleKey, LoopingSampleChannel>> = {};
  private sampleEngineBus: GainNode | null = null;
  private sampleEngineFilter: BiquadFilterNode | null = null;

  // 90-degree V6 1.6L Turbo-Hybrid firing-order synthesis layer (1.5x, 3x, 4.5x, 6x, 9x)
  private osc1x: OscillatorNode | null = null;
  private osc2x: OscillatorNode | null = null;
  private osc3x: OscillatorNode | null = null;
  private osc6x: OscillatorNode | null = null;
  private osc9x: OscillatorNode | null = null;
  private exhaustFormant: BiquadFilterNode | null = null;
  private exhaustLowpass: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Procedural fallback/reinforcement channels + carbon brake squeal
  private oscTurbo: OscillatorNode | null = null;
  private oscMguk: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private mgukGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private surfaceGain: GainNode | null = null;
  private surfaceFilter: BiquadFilterNode | null = null;
  private squealGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;
  private brakeSquealOsc: OscillatorNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;
  private brakeSquealGain: GainNode | null = null;
  private rainSprayFilter: BiquadFilterNode | null = null;
  private rainSprayGain: GainNode | null = null;

  // Pooled 3D positional rival engine voices (zero-GC hot path)
  private rivalVoices: PooledRivalVoice[] = [];
  private nearestIndices: number[] = [];
  private nearestDists: number[] = [];

  private muted = false;
  private unlocked = false;
  private isSilenced = false;
  private lowPowerMode = false;
  private cameraMode: AudioCameraMode = 'cockpit';
  private lastGear = 1;
  private lastSpeedMs = 0;
  private lastThrottle = 0;
  private lastDrsActive = false;
  private lastInDrsZone = false;
  private cracklePhase = 0;
  private lastOverrunPopTime = 0;
  private lastTurboFlutterTime = 0;
  private lastKerbPulseTime = 0;
  private lastFlybyTime = 0;
  private lastImpactTime = 0;
  private lastBottomingTime = 0;

  private createExhaustWaveshaper(ctx: AudioContext): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    const samples = 512;
    const curve = new Float32Array(samples);
    const drive = 3.4;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) * 0.85 + 0.12 * x;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    return shaper;
  }

  private createSoftLimiter(ctx: AudioContext): WaveShaperNode {
    const limiter = ctx.createWaveShaper();
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * 1.18) / Math.tanh(1.18);
    }
    limiter.curve = curve;
    limiter.oversample = 'none';
    return limiter;
  }

  private createWallReverbImpulse(ctx: AudioContext): AudioBuffer {
    const durationSec = 0.85;
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    // Deterministic seeded PRNG so stereo early wall reflections stay warm and consistent
    let seed = 0x51a7c3;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.75);
        // Emphasize early concrete-wall slapback taps in first 45ms
        const tap =
          i === Math.floor(ctx.sampleRate * (0.014 + ch * 0.004)) ||
          i === Math.floor(ctx.sampleRate * (0.029 + ch * 0.006)) ||
          i === Math.floor(ctx.sampleRate * (0.047 - ch * 0.005))
            ? 0.55
            : 0;
        const raw = nextRand() * env * 0.42 + tap;
        lp = lp * 0.62 + raw * 0.38;
        data[i] = lp;
      }
    }
    return ir;
  }

  public setLowPowerMode(enabled: boolean): void {
    this.lowPowerMode = enabled;
    if (this.reverbSendGain && this.ctx && enabled) {
      this.reverbSendGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public setCameraMode(mode: AudioCameraMode): void {
    this.cameraMode = mode;
  }

  public getCameraMode(): AudioCameraMode {
    return this.cameraMode;
  }

  /**
   * Adjusts environmental acoustic reflection level (0 = open plains, ~0.35 = street barriers, ~0.85 = Monaco tunnel).
   */
  public setEnvironmentReverb(amount: number): void {
    this.environmentReverbTarget = Math.max(0, Math.min(1, amount));
    if (!this.ctx || !this.reverbSendGain) return;
    if (this.lowPowerMode || this.muted) {
      this.reverbSendGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }
    const camMult = AUDIO_CAMERA_PROFILES[this.cameraMode].reverbMult;
    const wet = Math.min(0.42, this.environmentReverbTarget * 0.36 * camMult);
    this.reverbSendGain.gain.setTargetAtTime(wet, this.ctx.currentTime, 0.08);
  }

  public getLoadedSampleCount(): number {
    return this.loadedCount;
  }

  public getTotalSampleCount(): number {
    return Object.keys(DOWNLOADED_AUDIO_MANIFEST).length;
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Broadcast mastering chain: masterGain -> DynamicsCompressor -> Soft Limiter -> destination
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.56;

      if (typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 12;
        comp.ratio.value = 6;
        comp.attack.value = 0.003;
        comp.release.value = 0.09;
        const softLimit = this.createSoftLimiter(ctx);
        master.connect(comp);
        comp.connect(softLimit);
        softLimit.connect(ctx.destination);
        this.limiterBus = comp;
      } else {
        master.connect(ctx.destination);
        this.limiterBus = master;
      }
      this.masterGain = master;

      // Environment wall/tunnel stereo reverb send (active on desktop)
      if (!this.lowPowerMode && typeof ctx.createConvolver === 'function') {
        try {
          const conv = ctx.createConvolver();
          conv.buffer = this.createWallReverbImpulse(ctx);
          const revSend = ctx.createGain();
          revSend.gain.value = 0.04;
          revSend.connect(conv);
          conv.connect(master);
          this.reverbNode = conv;
          this.reverbSendGain = revSend;
        } catch {
          this.reverbNode = null;
          this.reverbSendGain = null;
        }
      }

      // Dedicated filter & bus for real multi-RPM recorded F1 engine WAV loops
      const sampleFilter = ctx.createBiquadFilter();
      sampleFilter.type = 'lowpass';
      sampleFilter.frequency.value = 3400;
      sampleFilter.Q.value = 1.15;

      const sampleBus = ctx.createGain();
      sampleBus.gain.value = 0;
      sampleFilter.connect(sampleBus);
      sampleBus.connect(master);
      if (this.reverbSendGain) {
        sampleBus.connect(this.reverbSendGain);
      }
      this.sampleEngineFilter = sampleFilter;
      this.sampleEngineBus = sampleBus;

      // 90° V6 Turbo-Hybrid firing-order harmonic body chain
      const shaper = this.createExhaustWaveshaper(ctx);
      const formant = ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.value = 540;
      formant.Q.value = 1.9;
      formant.gain.value = 5.2;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 1350;
      lowpass.Q.value = 1.5;

      const engGain = ctx.createGain();
      engGain.gain.value = 0;

      shaper.connect(formant);
      formant.connect(lowpass);
      lowpass.connect(engGain);
      engGain.connect(master);
      if (this.reverbSendGain) {
        engGain.connect(this.reverbSendGain);
      }

      this.exhaustFormant = formant;
      this.exhaustLowpass = lowpass;
      this.engineGain = engGain;

      const makeHarmonic = (type: OscillatorType, freq: number, mix: number) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        g.gain.value = mix;
        osc.connect(g);
        g.connect(shaper);
        osc.start();
        return osc;
      };

      // V6 4-stroke firing harmonics: 1.5x bank sub, 3x primary firing, 4.5x growl, 6x harmonic, 9x shriek
      this.osc1x = makeHarmonic('sawtooth', 105, 0.30);
      this.osc2x = makeHarmonic('sawtooth', 210, 0.34);
      this.osc3x = makeHarmonic('triangle', 315, 0.24);
      this.osc6x = makeHarmonic('sawtooth', 420, 0.16);
      this.osc9x = makeHarmonic('sine', 630, 0.09);

      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboGain.connect(master);
      this.turboGain = turboGain;

      const oscT = ctx.createOscillator();
      oscT.type = 'sine';
      oscT.frequency.value = 1850;
      oscT.connect(turboGain);
      oscT.start();
      this.oscTurbo = oscT;

      const mgukGain = ctx.createGain();
      mgukGain.gain.value = 0;
      mgukGain.connect(master);
      this.mgukGain = mgukGain;

      const oscM = ctx.createOscillator();
      oscM.type = 'triangle';
      oscM.frequency.value = 920;
      oscM.connect(mgukGain);
      oscM.start();
      this.oscMguk = oscM;

      // Carbon-carbon brake rotor whistle/squeal oscillator
      const brakeGain = ctx.createGain();
      brakeGain.gain.value = 0;
      const brakeFilter = ctx.createBiquadFilter();
      brakeFilter.type = 'bandpass';
      brakeFilter.frequency.value = 3150;
      brakeFilter.Q.value = 9.0;
      const brakeOsc = ctx.createOscillator();
      brakeOsc.type = 'sawtooth';
      brakeOsc.frequency.value = 3150;
      brakeOsc.connect(brakeFilter);
      brakeFilter.connect(brakeGain);
      brakeGain.connect(master);
      brakeOsc.start();
      this.brakeSquealOsc = brakeOsc;
      this.brakeFilter = brakeFilter;
      this.brakeSquealGain = brakeGain;

      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.78 * b0 + 0.22 * white;
        data[i] = b0 * 1.6;
      }
      this.noiseBuffer = noiseBuf;

      const surfSrc = ctx.createBufferSource();
      surfSrc.buffer = noiseBuf;
      surfSrc.loop = true;
      const surfFilter = ctx.createBiquadFilter();
      surfFilter.type = 'bandpass';
      surfFilter.frequency.value = 480;
      surfFilter.Q.value = 0.9;
      const surfGain = ctx.createGain();
      surfGain.gain.value = 0;
      surfSrc.connect(surfFilter);
      surfFilter.connect(surfGain);
      surfGain.connect(master);
      surfSrc.start();
      this.surfaceFilter = surfFilter;
      this.surfaceGain = surfGain;

      const squealSrc = ctx.createBufferSource();
      squealSrc.buffer = noiseBuf;
      squealSrc.loop = true;
      const squealFilter = ctx.createBiquadFilter();
      squealFilter.type = 'bandpass';
      squealFilter.frequency.value = 1480;
      squealFilter.Q.value = 6.5;
      const squealGain = ctx.createGain();
      squealGain.gain.value = 0;
      squealSrc.connect(squealFilter);
      squealFilter.connect(squealGain);
      squealGain.connect(master);
      squealSrc.start();
      this.squealFilter = squealFilter;
      this.squealGain = squealGain;

      // Continuous rain patter + wet-asphalt hydro-spray hiss channel
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1850;
      rainFilter.Q.value = 0.85;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();
      this.rainSprayFilter = rainFilter;
      this.rainSprayGain = rainGain;

      // Allocate pooled continuous spatial rival engine voices (4 on desktop, 2 on mobile)
      const voiceBudget = this.lowPowerMode ? 2 : 4;
      this.rivalVoices = [];
      for (let v = 0; v < voiceBudget; v++) {
        const oscP = ctx.createOscillator();
        oscP.type = 'sawtooth';
        oscP.frequency.value = 180;
        const oscH = ctx.createOscillator();
        oscH.type = 'triangle';
        oscH.frequency.value = 360;
        const hMix = ctx.createGain();
        hMix.gain.value = 0.45;
        const vFilter = ctx.createBiquadFilter();
        vFilter.type = 'bandpass';
        vFilter.frequency.value = 620;
        vFilter.Q.value = 1.4;
        const vGain = ctx.createGain();
        vGain.gain.value = 0;
        const panner =
          typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

        oscP.connect(vFilter);
        oscH.connect(hMix);
        hMix.connect(vFilter);
        vFilter.connect(vGain);
        if (panner) {
          vGain.connect(panner);
          panner.connect(master);
          if (this.reverbSendGain) panner.connect(this.reverbSendGain);
        } else {
          vGain.connect(master);
          if (this.reverbSendGain) vGain.connect(this.reverbSendGain);
        }
        oscP.start();
        oscH.start();
        this.rivalVoices.push({
          oscPrimary: oscP,
          oscHarmonic: oscH,
          filter: vFilter,
          gain: vGain,
          panner,
        });
      }

      this.unlocked = true;
      void this.loadAllSamples();
    } catch {
      // AudioContext unavailable in restricted environments
    }
  }

  private async loadAllSamples(): Promise<void> {
    if (this.loadingPromise || !this.ctx) return;
    const ctx = this.ctx;

    const loopingKeys: Set<AudioSampleKey> = new Set([
      'engineIdle',
      'engineMid',
      'engineHigh',
      'engineScream',
      'engineLoop',
      'turboSpool',
      'mgukWhine',
      'ersBoost',
      'aeroWind',
      'tireSqueal',
      'tireSkidHeavy',
      'gravelLoop',
      'grassLoop',
      'barrierScrape',
    ]);

    const engineBandKeys: Set<AudioSampleKey> = new Set([
      'engineIdle',
      'engineMid',
      'engineHigh',
      'engineScream',
      'engineLoop',
    ]);

    this.loadingPromise = (async () => {
      const entries = Object.entries(DOWNLOADED_AUDIO_MANIFEST) as [AudioSampleKey, string][];
      await Promise.all(
        entries.map(async ([key, url]) => {
          try {
            const res = await fetch(url);
            if (!res.ok) return;
            const arrayBuf = await res.arrayBuffer();
            const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
            this.buffers[key] = decoded;
            this.loadedCount++;

            if (loopingKeys.has(key) && this.masterGain) {
              const src = ctx.createBufferSource();
              src.buffer = decoded;
              src.loop = true;
              const gain = ctx.createGain();
              gain.gain.value = 0;
              src.connect(gain);
              if (engineBandKeys.has(key) && this.sampleEngineFilter) {
                gain.connect(this.sampleEngineFilter);
              } else {
                gain.connect(this.masterGain);
              }
              src.start(0);
              this.loopChannels[key] = { source: src, gain };
            }
          } catch {
            // Skip failed individual sample gracefully
          }
        })
      );
    })();

    return this.loadingPromise;
  }

  private playOneShot(
    key: AudioSampleKey,
    volume: number,
    playbackRate = 1.0,
    pan = 0,
    sendToReverb = false
  ): boolean {
    if (!this.ctx || !this.masterGain || this.muted) return false;
    const buf = this.buffers[key];
    if (!buf) return false;

    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(Math.max(0.35, Math.min(2.4, playbackRate)), t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.001, Math.min(1.2, volume)), t);
      src.connect(gain);

      if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
        gain.connect(panner);
        panner.connect(this.masterGain);
        if (sendToReverb && this.reverbSendGain && !this.lowPowerMode) {
          panner.connect(this.reverbSendGain);
        }
      } else {
        gain.connect(this.masterGain);
        if (sendToReverb && this.reverbSendGain && !this.lowPowerMode) {
          gain.connect(this.reverbSendGain);
        }
      }

      src.start(t);
      return true;
    } catch {
      return false;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.56, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public silenceEngine(): void {
    if (!this.ctx) return;
    this.lastGear = 1;
    this.lastSpeedMs = 0;
    this.lastThrottle = 0;
    this.lastDrsActive = false;
    this.lastInDrsZone = false;
    if (this.isSilenced) return;
    this.isSilenced = true;

    const t = this.ctx.currentTime;
    this.sampleEngineBus?.gain.setTargetAtTime(0, t, 0.04);
    this.engineGain?.gain.setTargetAtTime(0, t, 0.04);
    this.turboGain?.gain.setTargetAtTime(0, t, 0.04);
    this.mgukGain?.gain.setTargetAtTime(0, t, 0.04);
    this.surfaceGain?.gain.setTargetAtTime(0, t, 0.04);
    this.squealGain?.gain.setTargetAtTime(0, t, 0.04);
    this.brakeSquealGain?.gain.setTargetAtTime(0, t, 0.04);
    this.rainSprayGain?.gain.setTargetAtTime(0, t, 0.06);

    for (const ch of Object.values(this.loopChannels)) {
      if (ch) {
        ch.gain.gain.setTargetAtTime(0, t, 0.04);
      }
    }
    for (let i = 0; i < this.rivalVoices.length; i++) {
      this.rivalVoices[i].gain.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  /**
   * Plays authentic downloaded F1 gearbox pneumatic seamless-shift bark (upshift) or throttle blip (downshift).
   */
  private triggerGearShiftBurst(isUpshift: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;

    const playedSample = this.playOneShot(
      isUpshift ? 'gearUpshift' : 'gearDownshift',
      isUpshift ? 0.55 : 0.50,
      isUpshift ? 0.98 + Math.random() * 0.12 : 0.92 + Math.random() * 0.1,
      0,
      true
    );

    if (!this.noiseBuffer) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isUpshift ? 340 : 660, t);
      filter.Q.value = 1.9;

      const gain = this.ctx.createGain();
      const peak = playedSample ? 0.1 : isUpshift ? 0.24 : 0.17;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isUpshift ? 0.065 : 0.088));

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      if (this.reverbSendGain && !this.lowPowerMode) {
        gain.connect(this.reverbSendGain);
      }
      src.start(t);
      src.stop(t + 0.095);
    } catch {
      // Ignore transient audio burst failure
    }
  }

  /**
   * Short crisp exhaust overrun crackle/pop triggered during off-throttle deceleration & downshifts.
   */
  private triggerOverrunPop(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(220 + Math.random() * 340, t);
      filter.Q.value = 2.6;

      const gain = this.ctx.createGain();
      const camMult = AUDIO_CAMERA_PROFILES[this.cameraMode].overrunMult;
      const peak = Math.min(0.24, (0.07 + intensity * 0.13) * camMult);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.042 + Math.random() * 0.02);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      if (this.reverbSendGain && !this.lowPowerMode) {
        gain.connect(this.reverbSendGain);
      }
      src.start(t);
      src.stop(t + 0.07);
    } catch {
      // Ignore transient crackle failure
    }
  }

  /**
   * Wastegate / compressor surge flutter whoosh on sudden high-boost throttle lift.
   */
  private triggerTurboFlutter(boostNorm: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2100 + boostNorm * 1100, t);
      filter.frequency.exponentialRampToValueAtTime(950, t + 0.24);
      filter.Q.value = 4.2;

      const gain = this.ctx.createGain();
      const camMult = AUDIO_CAMERA_PROFILES[this.cameraMode].flutterMult;
      const peak = Math.min(0.18, (0.05 + boostNorm * 0.1) * camMult);
      // 3 rapid compressor-surge flutter pulses
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.015);
      gain.gain.linearRampToValueAtTime(peak * 0.25, t + 0.055);
      gain.gain.linearRampToValueAtTime(peak * 0.78, t + 0.09);
      gain.gain.linearRampToValueAtTime(peak * 0.18, t + 0.135);
      gain.gain.linearRampToValueAtTime(peak * 0.45, t + 0.17);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.26);
    } catch {
      // Ignore
    }
  }

  /**
   * Subtle FIA cockpit DRS-zone available chime & pneumatic flap actuator click.
   */
  private triggerDrsTone(isOpening: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isOpening ? 1680 : 1240, t);
      osc.frequency.exponentialRampToValueAtTime(isOpening ? 2240 : 920, t + 0.065);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.085);
    } catch {
      // Ignore
    }
  }

  /**
   * Metallic titanium underfloor skid-block sizzle when bottoming out at 250+ km/h.
   */
  private triggerPlankBottomingSizzle(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(3800 + Math.random() * 1400, t);
      filter.Q.value = 3.2;
      const gain = this.ctx.createGain();
      const peak = Math.min(0.16, 0.05 + intensity * 0.12);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.085);
    } catch {
      // Ignore
    }
  }

  /**
   * Plays the real Ferrari F60 Formula 1 pass-by recording when overtaking/passing a rival or gantry at high speed.
   */
  public playRivalFlyby(relativeSpeedMs: number, pan = 0): void {
    if (!this.ctx || this.muted || relativeSpeedMs < 14) return;
    const now = this.ctx.currentTime;
    if (now - this.lastFlybyTime < 2.2) return;
    this.lastFlybyTime = now;

    const vol = Math.min(0.45, 0.14 + (relativeSpeedMs / 55) * 0.3);
    const rate = Math.max(0.88, Math.min(1.28, 0.92 + relativeSpeedMs / 120));
    this.playOneShot('f1Flyby', vol, rate, pan, true);
  }

  /**
   * Updates pooled continuous 3D positional rival engine drones with real velocity-based Doppler pitch & stereo panning.
   */
  public updateRivalsAudio(
    listenerX: number,
    listenerZ: number,
    listenerVx: number,
    listenerVz: number,
    listenerHeading: number,
    rivals: readonly SpatialRivalVoiceInput[],
    active: boolean
  ): void {
    if (!this.ctx || this.rivalVoices.length === 0) return;
    const t = this.ctx.currentTime;
    const maxVoices = this.rivalVoices.length;

    if (!active || this.muted || rivals.length === 0) {
      for (let v = 0; v < maxVoices; v++) {
        this.rivalVoices[v].gain.gain.setTargetAtTime(0, t, 0.05);
      }
      return;
    }

    // Select up to maxVoices nearest active rivals within 105m without allocating arrays
    this.nearestIndices.length = 0;
    this.nearestDists.length = 0;

    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      if (r.active === false) continue;
      const dist = Math.hypot(r.x - listenerX, r.z - listenerZ);
      if (dist > 105) continue;

      let insertAt = this.nearestIndices.length;
      for (let k = 0; k < this.nearestIndices.length; k++) {
        if (dist < this.nearestDists[k]) {
          insertAt = k;
          break;
        }
      }
      if (insertAt < maxVoices) {
        this.nearestIndices.splice(insertAt, 0, i);
        this.nearestDists.splice(insertAt, 0, dist);
        if (this.nearestIndices.length > maxVoices) {
          this.nearestIndices.length = maxVoices;
          this.nearestDists.length = maxVoices;
        }
      }
    }

    for (let v = 0; v < maxVoices; v++) {
      const voice = this.rivalVoices[v];
      if (v >= this.nearestIndices.length) {
        voice.gain.gain.setTargetAtTime(0, t, 0.05);
        continue;
      }
      const r = rivals[this.nearestIndices[v]];
      const dist = this.nearestDists[v];
      const atten = computeDistanceAttenuation(dist, 7, 105);
      const doppler = computeDopplerPitchRatio(
        listenerX,
        listenerZ,
        listenerVx,
        listenerVz,
        r.x,
        r.z,
        r.vx,
        r.vz
      );
      const pan = computeSpatialStereoPan(listenerX, listenerZ, listenerHeading, r.x, r.z);

      const speedNorm = Math.min(1, Math.abs(r.speedMs) / 92);
      // Simulate realistic 8-speed gear-stepped F1 rival RPM rather than a flat linear drone
      const gearSaw = ((speedNorm * 6.8) % 1.0) * 0.35 + speedNorm * 0.65;
      const baseHz = (165 + gearSaw * 265) * doppler;
      voice.oscPrimary.frequency.setTargetAtTime(baseHz, t, 0.03);
      voice.oscHarmonic.frequency.setTargetAtTime(baseHz * 2.01, t, 0.03);
      voice.filter.frequency.setTargetAtTime(480 + gearSaw * 1350 * doppler, t, 0.035);
      if (voice.panner) {
        voice.panner.pan.setTargetAtTime(pan, t, 0.025);
      }
      const vol = atten * (0.048 + speedNorm * 0.09);
      voice.gain.gain.setTargetAtTime(vol, t, 0.035);
    }
  }

  /**
   * Updates continuous metallic/carbon-fiber barrier & opponent scraping loop.
   */
  public updateScrape(scrapeIntensity: number, speedMs: number): void {
    if (!this.ctx) return;
    const ch = this.loopChannels.barrierScrape;
    if (!ch) return;
    const t = this.ctx.currentTime;
    if (this.muted || scrapeIntensity <= 0.04 || Math.abs(speedMs) < 3) {
      ch.gain.gain.setTargetAtTime(0, t, 0.04);
      return;
    }
    const speedFactor = Math.min(1.2, Math.abs(speedMs) / 38);
    const vol = Math.min(0.55, scrapeIntensity * 0.52 * speedFactor);
    const rate = 0.85 + Math.min(0.55, Math.abs(speedMs) / 95);
    ch.source.playbackRate.setTargetAtTime(rate, t, 0.03);
    ch.gain.gain.setTargetAtTime(vol, t, 0.025);
  }

  public updateEngine(
    rpmNorm: number,
    throttle: number,
    gear: number,
    speedMs: number,
    slipRatio: number,
    surface: 'asphalt' | 'kerb' | 'gravel' | 'grass',
    ersActive: boolean,
    active: boolean,
    telemetry?: EngineAudioTelemetry
  ): void {
    if (
      !this.ctx ||
      !this.engineGain ||
      !this.osc1x ||
      !this.osc2x ||
      !this.osc3x ||
      !this.osc6x ||
      !this.exhaustFormant ||
      !this.exhaustLowpass ||
      !this.turboGain ||
      !this.oscTurbo ||
      !this.mgukGain ||
      !this.oscMguk ||
      !this.surfaceGain ||
      !this.surfaceFilter ||
      !this.squealGain ||
      !this.squealFilter
    ) {
      return;
    }

    const t = this.ctx.currentTime;
    if (!active || this.muted) {
      this.silenceEngine();
      return;
    }
    this.isSilenced = false;

    const dt = Math.max(0.002, Math.min(0.05, telemetry?.dt ?? 1 / 60));
    const clampedRpm = Math.max(0, Math.min(1, rpmNorm));
    const absSpeed = Math.abs(speedMs);
    const camProfile = AUDIO_CAMERA_PROFILES[this.cameraMode];
    const brake = telemetry?.brake ?? 0;
    const brakeGlow = telemetry?.brakeGlow ?? 0;
    const brakeLockup = telemetry?.brakeLockup ?? 0;
    const revLimiterActive = telemetry?.revLimiterActive ?? (clampedRpm > 0.98 && throttle > 0.7);
    const engineLoad = telemetry?.engineLoad ?? throttle;
    const downshiftBlip = telemetry?.downshiftBlip ?? false;
    const shiftCutTimer = telemetry?.shiftCutTimer ?? 0;
    const drsActive = telemetry?.drsActive ?? false;
    const inDrsZone = telemetry?.inDrsZone ?? false;
    const bottoming = telemetry?.bottoming ?? 0;
    const series = telemetry?.series ?? 'f1';
    const pitLimiterActive = telemetry?.pitLimiterActive ?? false;
    const trackWetness = telemetry?.trackWetness ?? 0;

    // Continuous wet-weather rain patter + speed-dependent rooster-tail tire spray hiss
    if (this.rainSprayGain && this.rainSprayFilter) {
      if (trackWetness > 0.05) {
        const sprayFactor = Math.min(1.25, absSpeed / 58);
        const rainVol = Math.min(0.24, trackWetness * (0.045 + sprayFactor * 0.16));
        const sprayFreq = 1350 + sprayFactor * 1650 + (this.cameraMode === 'helmet' ? -320 : 0);
        this.rainSprayFilter.frequency.setTargetAtTime(sprayFreq, t, 0.06);
        this.rainSprayGain.gain.setTargetAtTime(rainVol, t, 0.06);
      } else {
        this.rainSprayGain.gain.setTargetAtTime(0, t, 0.08);
      }
    }

    // DRS availability beep & flap open/close cue
    if (inDrsZone && !this.lastInDrsZone && absSpeed > 25) {
      this.triggerDrsTone(true);
    }
    if (drsActive !== this.lastDrsActive && absSpeed > 25) {
      this.triggerDrsTone(drsActive);
    }
    this.lastInDrsZone = inDrsZone;
    this.lastDrsActive = drsActive;

    // Titanium skid-block bottoming sizzle at high speed
    if (bottoming > 0.18 && absSpeed > 45 && t - this.lastBottomingTime > 0.09) {
      this.lastBottomingTime = t;
      this.triggerPlankBottomingSizzle(bottoming);
    }

    // Detect sequential gear transitions for authentic upshift cut / downshift blip
    if (gear > 0 && this.lastGear > 0 && gear !== this.lastGear) {
      this.triggerGearShiftBurst(gear > this.lastGear);
      if (gear < this.lastGear && clampedRpm > 0.5) {
        this.triggerOverrunPop(0.85);
      }
    }
    this.lastGear = gear;

    // Detect rapid throttle lift at high boost for wastegate / compressor flutter
    if (
      series !== 'f3' &&
      this.lastThrottle - throttle > 0.34 &&
      clampedRpm > 0.56 &&
      t - this.lastTurboFlutterTime > 0.45
    ) {
      this.lastTurboFlutterTime = t;
      this.triggerTurboFlutter(clampedRpm);
    }
    this.lastThrottle = throttle;

    // Frame-rate independent off-throttle exhaust overrun crackle (>1.6 m/s^2 decel)
    const decelRate = (this.lastSpeedMs - speedMs) / dt;
    const decelerating = decelRate > 1.6 && throttle < 0.15 && clampedRpm > 0.45;
    this.lastSpeedMs = speedMs;
    this.cracklePhase += dt * 27.6;
    const crackleMod = decelerating
      ? 1 + Math.max(0, Math.sin(this.cracklePhase * 7.3)) * 0.3
      : 1;

    if (decelerating && t - this.lastOverrunPopTime > 0.085 + Math.random() * 0.11) {
      this.lastOverrunPopTime = t;
      this.triggerOverrunPop(clampedRpm);
    }

    // Rhythmic 16Hz rev-limiter ignition-cut stutter near redline OR 9.5Hz FIA pit-limiter burble
    const limiterStutter =
      pitLimiterActive && absSpeed > 18 && throttle > 0.15
        ? Math.sin(t * 59.7) > 0
          ? 0.36
          : 1.08
        : revLimiterActive
        ? Math.sin(t * 102) > 0
          ? 0.54
          : 1.06
        : 1.0;

    // True ignition-cut duck on upshift (shiftCutTimer > 0) vs throttle flare on downshiftBlip
    const shiftDuck = shiftCutTimer > 0 ? 0.38 : downshiftBlip ? 1.18 : 1.0;
    const blipRpmBoost = downshiftBlip ? 0.06 : 0;

    // 5-camera acoustic profile multipliers (cockpit / helmet / tcam / nose / chase)
    const camEngineMult = camProfile.engineMult;
    const camTurboMult = camProfile.turboMult;
    const camMgukMult = camProfile.mgukMult;
    const camWindMult = camProfile.windMult;

    // =========================================================================
    // 1. REAL DOWNLOADED MULTI-RPM ENGINE SAMPLE CROSSFADE BANK (Equal-Power)
    // =========================================================================
    const chIdle = this.loopChannels.engineIdle;
    const chMid = this.loopChannels.engineMid;
    const chHigh = this.loopChannels.engineHigh;
    const chScream = this.loopChannels.engineScream;
    const chLoop = this.loopChannels.engineLoop;
    const hasEngineSamples = Boolean(chIdle && chMid && chHigh && chScream);

    if (hasEngineSamples && this.sampleEngineBus && this.sampleEngineFilter) {
      // Equal-power 4-band crossfade (Idle 0..0.34, Mid 0.18..0.68, High 0.48..0.90, Scream 0.70..1.0)
      const rEff = Math.min(1, clampedRpm + blipRpmBoost);
      const linIdle = Math.max(0, 1 - rEff / 0.36);
      const linMid = Math.max(0, 1 - Math.abs(rEff - 0.43) / 0.28);
      const linHigh = Math.max(0, 1 - Math.abs(rEff - 0.73) / 0.26);
      const linScream = Math.max(0, (rEff - 0.62) / 0.38);
      const wIdle = Math.sin(linIdle * Math.PI * 0.5);
      const wMid = Math.sin(linMid * Math.PI * 0.5);
      const wHigh = Math.sin(linHigh * Math.PI * 0.5);
      const wScream = Math.sin(linScream * Math.PI * 0.5);

      const loadBoost = 0.66 + engineLoad * 0.46 + (ersActive ? 0.12 : 0);
      const seriesPitch = series === 'f4' ? 0.84 : series === 'f3' ? 0.94 : series === 'f2' ? 0.97 : 1.0;

      chIdle!.source.playbackRate.setTargetAtTime((0.82 + rEff * 0.78) * seriesPitch, t, 0.022);
      chMid!.source.playbackRate.setTargetAtTime((0.76 + rEff * 0.72) * seriesPitch, t, 0.022);
      chHigh!.source.playbackRate.setTargetAtTime((0.78 + rEff * 0.64) * seriesPitch, t, 0.022);
      chScream!.source.playbackRate.setTargetAtTime(
        (0.80 + rEff * 0.52 + (ersActive ? 0.04 : 0)) * seriesPitch,
        t,
        0.022
      );

      chIdle!.gain.gain.setTargetAtTime(wIdle * 0.62 * loadBoost, t, 0.025);
      chMid!.gain.gain.setTargetAtTime(wMid * 0.68 * loadBoost, t, 0.025);
      chHigh!.gain.gain.setTargetAtTime(wHigh * 0.74 * loadBoost, t, 0.025);
      chScream!.gain.gain.setTargetAtTime(wScream * 0.82 * loadBoost, t, 0.025);

      // Mute redundant static engineLoop when the 4 remastered RPM bands are active to prevent pitch beating
      if (chLoop) {
        chLoop.gain.gain.setTargetAtTime(0, t, 0.04);
      }

      // On-load opens the exhaust bright harmonic filter; off-load darkens into overrun burble
      const cutoff =
        camProfile.filterBaseHz +
        engineLoad * 2850 +
        rEff * 2550 +
        (ersActive ? 600 : 0);
      this.sampleEngineFilter.frequency.setTargetAtTime(cutoff, t, 0.024);
      this.sampleEngineBus.gain.setTargetAtTime(
        0.78 * camEngineMult * crackleMod * shiftDuck * limiterStutter,
        t,
        0.018
      );
    }

    // =========================================================================
    // 2. 90° V6 1.6L TURBO-HYBRID FIRING-ORDER SYNTH LAYER (1.5x, 3x, 4.5x, 6x, 9x)
    // =========================================================================
    const seriesCrankMult = series === 'f4' ? 0.78 : series === 'f3' ? 0.92 : series === 'f2' ? 0.96 : 1.0;
    const crankHz = (66 + (clampedRpm + blipRpmBoost) * 150 + (ersActive ? 8 : 0)) * seriesCrankMult;
    this.osc1x.frequency.setTargetAtTime(crankHz * 1.5, t, 0.02);
    this.osc2x.frequency.setTargetAtTime(crankHz * 3.0, t, 0.02);
    this.osc3x.frequency.setTargetAtTime(crankHz * 4.51, t, 0.02);
    this.osc6x.frequency.setTargetAtTime(crankHz * 6.02, t, 0.02);
    this.osc9x?.frequency.setTargetAtTime(crankHz * 9.03, t, 0.02);

    // Camera-specific induction, cockpit resonance, and exhaust formant EQ
    this.exhaustFormant.frequency.setTargetAtTime(
      camProfile.formantBaseHz + clampedRpm * camProfile.formantSpanHz,
      t,
      0.028
    );
    this.exhaustFormant.Q.setTargetAtTime(camProfile.formantQ, t, 0.05);
    this.exhaustLowpass.frequency.setTargetAtTime(
      camProfile.lowpassBaseHz + engineLoad * 1250 + clampedRpm * 980,
      t,
      0.026
    );

    const synthScale = hasEngineSamples ? 0.34 : 1.0;
    const baseEngLevel =
      (0.11 + engineLoad * 0.19 + clampedRpm * 0.11) *
      camEngineMult *
      crackleMod *
      limiterStutter *
      synthScale;
    this.engineGain.gain.setTargetAtTime(
      baseEngLevel * shiftDuck,
      t,
      0.018
    );

    // =========================================================================
    // 3. REAL TURBOCHARGER SPOOL, MGU-K WHINE, ERS BOOST, BRAKE SQUEAL & WIND
    // =========================================================================
    const hasTurbo = series !== 'f3'; // F3 Dallara is naturally aspirated 3.4L V6
    const hasHybridMguk = series === 'f1'; // Only F1 has MGU-K hybrid deploy/harvest whine

    const chTurbo = this.loopChannels.turboSpool;
    if (chTurbo) {
      const turboRate = 0.76 + clampedRpm * 0.68 + engineLoad * 0.24;
      const turboVol = hasTurbo
        ? (engineLoad * clampedRpm * 0.22 + (ersActive ? 0.12 : 0.025)) * camTurboMult
        : 0;
      chTurbo.source.playbackRate.setTargetAtTime(turboRate, t, 0.04);
      chTurbo.gain.gain.setTargetAtTime(turboVol, t, 0.04);
      this.turboGain.gain.setTargetAtTime(0, t, 0.04);
    } else {
      const turboFreq = 1450 + clampedRpm * 3100 + engineLoad * 550;
      this.oscTurbo.frequency.setTargetAtTime(turboFreq, t, 0.045);
      this.turboGain.gain.setTargetAtTime(
        hasTurbo ? (engineLoad * clampedRpm * 0.024 + (ersActive ? 0.022 : 0)) * camTurboMult : 0,
        t,
        0.045
      );
    }

    const mgukActive = hasHybridMguk && (ersActive || (throttle < 0.1 && absSpeed > 20));
    const chMguk = this.loopChannels.mgukWhine;
    if (chMguk) {
      const mgukRate = 0.74 + Math.min(1, absSpeed / 92) * 0.82;
      const mgukVol = (ersActive && hasHybridMguk ? 0.22 : mgukActive ? 0.10 : 0) * camMgukMult;
      chMguk.source.playbackRate.setTargetAtTime(mgukRate, t, 0.035);
      chMguk.gain.gain.setTargetAtTime(mgukVol, t, 0.035);
      this.mgukGain.gain.setTargetAtTime(0, t, 0.04);
    } else {
      const mgukFreq = 780 + Math.min(1, absSpeed / 92) * 1450;
      this.oscMguk.frequency.setTargetAtTime(mgukFreq, t, 0.04);
      this.mgukGain.gain.setTargetAtTime(
        (ersActive && hasHybridMguk ? 0.045 : mgukActive ? 0.015 : 0) * camMgukMult,
        t,
        0.04
      );
    }

    const chBoost = this.loopChannels.ersBoost;
    if (chBoost) {
      chBoost.source.playbackRate.setTargetAtTime(0.92 + clampedRpm * 0.35, t, 0.04);
      chBoost.gain.gain.setTargetAtTime(ersActive ? 0.20 : 0, t, 0.04);
    }

    const chWind = this.loopChannels.aeroWind;
    const speedNorm = Math.min(1, absSpeed / 92);
    const drsWindBoost = drsActive ? 1.24 : 1.0;
    if (chWind) {
      chWind.source.playbackRate.setTargetAtTime(
        (0.75 + speedNorm * 0.65) * (drsActive ? 1.12 : 1.0),
        t,
        0.04
      );
      chWind.gain.gain.setTargetAtTime(
        Math.pow(speedNorm, 1.7) * 0.32 * camWindMult * drsWindBoost,
        t,
        0.04
      );
    }

    // Carbon-carbon brake rotor whistle when braking hard into hairpins with hot discs (filter tracks oscillator!)
    if (this.brakeSquealOsc && this.brakeSquealGain) {
      const brakeWhistleActive = brake > 0.25 && absSpeed > 15 && brakeGlow > 0.16;
      const whistleVol = brakeWhistleActive
        ? Math.min(0.052, brake * brakeGlow * Math.min(1, absSpeed / 45) * 0.068)
        : 0;
      const squealHz = 2850 + speedNorm * 780;
      this.brakeSquealOsc.frequency.setTargetAtTime(squealHz, t, 0.04);
      this.brakeFilter?.frequency.setTargetAtTime(squealHz, t, 0.04);
      this.brakeSquealGain.gain.setTargetAtTime(whistleVol, t, 0.03);
    }

    // =========================================================================
    // 4. PER-WHEEL STEREO SURFACE LOOPS (KERB HITS, GRAVEL, GRASS & LOCKUP SCREECH)
    // =========================================================================
    const speedFactor = Math.min(1, absSpeed / 45);
    const ws = telemetry?.wheelSurfaces;
    const leftKerb = ws ? ws[0] === 'kerb' || ws[2] === 'kerb' : false;
    const rightKerb = ws ? ws[1] === 'kerb' || ws[3] === 'kerb' : false;
    const anyKerb = surface === 'kerb' || leftKerb || rightKerb;
    const anyGravel =
      surface === 'gravel' || (ws ? ws.some((s) => s === 'gravel') : false);
    const anyGrass =
      surface === 'grass' || (ws ? ws.some((s) => s === 'grass') : false);

    if (anyKerb && absSpeed > 10) {
      const pulseInterval = Math.max(0.046, 0.14 - (absSpeed / 95) * 0.085);
      if (t - this.lastKerbPulseTime >= pulseInterval) {
        this.lastKerbPulseTime = t;
        const kerbPan = leftKerb && !rightKerb ? -0.72 : rightKerb && !leftKerb ? 0.72 : 0;
        const kerbScale = surface === 'kerb' ? 1.0 : 0.76;
        this.playOneShot(
          'kerbHit',
          Math.min(0.46, (0.18 + speedFactor * 0.26) * kerbScale),
          0.9 + speedFactor * 0.35,
          kerbPan
        );
      }
    }

    const chGravel = this.loopChannels.gravelLoop;
    if (chGravel) {
      const gravScale = surface === 'gravel' ? 1.0 : 0.65;
      const gravVol = anyGravel ? 0.52 * speedFactor * gravScale : 0;
      chGravel.source.playbackRate.setTargetAtTime(0.82 + speedFactor * 0.4, t, 0.03);
      chGravel.gain.gain.setTargetAtTime(gravVol, t, 0.03);
    }

    const chGrass = this.loopChannels.grassLoop;
    if (chGrass) {
      const grassScale = surface === 'grass' ? 1.0 : 0.65;
      const grassVol = anyGrass ? 0.44 * speedFactor * grassScale : 0;
      chGrass.source.playbackRate.setTargetAtTime(0.85 + speedFactor * 0.35, t, 0.03);
      chGrass.gain.gain.setTargetAtTime(grassVol, t, 0.03);
    }

    // Procedural kerb rumble fallback/reinforcement
    const kerbPulse =
      anyKerb && absSpeed > 8
        ? (0.09 + 0.08 * Math.abs(Math.sin(t * absSpeed * 1.45))) * (surface === 'kerb' ? 1 : 0.65)
        : 0;
    const fallbackGravel = !chGravel && anyGravel ? 0.24 : 0;
    const fallbackGrass = !chGrass && anyGrass ? 0.17 : 0;
    const fallbackWind = !chWind ? Math.pow(speedNorm, 1.8) * 0.075 * camWindMult * drsWindBoost : 0;

    const surfVol = (kerbPulse + fallbackGravel + fallbackGrass) * speedFactor + fallbackWind;
    const surfFreq =
      anyKerb ? 165 : anyGravel ? 440 : anyGrass ? 310 : 620;
    this.surfaceFilter.frequency.setTargetAtTime(surfFreq, t, 0.03);
    this.surfaceGain.gain.setTargetAtTime(surfVol, t, 0.03);

    // Real tire slip / cornering scrub & heavy front-lockup flat-spot screech
    const effectiveSlip = Math.min(1, Math.max(slipRatio, brakeLockup * 0.95));
    const chSqueal = this.loopChannels.tireSqueal;
    const chSkidHeavy = this.loopChannels.tireSkidHeavy;
    if (chSqueal || chSkidHeavy) {
      const activeSlip =
        effectiveSlip > 0.14 && absSpeed > 9 ? (effectiveSlip - 0.14) * speedFactor : 0;
      const lightVol = Math.min(0.42, activeSlip * 0.85);
      const heavyDrive = Math.max(
        effectiveSlip > 0.32 ? (effectiveSlip - 0.32) * 1.15 : 0,
        brakeLockup * 0.95
      );
      const heavyVol = absSpeed > 12 ? Math.min(0.56, heavyDrive * speedFactor) : 0;

      if (chSqueal) {
        chSqueal.source.playbackRate.setTargetAtTime(
          0.88 + Math.min(0.4, effectiveSlip * 0.45),
          t,
          0.03
        );
        chSqueal.gain.gain.setTargetAtTime(lightVol, t, 0.03);
      }
      if (chSkidHeavy) {
        chSkidHeavy.source.playbackRate.setTargetAtTime(
          0.84 + Math.min(0.35, effectiveSlip * 0.38),
          t,
          0.03
        );
        chSkidHeavy.gain.gain.setTargetAtTime(heavyVol, t, 0.03);
      }
      this.squealGain.gain.setTargetAtTime(0, t, 0.03);
    } else {
      const squealVol =
        effectiveSlip > 0.15 && absSpeed > 10
          ? Math.min(0.16, (effectiveSlip - 0.15) * 0.36 * speedFactor)
          : 0;
      this.squealFilter.frequency.setTargetAtTime(1320 + effectiveSlip * 520, t, 0.035);
      this.squealGain.gain.setTargetAtTime(squealVol, t, 0.035);
    }
  }

  public playStartLightTone(isLightsOut: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isLightsOut ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(isLightsOut ? 880 : 440, t);
      if (isLightsOut) {
        osc.frequency.exponentialRampToValueAtTime(1320, t + 0.16);
      }
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(isLightsOut ? 0.24 : 0.16, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isLightsOut ? 0.34 : 0.19));
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.38);
    } catch {
      // Ignore transient WebAudio timing errors
    }
  }

  public playImpactThud(strength: number): void {
    if (!this.ctx || !this.masterGain || this.muted || strength <= 0.05) return;
    try {
      const t = this.ctx.currentTime;
      // Cooldown prevents stacking multiple crash WAVs on the same frame when wall + wing + wheel detach simultaneously
      if (t - this.lastImpactTime < 0.09) return;
      this.lastImpactTime = t;
      const clamped = Math.min(1, Math.max(0.08, strength));

      // Layer 1: Real downloaded crash WAV sample (light / heavy / extreme + crash tire screech)
      const crashKey: AudioSampleKey =
        clamped > 0.72 ? 'crashExtreme' : clamped > 0.35 ? 'crashHeavy' : 'crashLight';
      this.playOneShot(
        crashKey,
        Math.min(0.95, 0.35 + clamped * 0.65),
        0.92 + Math.random() * 0.16,
        0,
        true
      );

      if (clamped > 0.42) {
        this.playOneShot(
          'crashScreech',
          Math.min(0.55, (clamped - 0.35) * 0.75),
          0.95 + Math.random() * 0.15
        );
      }

      // Layer 2: Low-end carbon monocoque / barrier structural sub-thud punch
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115 + clamped * 55, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.18);
      gain.gain.setValueAtTime(Math.min(0.32, clamped * 0.34), t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.21);
    } catch {
      // Ignore
    }
  }

  public playFinishFanfare(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    // Trigger a celebratory high-speed Ferrari F60 Formula 1 flyby roar across the finish line!
    this.playOneShot('f1Flyby', 0.52, 1.08, 0, true);

    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = this.ctx.currentTime + idx * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  /**
   * Authentic F1 Race Engineer walkie-talkie two-tone VHF squelch + bandpass static click.
   */
  public playRadioSquelch(open = true): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const f1 = open ? 1320 : 1568;
      const f2 = open ? 1760 : 1175;

      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f1, t);
      osc.frequency.setValueAtTime(f2, t + 0.052);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.115);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.13);

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2150;
        bp.Q.value = 2.6;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.085, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.masterGain);
        src.start(t);
        src.stop(t + 0.1);
      }
    } catch {
      // Ignore transient WebAudio scheduling errors
    }
  }

  /**
   * Rapid stereo-panned pneumatic Paoli wheel-gun impact wrench bursts during a 2.4s F1 pit stop!
   */
  public playPitStopWheelGuns(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const baseT = this.ctx.currentTime;
      // Unfasten wheel nuts (0.12s..0.75s) + fasten fresh wheel nuts (1.25s..1.95s) panned L/R
      const bursts: Array<[number, number, number]> = [
        [0.12, -0.75, 1680],
        [0.24, 0.75, 1740],
        [0.42, -0.55, 1620],
        [0.54, 0.55, 1790],
        [1.26, -0.75, 1960],
        [1.38, 0.75, 2040],
        [1.56, -0.55, 1920],
        [1.68, 0.55, 2110],
      ];
      for (const [offsetSec, pan, freq] of bursts) {
        const t = baseT + offsetSec;
        const osc = this.ctx.createOscillator();
        const mod = this.ctx.createOscillator();
        const modGain = this.ctx.createGain();
        const g = this.ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.24, t + 0.22);

        // Rapid pneumatic hammer rattle modulation (~38 Hz)
        mod.type = 'square';
        mod.frequency.setValueAtTime(38, t);
        modGain.gain.setValueAtTime(420, t);
        mod.connect(modGain);
        modGain.connect(osc.frequency);

        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

        osc.connect(g);
        if (typeof this.ctx.createStereoPanner === 'function') {
          const panner = this.ctx.createStereoPanner();
          panner.pan.setValueAtTime(pan, t);
          g.connect(panner);
          panner.connect(this.masterGain);
        } else {
          g.connect(this.masterGain);
        }
        mod.start(t);
        osc.start(t);
        mod.stop(t + 0.26);
        osc.stop(t + 0.26);
      }
    } catch {
      // Ignore transient WebAudio scheduling errors
    }
  }

  public dispose(): void {
    this.silenceEngine();
    for (const ch of Object.values(this.loopChannels)) {
      if (ch) {
        try {
          ch.source.stop();
        } catch {
          // Ignore already stopped source
        }
      }
    }
    this.loopChannels = {};
    for (let v = 0; v < this.rivalVoices.length; v++) {
      try {
        this.rivalVoices[v].oscPrimary.stop();
        this.rivalVoices[v].oscHarmonic.stop();
      } catch {
        // Ignore
      }
    }
    this.rivalVoices = [];
    this.reverbNode = null;
    this.reverbSendGain = null;
    this.limiterBus = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
