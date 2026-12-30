import { VehicleConfig, VehicleTelemetry } from '../types';

function makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

/**
 * Upgraded multi-layered procedural Web Audio synthesizer per vehicle archetype:
 * - diesel (Southern Cruiser 2.8D): throaty I4 rumble + diesel clatter bandpass +
 *   turbocharger spool whine + brief wastegate/BOV flutter when lifting off boost.
 * - atv_single (Highland 500 4x4 ATV): punchy rhythmic 500cc single-cylinder thumper
 *   amplitude-modulated at firing rate + intake bark + subtle CVT belt hum + decel pop.
 * - ssv_twin (Tussock 1000 SSV): uneven-firing 1000cc V-twin growl through soft-clip
 *   saturation + aggressive top-end harmonic + overrun crackle.
 * Plus distinct surface tire layers & impact thuds for physical tree/rock collisions!
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Core engine synthesis chain
  private oscPrimary: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private harmonicGain: GainNode | null = null;
  private pulseOsc: OscillatorNode | null = null;
  private pulseDepth: GainNode | null = null;
  private pulseGate: GainNode | null = null;
  private waveshaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Secondary mechanical texture (diesel clatter / exhaust rasp)
  private mechFilter: BiquadFilterNode | null = null;
  private mechGain: GainNode | null = null;

  // Turbo whine (diesel) / CVT belt hum (ATV)
  private whineOsc: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;

  // Surface tire noise layers
  private surfFilter: BiquadFilterNode | null = null;
  private surfGain: GainNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private waterGain: GainNode | null = null;

  private prevThrottle = 0;
  private prevBoost = 0;
  private lastBovTime = 0;
  private lastPopTime = 0;
  private lastImpactTime = 0;
  public muted = false;

  constructor() {
    const unlock = () => {
      if (!this.ctx) this.init();
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
    };
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('pointerdown', unlock, { once: true });
  }

  private init(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.24;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Shared 2-second white noise buffer for tire rumble, clatter, BOV hiss, pops & impacts
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = noiseBuf;

    // --- Engine Voice Graph ---
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(2.2);
    shaper.oversample = '2x';

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 260;
    engineFilter.Q.value = 2.6;

    // Firing-pulse amplitude modulator (essential for punchy ATV single-cylinder & V-twin chug!)
    const pulseGate = ctx.createGain();
    pulseGate.gain.value = 1.0;

    const pulseOsc = ctx.createOscillator();
    pulseOsc.type = 'triangle';
    pulseOsc.frequency.value = 14;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.0;
    pulseOsc.connect(pulseDepth);
    pulseDepth.connect(pulseGate.gain);
    pulseOsc.start();

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.22;

    const oscPrimary = ctx.createOscillator();
    oscPrimary.type = 'sawtooth';
    oscPrimary.frequency.value = 46;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.value = 23;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.75;

    const oscHarm = ctx.createOscillator();
    oscHarm.type = 'square';
    oscHarm.frequency.value = 92;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.16;

    oscPrimary.connect(pulseGate);
    oscSub.connect(subGain);
    subGain.connect(pulseGate);
    oscHarm.connect(harmGain);
    harmGain.connect(pulseGate);

    pulseGate.connect(shaper);
    shaper.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);

    oscPrimary.start();
    oscSub.start();
    oscHarm.start();

    this.oscPrimary = oscPrimary;
    this.oscSub = oscSub;
    this.oscHarmonic = oscHarm;
    this.subGain = subGain;
    this.harmonicGain = harmGain;
    this.pulseOsc = pulseOsc;
    this.pulseDepth = pulseDepth;
    this.pulseGate = pulseGate;
    this.waveshaper = shaper;
    this.engineFilter = engineFilter;
    this.engineGain = engineGain;

    // --- Mechanical Clatter / Intake Rasp Noise ---
    const mechSrc = ctx.createBufferSource();
    mechSrc.buffer = noiseBuf;
    mechSrc.loop = true;
    const mechFilter = ctx.createBiquadFilter();
    mechFilter.type = 'bandpass';
    mechFilter.frequency.value = 950;
    mechFilter.Q.value = 1.8;
    const mechGain = ctx.createGain();
    mechGain.gain.value = 0.0;
    mechSrc.connect(mechFilter);
    mechFilter.connect(mechGain);
    mechGain.connect(master);
    mechSrc.start();
    this.mechFilter = mechFilter;
    this.mechGain = mechGain;

    // --- Turbo Spool Whine (Ute) / CVT Belt Hum (ATV) ---
    const whineOsc = ctx.createOscillator();
    whineOsc.type = 'sine';
    whineOsc.frequency.value = 900;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0.0;
    whineOsc.connect(whineGain);
    whineGain.connect(master);
    whineOsc.start();
    this.whineOsc = whineOsc;
    this.whineGain = whineGain;

    // --- Surface Tire Noise ---
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = noiseBuf;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'bandpass';
    surfFilter.frequency.value = 500;
    surfFilter.Q.value = 0.9;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.0;
    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(master);
    surfSrc.start();
    this.surfFilter = surfFilter;
    this.surfGain = surfGain;

    // --- Water Splash Layer ---
    const wSrc = ctx.createBufferSource();
    wSrc.buffer = noiseBuf;
    wSrc.loop = true;
    const wFilter = ctx.createBiquadFilter();
    wFilter.type = 'bandpass';
    wFilter.frequency.value = 1100;
    wFilter.Q.value = 0.65;
    const wGain = ctx.createGain();
    wGain.gain.value = 0.0;
    wSrc.connect(wFilter);
    wFilter.connect(wGain);
    wGain.connect(master);
    wSrc.start();
    this.waterFilter = wFilter;
    this.waterGain = wGain;
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.24,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  /** Trigger a brief turbo wastegate / blow-off hiss when lifting off boost */
  private playBlowOff(boost: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBovTime < 0.75) return;
    this.lastBovTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800 + boost * 900, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + 0.26);
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09 * boost, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.30);
  }

  /** Subtle exhaust decel pop/crackle for ATV & SSV */
  private playDecelPop(intensity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPopTime < 0.22) return;
    this.lastPopTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.07);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11 * intensity, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.11);
  }

  /** Solid woody thud when bumping a tree trunk or boulder */
  public playImpact(intensity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.14) return;
    this.lastImpactTime = now;

    const vol = Math.min(0.65, 0.15 + intensity * 0.5);

    // Low bass body thump
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(115 + intensity * 30, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.18);
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime(vol, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    thump.connect(tGain);
    tGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.21);

    // Crisp bark/chassis crunch noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(680 + intensity * 400, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(f);
    f.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.13);
  }

  public update(tel: VehicleTelemetry, config: VehicleConfig): void {
    if (
      !this.ctx ||
      !this.oscPrimary ||
      !this.oscSub ||
      !this.oscHarmonic ||
      !this.subGain ||
      !this.harmonicGain ||
      !this.pulseOsc ||
      !this.pulseDepth ||
      !this.pulseGate ||
      !this.waveshaper ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.mechFilter ||
      !this.mechGain ||
      !this.whineOsc ||
      !this.whineGain ||
      !this.surfGain ||
      !this.surfFilter ||
      !this.waterGain ||
      !this.waterFilter
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const rpmNorm = Math.max(
      0,
      Math.min(
        1.15,
        (tel.rpm - config.idleRpm) / Math.max(1000, config.redlineRpm - config.idleRpm)
      )
    );
    const firingHz = Math.max(6, tel.rpm / 60);

    if (config.engineSoundProfile === 'diesel') {
      // 2.8L I4 Turbodiesel: deep low-rev rumble + diesel knock clatter + turbo whistle
      const baseFreq = 26 + rpmNorm * 82;
      this.oscPrimary.type = 'sawtooth';
      this.oscPrimary.frequency.setTargetAtTime(baseFreq, now, 0.035);
      this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);
      this.oscHarmonic.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.035);
      this.subGain.gain.setTargetAtTime(0.85, now, 0.06);
      this.harmonicGain.gain.setTargetAtTime(0.14, now, 0.06);

      // Gentle 4-cyl firing cadence
      this.pulseOsc.frequency.setTargetAtTime(firingHz * 2.0, now, 0.04);
      this.pulseDepth.gain.setTargetAtTime(0.18 + tel.engineLoad * 0.14, now, 0.05);

      this.engineFilter.frequency.setTargetAtTime(
        155 + rpmNorm * 390 + tel.throttle * 210 + tel.engineLoad * 120 + tel.turboBoost * 160,
        now,
        0.045
      );
      this.engineGain.gain.setTargetAtTime(
        0.19 + tel.throttle * 0.18 + tel.engineLoad * 0.10,
        now,
        0.05
      );

      // Diesel injection clatter texture (strongest at idle & under heavy climb load)
      this.mechFilter.frequency.setTargetAtTime(1150 + rpmNorm * 650, now, 0.05);
      this.mechGain.gain.setTargetAtTime(
        0.045 + (1 - rpmNorm) * 0.035 + tel.engineLoad * 0.05,
        now,
        0.06
      );

      // Audible turbocharger whistle scaling with real simulated boost!
      this.whineOsc.frequency.setTargetAtTime(1450 + tel.turboBoost * 2400 + rpmNorm * 420, now, 0.05);
      this.whineGain.gain.setTargetAtTime(tel.turboBoost * 0.032, now, 0.05);

      if (this.prevThrottle > 0.45 && tel.throttle < 0.1 && this.prevBoost > 0.32) {
        this.playBlowOff(this.prevBoost);
      }
    } else if (config.engineSoundProfile === 'atv_single') {
      // 500cc Single-Cylinder Utility Quad Thumper + CVT belt hum
      const baseFreq = 32 + rpmNorm * 116;
      this.oscPrimary.type = 'sawtooth';
      this.oscPrimary.frequency.setTargetAtTime(baseFreq, now, 0.025);
      this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.025);
      this.oscHarmonic.frequency.setTargetAtTime(baseFreq * 2.0, now, 0.025);
      this.subGain.gain.setTargetAtTime(0.92, now, 0.05);
      this.harmonicGain.gain.setTargetAtTime(0.22, now, 0.05);

      // Distinct single-cylinder 4-stroke thump modulation!
      this.pulseOsc.frequency.setTargetAtTime(firingHz * 0.5, now, 0.03);
      this.pulseDepth.gain.setTargetAtTime(0.46 - rpmNorm * 0.18, now, 0.04);

      this.engineFilter.frequency.setTargetAtTime(
        220 + rpmNorm * 620 + tel.throttle * 340 + tel.engineLoad * 160,
        now,
        0.04
      );
      this.engineGain.gain.setTargetAtTime(
        0.17 + tel.throttle * 0.21 + tel.engineLoad * 0.09,
        now,
        0.04
      );

      // Airbox intake bark
      this.mechFilter.frequency.setTargetAtTime(520 + rpmNorm * 420, now, 0.04);
      this.mechGain.gain.setTargetAtTime(0.025 + tel.throttle * 0.065, now, 0.05);

      // Subtle CVT belt hum tied to road speed
      const spdNorm = Math.min(1, tel.speedKmh / 65);
      this.whineOsc.frequency.setTargetAtTime(340 + spdNorm * 580, now, 0.06);
      this.whineGain.gain.setTargetAtTime(spdNorm * 0.018, now, 0.06);

      if (this.prevThrottle > 0.5 && tel.throttle < 0.08 && rpmNorm > 0.42 && Math.random() < 0.22) {
        this.playDecelPop(0.75);
      }
    } else {
      // 1000cc V-Twin SSV: aggressive uneven off-beat growl + exhaust rasp + overrun crackle
      const baseFreq = 40 + rpmNorm * 138;
      this.oscPrimary.type = 'sawtooth';
      this.oscPrimary.frequency.setTargetAtTime(baseFreq, now, 0.025);
      this.oscSub.frequency.setTargetAtTime(baseFreq * 0.745, now, 0.025); // Classic V-twin harmonic dissonance
      this.oscHarmonic.frequency.setTargetAtTime(baseFreq * 1.49, now, 0.025);
      this.subGain.gain.setTargetAtTime(0.72, now, 0.05);
      this.harmonicGain.gain.setTargetAtTime(0.28, now, 0.05);

      this.pulseOsc.frequency.setTargetAtTime(firingHz * 1.0, now, 0.03);
      this.pulseDepth.gain.setTargetAtTime(0.32 - rpmNorm * 0.12, now, 0.04);

      this.engineFilter.frequency.setTargetAtTime(
        260 + rpmNorm * 780 + tel.throttle * 380 + tel.engineLoad * 180,
        now,
        0.04
      );
      this.engineGain.gain.setTargetAtTime(
        0.18 + tel.throttle * 0.22 + tel.engineLoad * 0.09,
        now,
        0.04
      );

      // Sporty exhaust rasp
      this.mechFilter.frequency.setTargetAtTime(1450 + rpmNorm * 900, now, 0.04);
      this.mechGain.gain.setTargetAtTime(0.03 + tel.throttle * 0.075, now, 0.05);

      // Mild transmission gear whine at high speed
      const spdNorm = Math.min(1, tel.speedKmh / 90);
      this.whineOsc.frequency.setTargetAtTime(620 + spdNorm * 820, now, 0.06);
      this.whineGain.gain.setTargetAtTime(spdNorm * 0.014, now, 0.06);

      if (this.prevThrottle > 0.55 && tel.throttle < 0.08 && rpmNorm > 0.45 && Math.random() < 0.30) {
        this.playDecelPop(1.0);
      }
    }

    // --- Surface Tire Roll & Water Splash ---
    let avgSlip = 0;
    let inMud = false;
    let inScreeOrGravel = false;
    let inSnowOrSand = false;
    for (const w of tel.wheels) {
      if (w.grounded) {
        avgSlip += Math.abs(w.slipRatio);
        if (w.surface === 'mud' || w.surface === 'peat_bog' || w.surface === 'clay') inMud = true;
        else if (w.surface === 'scree' || w.surface === 'gravel') inScreeOrGravel = true;
        else if (w.surface === 'snow' || w.surface === 'sand') inSnowOrSand = true;
      }
    }
    avgSlip /= 4;

    const speedNorm = Math.min(1, tel.speedKmh / 50);
    const surfVol = Math.min(0.38, speedNorm * 0.16 + avgSlip * 0.16);
    const surfFreq = inMud ? 220 : inScreeOrGravel ? 820 : inSnowOrSand ? 390 : 510;
    const surfQ = inMud ? 2.1 : inScreeOrGravel ? 1.15 : 0.85;
    this.surfGain.gain.setTargetAtTime(surfVol, now, 0.06);
    this.surfFilter.frequency.setTargetAtTime(surfFreq, now, 0.07);
    this.surfFilter.Q.setTargetAtTime(surfQ, now, 0.08);

    const waterVol = tel.inWater ? Math.min(0.32, 0.08 + speedNorm * 0.24) : 0;
    this.waterGain.gain.setTargetAtTime(waterVol, now, 0.08);
    this.waterFilter.frequency.setTargetAtTime(920 + speedNorm * 650, now, 0.08);

    this.prevThrottle = tel.throttle;
    this.prevBoost = tel.turboBoost;
  }
}
