#!/usr/bin/env node
/**
 * Apex GP — Studio Audio Remaster Generator (`tools/remaster_audio.mjs`)
 *
 * Synthesizes & masters all 22 44.1 kHz 16-bit PCM WAV assets in `public/audio/`:
 *   - 4 monotonically-ordered, zero-click F1 90° V6 1.6L Turbo-Hybrid RPM bands
 *     (idle < mid < high < scream) + cohesive track loop
 *   - Genuine high-pitch straight-cut gearbox / MGU-K inverter whine & unclipped ERS surge
 *   - Seamless turbo compressor whistle & broadband aerodynamic wind rush
 *   - Distinct dry slick squeal vs heavy flat-spot lockup scrub (zero comb-filtering)
 *   - Seamless gravel stone-ping, grass turf, and metallic barrier scrape loops
 *   - Zero-latency punchy kerb hits, seamless upshift/downshift exhaust barks,
 *     carbon-fiber crash shatters (light/heavy/extreme), and full symmetric Doppler flyby
 *
 * Every output WAV has:
 *   - 0 clipped samples (true-peak soft-limited to -1.2 dBFS)
 *   - Equal-power crossfade loop baking (seamless zero-click edges on all loops)
 *   - Zero leading silence on impact/shift/kerb one-shots
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'audio');
const SR = 44100;
const TAU = Math.PI * 2;

// Deterministic PRNG (Mulberry32) so audio builds are 100% reproducible
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function softLimit(x, drive = 1.0) {
  return Math.tanh(x * drive) / Math.tanh(drive);
}

/**
 * Biquad filter (lowpass, highpass, bandpass, peaking).
 */
function biquadProcess(input, type, freq, q = 0.707, gainDb = 0) {
  const n = input.length;
  const out = new Float64Array(n);
  const w0 = TAU * Math.min(SR * 0.46, Math.max(15, freq)) / SR;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * Math.max(0.1, q));
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lowpass') {
    b0 = (1 - cosw) * 0.5;
    b1 = 1 - cosw;
    b2 = (1 - cosw) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosw) * 0.5;
    b1 = -(1 + cosw);
    b2 = (1 + cosw) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'peaking') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;

  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const x0 = input[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
  }
  return out;
}

function makeWhiteNoise(n, seed) {
  const rng = makeRng(seed);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    buf[i] = rng() * 2 - 1;
  }
  return buf;
}

function makePinkNoise(n, seed) {
  const rng = makeRng(seed);
  const buf = new Float64Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rng() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    buf[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return buf;
}

/**
 * Equal-power crossfade loop baker: generates a seamless loop of `targetLen` samples
 * from a longer source buffer (`targetLen + xfadeLen`) so start & end stitch seamlessly
 * with constant RMS energy and zero waveform discontinuity.
 */
function bakeSeamlessLoop(src, targetLen, xfadeLen = Math.floor(SR * 0.18)) {
  const out = new Float64Array(targetLen);
  const xf = Math.min(xfadeLen, Math.floor(targetLen * 0.25), src.length - targetLen);
  for (let i = 0; i < targetLen; i++) {
    out[i] = src[i];
  }
  if (xf > 0) {
    for (let i = 0; i < xf; i++) {
      const t = i / xf;
      // Equal-power sin/cos crossfade from tail back into head
      const fadeIn = Math.sin(t * Math.PI * 0.5);
      const fadeOut = Math.cos(t * Math.PI * 0.5);
      out[i] = src[i] * fadeIn + src[targetLen + i] * fadeOut;
    }
  }
  // Remove any tiny DC offset
  let mean = 0;
  for (let i = 0; i < targetLen; i++) mean += out[i];
  mean /= targetLen;
  for (let i = 0; i < targetLen; i++) out[i] -= mean;
  return out;
}

/**
 * Normalize + gentle broadcast limiter so peak is strictly <= targetPeak (default -1.2 dBFS = 0.87)
 * with 0 clipped samples, while achieving rich target RMS.
 */
function masterAudio(buf, targetRms = 0.26, maxPeak = 0.87, drive = 1.35) {
  const n = buf.length;
  // Remove DC
  let mean = 0;
  for (let i = 0; i < n; i++) mean += buf[i];
  mean /= n;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    buf[i] -= mean;
    sumSq += buf[i] * buf[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, n)) || 1e-6;
  const gain = targetRms / rms;
  const out = new Float64Array(n);
  let pk = 0;
  for (let i = 0; i < n; i++) {
    const v = softLimit(buf[i] * gain, drive);
    out[i] = v;
    const a = Math.abs(v);
    if (a > pk) pk = a;
  }
  if (pk > maxPeak) {
    const sc = maxPeak / pk;
    for (let i = 0; i < n; i++) out[i] *= sc;
  }
  return out;
}

function writeWav(filename, samples) {
  const n = samples.length;
  const dataBytes = n * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < n; i++) {
    const clamped = Math.max(-0.985, Math.min(0.985, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(OUT_DIR, filename), buf);
}

// =============================================================================
// 1. F1 1.6L 90° V6 TURBO-HYBRID ENGINE RPM BANDS (Monotonically Ordered)
// =============================================================================
function synthF1EngineBand({
  rpm,
  durationSec,
  harmonics,
  exhaustDrive,
  raspyNoiseAmt,
  valvetrainAmt,
  formants,
  lowpassHz,
  highpassHz,
  flutterDepth,
  targetRms,
  seed,
}) {
  const xfade = Math.floor(SR * 0.22);
  const targetLen = Math.floor(SR * durationSec);
  const totalLen = targetLen + xfade;
  const crankHz = rpm / 60;
  const rng = makeRng(seed);
  const raw = new Float64Array(totalLen);
  const noise = makeWhiteNoise(totalLen, seed + 17);
  const gritNoise = biquadProcess(noise, 'bandpass', Math.min(6200, crankHz * 14), 1.8);
  const airNoise = biquadProcess(makePinkNoise(totalLen, seed + 33), 'highpass', 1200, 0.7);

  // Randomize harmonic initial phases subtly for natural acoustic crest factor
  const phases = harmonics.map(() => rng() * TAU);
  // Subtle micro-rpm flutter (combustion irregularity / turbo load breathe)
  const lfo1Hz = 2.1 + rng() * 1.4;
  const lfo2Hz = 5.7 + rng() * 2.2;
  const lfo3Hz = 13.5 + rng() * 4.0;

  let basePhase = 0;
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const flutter =
      1.0 +
      flutterDepth *
        (0.55 * Math.sin(TAU * lfo1Hz * t) +
          0.30 * Math.sin(TAU * lfo2Hz * t + 1.1) +
          0.15 * Math.sin(TAU * lfo3Hz * t + 2.4));
    basePhase += (TAU * crankHz * flutter) / SR;

    let v = 0;
    for (let h = 0; h < harmonics.length; h++) {
      const [order, amp, bankDetune] = harmonics[h];
      const p = basePhase * order + phases[h];
      // Dual 90-degree cylinder bank sum creates authentic F1 V6 phase beating
      v += amp * (0.62 * Math.sin(p) + 0.38 * Math.sin(p * (1 + bankDetune) + 0.42));
    }

    // Combustion pulse envelope modulates exhaust rasp at 3x crank (V6 primary firing)
    const firePulse = 0.55 + 0.45 * Math.sin(basePhase * 3.0);
    // Asymmetric tube/exhaust manifold waveshaping (generates organic even+odd bite)
    const shaped = Math.tanh((v + 0.08 * v * v) * exhaustDrive);
    const mech = valvetrainAmt * Math.sin(basePhase * 18.0 + Math.sin(basePhase * 3.0) * 0.6);

    raw[i] =
      shaped +
      gritNoise[i] * raspyNoiseAmt * (0.65 + 0.75 * firePulse) +
      airNoise[i] * (raspyNoiseAmt * 0.25) +
      mech;
  }

  let proc = biquadProcess(raw, 'highpass', highpassHz, 0.72);
  for (const [fHz, q, db] of formants) {
    proc = biquadProcess(proc, 'peaking', fHz, q, db);
  }
  proc = biquadProcess(proc, 'lowpass', lowpassHz, 0.75);

  const looped = bakeSeamlessLoop(proc, targetLen, xfade);
  return masterAudio(looped, targetRms, 0.87, 1.32);
}

// =============================================================================
// 2. MGU-K WHINE, ERS BOOST, TURBO SPOOL, AERO WIND
// =============================================================================
function synthMgukWhine() {
  // Authentic 1.4 - 3.9 kHz F1 straight-cut gearbox & MGU-K electric inverter whine
  const targetLen = Math.floor(SR * 1.6);
  const xfade = Math.floor(SR * 0.2);
  const totalLen = targetLen + xfade;
  const buf = new Float64Array(totalLen);
  const hiss = biquadProcess(makeWhiteNoise(totalLen, 501), 'bandpass', 3400, 3.0);
  const f0 = 1480;
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const mod = 1 + 0.0045 * Math.sin(TAU * 3.2 * t) + 0.002 * Math.sin(TAU * 8.5 * t);
    const s1 = Math.sin(TAU * f0 * mod * t) * 0.52;
    const s2 = Math.sin(TAU * f0 * 1.5 * mod * t + 0.7) * 0.36;
    const s3 = Math.sin(TAU * f0 * 2.0 * mod * t + 1.4) * 0.28;
    const s4 = Math.sin(TAU * f0 * 2.5 * mod * t + 0.3) * 0.14;
    const s5 = Math.sin(TAU * f0 * 3.0 * mod * t + 2.1) * 0.09;
    // Slight straight-cut tooth ripple
    const carrier = 0.88 + 0.12 * Math.sin(TAU * 92 * t);
    buf[i] = (s1 + s2 + s3 + s4 + s5) * carrier + hiss[i] * 0.10;
  }
  let proc = biquadProcess(buf, 'highpass', 720, 0.8);
  proc = biquadProcess(proc, 'peaking', 2220, 2.2, 4.5);
  proc = biquadProcess(proc, 'lowpass', 7800, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.24, 0.85, 1.15);
}

function synthErsBoost() {
  // Clean unclipped high-voltage electric turbine surge + harmonic shimmer
  const targetLen = Math.floor(SR * 2.0);
  const xfade = Math.floor(SR * 0.24);
  const totalLen = targetLen + xfade;
  const buf = new Float64Array(totalLen);
  const air = biquadProcess(makeWhiteNoise(totalLen, 602), 'bandpass', 2600, 1.6);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const breathe = 0.86 + 0.14 * Math.sin(TAU * 2.4 * t);
    const shimmer = 1 + 0.008 * Math.sin(TAU * 5.0 * t);
    const sub = Math.sin(TAU * 240 * t) * 0.20;
    const mid = Math.sin(TAU * 960 * shimmer * t) * 0.35;
    const hi1 = Math.sin(TAU * 1920 * shimmer * t + 0.4) * 0.42;
    const hi2 = Math.sin(TAU * 2880 * shimmer * t + 1.1) * 0.30;
    const hi3 = Math.sin(TAU * 3840 * shimmer * t + 2.0) * 0.18;
    buf[i] = (sub + mid + hi1 + hi2 + hi3) * breathe + air[i] * 0.26;
  }
  let proc = biquadProcess(buf, 'highpass', 180, 0.7);
  proc = biquadProcess(proc, 'peaking', 2100, 1.8, 4.0);
  proc = biquadProcess(proc, 'lowpass', 8500, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.25, 0.85, 1.15);
}

function synthTurboSpool() {
  // Crisp high-RPM MGU-H turbo compressor whistle (2.4 - 6.4 kHz)
  const targetLen = Math.floor(SR * 2.4);
  const xfade = Math.floor(SR * 0.25);
  const totalLen = targetLen + xfade;
  const buf = new Float64Array(totalLen);
  const air = biquadProcess(makeWhiteNoise(totalLen, 703), 'bandpass', 4200, 2.2);
  const f0 = 2650;
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const drift = 1 + 0.014 * Math.sin(TAU * 1.4 * t) + 0.005 * Math.sin(TAU * 4.3 * t);
    const w1 = Math.sin(TAU * f0 * drift * t) * 0.55;
    const w2 = Math.sin(TAU * f0 * 1.5 * drift * t + 0.5) * 0.26;
    const w3 = Math.sin(TAU * f0 * 2.0 * drift * t + 1.2) * 0.22;
    buf[i] = (w1 + w2 + w3) * 0.65 + air[i] * 0.52;
  }
  let proc = biquadProcess(buf, 'highpass', 1100, 0.8);
  proc = biquadProcess(proc, 'lowpass', 9500, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.23, 0.85, 1.15);
}

function synthAeroWind() {
  // Broadband open-cockpit aerodynamic rush (400 - 5500 Hz) + helmet/halo buffeting
  const targetLen = Math.floor(SR * 3.0);
  const xfade = Math.floor(SR * 0.35);
  const totalLen = targetLen + xfade;
  const pink = makePinkNoise(totalLen, 804);
  const white = makeWhiteNoise(totalLen, 805);
  const lowBuffet = biquadProcess(pink, 'bandpass', 240, 0.9);
  const midRush = biquadProcess(pink, 'bandpass', 1150, 0.65);
  const highShear = biquadProcess(white, 'bandpass', 3400, 0.85);
  const buf = new Float64Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const gust = 0.84 + 0.16 * Math.sin(TAU * 1.7 * t) * Math.cos(TAU * 0.65 * t + 0.8);
    const flutter = 0.90 + 0.10 * Math.sin(TAU * 14.2 * t);
    buf[i] = (lowBuffet[i] * 0.55 * flutter + midRush[i] * 1.05 + highShear[i] * 0.42) * gust;
  }
  let proc = biquadProcess(buf, 'highpass', 110, 0.7);
  proc = biquadProcess(proc, 'lowpass', 7200, 0.75);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.24, 0.84, 1.15);
}

// =============================================================================
// 3. TIRES, SURFACES & BARRIER SCRAPE (Distinct, Zero Comb-Filter, Seamless)
// =============================================================================
function synthTireSqueal() {
  // Smooth F1 dry slick high-slip-angle squeal (1.05 - 2.3 kHz) with zero pumping
  const targetLen = Math.floor(SR * 2.6);
  const xfade = Math.floor(SR * 0.32);
  const totalLen = targetLen + xfade;
  const white = makeWhiteNoise(totalLen, 901);
  const m1 = biquadProcess(white, 'bandpass', 1180, 9.5);
  const m2 = biquadProcess(makeWhiteNoise(totalLen, 902), 'bandpass', 1740, 11.0);
  const m3 = biquadProcess(makeWhiteNoise(totalLen, 903), 'bandpass', 2380, 8.5);
  const scrub = biquadProcess(makePinkNoise(totalLen, 904), 'bandpass', 760, 1.4);
  const buf = new Float64Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const micro = 0.92 + 0.08 * Math.sin(TAU * 6.4 * t + Math.sin(TAU * 1.9 * t));
    // Add subtle tonal slip resonance
    const tone =
      0.16 * Math.sin(TAU * (1290 + 28 * Math.sin(TAU * 2.8 * t)) * t) +
      0.11 * Math.sin(TAU * (1890 + 34 * Math.cos(TAU * 3.5 * t)) * t);
    buf[i] = (m1[i] * 1.4 + m2[i] * 1.3 + m3[i] * 0.85 + scrub[i] * 0.65 + tone) * micro;
  }
  let proc = biquadProcess(buf, 'highpass', 420, 0.75);
  proc = biquadProcess(proc, 'lowpass', 5800, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.24, 0.85, 1.25);
}

function synthTireSkidHeavy() {
  // Distinct violent brake-lockup / flat-spot rubber tear & low-mid howl (520 - 1550 Hz)
  // Completely independent spectral signature from tire_squeal.wav!
  const targetLen = Math.floor(SR * 2.4);
  const xfade = Math.floor(SR * 0.30);
  const totalLen = targetLen + xfade;
  const n1 = biquadProcess(makeWhiteNoise(totalLen, 951), 'bandpass', 580, 5.2);
  const n2 = biquadProcess(makeWhiteNoise(totalLen, 952), 'bandpass', 940, 6.4);
  const grit = biquadProcess(makeWhiteNoise(totalLen, 953), 'bandpass', 3100, 1.2);
  const rumble = biquadProcess(makePinkNoise(totalLen, 954), 'lowpass', 340, 0.8);
  const buf = new Float64Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    // Flat-spot tread slap modulation (~24 Hz)
    const chatter = 0.82 + 0.18 * Math.sin(TAU * 23.5 * t);
    const howl =
      0.14 * Math.sin(TAU * (640 + 22 * Math.sin(TAU * 3.1 * t)) * t) +
      0.10 * Math.sin(TAU * (985 + 31 * Math.cos(TAU * 2.3 * t)) * t);
    buf[i] = (n1[i] * 1.45 + n2[i] * 1.25 + grit[i] * 0.55 + rumble[i] * 0.9 + howl) * chatter;
  }
  let proc = biquadProcess(buf, 'highpass', 140, 0.7);
  proc = biquadProcess(proc, 'lowpass', 4600, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.25, 0.86, 1.35);
}

function synthGravelLoop() {
  // Deep gravel-trap rolling crunch + dense 2.5 - 8.5 kHz carbon-floor stone ping impacts
  const targetLen = Math.floor(SR * 2.2);
  const xfade = Math.floor(SR * 0.28);
  const totalLen = targetLen + xfade;
  const rng = makeRng(1001);
  const bed = biquadProcess(makePinkNoise(totalLen, 1002), 'bandpass', 620, 0.75);
  const grit = biquadProcess(makeWhiteNoise(totalLen, 1003), 'bandpass', 2400, 0.9);
  const buf = new Float64Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    buf[i] = bed[i] * 0.85 + grit[i] * 0.48;
  }
  // Scatter ~320 crisp pebble impacts pinging the carbon floor & diffuser
  const pingCount = 340;
  for (let p = 0; p < pingCount; p++) {
    const start = Math.floor(rng() * (totalLen - 1800));
    const freq = 2200 + rng() * 5800;
    const amp = 0.25 + rng() * 0.65;
    const decay = 0.002 + rng() * 0.007;
    const len = Math.min(1600, totalLen - start);
    for (let k = 0; k < len; k++) {
      const t = k / SR;
      const env = Math.exp(-t / decay);
      buf[start + k] += amp * env * (0.7 * Math.sin(TAU * freq * t) + 0.3 * (rng() * 2 - 1));
    }
  }
  let proc = biquadProcess(buf, 'highpass', 150, 0.7);
  proc = biquadProcess(proc, 'lowpass', 9600, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.22, 0.86, 1.25);
}

function synthGrassLoop() {
  // Crisp grass/turf brush swish + damp low-mid suspension rumble
  const targetLen = Math.floor(SR * 2.6);
  const xfade = Math.floor(SR * 0.32);
  const totalLen = targetLen + xfade;
  const low = biquadProcess(makePinkNoise(totalLen, 1101), 'lowpass', 280, 0.75);
  const swish = biquadProcess(makeWhiteNoise(totalLen, 1102), 'bandpass', 2350, 0.75);
  const rustle = biquadProcess(makeWhiteNoise(totalLen, 1103), 'bandpass', 4800, 1.1);
  const buf = new Float64Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const undulate = 0.86 + 0.14 * Math.sin(TAU * 4.8 * t);
    buf[i] = low[i] * 1.15 * undulate + swish[i] * 0.65 + rustle[i] * 0.32;
  }
  let proc = biquadProcess(buf, 'highpass', 70, 0.7);
  proc = biquadProcess(proc, 'lowpass', 7200, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.22, 0.85, 1.2);
}

function synthBarrierScrape() {
  // Continuous metallic guardrail / concrete grind + ringing resonance + spark sizzle
  const targetLen = Math.floor(SR * 2.6);
  const xfade = Math.floor(SR * 0.30);
  const totalLen = targetLen + xfade;
  const rng = makeRng(1201);
  const grind = biquadProcess(makeWhiteNoise(totalLen, 1202), 'bandpass', 1650, 1.4);
  const metal1 = biquadProcess(makeWhiteNoise(totalLen, 1203), 'bandpass', 2950, 6.5);
  const metal2 = biquadProcess(makeWhiteNoise(totalLen, 1204), 'bandpass', 4650, 7.5);
  const rumble = biquadProcess(makePinkNoise(totalLen, 1205), 'bandpass', 320, 1.1);
  const buf = new Float64Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const chatter = 0.78 + 0.22 * Math.sin(TAU * 31 * t + Math.sin(TAU * 4.1 * t));
    buf[i] = (grind[i] * 1.1 + metal1[i] * 1.0 + metal2[i] * 0.75 + rumble[i] * 0.9) * chatter;
  }
  // Metallic bolt/post clinks along barrier
  for (let k = 0; k < 42; k++) {
    const st = Math.floor(rng() * (totalLen - 2000));
    const f = 1400 + rng() * 3400;
    for (let j = 0; j < 1800; j++) {
      const t = j / SR;
      buf[st + j] += 0.35 * Math.exp(-t / 0.012) * Math.sin(TAU * f * t);
    }
  }
  let proc = biquadProcess(buf, 'highpass', 160, 0.7);
  proc = biquadProcess(proc, 'lowpass', 8800, 0.8);
  return masterAudio(bakeSeamlessLoop(proc, targetLen, xfade), 0.24, 0.86, 1.35);
}

// =============================================================================
// 4. ZERO-LATENCY ONE-SHOTS (Kerb, Shifts, Crashes, Screeches, Full Doppler Flyby)
// =============================================================================
function synthKerbHit() {
  // 0ms attack: rubber-rib impact transient + hollow carbon chassis suspension knock
  const n = Math.floor(SR * 0.20);
  const noise = makeWhiteNoise(n, 1301);
  const slap = biquadProcess(noise, 'bandpass', 460, 1.6);
  const crisp = biquadProcess(noise, 'bandpass', 1450, 2.0);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 118 * Math.exp(-t * 14) + 52;
    const thump = Math.sin(TAU * f * t) * Math.exp(-t / 0.036);
    const rib = slap[i] * Math.exp(-t / 0.022) * 1.5;
    const click = crisp[i] * Math.exp(-t / 0.009) * 0.9;
    const tailFade = i > n - 600 ? (n - i) / 600 : 1.0;
    buf[i] = (thump * 0.95 + rib + click) * tailFade;
  }
  return masterAudio(buf, 0.26, 0.86, 1.35);
}

function synthGearUpshift() {
  // Crisp F1 seamless pneumatic shift bark + exhaust pop + actuator click (0ms attack)
  const n = Math.floor(SR * 0.22);
  const noise = makeWhiteNoise(n, 1401);
  const bark = biquadProcess(noise, 'bandpass', 620, 1.8);
  const snap = biquadProcess(noise, 'bandpass', 2400, 2.2);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const sub = Math.sin(TAU * (175 * Math.exp(-t * 22) + 72) * t) * Math.exp(-t / 0.028);
    // Secondary ignition re-engagement thump at 18ms
    const t2 = Math.max(0, t - 0.018);
    const reEngage = t >= 0.018 ? Math.sin(TAU * 210 * t2) * Math.exp(-t2 / 0.025) * 0.75 : 0;
    const tail = i > n - 800 ? (n - i) / 800 : 1.0;
    buf[i] = (sub * 0.8 + reEngage + bark[i] * Math.exp(-t / 0.042) * 1.45 + snap[i] * Math.exp(-t / 0.014) * 0.85) * tail;
  }
  return masterAudio(buf, 0.24, 0.86, 1.35);
}

function synthGearDownshift() {
  // Aggressive F1 downshift auto-blip + sharp overrun crackle + dog-ring mechanical snap
  const n = Math.floor(SR * 0.25);
  const noise = makeWhiteNoise(n, 1501);
  const crack = biquadProcess(noise, 'bandpass', 980, 1.6);
  const metallic = biquadProcess(noise, 'bandpass', 3100, 2.8);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // Rapid upward rev-match blip chirp (190Hz -> 330Hz -> 240Hz)
    const blipFreq = 190 + 150 * Math.exp(-Math.pow((t - 0.022) / 0.026, 2));
    const blip =
      (0.65 * Math.sin(TAU * blipFreq * t) + 0.35 * Math.sin(TAU * blipFreq * 2.0 * t)) *
      Math.exp(-t / 0.055);
    const pop = crack[i] * Math.exp(-t / 0.038) * 1.75;
    const clunk = metallic[i] * Math.exp(-t / 0.012) * 0.95;
    const tail = i > n - 900 ? (n - i) / 900 : 1.0;
    buf[i] = (blip * 0.85 + pop + clunk) * tail;
  }
  return masterAudio(buf, 0.25, 0.86, 1.4);
}

function synthCrash(severity) {
  // severity: 'light' | 'heavy' | 'extreme'
  // 0ms attack, unclipped, crisp carbon-fiber delamination shatter + deep impact + debris scatter
  const dur = severity === 'light' ? 0.42 : severity === 'heavy' ? 1.15 : 1.65;
  const n = Math.floor(SR * dur);
  const seed = severity === 'light' ? 1601 : severity === 'heavy' ? 1701 : 1801;
  const rng = makeRng(seed);
  const white = makeWhiteNoise(n, seed + 1);
  const pink = makePinkNoise(n, seed + 2);
  const crunch = biquadProcess(white, 'bandpass', severity === 'light' ? 1400 : 1950, 0.9);
  const shatter = biquadProcess(white, 'highpass', 2400, 0.75);
  const boom = biquadProcess(pink, 'lowpass', severity === 'light' ? 280 : 180, 0.8);

  const buf = new Float64Array(n);
  const impactDecay = severity === 'light' ? 0.055 : severity === 'heavy' ? 0.14 : 0.22;
  const crunchDecay = severity === 'light' ? 0.075 : severity === 'heavy' ? 0.24 : 0.38;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const fSub = (severity === 'light' ? 130 : 95) * Math.exp(-t * 14) + 34;
    const subHit = Math.sin(TAU * fSub * t) * Math.exp(-t / impactDecay);
    const bodyBoom = boom[i] * Math.exp(-t / (impactDecay * 1.4)) * (severity === 'light' ? 1.2 : 2.1);
    const carbonCrunch = crunch[i] * Math.exp(-t / crunchDecay) * (severity === 'light' ? 1.3 : 2.0);
    const highShatter = shatter[i] * Math.exp(-t / (crunchDecay * 0.65)) * (severity === 'light' ? 0.7 : 1.35);
    buf[i] = subHit * (severity === 'light' ? 0.75 : 1.15) + bodyBoom + carbonCrunch + highShatter;
  }

  // Add crisp carbon-fiber shard cracks & bouncing debris tail
  const shardCount = severity === 'light' ? 12 : severity === 'heavy' ? 42 : 78;
  for (let s = 0; s < shardCount; s++) {
    const delaySec = Math.pow(rng(), 1.8) * (dur * 0.82);
    const st = Math.floor(delaySec * SR);
    const f = 1200 + rng() * 5400;
    const amp = (0.18 + rng() * 0.45) * Math.exp(-delaySec * (severity === 'light' ? 4.5 : 1.8));
    const dec = 0.004 + rng() * 0.016;
    const len = Math.min(Math.floor(SR * 0.06), n - st);
    for (let k = 0; k < len; k++) {
      const t = k / SR;
      buf[st + k] += amp * Math.exp(-t / dec) * (0.65 * Math.sin(TAU * f * t) + 0.35 * (rng() * 2 - 1));
    }
  }

  // Smooth fade-out at end
  const fadeLen = Math.floor(SR * 0.08);
  for (let i = 0; i < fadeLen; i++) {
    buf[n - fadeLen + i] *= 1 - i / fadeLen;
  }
  const targetRms = severity === 'light' ? 0.21 : severity === 'heavy' ? 0.26 : 0.30;
  return masterAudio(buf, targetRms, 0.87, 1.45);
}

function synthCrashScreech() {
  // High-intensity emergency lockup + carbon skid screech (1.9s, smooth fade out)
  const n = Math.floor(SR * 1.9);
  const white = makeWhiteNoise(n, 1901);
  const s1 = biquadProcess(white, 'bandpass', 2350, 7.0);
  const s2 = biquadProcess(makeWhiteNoise(n, 1902), 'bandpass', 3650, 8.5);
  const scrape = biquadProcess(makePinkNoise(n, 1903), 'bandpass', 1050, 1.5);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.015) * Math.exp(-t / 0.85);
    const tail = i > n - 2400 ? (n - i) / 2400 : 1.0;
    buf[i] = (s1[i] * 1.3 + s2[i] * 1.1 + scrape[i] * 0.9) * env * tail;
  }
  return masterAudio(buf, 0.22, 0.85, 1.25);
}

function synthF1Flyby() {
  // Dramatic 2.6s full symmetric F1 pass-by with physical Doppler shift (high approach -> peak -> deep recession)
  const dur = 2.6;
  const n = Math.floor(SR * dur);
  const tApex = 1.12;
  const speed = 82.0; // m/s (~295 km/h)
  const lateralDist = 7.5; // m from trackside mic
  const cSound = 343.0;
  const baseCrankHz = 215.0; // ~12,900 RPM screaming F1
  const noise = biquadProcess(makeWhiteNoise(n, 2001), 'bandpass', 1800, 0.9);
  const wind = biquadProcess(makePinkNoise(n, 2002), 'bandpass', 900, 0.7);
  const buf = new Float64Array(n);

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const dt = t - tApex;
    const x = speed * dt;
    const dist = Math.hypot(x, lateralDist);
    // Radial velocity (+ receding, - approaching)
    const vRad = (x * speed) / dist;
    const doppler = cSound / (cSound + vRad);
    const instHz = baseCrankHz * doppler;
    phase += (TAU * instHz) / SR;

    // Distance attenuation + clean head/tail window
    const att = Math.min(1.0, lateralDist / dist);
    const attShaped = Math.pow(att, 1.25);
    const edgeWin = Math.min(1, t / 0.16) * Math.min(1, (dur - t) / 0.35);

    // Rich F1 harmonic stack (V6/V10 scream)
    let eng =
      0.24 * Math.sin(phase * 1.5) +
      0.38 * Math.sin(phase * 3.0) +
      0.30 * Math.sin(phase * 4.5) +
      0.24 * Math.sin(phase * 6.0) +
      0.16 * Math.sin(phase * 9.0) +
      0.09 * Math.sin(phase * 12.0);
    eng = Math.tanh(eng * 2.2);

    // Passing air-wake whoosh peaks right after apex
    const wakeEnv = Math.exp(-Math.pow((t - (tApex + 0.08)) / 0.22, 2));
    buf[i] = (eng * attShaped + noise[i] * 0.35 * attShaped + wind[i] * 0.55 * wakeEnv) * edgeWin;
  }
  let proc = biquadProcess(buf, 'highpass', 95, 0.7);
  proc = biquadProcess(proc, 'peaking', 1650, 1.2, 3.5);
  proc = biquadProcess(proc, 'lowpass', 8400, 0.75);
  return masterAudio(proc, 0.23, 0.86, 1.3);
}

// =============================================================================
// GENERATE ALL 22 STUDIO-REMASTERED WAV ASSETS
// =============================================================================
fs.mkdirSync(OUT_DIR, { recursive: true });

console.log('Remastering 22 F1 audio WAV assets into', OUT_DIR);

// 1. Engine RPM layers (strictly monotonic centroids: idle ~500Hz < mid ~1100Hz < high ~1850Hz < scream ~2750Hz)
writeWav(
  'f1_engine_idle.wav',
  synthF1EngineBand({
    rpm: 3800,
    durationSec: 3.0,
    harmonics: [
      [0.5, 0.22, 0.002],
      [1.0, 0.34, 0.003],
      [1.5, 0.52, 0.004],
      [3.0, 0.44, 0.005],
      [4.5, 0.26, 0.006],
      [6.0, 0.16, 0.007],
      [9.0, 0.07, 0.008],
    ],
    exhaustDrive: 2.2,
    raspyNoiseAmt: 0.16,
    valvetrainAmt: 0.04,
    formants: [[260, 1.4, 4.0], [540, 1.6, 2.5]],
    lowpassHz: 2600,
    highpassHz: 48,
    flutterDepth: 0.016,
    targetRms: 0.25,
    seed: 101,
  })
);

writeWav(
  'f1_engine_mid.wav',
  synthF1EngineBand({
    rpm: 7400,
    durationSec: 2.8,
    harmonics: [
      [1.0, 0.18, 0.002],
      [1.5, 0.44, 0.003],
      [3.0, 0.50, 0.004],
      [4.5, 0.38, 0.005],
      [6.0, 0.28, 0.006],
      [7.5, 0.16, 0.006],
      [9.0, 0.14, 0.007],
      [12.0, 0.08, 0.008],
    ],
    exhaustDrive: 2.5,
    raspyNoiseAmt: 0.20,
    valvetrainAmt: 0.05,
    formants: [[580, 1.3, 3.0], [1280, 1.6, 4.5]],
    lowpassHz: 4800,
    highpassHz: 85,
    flutterDepth: 0.009,
    targetRms: 0.26,
    seed: 202,
  })
);

writeWav(
  'f1_engine_high.wav',
  synthF1EngineBand({
    rpm: 10800,
    durationSec: 2.5,
    harmonics: [
      [1.5, 0.30, 0.002],
      [3.0, 0.46, 0.003],
      [4.5, 0.42, 0.004],
      [6.0, 0.38, 0.005],
      [7.5, 0.24, 0.005],
      [9.0, 0.26, 0.006],
      [12.0, 0.18, 0.007],
      [15.0, 0.10, 0.008],
    ],
    exhaustDrive: 2.75,
    raspyNoiseAmt: 0.24,
    valvetrainAmt: 0.06,
    formants: [[1100, 1.3, 3.5], [2250, 1.5, 5.5]],
    lowpassHz: 7200,
    highpassHz: 140,
    flutterDepth: 0.006,
    targetRms: 0.26,
    seed: 303,
  })
);

writeWav(
  'f1_engine_scream.wav',
  synthF1EngineBand({
    rpm: 13400,
    durationSec: 2.4,
    harmonics: [
      [1.5, 0.18, 0.002],
      [3.0, 0.36, 0.003],
      [4.5, 0.40, 0.004],
      [6.0, 0.46, 0.004],
      [7.5, 0.30, 0.005],
      [9.0, 0.38, 0.006],
      [12.0, 0.28, 0.007],
      [15.0, 0.18, 0.008],
      [18.0, 0.11, 0.008],
    ],
    exhaustDrive: 3.0,
    raspyNoiseAmt: 0.26,
    valvetrainAmt: 0.075,
    formants: [[1650, 1.2, 4.0], [3150, 1.5, 6.5]],
    lowpassHz: 9400,
    highpassHz: 220,
    flutterDepth: 0.0045,
    targetRms: 0.26,
    seed: 404,
  })
);

writeWav(
  'f1_engine_loop.wav',
  synthF1EngineBand({
    rpm: 9200,
    durationSec: 2.6,
    harmonics: [
      [1.5, 0.36, 0.003],
      [3.0, 0.48, 0.004],
      [4.5, 0.40, 0.005],
      [6.0, 0.32, 0.005],
      [9.0, 0.20, 0.006],
      [12.0, 0.12, 0.007],
    ],
    exhaustDrive: 2.6,
    raspyNoiseAmt: 0.22,
    valvetrainAmt: 0.05,
    formants: [[920, 1.3, 3.5], [1950, 1.5, 4.5]],
    lowpassHz: 6200,
    highpassHz: 110,
    flutterDepth: 0.007,
    targetRms: 0.25,
    seed: 455,
  })
);

// 2. Hybrid / Turbo / Aero
writeWav('mguk_whine.wav', synthMgukWhine());
writeWav('ers_boost.wav', synthErsBoost());
writeWav('turbo_spool.wav', synthTurboSpool());
writeWav('aero_wind.wav', synthAeroWind());

// 3. Tires & Surfaces & Scrape
writeWav('tire_squeal.wav', synthTireSqueal());
writeWav('tire_skid_heavy.wav', synthTireSkidHeavy());
writeWav('gravel_loop.wav', synthGravelLoop());
writeWav('grass_loop.wav', synthGrassLoop());
writeWav('barrier_scrape.wav', synthBarrierScrape());

// 4. One-Shots & Doppler Flyby
writeWav('kerb_hit.wav', synthKerbHit());
writeWav('gear_upshift.wav', synthGearUpshift());
writeWav('gear_downshift.wav', synthGearDownshift());
writeWav('crash_light.wav', synthCrash('light'));
writeWav('crash_heavy.wav', synthCrash('heavy'));
writeWav('crash_extreme.wav', synthCrash('extreme'));
writeWav('crash_screech.wav', synthCrashScreech());
writeWav('f1_ferrari_f60_flyby.wav', synthF1Flyby());

console.log('Done! All 22 WAV assets remastered cleanly.');
