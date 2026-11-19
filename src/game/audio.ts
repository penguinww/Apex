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

interface LoopingSampleChannel {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class F1AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Decoded real audio buffers downloaded from internet (/public/audio/*.wav)
  private buffers: Partial<Record<AudioSampleKey, AudioBuffer>> = {};
  private loadingPromise: Promise<void> | null = null;
  private loadedCount = 0;

  // Continuous looping sample channels (multi-RPM engine bands, turbo, MGU-K, surfaces, wind, scrape)
  private loopChannels: Partial<Record<AudioSampleKey, LoopingSampleChannel>> = {};
  private sampleEngineBus: GainNode | null = null;
  private sampleEngineFilter: BiquadFilterNode | null = null;

  // Sub-harmonic V6 1.6L Turbo-Hybrid synthesis reinforcement layer
  private osc1x: OscillatorNode | null = null;
  private osc2x: OscillatorNode | null = null;
  private osc3x: OscillatorNode | null = null;
  private osc6x: OscillatorNode | null = null;
  private exhaustFormant: BiquadFilterNode | null = null;
  private exhaustLowpass: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Procedural fallback/reinforcement channels
  private oscTurbo: OscillatorNode | null = null;
  private oscMguk: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private mgukGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private surfaceGain: GainNode | null = null;
  private surfaceFilter: BiquadFilterNode | null = null;
  private squealGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;

  private muted = false;
  private unlocked = false;
  private lastGear = 1;
  private lastSpeedMs = 0;
  private cracklePhase = 0;
  private lastKerbPulseTime = 0;
  private lastFlybyTime = 0;

  private createExhaustWaveshaper(ctx: AudioContext): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    const samples = 512;
    const curve = new Float32Array(samples);
    const drive = 3.2;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) * 0.85 + 0.12 * x;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    return shaper;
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

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.54;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Dedicated filter & bus for real multi-RPM recorded F1 engine WAV loops
      const sampleFilter = ctx.createBiquadFilter();
      sampleFilter.type = 'lowpass';
      sampleFilter.frequency.value = 3400;
      sampleFilter.Q.value = 1.15;

      const sampleBus = ctx.createGain();
      sampleBus.gain.value = 0;
      sampleFilter.connect(sampleBus);
      sampleBus.connect(master);
      this.sampleEngineFilter = sampleFilter;
      this.sampleEngineBus = sampleBus;

      // V6 Turbo-Hybrid sub-harmonic body chain
      const shaper = this.createExhaustWaveshaper(ctx);
      const formant = ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.value = 540;
      formant.Q.value = 1.9;
      formant.gain.value = 5.0;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 1350;
      lowpass.Q.value = 1.6;

      const engGain = ctx.createGain();
      engGain.gain.value = 0;

      shaper.connect(formant);
      formant.connect(lowpass);
      lowpass.connect(engGain);
      engGain.connect(master);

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

      this.osc1x = makeHarmonic('sawtooth', 92, 0.36);
      this.osc2x = makeHarmonic('sawtooth', 184, 0.24);
      this.osc3x = makeHarmonic('triangle', 276, 0.30);
      this.osc6x = makeHarmonic('sine', 552, 0.14);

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
    pan = 0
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
      } else {
        gain.connect(this.masterGain);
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
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.54, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public silenceEngine(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sampleEngineBus?.gain.setTargetAtTime(0, t, 0.04);
    this.engineGain?.gain.setTargetAtTime(0, t, 0.04);
    this.turboGain?.gain.setTargetAtTime(0, t, 0.04);
    this.mgukGain?.gain.setTargetAtTime(0, t, 0.04);
    this.surfaceGain?.gain.setTargetAtTime(0, t, 0.04);
    this.squealGain?.gain.setTargetAtTime(0, t, 0.04);

    for (const ch of Object.values(this.loopChannels)) {
      if (ch) {
        ch.gain.gain.setTargetAtTime(0, t, 0.04);
      }
    }
  }

  /**
   * Plays authentic downloaded F1 gearbox pneumatic seamless-shift bark (upshift) or throttle blip (downshift).
   */
  private triggerGearShiftBurst(isUpshift: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;

    const playedSample = this.playOneShot(
      isUpshift ? 'gearUpshift' : 'gearDownshift',
      isUpshift ? 0.55 : 0.48,
      isUpshift ? 0.98 + Math.random() * 0.12 : 0.92 + Math.random() * 0.1
    );

    if (!this.noiseBuffer) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isUpshift ? 340 : 640, t);
      filter.Q.value = 1.8;

      const gain = this.ctx.createGain();
      const peak = playedSample ? 0.09 : isUpshift ? 0.22 : 0.14;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isUpshift ? 0.065 : 0.085));

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.095);
    } catch {
      // Ignore transient audio burst failure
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

    const vol = Math.min(0.45, 0.14 + (relativeSpeedMs / 55) * 0.30);
    const rate = Math.max(0.88, Math.min(1.28, 0.92 + relativeSpeedMs / 120));
    this.playOneShot('f1Flyby', vol, rate, pan);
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
    active: boolean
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

    const clampedRpm = Math.max(0, Math.min(1, rpmNorm));
    const absSpeed = Math.abs(speedMs);

    // Detect sequential gear transitions for authentic upshift cut / downshift blip
    if (gear > 0 && this.lastGear > 0 && gear !== this.lastGear) {
      this.triggerGearShiftBurst(gear > this.lastGear);
    }
    const gearJump = gear !== this.lastGear && gear > 0;
    this.lastGear = gear;

    // Off-throttle exhaust overrun crackle when lifting from high speed/RPM
    const decelerating = speedMs < this.lastSpeedMs - 0.12 && throttle < 0.15 && clampedRpm > 0.45;
    this.lastSpeedMs = speedMs;
    this.cracklePhase += 0.42;
    const crackleMod = decelerating ? 1 + Math.max(0, Math.sin(this.cracklePhase * 7.3)) * 0.28 : 1;

    // =========================================================================
    // 1. REAL DOWNLOADED MULTI-RPM ENGINE SAMPLE CROSSFADE BANK
    // =========================================================================
    const chIdle = this.loopChannels.engineIdle;
    const chMid = this.loopChannels.engineMid;
    const chHigh = this.loopChannels.engineHigh;
    const chScream = this.loopChannels.engineScream;
    const chLoop = this.loopChannels.engineLoop;
    const hasEngineSamples = Boolean(chIdle && chMid && chHigh && chScream);

    if (hasEngineSamples && this.sampleEngineBus && this.sampleEngineFilter) {
      // Smooth triangular/equal-power crossfade weights across 4 RPM bands:
      // Band 0 (Idle/Low: 0.0 -> 0.35), Band 1 (Mid: 0.18 -> 0.68),
      // Band 2 (High: 0.48 -> 0.92), Band 3 (V12/F1 Redline Scream: 0.68 -> 1.0)
      const wIdle = Math.max(0, 1 - clampedRpm / 0.36);
      const wMid = Math.max(0, 1 - Math.abs(clampedRpm - 0.42) / 0.28);
      const wHigh = Math.max(0, 1 - Math.abs(clampedRpm - 0.74) / 0.26);
      const wScream = Math.max(0, (clampedRpm - 0.62) / 0.38);

      const loadBoost = 0.68 + throttle * 0.42 + (ersActive ? 0.12 : 0);
      const shiftDuck = gearJump ? 0.45 : 1.0;

      // Pitch-track each real recorded RPM loop seamlessly across the rev range
      chIdle!.source.playbackRate.setTargetAtTime(0.82 + clampedRpm * 0.85, t, 0.022);
      chMid!.source.playbackRate.setTargetAtTime(0.74 + clampedRpm * 0.78, t, 0.022);
      chHigh!.source.playbackRate.setTargetAtTime(0.76 + clampedRpm * 0.68, t, 0.022);
      chScream!.source.playbackRate.setTargetAtTime(
        0.78 + clampedRpm * 0.56 + (ersActive ? 0.05 : 0),
        t,
        0.022
      );

      chIdle!.gain.gain.setTargetAtTime(wIdle * 0.58 * loadBoost, t, 0.025);
      chMid!.gain.gain.setTargetAtTime(wMid * 0.66 * loadBoost, t, 0.025);
      chHigh!.gain.gain.setTargetAtTime(wHigh * 0.74 * loadBoost, t, 0.025);
      chScream!.gain.gain.setTargetAtTime(wScream * 0.85 * loadBoost, t, 0.025);

      if (chLoop) {
        chLoop.source.playbackRate.setTargetAtTime(0.72 + clampedRpm * 0.82, t, 0.024);
        chLoop.gain.gain.setTargetAtTime((0.20 + clampedRpm * 0.28) * loadBoost, t, 0.028);
      }

      // Open the exhaust lowpass filter under throttle & high RPM
      const cutoff = 1200 + throttle * 2600 + clampedRpm * 2400 + (ersActive ? 600 : 0);
      this.sampleEngineFilter.frequency.setTargetAtTime(cutoff, t, 0.026);
      this.sampleEngineBus.gain.setTargetAtTime(0.78 * crackleMod * shiftDuck, t, 0.022);
    }

    // =========================================================================
    // 2. SUB-HARMONIC V6 TURBO-HYBRID RESONANCE LAYER (blended for low-end chest punch)
    // =========================================================================
    const crankHz = 68 + clampedRpm * 148 + (ersActive ? 8 : 0);
    this.osc1x.frequency.setTargetAtTime(crankHz, t, 0.022);
    this.osc2x.frequency.setTargetAtTime(crankHz * 2.0, t, 0.022);
    this.osc3x.frequency.setTargetAtTime(crankHz * 3.01, t, 0.022);
    this.osc6x.frequency.setTargetAtTime(crankHz * 6.02, t, 0.022);

    this.exhaustFormant.frequency.setTargetAtTime(380 + clampedRpm * 620, t, 0.03);
    this.exhaustLowpass.frequency.setTargetAtTime(
      760 + throttle * 1150 + clampedRpm * 950,
      t,
      0.028
    );

    const synthScale = hasEngineSamples ? 0.34 : 1.0;
    const baseEngLevel = (0.12 + throttle * 0.17 + clampedRpm * 0.11) * crackleMod * synthScale;
    this.engineGain.gain.setTargetAtTime(
      gearJump ? baseEngLevel * 0.55 : baseEngLevel,
      t,
      0.024
    );

    // =========================================================================
    // 3. REAL TURBOCHARGER SPOOL, MGU-K WHINE, ERS BOOST & AERO WIND SAMPLES
    // =========================================================================
    const chTurbo = this.loopChannels.turboSpool;
    if (chTurbo) {
      const turboRate = 0.76 + clampedRpm * 0.68 + throttle * 0.22;
      const turboVol = throttle * clampedRpm * 0.24 + (ersActive ? 0.14 : 0.03);
      chTurbo.source.playbackRate.setTargetAtTime(turboRate, t, 0.04);
      chTurbo.gain.gain.setTargetAtTime(turboVol, t, 0.04);
      this.turboGain.gain.setTargetAtTime(0, t, 0.04);
    } else {
      const turboFreq = 1450 + clampedRpm * 3100 + throttle * 550;
      this.oscTurbo.frequency.setTargetAtTime(turboFreq, t, 0.045);
      this.turboGain.gain.setTargetAtTime(
        throttle * clampedRpm * 0.024 + (ersActive ? 0.022 : 0),
        t,
        0.045
      );
    }

    const mgukActive = ersActive || (throttle < 0.1 && absSpeed > 20);
    const chMguk = this.loopChannels.mgukWhine;
    if (chMguk) {
      const mgukRate = 0.72 + Math.min(1, absSpeed / 92) * 0.85;
      const mgukVol = ersActive ? 0.26 : mgukActive ? 0.11 : 0;
      chMguk.source.playbackRate.setTargetAtTime(mgukRate, t, 0.035);
      chMguk.gain.gain.setTargetAtTime(mgukVol, t, 0.035);
      this.mgukGain.gain.setTargetAtTime(0, t, 0.04);
    } else {
      const mgukFreq = 780 + Math.min(1, absSpeed / 92) * 1450;
      this.oscMguk.frequency.setTargetAtTime(mgukFreq, t, 0.04);
      this.mgukGain.gain.setTargetAtTime(
        ersActive ? 0.045 : mgukActive ? 0.014 : 0,
        t,
        0.04
      );
    }

    const chBoost = this.loopChannels.ersBoost;
    if (chBoost) {
      chBoost.source.playbackRate.setTargetAtTime(0.92 + clampedRpm * 0.35, t, 0.04);
      chBoost.gain.gain.setTargetAtTime(ersActive ? 0.22 : 0, t, 0.04);
    }

    const chWind = this.loopChannels.aeroWind;
    const speedNorm = Math.min(1, absSpeed / 92);
    if (chWind) {
      chWind.source.playbackRate.setTargetAtTime(0.75 + speedNorm * 0.65, t, 0.04);
      chWind.gain.gain.setTargetAtTime(Math.pow(speedNorm, 1.7) * 0.32, t, 0.04);
    }

    // =========================================================================
    // 4. REAL SURFACE LOOPS (KERB HITS, GRAVEL TRAP, GRASS RUNOFF & TIRE SQUEAL)
    // =========================================================================
    const speedFactor = Math.min(1, absSpeed / 45);

    if (surface === 'kerb' && absSpeed > 10) {
      const pulseInterval = Math.max(0.048, 0.14 - (absSpeed / 95) * 0.085);
      if (t - this.lastKerbPulseTime >= pulseInterval) {
        this.lastKerbPulseTime = t;
        this.playOneShot('kerbHit', Math.min(0.45, 0.18 + speedFactor * 0.25), 0.9 + speedFactor * 0.35);
      }
    }

    const chGravel = this.loopChannels.gravelLoop;
    if (chGravel) {
      const gravVol = surface === 'gravel' ? 0.52 * speedFactor : 0;
      chGravel.source.playbackRate.setTargetAtTime(0.82 + speedFactor * 0.4, t, 0.03);
      chGravel.gain.gain.setTargetAtTime(gravVol, t, 0.03);
    }

    const chGrass = this.loopChannels.grassLoop;
    if (chGrass) {
      const grassVol = surface === 'grass' ? 0.44 * speedFactor : 0;
      chGrass.source.playbackRate.setTargetAtTime(0.85 + speedFactor * 0.35, t, 0.03);
      chGrass.gain.gain.setTargetAtTime(grassVol, t, 0.03);
    }

    // Procedural kerb rumble fallback/reinforcement
    const kerbPulse =
      surface === 'kerb' && absSpeed > 8
        ? 0.09 + 0.08 * Math.abs(Math.sin(t * absSpeed * 1.45))
        : 0;
    const fallbackGravel = !chGravel && surface === 'gravel' ? 0.24 : 0;
    const fallbackGrass = !chGrass && surface === 'grass' ? 0.17 : 0;
    const fallbackWind = !chWind ? Math.pow(speedNorm, 1.8) * 0.075 : 0;

    const surfVol = (kerbPulse + fallbackGravel + fallbackGrass) * speedFactor + fallbackWind;
    const surfFreq =
      surface === 'kerb' ? 165 : surface === 'gravel' ? 440 : surface === 'grass' ? 310 : 620;
    this.surfaceFilter.frequency.setTargetAtTime(surfFreq, t, 0.03);
    this.surfaceGain.gain.setTargetAtTime(surfVol, t, 0.03);

    // Real tire slip / cornering scrub & heavy brake lockup skid samples
    const chSqueal = this.loopChannels.tireSqueal;
    const chSkidHeavy = this.loopChannels.tireSkidHeavy;
    if (chSqueal || chSkidHeavy) {
      const activeSlip = slipRatio > 0.14 && absSpeed > 9 ? (slipRatio - 0.14) * speedFactor : 0;
      const lightVol = Math.min(0.42, activeSlip * 0.85);
      const heavyVol = slipRatio > 0.32 && absSpeed > 12 ? Math.min(0.52, (slipRatio - 0.32) * 1.15 * speedFactor) : 0;

      if (chSqueal) {
        chSqueal.source.playbackRate.setTargetAtTime(0.88 + Math.min(0.4, slipRatio * 0.45), t, 0.03);
        chSqueal.gain.gain.setTargetAtTime(lightVol, t, 0.03);
      }
      if (chSkidHeavy) {
        chSkidHeavy.source.playbackRate.setTargetAtTime(0.84 + Math.min(0.35, slipRatio * 0.38), t, 0.03);
        chSkidHeavy.gain.gain.setTargetAtTime(heavyVol, t, 0.03);
      }
      this.squealGain.gain.setTargetAtTime(0, t, 0.03);
    } else {
      const squealVol =
        slipRatio > 0.15 && absSpeed > 10
          ? Math.min(0.14, (slipRatio - 0.15) * 0.34 * speedFactor)
          : 0;
      this.squealFilter.frequency.setTargetAtTime(1320 + slipRatio * 480, t, 0.035);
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
      const clamped = Math.min(1, Math.max(0.08, strength));

      // Layer 1: Real downloaded crash WAV sample (light / heavy / extreme + crash tire screech)
      const crashKey: AudioSampleKey =
        clamped > 0.72 ? 'crashExtreme' : clamped > 0.35 ? 'crashHeavy' : 'crashLight';
      this.playOneShot(
        crashKey,
        Math.min(0.95, 0.35 + clamped * 0.65),
        0.92 + Math.random() * 0.16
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
    this.playOneShot('f1Flyby', 0.52, 1.08, 0);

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
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
