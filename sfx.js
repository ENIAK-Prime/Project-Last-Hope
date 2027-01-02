// =============================================================================
// Project Last Hope — Procedural Web Audio SFX Engine (v156)
// Locked Sound Roster:
//   1. deflect       — 4A (Fierce Air-Tear Whip + V3-D Cymbal Clash & Wobble)
//   2. block         — B6-B (Heavy Steel-Beam Wallop + 0.28s Cymbal-Sheen Splash)
//   3. barrier_break — G10-A @ 0.80x (Layered Crystalline Splash Waves + Shards)
//   4. shot          — S4-B (Compact 0.34s Abrupt-Onset Jet-Roar Projectile Zip)
//   5. damage        — D2-C (Blown Capacitor Overload + Haywire Short-Circuit)
//   6. melee         — M1-A (Heavy Sledgehammer Air-Displacement Whoosh)
//   7. dodge         — DG3-D (Light-Footed Sidestep + Stretched Faintest Hush)
//   8. death         — KO2-A (Stretched High-Voltage Meltdown + Fading Beep-Boops)
//   9. stone_push    — ST7-A (ST2-B Groaning Burrstone Wheel + Smooth 0.92s Tail)
// =============================================================================
(function () {
  "use strict";

  const STORAGE_VOL_KEY = "plh_sfx_volume";
  const STORAGE_MUTE_KEY = "plh_sfx_muted";

  const DURATION_MS = {
    deflect: 1000,
    block: 1080,
    barrier_break: 2050,
    shot: 380,
    damage: 520,
    melee: 400,
    dodge: 650, // main dash + initial breeze (faintest hush tails silently to 1.6s)
    death: 1850,
    stone_push: 950
  };

  let ctx = null;
  let masterGain = null;
  let limiter = null;
  let shimmerBus = null;

  // Shared synthesized buffers & waveshaper curves
  let whiteBuf = null;
  let stereoNoiseL = null;
  let stereoNoiseR = null;
  let pinkShotBuf = null;   // S1-A / S4-B / DG3-D pink noise
  let pinkSwingBuf = null;  // M1-A Kellet pink noise
  let brownShotBuf = null;  // S1-A / S4-B / B6-B / DG3-D brown noise
  let brownSwingBuf = null; // M1-A / KO2-A leaky brown noise
  let crackleBuf = null;    // D2-C / KO2-A electrical corona spikes
  let crunchBuf = null;     // D2-C / KO2-A casing fracture noise
  let deepMassBuf = null;   // ST7-A bedstone double-filtered brown rumble
  let millChurnBuf = null;  // ST7-A coarse millstone groove-friction churn
  let stoneCrumbBuf = null; // ST7-A carved-furrow interlocking rock knocks

  let gritCurveDeflect = null;
  let hardCurveBlock = null;
  let asymCurveBlock = null;
  let warmCurveShot = null;
  let roarCurveShot = null;
  let warmCurveSwing = null;
  let hardClipElec = null;
  let asymArcElec = null;
  let hardClipDeath = null;
  let asymArcDeath = null;
  let warmSatStone = null;
  let roughSatStone = null;

  let volume = 0.85;
  let muted = false;
  let lastAudioEndPerfMs = 0;
  let activeCueLog = [];
  const changeListeners = new Set();

  try {
    const savedVol = parseFloat(localStorage.getItem(STORAGE_VOL_KEY));
    if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) volume = savedVol;
    const savedMute = localStorage.getItem(STORAGE_MUTE_KEY);
    if (savedMute === "1" || savedMute === "true") muted = true;
  } catch (_) {}

  function notifyChange() {
    changeListeners.forEach((fn) => {
      try { fn({ volume, muted }); } catch (_) {}
    });
  }

  function effectiveMasterLevel() {
    return muted ? 0.0001 : Math.max(0.0001, volume * 0.92);
  }

  function makeSeededRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function makeTanhCurve(amount, len = 1024) {
    const curve = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const x = (i * 2) / len - 1;
      curve[i] = Math.tanh(x * amount);
    }
    return curve;
  }

  function makeAsymQuadCurve(drive, asym = 0.12) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh((x + asym * x * x) * drive);
    }
    return curve;
  }

  function makeHardClipCurve(drive, scale = 1.15) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      c[i] = Math.max(-1, Math.min(1, Math.tanh(x * drive) * scale));
    }
    return c;
  }

  function makeAsymArcCurve(drive, posMul = 1.45, negMul = 0.75, scale = 1.2) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      const y = x >= 0 ? Math.tanh(x * drive * posMul) : Math.tanh(x * drive * negMul) * 0.85;
      c[i] = Math.max(-1, Math.min(1, y * scale));
    }
    return c;
  }

  function makeBrightRoomIR(sampleRate, duration) {
    const len = Math.floor(sampleRate * duration);
    const buf = ctx.createBuffer(2, len, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      const rng = makeSeededRng(ch === 0 ? 90125 : 44109);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (rng() * 2 - 1) * Math.pow(1 - t, 3.2) * 0.43;
      }
    }
    return buf;
  }

  function ensureAudio() {
    if (typeof window === "undefined") return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!ctx) {
      ctx = new AudioCtx();

      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -5;
      limiter.knee.value = 5;
      limiter.ratio.value = 14;
      limiter.attack.value = 0.0006;
      limiter.release.value = 0.09;

      masterGain = ctx.createGain();
      masterGain.gain.value = effectiveMasterLevel();
      masterGain.connect(limiter);
      limiter.connect(ctx.destination);

      // Dedicated Barrier Break shimmer bus (exact G10-A @ 0.80x EQ + room IR)
      const airShelf = ctx.createBiquadFilter();
      airShelf.type = "highshelf";
      airShelf.frequency.value = 4600;
      airShelf.gain.value = 3.2;

      const antiPlasticDip = ctx.createBiquadFilter();
      antiPlasticDip.type = "peaking";
      antiPlasticDip.frequency.value = 820;
      antiPlasticDip.Q.value = 0.9;
      antiPlasticDip.gain.value = -6.0;

      shimmerBus = ctx.createGain();
      shimmerBus.gain.value = 1.0;

      const conv = ctx.createConvolver();
      conv.buffer = makeBrightRoomIR(ctx.sampleRate, 0.42);
      const convHP = ctx.createBiquadFilter();
      convHP.type = "highpass";
      convHP.frequency.value = 2100;
      const glassReverbSend = ctx.createGain();
      glassReverbSend.gain.value = 0.26;

      shimmerBus.connect(antiPlasticDip);
      antiPlasticDip.connect(airShelf);
      airShelf.connect(masterGain);

      shimmerBus.connect(glassReverbSend);
      glassReverbSend.connect(convHP);
      convHP.connect(conv);
      conv.connect(masterGain);

      // Build shared noise buffers (3.0s so stretched Dodge & Barrier Break never run dry)
      const sr = ctx.sampleRate;
      const len = Math.floor(sr * 3.0);
      whiteBuf = ctx.createBuffer(1, len, sr);
      stereoNoiseL = ctx.createBuffer(1, len, sr);
      stereoNoiseR = ctx.createBuffer(1, len, sr);
      pinkShotBuf = ctx.createBuffer(1, len, sr);
      pinkSwingBuf = ctx.createBuffer(1, len, sr);
      brownShotBuf = ctx.createBuffer(1, len, sr);
      brownSwingBuf = ctx.createBuffer(1, len, sr);
      crackleBuf = ctx.createBuffer(1, len, sr);
      crunchBuf = ctx.createBuffer(1, len, sr);

      const w = whiteBuf.getChannelData(0);
      const nl = stereoNoiseL.getChannelData(0);
      const nr = stereoNoiseR.getChannelData(0);
      const ps = pinkShotBuf.getChannelData(0);
      const pm = pinkSwingBuf.getChannelData(0);
      const bs = brownShotBuf.getChannelData(0);
      const bm = brownSwingBuf.getChannelData(0);
      const ck = crackleBuf.getChannelData(0);
      const cr = crunchBuf.getChannelData(0);

      let s0 = 0, s1 = 0, s2 = 0, accS = 0, accM = 0;
      let k0 = 0, k1 = 0, k2 = 0, k3 = 0, k4 = 0, k5 = 0, k6 = 0;
      let crEnv = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        w[i] = white;
        nl[i] = Math.random() * 2 - 1;
        nr[i] = Math.random() * 2 - 1;

        // S1-A / S4-B / DG3-D pink & brown
        s0 = 0.997 * s0 + white * 0.029;
        s1 = 0.985 * s1 + white * 0.032;
        s2 = 0.950 * s2 + white * 0.048;
        ps[i] = Math.max(-1, Math.min(1, (s0 + s1 + s2 + white * 0.18) * 1.9));
        accS = (accS + 0.08 * white) / 1.06;
        bs[i] = Math.max(-1, Math.min(1, accS * 4.2));

        // M1-A Kellet pink & leaky brown
        k0 = 0.99886 * k0 + white * 0.0555179;
        k1 = 0.99332 * k1 + white * 0.0750759;
        k2 = 0.96900 * k2 + white * 0.1538520;
        k3 = 0.86650 * k3 + white * 0.3104856;
        k4 = 0.55000 * k4 + white * 0.5329522;
        k5 = -0.7616 * k5 - white * 0.0168980;
        pm[i] = (k0 + k1 + k2 + k3 + k4 + k5 + k6 + white * 0.5362) * 0.14;
        k6 = white * 0.115926;

        accM = (accM + 0.036 * white) / 1.036;
        bm[i] = Math.max(-1, Math.min(1, accM * 4.0));

        // Crackle base hiss + crunch fracture
        ck[i] = (Math.random() * 2 - 1) * 0.085;
        if (Math.random() < 0.014) crEnv = Math.min(1, crEnv + 0.55 + Math.random() * 0.7);
        crEnv *= 0.986;
        cr[i] = white * (0.17 + crEnv);
      }

      // Inject bipolar corona arc discharge spikes into crackleBuf
      let idx = 0;
      const density = 110;
      while (idx < len) {
        idx += Math.floor((sr * 0.0018) + Math.pow(Math.random(), 2.1) * (sr / density));
        if (idx >= len) break;
        const amp = (0.48 + Math.random() * 0.52) * (Math.random() < 0.5 ? 1 : -1);
        const burstLen = 6 + Math.floor(Math.random() * 36);
        for (let k = 0; k < burstLen && idx + k < len; k++) {
          ck[idx + k] += amp * Math.exp(-k / (burstLen * 0.36)) * (0.4 + 0.6 * (Math.random() * 2 - 1));
        }
      }

      gritCurveDeflect = makeTanhCurve(3.6, 512);
      hardCurveBlock = makeAsymQuadCurve(5.5, 0.12);
      asymCurveBlock = makeAsymQuadCurve(3.4, 0.12);
      warmCurveShot = makeAsymQuadCurve(2.2, 0.06);
      roarCurveShot = makeAsymQuadCurve(3.8, 0.12);
      warmCurveSwing = makeTanhCurve(2.1, 1024);
      hardClipElec = makeHardClipCurve(4.5, 1.15);
      asymArcElec = makeAsymArcCurve(6.0, 1.45, 0.75, 1.20);
      hardClipDeath = makeHardClipCurve(5.2, 1.18);
      asymArcDeath = makeAsymArcCurve(6.8, 1.48, 0.72, 1.22);
      warmSatStone = makeTanhCurve(2.4, 1024);
      roughSatStone = makeTanhCurve(4.0, 1024);

      // Build ST7-A millstone buffers (2.6s)
      const stLen = Math.floor(sr * 2.6);
      deepMassBuf = ctx.createBuffer(1, stLen, sr);
      millChurnBuf = ctx.createBuffer(1, stLen, sr);
      stoneCrumbBuf = ctx.createBuffer(1, stLen, sr);

      const dm = deepMassBuf.getChannelData(0);
      const mc = millChurnBuf.getChannelData(0);
      const sc = stoneCrumbBuf.getChannelData(0);

      let dmA1 = 0, dmA2 = 0;
      let mcLp1 = 0, mcLp2 = 0, mcHold = 0, mcTarget = 0, mcPhase = 0;
      for (let i = 0; i < stLen; i++) {
        const w1 = Math.random() * 2 - 1;
        dmA1 = (dmA1 + 0.045 * w1) / 1.045;
        dmA2 = (dmA2 + 0.08 * dmA1) / 1.08;
        dm[i] = Math.max(-1, Math.min(1, dmA2 * 6.5));

        if (--mcHold <= 0) {
          mcHold = 10 + Math.floor(Math.random() * 34);
          mcTarget = Math.random() * 2 - 1;
          if (Math.random() < 0.14) mcTarget *= 2.2;
        }
        mcLp1 += (mcTarget - mcLp1) * 0.22;
        mcLp2 += (mcLp1 - mcLp2) * 0.18;
        mcPhase += (2 * Math.PI * (7.5 + 3.0 * Math.sin(i / (sr * 0.09)))) / sr;
        mc[i] = Math.max(-1, Math.min(1, mcLp2 * 2.1 * (0.72 + 0.28 * Math.sin(mcPhase))));
      }

      let scIdx = 0;
      while (scIdx < stLen) {
        scIdx += Math.floor(sr * (0.005 + Math.pow(Math.random(), 1.4) * 0.022));
        if (scIdx >= stLen) break;
        const amp = 0.38 + Math.random() * 0.62;
        const knockFreq = 95 + Math.random() * 260;
        const knockLen = Math.floor(sr * (0.012 + Math.random() * 0.022));
        for (let k = 0; k < knockLen && scIdx + k < stLen; k++) {
          const tSec = k / sr;
          const env = Math.exp(-k / (knockLen * 0.28));
          const body = Math.sin(2 * Math.PI * knockFreq * tSec * (1 - 0.35 * (k / knockLen)));
          sc[scIdx + k] += amp * env * (body * 0.75 + (Math.random() * 2 - 1) * 0.35);
        }
      }
      let scPeak = 0.001;
      for (let j = 0; j < stLen; j++) scPeak = Math.max(scPeak, Math.abs(sc[j]));
      const scNorm = 0.92 / scPeak;
      for (let j = 0; j < stLen; j++) sc[j] *= scNorm;
    }

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return true;
  }

  function makeDest(panVal, bus) {
    const target = bus || masterGain;
    if (panVal !== 0 && typeof ctx.createStereoPanner === "function") {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.92, Math.min(0.92, panVal));
      p.connect(target);
      return p;
    }
    return target;
  }

  function makeSweepPan(t, dur, startPan, endPan, bus) {
    const target = bus || masterGain;
    if (typeof ctx.createStereoPanner === "function") {
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(startPan, t);
      pan.pan.linearRampToValueAtTime(endPan, t + dur);
      pan.connect(target);
      return pan;
    }
    return target;
  }

  // ===========================================================================
  // 1. DEFLECT — Locked 4A (Fierce Air-Tear Whip + V3-D Cymbal Clash & Wobble)
  // ===========================================================================
  function playDeflect(t) {
    const bus = ctx.createGain();
    bus.gain.value = 0.78;
    bus.connect(masterGain);

    const dur = 0.145;
    // 1a. Thick air-displacement body
    const bodySrc = ctx.createBufferSource(); bodySrc.buffer = pinkShotBuf;
    const bodyBp = ctx.createBiquadFilter(); bodyBp.type = "bandpass";
    bodyBp.frequency.setValueAtTime(420, t);
    bodyBp.frequency.exponentialRampToValueAtTime(2400, t + dur);
    bodyBp.Q.value = 1.1;
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, t);
    bodyG.gain.exponentialRampToValueAtTime(0.95, t + dur * 0.52);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.015);
    bodySrc.connect(bodyBp); bodyBp.connect(bodyG); bodyG.connect(bus);
    bodySrc.start(t); bodySrc.stop(t + dur + 0.03);

    // 1b. Violent fibrous air-tear shear
    const ripSrc = ctx.createBufferSource(); ripSrc.buffer = whiteBuf;
    const ripBp = ctx.createBiquadFilter(); ripBp.type = "bandpass";
    ripBp.frequency.setValueAtTime(1400, t);
    ripBp.frequency.exponentialRampToValueAtTime(7800, t + dur);
    ripBp.Q.value = 1.8;
    const ripHp = ctx.createBiquadFilter(); ripHp.type = "highpass"; ripHp.frequency.setValueAtTime(950, t);
    const drivePre = ctx.createGain(); drivePre.gain.value = 2.6;
    const shaper = ctx.createWaveShaper(); shaper.curve = gritCurveDeflect;

    const flutterBus = ctx.createGain(); flutterBus.gain.setValueAtTime(1.0, t);
    const fl = ctx.createOscillator(); fl.type = "sawtooth";
    fl.frequency.setValueAtTime(68, t); fl.frequency.exponentialRampToValueAtTime(68 * 1.9, t + dur);
    const flg = ctx.createGain(); flg.gain.value = 0.42;
    fl.connect(flg); flg.connect(flutterBus.gain);
    fl.start(t); fl.stop(t + dur + 0.03);

    const ripEnv = ctx.createGain();
    ripEnv.gain.setValueAtTime(0.0001, t);
    ripEnv.gain.exponentialRampToValueAtTime(0.85, t + dur * (0.52 * 0.85));
    ripEnv.gain.exponentialRampToValueAtTime(0.85 * 0.85, t + dur * 0.94);
    ripEnv.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.012);

    ripSrc.connect(ripBp); ripBp.connect(ripHp); ripHp.connect(drivePre);
    drivePre.connect(shaper); shaper.connect(flutterBus); flutterBus.connect(ripEnv); ripEnv.connect(bus);
    ripSrc.start(t); ripSrc.stop(t + dur + 0.03);

    // 2. V3-D Cymbal Clash + Singing Wobbly Crystal-Steel Ring
    const imp = t + dur - 0.006;
    const ratios = [205.3, 295.8, 369.6, 522.7, 540.4, 800.0];
    const clashDur = 0.26;
    const bankBus = ctx.createGain();
    bankBus.gain.setValueAtTime(0.0001, imp);
    bankBus.gain.linearRampToValueAtTime(0.38, imp + 0.002);
    bankBus.gain.exponentialRampToValueAtTime(0.38 * 0.28, imp + 0.055);
    bankBus.gain.exponentialRampToValueAtTime(0.0001, imp + clashDur);
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.setValueAtTime(3100, imp);
    const pk = ctx.createBiquadFilter(); pk.type = "peaking"; pk.frequency.setValueAtTime(5200, imp); pk.Q.value = 1.4; pk.gain.value = 5.5;
    ratios.forEach((baseHz) => {
      const osc = ctx.createOscillator(); osc.type = "square"; osc.frequency.setValueAtTime(baseHz * 6.2, imp);
      osc.connect(hp); osc.start(imp); osc.stop(imp + clashDur + 0.02);
    });
    hp.connect(pk); pk.connect(bankBus); bankBus.connect(bus);

    const nsrc = ctx.createBufferSource(); nsrc.buffer = whiteBuf;
    const nhp = ctx.createBiquadFilter(); nhp.type = "highpass"; nhp.frequency.setValueAtTime(5000, imp);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, imp);
    ng.gain.linearRampToValueAtTime(0.68, imp + 0.0015);
    ng.gain.exponentialRampToValueAtTime(0.68 * 0.16, imp + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.0001, imp + clashDur * 0.9);
    nsrc.connect(nhp); nhp.connect(ng); ng.connect(bus);
    nsrc.start(imp); nsrc.stop(imp + clashDur + 0.02);

    const ting = ctx.createOscillator(); ting.type = "triangle";
    ting.frequency.setValueAtTime(3560, imp); ting.frequency.exponentialRampToValueAtTime(3560 * 1.18, imp + 0.025);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, imp); tg.gain.linearRampToValueAtTime(0.32, imp + 0.0015); tg.gain.exponentialRampToValueAtTime(0.0001, imp + 0.055);
    ting.connect(tg); tg.connect(bus);
    ting.start(imp); ting.stop(imp + 0.07);

    const rt = imp + 0.004;
    const ringDur = 0.82;
    const lfo = ctx.createOscillator(); lfo.type = "sine";
    lfo.frequency.setValueAtTime(13.0, rt); lfo.frequency.exponentialRampToValueAtTime(13.0 * 0.78, rt + ringDur);

    const ringBus = ctx.createGain(); ringBus.gain.setValueAtTime(1.0, rt);
    const tremG = ctx.createGain();
    tremG.gain.setValueAtTime(0.35, rt); tremG.gain.exponentialRampToValueAtTime(0.04, rt + ringDur);
    lfo.connect(tremG); tremG.connect(ringBus.gain); ringBus.connect(bus);

    [
      [1480, 0.25, 1.00, "sine"],
      [2217, 0.21, 0.95, "sine"],
      [3560, 0.13, 0.76, "triangle"],
      [5280, 0.08, 0.55, "sine"]
    ].forEach(([hz, amp, decayScale, waveType]) => {
      const pDur = ringDur * decayScale;
      const osc = ctx.createOscillator(); osc.type = waveType; osc.frequency.setValueAtTime(hz, rt);
      const pMod = ctx.createGain();
      const scaledDepth = 30 * (hz / 1500);
      pMod.gain.setValueAtTime(scaledDepth, rt); pMod.gain.exponentialRampToValueAtTime(scaledDepth * 0.18, rt + pDur);
      lfo.connect(pMod); pMod.connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, rt);
      g.gain.linearRampToValueAtTime(amp, rt + 0.004);
      g.gain.exponentialRampToValueAtTime(amp * 0.38, rt + pDur * 0.36);
      g.gain.exponentialRampToValueAtTime(0.0001, rt + pDur);
      osc.connect(g); g.connect(ringBus);
      osc.start(rt); osc.stop(rt + pDur + 0.03);
    });
    lfo.start(rt); lfo.stop(rt + ringDur + 0.04);
  }

  // ===========================================================================
  // 2. BLOCK — Locked B6-B (B5-C Steel-Beam Wallop + 0.28s Cymbal-Sheen Splash)
  // ===========================================================================
  function playBlock(t) {
    const impBus = ctx.createGain();
    impBus.gain.value = 1.42;
    impBus.connect(masterGain);

    // 1. Sub shockwave
    const sub = ctx.createOscillator(); sub.type = "sine";
    sub.frequency.setValueAtTime(132, t); sub.frequency.exponentialRampToValueAtTime(30, t + 0.19);
    const subPre = ctx.createGain(); subPre.gain.value = 2.6;
    const subWs = ctx.createWaveShaper(); subWs.curve = asymCurveBlock;
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, t); subG.gain.linearRampToValueAtTime(1.22, t + 0.0018); subG.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    sub.connect(subPre); subPre.connect(subWs); subWs.connect(subG); subG.connect(impBus);
    sub.start(t); sub.stop(t + 0.22);

    // 2. Heavy brown-noise body slam
    const bodySrc = ctx.createBufferSource(); bodySrc.buffer = brownShotBuf;
    const bodyF = ctx.createBiquadFilter(); bodyF.type = "bandpass"; bodyF.frequency.value = 290; bodyF.Q.value = 0.85;
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, t); bodyG.gain.linearRampToValueAtTime(1.40, t + 0.0018); bodyG.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    bodySrc.connect(bodyF); bodyF.connect(bodyG); bodyG.connect(impBus);
    bodySrc.start(t); bodySrc.stop(t + 0.19);

    // 3. Distorted broadband steel smash
    const smSrc = ctx.createBufferSource(); smSrc.buffer = whiteBuf;
    const smBp = ctx.createBiquadFilter(); smBp.type = "bandpass";
    smBp.frequency.setValueAtTime(1750, t); smBp.frequency.exponentialRampToValueAtTime(1750 * 0.45, t + 0.11); smBp.Q.value = 0.7;
    const smPre = ctx.createGain(); smPre.gain.value = 3.8;
    const smWs = ctx.createWaveShaper(); smWs.curve = hardCurveBlock;
    const smG = ctx.createGain();
    smG.gain.setValueAtTime(0.0001, t); smG.gain.linearRampToValueAtTime(1.08, t + 0.0012); smG.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    smSrc.connect(smBp); smBp.connect(smPre); smPre.connect(smWs); smWs.connect(smG); smG.connect(impBus);
    smSrc.start(t); smSrc.stop(t + 0.14);

    // 4. Razor-sharp high-steel strike crack
    const crSrc = ctx.createBufferSource(); crSrc.buffer = whiteBuf;
    const crHp = ctx.createBiquadFilter(); crHp.type = "highpass"; crHp.frequency.setValueAtTime(3600, t);
    const crPk = ctx.createBiquadFilter(); crPk.type = "peaking"; crPk.frequency.value = 5600; crPk.Q.value = 1.6; crPk.gain.value = 7.5;
    const crPre = ctx.createGain(); crPre.gain.value = 2.8;
    const crWs = ctx.createWaveShaper(); crWs.curve = hardCurveBlock;
    const crG = ctx.createGain();
    crG.gain.setValueAtTime(0.0001, t); crG.gain.linearRampToValueAtTime(1.22, t + 0.0008); crG.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);
    crSrc.connect(crHp); crHp.connect(crPk); crPk.connect(crPre); crPre.connect(crWs); crWs.connect(crG); crG.connect(impBus);
    crSrc.start(t); crSrc.stop(t + 0.06);

    [[2040, 0.40], [3620, 0.32]].forEach(([shz, samp]) => {
      const so = ctx.createOscillator(); so.type = "triangle";
      so.frequency.setValueAtTime(shz * 1.15, t); so.frequency.exponentialRampToValueAtTime(shz * 0.88, t + 0.024);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t); sg.gain.linearRampToValueAtTime(samp, t + 0.0008); sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
      so.connect(sg); sg.connect(impBus);
      so.start(t); so.stop(t + 0.045);
    });

    // 5. Iron clatter burst
    const cBus = ctx.createGain();
    cBus.gain.setValueAtTime(0.0001, t);
    cBus.gain.linearRampToValueAtTime(0.48, t + 0.0012);
    cBus.gain.exponentialRampToValueAtTime(0.48 * 0.2, t + 0.14 * 0.35);
    cBus.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    const cBp = ctx.createBiquadFilter(); cBp.type = "bandpass"; cBp.frequency.value = 2300; cBp.Q.value = 0.8;
    const cWs = ctx.createWaveShaper(); cWs.curve = hardCurveBlock;
    [183, 271, 349, 487, 619, 761].forEach((r) => {
      const osc = ctx.createOscillator(); osc.type = "square"; osc.frequency.value = r * 2.35;
      osc.connect(cBp); osc.start(t); osc.stop(t + 0.16);
    });
    cBp.connect(cWs); cWs.connect(cBus); cBus.connect(impBus);

    // 6. 9-mode structural girder modal bank
    const excSrc = ctx.createBufferSource(); excSrc.buffer = whiteBuf;
    const excEnv = ctx.createGain();
    excEnv.gain.setValueAtTime(0.0001, t); excEnv.gain.linearRampToValueAtTime(3.4, t + 0.0012); excEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.052);
    const excWs = ctx.createWaveShaper(); excWs.curve = hardCurveBlock;
    excSrc.connect(excEnv); excEnv.connect(excWs);

    const outBus = ctx.createGain();
    outBus.gain.setValueAtTime(1.16, t);
    outBus.gain.setTargetAtTime(0.0001, t + 0.72 * 0.62, 0.72 * 0.25);
    const outWs = ctx.createWaveShaper(); outWs.curve = asymCurveBlock;
    outBus.connect(outWs); outWs.connect(impBus);

    [
      [186, 22, 2.5], [249, 24, 2.2], [394, 28, 2.4], [528, 26, 2.1],
      [812, 32, 2.0], [1160, 28, 1.7], [1640, 26, 1.5], [2280, 22, 1.2], [3120, 18, 0.95]
    ].forEach(([hz, q, gVal]) => {
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
      bp.frequency.setValueAtTime(hz, t); bp.frequency.exponentialRampToValueAtTime(hz * 0.985, t + 0.06); bp.Q.value = q;
      const mg = ctx.createGain(); mg.gain.value = gVal;
      excWs.connect(bp); bp.connect(mg); mg.connect(outBus);
    });
    excSrc.start(t); excSrc.stop(t + 0.07);

    [0.019, 0.037].forEach((dSec, idx) => {
      const d = ctx.createDelay(0.1); d.delayTime.value = dSec;
      const dg = ctx.createGain(); dg.gain.value = idx === 0 ? 0.28 : 0.125;
      const dlp = ctx.createBiquadFilter(); dlp.type = "lowpass"; dlp.frequency.value = idx === 0 ? 3800 : 2200;
      outWs.connect(d); d.connect(dlp); dlp.connect(dg); dg.connect(impBus);
    });

    // 7. Subtle B5-C wobbly steel ring tail
    const wt = t + 0.007;
    const dur = 1.02;
    const lfo = ctx.createOscillator(); lfo.type = "sine";
    lfo.frequency.setValueAtTime(8.8, wt); lfo.frequency.exponentialRampToValueAtTime(8.8 * 0.72, wt + dur);
    const tailBus = ctx.createGain(); tailBus.gain.setValueAtTime(0.45, wt);
    const tremG = ctx.createGain();
    tremG.gain.setValueAtTime(0.45 * 0.72, wt); tremG.gain.exponentialRampToValueAtTime(0.02, wt + dur);
    lfo.connect(tremG); tremG.connect(tailBus.gain);
    const shapeBp = ctx.createBiquadFilter();
    shapeBp.type = "peaking"; shapeBp.frequency.value = 1020; shapeBp.Q.value = 1.1; shapeBp.gain.value = 4.5;
    tailBus.connect(shapeBp); shapeBp.connect(masterGain);

    [
      [384, 0.28, 1.00, "triangle"], [612, 0.24, 0.95, "sine"],
      [948, 0.19, 0.88, "triangle"], [1495, 0.14, 0.72, "sine"], [2240, 0.09, 0.54, "sine"]
    ].forEach(([hz, amp, decayScale, waveType]) => {
      const pDur = dur * decayScale;
      const osc = ctx.createOscillator(); osc.type = waveType;
      osc.frequency.setValueAtTime(hz * 1.022, wt); osc.frequency.exponentialRampToValueAtTime(hz, wt + 0.04);
      const pMod = ctx.createGain();
      const scaled = 38 * (hz / 600);
      pMod.gain.setValueAtTime(scaled, wt); pMod.gain.exponentialRampToValueAtTime(scaled * 0.20, wt + pDur);
      lfo.connect(pMod); pMod.connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, wt); g.gain.linearRampToValueAtTime(amp, wt + 0.010);
      g.gain.exponentialRampToValueAtTime(amp * 0.48, wt + pDur * 0.40);
      g.gain.exponentialRampToValueAtTime(0.0001, wt + pDur);
      osc.connect(g); g.connect(tailBus);
      osc.start(wt); osc.stop(wt + pDur + 0.04);
    });
    lfo.start(wt); lfo.stop(wt + dur + 0.05);

    // 8. B6-B Cymbal-Sheen Impact Splash (0.28s)
    const spDur = 0.28;
    const nsrc = ctx.createBufferSource(); nsrc.buffer = whiteBuf;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.setValueAtTime(2400, t);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass";
    lp.frequency.setValueAtTime(11500, t); lp.frequency.exponentialRampToValueAtTime(3200, t + spDur);
    const shelf = ctx.createBiquadFilter(); shelf.type = "peaking"; shelf.frequency.value = 5400; shelf.Q.value = 1.1; shelf.gain.value = 4.5;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.78, t + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.78 * 0.42, t + spDur * 0.35);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + spDur);
    nsrc.connect(hp); hp.connect(lp); lp.connect(shelf); shelf.connect(ng); ng.connect(masterGain);
    nsrc.start(t); nsrc.stop(t + spDur + 0.03);

    const sHp = ctx.createBiquadFilter(); sHp.type = "highpass"; sHp.frequency.setValueAtTime(3400, t);
    const sLp = ctx.createBiquadFilter(); sLp.type = "lowpass";
    sLp.frequency.setValueAtTime(10500, t); sLp.frequency.exponentialRampToValueAtTime(4200, t + spDur);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(0.28, t + 0.012);
    sg.gain.exponentialRampToValueAtTime(0.28 * 0.38, t + spDur * 0.42);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + spDur);
    [205.3, 295.8, 369.6, 522.7, 540.4, 800.0].forEach((r) => {
      const osc = ctx.createOscillator(); osc.type = "square"; osc.frequency.value = r * 5.1;
      osc.connect(sHp); osc.start(t); osc.stop(t + spDur + 0.03);
    });
    sHp.connect(sLp); sLp.connect(sg); sg.connect(masterGain);
  }

  // ===========================================================================
  // 3. BARRIER BREAK — Locked G10-A @ 0.80x
  // ===========================================================================
  function spawnCrystalShard(t, baseFreq, amp, dur, pan, rng, spinning, ringTail, pitchScale) {
    const f1 = Math.min(14800, Math.max(1500, baseFreq * pitchScale));
    const f2 = Math.min(16800, f1 * (1.54 + rng() * 0.44));
    const f3 = Math.min(17600, f1 * (2.41 + rng() * 0.65));

    const out = ctx.createGain(); out.gain.value = 1.0;
    out.connect(makeDest(pan, shimmerBus));

    const o1 = ctx.createOscillator(); o1.type = "sine";
    o1.frequency.setValueAtTime(f1 * (1.006 + rng() * 0.008), t);
    o1.frequency.exponentialRampToValueAtTime(f1, t + 0.009);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.linearRampToValueAtTime(amp, t + 0.0006);
    g1.gain.exponentialRampToValueAtTime(amp * (0.28 + ringTail * 0.20), t + Math.min(0.042, dur * 0.30));
    g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(g1); g1.connect(out); o1.start(t); o1.stop(t + dur + 0.02);

    if (f2 < 16500) {
      const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.setValueAtTime(f2, t);
      const g2 = ctx.createGain(); const dur2 = dur * (0.68 + ringTail * 0.24);
      g2.gain.setValueAtTime(0.0001, t); g2.gain.linearRampToValueAtTime(amp * (0.55 + rng() * 0.35), t + 0.0005); g2.gain.exponentialRampToValueAtTime(0.0001, t + dur2);
      o2.connect(g2); g2.connect(out); o2.start(t); o2.stop(t + dur2 + 0.015);
    }
    if (f3 < 17400 && amp > 0.015) {
      const o3 = ctx.createOscillator(); o3.type = "sine"; o3.frequency.setValueAtTime(f3, t);
      const g3 = ctx.createGain(); const dur3 = Math.min(0.032 + ringTail * 0.11, dur * (0.36 + ringTail * 0.38));
      g3.gain.setValueAtTime(0.0001, t); g3.gain.linearRampToValueAtTime(amp * (0.40 + ringTail * 0.16), t + 0.0004); g3.gain.exponentialRampToValueAtTime(0.0001, t + dur3);
      o3.connect(g3); g3.connect(out); o3.start(t); o3.stop(t + dur3 + 0.012);
    }
    if ((spinning || ringTail > 0.25) && f1 < 10200) {
      const oSpin = ctx.createOscillator(); oSpin.type = "sine"; oSpin.frequency.setValueAtTime(f1 + 14 + rng() * 28, t);
      const gSpin = ctx.createGain(); const spinDur = dur * (0.92 + ringTail * 0.16);
      gSpin.gain.setValueAtTime(0.0001, t); gSpin.gain.linearRampToValueAtTime(amp * (spinning ? 0.46 : 0.28 * ringTail), t + 0.0012); gSpin.gain.exponentialRampToValueAtTime(0.0001, t + spinDur);
      oSpin.connect(gSpin); gSpin.connect(out); oSpin.start(t); oSpin.stop(t + spinDur + 0.02);
    }
    if (amp > 0.04) {
      const tick = ctx.createBufferSource(); tick.buffer = whiteBuf;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = Math.max(5500, 9200 * pitchScale);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, t); tg.gain.linearRampToValueAtTime(amp * (0.22 - ringTail * 0.07), t + 0.0004); tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.003);
      tick.connect(hp); hp.connect(tg); tg.connect(out);
      tick.start(t, (t * 23.7) % 0.9, 0.008);
    }
  }

  function applyG8BFade(gainParam, t, peak, dur) {
    gainParam.setValueAtTime(0.0001, t);
    gainParam.linearRampToValueAtTime(peak, t + 0.0022);
    gainParam.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.36), t + dur * 0.14);
    gainParam.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.095), t + dur * 0.44);
    gainParam.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function spawnPureGlassSplashWave(t, rng, scale, dur, wavePitch, panBias, noiseOffset, pitchScale) {
    const p = wavePitch * pitchScale;
    const noiseLevel = 0.68 * scale * 1.02;
    const hpStart = Math.max(1800, 3100 * p);
    const hpEnd = Math.max(3600, 6200 * p);
    const bodyCrashLevel = 0.42 * scale * 0.94;
    const shimmerOscLevel = 0.30 * scale * 1.02;
    const microGlitterCount = Math.max(4, Math.round(12 * scale));

    [
      { buf: stereoNoiseL, pan: Math.max(-0.9, Math.min(0.9, -0.58 + panBias)), offset: (0.03 + noiseOffset) % 0.9 },
      { buf: stereoNoiseR, pan: Math.max(-0.9, Math.min(0.9, 0.58 + panBias)), offset: (0.19 + noiseOffset) % 0.9 }
    ].forEach((side) => {
      const src = ctx.createBufferSource(); src.buffer = side.buf;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass";
      hp.frequency.setValueAtTime(hpStart, t); hp.frequency.exponentialRampToValueAtTime(hpEnd, t + dur);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass";
      lp.frequency.setValueAtTime(Math.max(10500, 16500 * Math.pow(pitchScale, 0.5)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(4600, 6800 * Math.pow(pitchScale, 0.6)), t + dur);
      const pk1 = ctx.createBiquadFilter(); pk1.type = "peaking"; pk1.frequency.value = Math.min(14000, 4600 * p); pk1.Q.value = 2.4; pk1.gain.value = 5.5;
      const pk2 = ctx.createBiquadFilter(); pk2.type = "peaking"; pk2.frequency.value = Math.min(15500, 8900 * p); pk2.Q.value = 2.2; pk2.gain.value = 6.5;
      const env = ctx.createGain(); applyG8BFade(env.gain, t, noiseLevel, dur);
      src.connect(hp); hp.connect(lp); lp.connect(pk1); pk1.connect(pk2); pk2.connect(env);
      env.connect(makeDest(side.pan, shimmerBus));
      src.start(t, side.offset, dur + 0.05);
    });

    [3120, 4290, 5610, 7180, 9140, 11420].forEach((mf, idx) => {
      const src = ctx.createBufferSource(); src.buffer = idx % 2 === 0 ? stereoNoiseL : stereoNoiseR;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
      bp.frequency.setValueAtTime(Math.min(15500, mf * p * (0.97 + rng() * 0.06)), t);
      bp.Q.value = 14 + idx * 2.2;
      const mg = ctx.createGain();
      const modeDur = dur * (0.86 + rng() * 0.20);
      applyG8BFade(mg.gain, t, noiseLevel * 0.72 * (1 - idx * 0.07), modeDur);
      src.connect(bp); bp.connect(mg);
      mg.connect(makeDest(Math.max(-0.9, Math.min(0.9, (idx / 5 - 0.5) * 1.1 + panBias)), shimmerBus));
      src.start(t, (0.08 + idx * 0.05 + noiseOffset) % 0.9, modeDur + 0.04);
    });

    const bodySrc = ctx.createBufferSource(); bodySrc.buffer = whiteBuf;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.setValueAtTime(2950 * p, t); bp.frequency.exponentialRampToValueAtTime(1900 * p, t + dur * 0.5); bp.Q.value = 1.15;
    const bg = ctx.createGain(); applyG8BFade(bg.gain, t, bodyCrashLevel, dur * 0.72);
    bodySrc.connect(bp); bp.connect(bg); bg.connect(makeDest(panBias, shimmerBus));
    bodySrc.start(t, (0.31 + noiseOffset) % 0.9, dur * 0.8);

    const clusterBus = ctx.createGain(); applyG8BFade(clusterBus.gain, t, shimmerOscLevel, dur * 0.96);
    const cHP = ctx.createBiquadFilter(); cHP.type = "highpass"; cHP.frequency.value = Math.max(2400, 4400 * pitchScale);
    clusterBus.connect(cHP); cHP.connect(makeDest(panBias * 0.7, shimmerBus));
    [3340, 4815, 6012, 8510, 8795, 11920].forEach((f, idx) => {
      const osc = ctx.createOscillator(); osc.type = idx % 2 === 0 ? "square" : "triangle";
      osc.frequency.setValueAtTime(Math.min(16500, f * p), t);
      const og = ctx.createGain(); og.gain.value = 0.17;
      osc.connect(og); og.connect(clusterBus); osc.start(t); osc.stop(t + dur * 1.05);
    });

    for (let i = 0; i < microGlitterCount; i++) {
      const u = i / microGlitterCount;
      const dt = Math.pow(u, 1.45) * (dur * 0.65) + rng() * 0.015;
      spawnCrystalShard(t + dt, (5800 + rng() * 8800) * wavePitch, (0.064 * scale * Math.pow(1 - u, 1.7)) * (0.7 + rng() * 0.5), 0.036 + rng() * 0.065, Math.max(-0.9, Math.min(0.9, (rng() * 2 - 1) * 0.8 + panBias)), rng, false, 0.30, pitchScale);
    }
  }

  function playBarrierBreak(now) {
    const pitchScale = 0.80;
    const rng = makeSeededRng(88213);
    const mainDur = 1.30;
    const echo1Delay = 0.210;
    const echo2Delay = 0.440;
    const echoes = [
      { delay: echo1Delay, scale: 0.48, dur: 1.04, pitch: 1.10, pan: 0.36 },
      { delay: echo2Delay, scale: 0.26, dur: 0.86, pitch: 1.26, pan: -0.36 }
    ];
    const floorGain = 0.18;
    const floorDurMult = 1.90;
    const ringTail = 1.00;

    const tearSrc = ctx.createBufferSource(); tearSrc.buffer = whiteBuf;
    const tearHP = ctx.createBiquadFilter(); tearHP.type = "highpass";
    tearHP.frequency.setValueAtTime(4400 * pitchScale, now); tearHP.frequency.exponentialRampToValueAtTime(6380 * pitchScale, now + 0.14);
    const tearPeak = ctx.createBiquadFilter(); tearPeak.type = "peaking"; tearPeak.frequency.value = 9200 * pitchScale; tearPeak.Q.value = 1.6; tearPeak.gain.value = 6.5;
    const tearGain = ctx.createGain();
    tearGain.gain.setValueAtTime(0.0001, now); tearGain.gain.linearRampToValueAtTime(0.62, now + 0.0015);
    tearGain.gain.exponentialRampToValueAtTime(0.14, now + 0.055); tearGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    tearSrc.connect(tearHP); tearHP.connect(tearPeak); tearPeak.connect(tearGain); tearGain.connect(shimmerBus);
    tearSrc.start(now, 0.04, 0.18);

    for (let i = 0; i < 8; i++) {
      const dt = i * 0.006 + rng() * 0.008;
      const cFreq = (2700 + rng() * 5400) * pitchScale;
      const mFreq = cFreq * (1.37 + rng() * 0.95);
      const dur = 0.045 + rng() * 0.075;
      const mod = ctx.createOscillator(); mod.type = "sine"; mod.frequency.setValueAtTime(mFreq, now + dt);
      const modGain = ctx.createGain(); modGain.gain.setValueAtTime(cFreq * (0.45 + rng() * 0.55), now + dt); modGain.gain.exponentialRampToValueAtTime(20, now + dt + dur * 0.65);
      const car = ctx.createOscillator(); car.type = "sine"; car.frequency.setValueAtTime(cFreq, now + dt);
      const cg = ctx.createGain(); cg.gain.setValueAtTime(0.0001, now + dt); cg.gain.linearRampToValueAtTime(0.125 * (0.7 + rng() * 0.5), now + dt + 0.0008); cg.gain.exponentialRampToValueAtTime(0.0001, now + dt + dur);
      mod.connect(modGain); modGain.connect(car.frequency); car.connect(cg); cg.connect(makeDest((rng() * 2 - 1) * 0.55, shimmerBus));
      mod.start(now + dt); car.start(now + dt); mod.stop(now + dt + dur + 0.015); car.stop(now + dt + dur + 0.015);
    }

    const pop = ctx.createOscillator(); pop.type = "sine";
    pop.frequency.setValueAtTime(210 * Math.pow(pitchScale, 0.7), now);
    pop.frequency.exponentialRampToValueAtTime(58 * Math.pow(pitchScale, 0.7), now + 0.046);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.0001, now); pg.gain.linearRampToValueAtTime(0.48, now + 0.0012); pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);
    pop.connect(pg); pg.connect(masterGain); pop.start(now); pop.stop(now + 0.06);

    spawnPureGlassSplashWave(now, makeSeededRng(29417), 1.0, mainDur, 1.0, 0.0, 0.0, pitchScale);

    echoes.forEach((ec, idx) => {
      spawnPureGlassSplashWave(now + ec.delay, makeSeededRng(41100 + idx * 7919), ec.scale, ec.dur, ec.pitch, ec.pan, 0.19 * (idx + 1), pitchScale);
      const snap = ctx.createBufferSource(); snap.buffer = whiteBuf;
      const shp = ctx.createBiquadFilter(); shp.type = "highpass"; shp.frequency.value = 5000 * ec.pitch * pitchScale;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now + ec.delay); sg.gain.linearRampToValueAtTime(0.32 * ec.scale, now + ec.delay + 0.0012); sg.gain.exponentialRampToValueAtTime(0.0001, now + ec.delay + 0.055);
      snap.connect(shp); shp.connect(sg); sg.connect(makeDest(ec.pan, shimmerBus));
      snap.start(now + ec.delay, (0.21 * (idx + 1)) % 0.9, 0.07);
    });

    for (let i = 0; i < 22; i++) {
      const u = i / 22;
      spawnCrystalShard(now + Math.pow(u, 1.35) * 0.115 + rng() * 0.008, 2550 + Math.pow(rng(), 0.85) * 8250, (0.16 - u * 0.07) * (0.7 + rng() * 0.55) * 0.96, 0.055 + rng() * 0.095, (rng() * 2 - 1) * 0.68, rng, rng() < 0.35, 0, pitchScale);
    }

    const tailShift = 0.10 + (echo2Delay - 0.33) * 0.45;
    for (let s = 0; s < 24; s++) {
      const r = rng();
      const isLarge = r < 0.44;
      const isFine = r > 0.58;
      const fallDelay = (isLarge ? 0.14 + rng() * (0.42 * 0.52) : 0.14 + 0.025 + Math.pow(rng(), 0.88) * 0.48) + tailShift;
      const freq = isLarge ? 2400 + rng() * 1500 : isFine ? 7500 + rng() * 5100 : 4000 + rng() * 3400;
      const baseAmp = (isLarge ? 0.145 : isFine ? 0.072 : 0.108) * (0.68 + rng() * 0.58) * 1.08 * floorGain;
      const baseDur = (isLarge ? (0.11 + rng() * 0.13) * 1.32 : isFine ? (0.042 + rng() * 0.055) * 1.32 : (0.072 + rng() * 0.088) * 1.32) * floorDurMult;
      const pan = (rng() * 2 - 1) * 0.90;
      const bounces = isLarge ? (2 + Math.floor(rng() * 3)) : (1 + Math.floor(rng() * 3));
      let tHit = now + fallDelay;
      let gap = (isLarge ? 0.075 : isFine ? 0.038 : 0.055) * (0.7 + rng() * 0.7);
      let curAmp = baseAmp;
      for (let b = 0; b <= bounces; b++) {
        if (tHit - now > 2.35) break;
        spawnCrystalShard(tHit, freq * (0.95 + rng() * 0.12), curAmp, baseDur * (1 - b * 0.12), pan + (rng() - 0.5) * 0.14, rng, isLarge && b >= 1 && rng() < 0.65, ringTail, pitchScale);
        tHit += gap; gap *= 0.56 + rng() * 0.15; curAmp *= 0.54 + rng() * 0.16;
      }
    }

    const skitter = ctx.createBufferSource(); skitter.buffer = whiteBuf;
    const skHP = ctx.createBiquadFilter(); skHP.type = "highpass"; skHP.frequency.value = Math.max(5200, 7800 * pitchScale);
    const skG = ctx.createGain();
    skG.gain.setValueAtTime(0.0001, now + 0.14 + tailShift);
    skG.gain.linearRampToValueAtTime(0.055 * 1.08 * floorGain, now + 0.24 + tailShift);
    skG.gain.exponentialRampToValueAtTime(0.0001, now + 1.15 + tailShift);
    skitter.connect(skHP); skHP.connect(skG); skG.connect(shimmerBus);
    skitter.start(now + 0.14 + tailShift, 0.18, 1.1);

    for (let k = 0; k < 3; k++) {
      const tLate = now + 0.68 + tailShift + k * (0.11 + rng() * 0.09);
      const fLate = 5600 + rng() * 6400;
      const aLate = (0.068 - k * 0.014) * 1.08 * floorGain;
      const panLate = (rng() * 2 - 1) * 0.85;
      spawnCrystalShard(tLate, fLate, aLate, 0.095 * 1.32 * floorDurMult, panLate, rng, true, ringTail, pitchScale);
      spawnCrystalShard(tLate + 0.045 + rng() * 0.02, fLate * 1.04, aLate * 0.45, 0.065 * 1.32 * floorDurMult, panLate, rng, false, ringTail, pitchScale);
    }
  }

  // ===========================================================================
  // 4. SHOT FIRE — Locked S4-B (Fast Dart 0.34s)
  // ===========================================================================
  function playShot(t) {
    const dur = 0.34;
    const tScale = dur / 0.72;
    const peakT = 0.030 * dur;
    const sizeFreq = 1.38;

    const levelBus = ctx.createGain(); levelBus.gain.value = 0.58;
    const trim = ctx.createBiquadFilter(); trim.type = "highpass"; trim.frequency.value = 155;
    levelBus.connect(trim); trim.connect(masterGain);
    const pan = makeSweepPan(t, dur, -0.56, 0.66, levelBus);

    // 1. Compact launch punch
    const thumpDur = 0.11 * tScale;
    const thump = ctx.createOscillator(); thump.type = "sine";
    thump.frequency.setValueAtTime(170 * sizeFreq, t);
    thump.frequency.exponentialRampToValueAtTime(42 * sizeFreq, t + thumpDur);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.linearRampToValueAtTime(0.58, t + Math.max(0.0018, 0.0025 * tScale));
    tg.gain.exponentialRampToValueAtTime(0.0001, t + thumpDur * 1.18);
    thump.connect(tg); tg.connect(pan); thump.start(t); thump.stop(t + thumpDur * 1.3 + 0.02);

    // Crisp onset air-snap
    const snapDur = 0.045 * tScale;
    const snapSrc = ctx.createBufferSource(); snapSrc.buffer = whiteBuf;
    const snapBp = ctx.createBiquadFilter(); snapBp.type = "bandpass";
    snapBp.frequency.setValueAtTime(Math.min(10000, 2400 * sizeFreq), t);
    snapBp.frequency.exponentialRampToValueAtTime(750 * sizeFreq, t + snapDur);
    snapBp.Q.value = 0.95;
    const snapG = ctx.createGain();
    snapG.gain.setValueAtTime(0.0001, t); snapG.gain.linearRampToValueAtTime(0.34, t + 0.0015); snapG.gain.exponentialRampToValueAtTime(0.0001, t + snapDur);
    snapSrc.connect(snapBp); snapBp.connect(snapG); snapG.connect(pan);
    snapSrc.start(t); snapSrc.stop(t + snapDur + 0.02);

    // 2. Jet comb-filter bus
    const jetIn = ctx.createGain(); jetIn.gain.value = 1.0;
    const dryG = ctx.createGain(); dryG.gain.value = 0.72;
    jetIn.connect(dryG); dryG.connect(pan);

    const combDelay = ctx.createDelay(0.05);
    combDelay.delayTime.setValueAtTime(0.0022 / sizeFreq, t);
    combDelay.delayTime.exponentialRampToValueAtTime(0.0014 / sizeFreq, t + peakT);
    combDelay.delayTime.exponentialRampToValueAtTime(0.0135 / sizeFreq, t + dur);
    const combWet = ctx.createGain(); combWet.gain.value = 0.62;
    const combFb = ctx.createGain(); combFb.gain.value = 0.38;
    const combLp = ctx.createBiquadFilter(); combLp.type = "lowpass";
    combLp.frequency.setValueAtTime(Math.min(12000, 4800 * sizeFreq), t);
    combLp.frequency.exponentialRampToValueAtTime(1600 * sizeFreq, t + dur);
    jetIn.connect(combDelay); combDelay.connect(combLp); combLp.connect(combWet); combWet.connect(pan);
    combLp.connect(combFb); combFb.connect(combDelay);

    // 3. Roaring core
    const roarSrc = ctx.createBufferSource(); roarSrc.buffer = brownShotBuf;
    const roarBp = ctx.createBiquadFilter(); roarBp.type = "bandpass";
    roarBp.frequency.setValueAtTime(600 * sizeFreq, t);
    roarBp.frequency.exponentialRampToValueAtTime(760 * sizeFreq, t + peakT);
    roarBp.frequency.exponentialRampToValueAtTime(270 * sizeFreq, t + dur * 0.45);
    roarBp.frequency.exponentialRampToValueAtTime(115 * sizeFreq, t + dur);
    roarBp.Q.value = 0.88;
    const roarPre = ctx.createGain(); roarPre.gain.value = 2.4;
    const roarWs = ctx.createWaveShaper(); roarWs.curve = warmCurveShot;

    const flBus = ctx.createGain(); flBus.gain.setValueAtTime(1.0, t);
    const fl = ctx.createOscillator(); fl.type = "sawtooth";
    fl.frequency.setValueAtTime(42 * Math.sqrt(sizeFreq), t);
    fl.frequency.exponentialRampToValueAtTime(16 * Math.sqrt(sizeFreq), t + dur);
    const flg = ctx.createGain(); flg.gain.setValueAtTime(0.28, t); flg.gain.exponentialRampToValueAtTime(0.09, t + dur);
    fl.connect(flg); flg.connect(flBus.gain); fl.start(t); fl.stop(t + dur + 0.04);

    const roarEnv = ctx.createGain();
    roarEnv.gain.setValueAtTime(0.0001, t);
    roarEnv.gain.linearRampToValueAtTime(1.08, t + peakT);
    roarEnv.gain.exponentialRampToValueAtTime(1.08 * 0.42, t + dur * 0.40);
    roarEnv.gain.exponentialRampToValueAtTime(1.08 * 0.13, t + dur * 0.72);
    roarEnv.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    roarSrc.connect(roarBp); roarBp.connect(roarPre); roarPre.connect(roarWs);
    roarWs.connect(flBus); flBus.connect(roarEnv); roarEnv.connect(jetIn);
    roarSrc.start(t); roarSrc.stop(t + dur + 0.04);

    // 4. Mid-high turbulent air-wash
    const washDur = dur * 0.94;
    const washSrc = ctx.createBufferSource(); washSrc.buffer = pinkShotBuf;
    const washBp = ctx.createBiquadFilter(); washBp.type = "bandpass";
    washBp.frequency.setValueAtTime(Math.min(11000, 2100 * sizeFreq), t);
    washBp.frequency.exponentialRampToValueAtTime(Math.min(12500, 2650 * sizeFreq), t + peakT);
    washBp.frequency.exponentialRampToValueAtTime(320 * sizeFreq, t + washDur);
    washBp.Q.value = 1.25;
    const washPre = ctx.createGain(); washPre.gain.value = 1.75;
    const washWs = ctx.createWaveShaper(); washWs.curve = warmCurveShot;
    const washEnv = ctx.createGain();
    washEnv.gain.setValueAtTime(0.0001, t);
    washEnv.gain.linearRampToValueAtTime(0.90, t + peakT);
    washEnv.gain.exponentialRampToValueAtTime(0.90 * 0.38, t + washDur * 0.36);
    washEnv.gain.exponentialRampToValueAtTime(0.0001, t + washDur);
    washSrc.connect(washBp); washBp.connect(washPre); washPre.connect(washWs); washWs.connect(washEnv); washEnv.connect(jetIn);
    washSrc.start(t); washSrc.stop(t + washDur + 0.04);

    // 5. High jet-crackle edge
    const crDur = dur * 0.68;
    const crSrc = ctx.createBufferSource(); crSrc.buffer = whiteBuf;
    const crBp = ctx.createBiquadFilter(); crBp.type = "bandpass";
    crBp.frequency.setValueAtTime(Math.min(14000, 4200 * sizeFreq), t);
    crBp.frequency.exponentialRampToValueAtTime(1150 * sizeFreq, t + crDur);
    crBp.Q.value = 1.35;
    const crPre = ctx.createGain(); crPre.gain.value = 2.0;
    const crWs = ctx.createWaveShaper(); crWs.curve = roarCurveShot;
    const crEnv = ctx.createGain();
    crEnv.gain.setValueAtTime(0.0001, t); crEnv.gain.linearRampToValueAtTime(0.34, t + peakT * 0.9); crEnv.gain.exponentialRampToValueAtTime(0.0001, t + crDur);
    crSrc.connect(crBp); crBp.connect(crPre); crPre.connect(crWs); crWs.connect(crEnv); crEnv.connect(jetIn);
    crSrc.start(t); crSrc.stop(t + crDur + 0.03);
  }

  // ===========================================================================
  // 5. DEFAULT DAMAGE — Locked D2-C (Blown Capacitor Overload)
  // ===========================================================================
  function playDamage(t) {
    const pitch = 0.84, dur = 0.17;

    // 1. Heavy impact thud
    const sub = ctx.createOscillator(); sub.type = "triangle";
    sub.frequency.setValueAtTime(195 * pitch, t); sub.frequency.exponentialRampToValueAtTime(42 * pitch, t + dur * 0.85);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, t); subG.gain.linearRampToValueAtTime(1.15, t + 0.0018); subG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    sub.connect(subG); subG.connect(masterGain); sub.start(t); sub.stop(t + dur + 0.02);

    // 2. Hardware casing crunch
    const cr = ctx.createBufferSource(); cr.buffer = crunchBuf;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.setValueAtTime(1750 * pitch, t); bp.frequency.exponentialRampToValueAtTime(520 * pitch, t + dur); bp.Q.value = 0.85;
    const ws = ctx.createWaveShaper(); ws.curve = hardClipElec;
    const crG = ctx.createGain();
    crG.gain.setValueAtTime(0.0001, t); crG.gain.linearRampToValueAtTime(0.85, t + 0.0015);
    crG.gain.exponentialRampToValueAtTime(0.85 * 0.35, t + dur * 0.45); crG.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.15);
    cr.connect(bp); bp.connect(ws); ws.connect(crG); crG.connect(masterGain);
    cr.start(t, Math.random() * 0.25); cr.stop(t + dur * 1.25);

    [540, 1180, 2140].forEach((hz, idx) => {
      const o = ctx.createOscillator(); o.type = idx === 0 ? "square" : "sawtooth";
      o.frequency.setValueAtTime(hz * pitch * (0.96 + Math.random() * 0.08), t);
      o.frequency.exponentialRampToValueAtTime(hz * pitch * 0.72, t + 0.055);
      const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = hz * pitch; f.Q.value = 3.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime((0.24 / (idx + 1)) * 0.85, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.048 + idx * 0.012);
      o.connect(f); f.connect(g); g.connect(masterGain); o.start(t); o.stop(t + 0.09);
    });

    // 3. Thick 120Hz transformer short-circuit roar
    const start = t + 0.008, aDur = 0.46, end = start + aDur, baseHz = 92;
    const osc = ctx.createOscillator(); osc.type = "sawtooth";
    const fm = ctx.createOscillator(); fm.type = "square";
    const fmG = ctx.createGain(); fmG.gain.value = baseHz * 1.4;
    fm.connect(fmG); fmG.connect(osc.frequency);
    const gate = ctx.createGain(); gate.gain.setValueAtTime(0.0001, start);
    let cursor = start, stepIdx = 0;
    while (cursor < end) {
      const p = (cursor - start) / aDur;
      const fHz = Math.max(48, baseHz * (1 + (Math.random() * 2 - 1) * 0.50) * (1.25 - p * 0.45));
      osc.frequency.setValueAtTime(fHz, cursor);
      fm.frequency.setValueAtTime(fHz * (1.5 + Math.random() * 2.5), cursor);
      const flare = stepIdx === 0 ? 1.0 : (Math.random() < 0.28 ? 0.14 : (0.55 + Math.random() * 0.65));
      gate.gain.setTargetAtTime(Math.max(0.0001, 0.78 * Math.pow(1 - p, 1.35) * flare), cursor, 0.0025);
      cursor += 0.022 * (0.55 + Math.random() * 1.15);
      stepIdx++;
    }
    gate.gain.setTargetAtTime(0.0001, end - 0.02, 0.008);
    const aWs = ctx.createWaveShaper(); aWs.curve = asymArcElec;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 320;
    const aBp = ctx.createBiquadFilter(); aBp.type = "bandpass"; aBp.frequency.value = 1550; aBp.Q.value = 0.85;
    osc.connect(aWs); aWs.connect(hp); hp.connect(aBp); aBp.connect(gate); gate.connect(masterGain);
    osc.start(start); fm.start(start); osc.stop(end + 0.04); fm.stop(end + 0.04);

    // 4. High-pitched haywire circuit fry
    const fry = ctx.createOscillator(); fry.type = "sawtooth";
    [1480, 920, 1840, 620, 1240, 460, 880, 310, 520, 220].forEach((hz, i) => fry.frequency.setValueAtTime(hz, t + 0.015 + i * 0.032));
    const fBp = ctx.createBiquadFilter(); fBp.type = "bandpass"; fBp.frequency.value = 1800; fBp.Q.value = 1.4;
    const fWs = ctx.createWaveShaper(); fWs.curve = asymArcElec;
    const fG = ctx.createGain();
    fG.gain.setValueAtTime(0.0001, t + 0.012); fG.gain.linearRampToValueAtTime(0.32, t + 0.02);
    fG.gain.exponentialRampToValueAtTime(0.14, t + 0.18); fG.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    fry.connect(fWs); fWs.connect(fBp); fBp.connect(fG); fG.connect(masterGain);
    fry.start(t + 0.012); fry.stop(t + 0.39);

    // 5. Spark snaps
    [0.005, 0.08, 0.17, 0.27, 0.38].forEach((dt, idx) => {
      const st = t + dt, fade = Math.max(0.25, 1 - idx * 0.13);
      const z = ctx.createOscillator(); z.type = "sawtooth";
      const fStart = 3800 * (0.75 + Math.random() * 0.65);
      z.frequency.setValueAtTime(fStart, st); z.frequency.exponentialRampToValueAtTime(fStart * 0.16, st + 0.018);
      const zHp = ctx.createBiquadFilter(); zHp.type = "highpass"; zHp.frequency.value = 1400;
      const zG = ctx.createGain();
      zG.gain.setValueAtTime(0.0001, st); zG.gain.linearRampToValueAtTime(0.65 * 0.36 * fade, st + 0.001); zG.gain.exponentialRampToValueAtTime(0.0001, st + 0.022);
      z.connect(zHp); zHp.connect(zG); zG.connect(masterGain); z.start(st); z.stop(st + 0.028);

      const n = ctx.createBufferSource(); n.buffer = crackleBuf;
      const nHp = ctx.createBiquadFilter(); nHp.type = "highpass"; nHp.frequency.value = 2600;
      const pk = ctx.createBiquadFilter(); pk.type = "peaking"; pk.frequency.value = 3800; pk.gain.value = 7; pk.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, st); ng.gain.linearRampToValueAtTime(0.65 * 0.92 * fade, st + 0.0012); ng.gain.exponentialRampToValueAtTime(0.0001, st + 0.036 + Math.random() * 0.025);
      n.connect(nHp); nHp.connect(pk); pk.connect(ng); ng.connect(masterGain);
      n.start(st, Math.random() * 0.45); n.stop(st + 0.075);
    });
  }

  // ===========================================================================
  // 6. MELEE SWING — Locked M1-A (Heavy Sledge Whoosh)
  // ===========================================================================
  function playMelee(t) {
    const dur = 0.36, peakAt = 0.34, tPeak = t + dur * peakAt, tEnd = t + dur;
    const bus = ctx.createGain(); bus.gain.value = 1.0;

    // Blunt-head Doppler comb
    const dry = ctx.createGain(); dry.gain.value = 0.78;
    const wet = ctx.createGain(); wet.gain.value = 0.42;
    const del = ctx.createDelay(0.05);
    del.delayTime.setValueAtTime(2.8 * 0.0014, t);
    del.delayTime.exponentialRampToValueAtTime(2.8 * 0.00072, tPeak);
    del.delayTime.exponentialRampToValueAtTime(2.8 * 0.0018, tEnd);
    bus.connect(dry); dry.connect(masterGain);
    bus.connect(del); del.connect(wet); wet.connect(masterGain);

    // Aerodynamic vortex flutter AM
    const flutGain = ctx.createGain(); flutGain.gain.value = 1.0 - 0.16 * 0.5;
    const lfo = ctx.createOscillator(); lfo.type = "sine";
    lfo.frequency.setValueAtTime(24 * 0.7, t);
    lfo.frequency.linearRampToValueAtTime(24 * 1.25, tPeak);
    lfo.frequency.linearRampToValueAtTime(24 * 0.65, tEnd);
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.16 * 0.5;
    lfo.connect(lfoAmt); lfoAmt.connect(flutGain.gain);
    flutGain.connect(bus);
    lfo.start(t); lfo.stop(tEnd + 0.05);

    // 1. Deep air-pressure mass
    const subSrc = ctx.createBufferSource(); subSrc.buffer = brownSwingBuf;
    const subBp = ctx.createBiquadFilter(); subBp.type = "bandpass"; subBp.Q.value = 1.55;
    subBp.frequency.setValueAtTime(88, t); subBp.frequency.exponentialRampToValueAtTime(220, tPeak); subBp.frequency.exponentialRampToValueAtTime(68, tEnd);
    const subSat = ctx.createWaveShaper(); subSat.curve = warmCurveSwing;
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, t);
    subG.gain.exponentialRampToValueAtTime(1.25 * 0.38, t + dur * peakAt * 0.45);
    subG.gain.linearRampToValueAtTime(1.25, tPeak);
    subG.gain.exponentialRampToValueAtTime(1.25 * 0.30, tPeak + (dur * (1 - peakAt)) * 0.45);
    subG.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    subSrc.connect(subBp); subBp.connect(subSat); subSat.connect(subG); subG.connect(flutGain);
    subSrc.start(t, Math.random() * 0.35); subSrc.stop(tEnd + 0.04);

    // 2. Heavy body rush
    const midSrc = ctx.createBufferSource(); midSrc.buffer = pinkSwingBuf;
    const midBp = ctx.createBiquadFilter(); midBp.type = "bandpass"; midBp.Q.value = 1.25;
    midBp.frequency.setValueAtTime(250, t); midBp.frequency.exponentialRampToValueAtTime(680, tPeak); midBp.frequency.exponentialRampToValueAtTime(175, tEnd);
    const midLp = ctx.createBiquadFilter(); midLp.type = "lowpass";
    midLp.frequency.setValueAtTime(680 * 2.4, t); midLp.frequency.exponentialRampToValueAtTime(175 * 2.2, tEnd);
    const midG = ctx.createGain();
    midG.gain.setValueAtTime(0.0001, t);
    midG.gain.exponentialRampToValueAtTime(0.98 * 0.25, t + dur * peakAt * 0.4);
    midG.gain.linearRampToValueAtTime(0.98, tPeak);
    midG.gain.exponentialRampToValueAtTime(0.98 * 0.22, tPeak + (dur * (1 - peakAt)) * 0.48);
    midG.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    midSrc.connect(midBp); midBp.connect(midLp); midLp.connect(midG); midG.connect(flutGain);
    midSrc.start(t, Math.random() * 0.35); midSrc.stop(tEnd + 0.04);

    // 3. Peak-velocity air shear
    const airSrc = ctx.createBufferSource(); airSrc.buffer = whiteBuf;
    const airBp = ctx.createBiquadFilter(); airBp.type = "bandpass"; airBp.Q.value = 1.1;
    airBp.frequency.setValueAtTime(1450 * 0.45, t); airBp.frequency.exponentialRampToValueAtTime(1450, tPeak); airBp.frequency.exponentialRampToValueAtTime(1450 * 0.32, tEnd);
    const airG = ctx.createGain();
    airG.gain.setValueAtTime(0.0001, t);
    airG.gain.setValueAtTime(0.0001, t + dur * peakAt * 0.22);
    airG.gain.linearRampToValueAtTime(0.38, tPeak);
    airG.gain.exponentialRampToValueAtTime(0.38 * 0.16, tPeak + (dur * (1 - peakAt)) * 0.38);
    airG.gain.exponentialRampToValueAtTime(0.0001, tEnd * 0.96);
    airSrc.connect(airBp); airBp.connect(airG); airG.connect(flutGain);
    airSrc.start(t, Math.random() * 0.35); airSrc.stop(tEnd + 0.04);

    // 4. Low air-pressure chest throb
    const wump = ctx.createOscillator(); wump.type = "sine";
    wump.frequency.setValueAtTime(88 * 0.72, t); wump.frequency.exponentialRampToValueAtTime(220 * 0.56, tPeak); wump.frequency.exponentialRampToValueAtTime(48, tEnd);
    const wG = ctx.createGain();
    wG.gain.setValueAtTime(0.0001, t); wG.gain.linearRampToValueAtTime(1.25 * 0.24, tPeak); wG.gain.exponentialRampToValueAtTime(0.0001, tPeak + (dur * (1 - peakAt)) * 0.65);
    wump.connect(wG); wG.connect(bus); wump.start(t); wump.stop(tEnd + 0.04);
  }

  // ===========================================================================
  // 7. DODGE — Locked DG3-D (Light-Footed Sidestep + Stretched Faintest Hush)
  // ===========================================================================
  function playDodge(t) {
    const s = 0.92;
    const dur = 0.44 * s;
    const pan = makeSweepPan(t, dur, -0.55 * 0.80, 0.65 * 0.80);

    // 1. Push-off thump
    const thump = ctx.createOscillator(); thump.type = "sine";
    thump.frequency.setValueAtTime(165, t); thump.frequency.exponentialRampToValueAtTime(42, t + 0.11 * s);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t); tg.gain.linearRampToValueAtTime(0.95 * 0.72, t + 0.005 * s); tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.13 * s);
    thump.connect(tg); tg.connect(pan); thump.start(t); thump.stop(t + 0.15 * s);

    // 2. Brown-noise pressure wave
    const massSrc = ctx.createBufferSource(); massSrc.buffer = brownShotBuf;
    const massBp = ctx.createBiquadFilter(); massBp.type = "bandpass";
    massBp.frequency.setValueAtTime(180, t); massBp.frequency.exponentialRampToValueAtTime(640, t + 0.13 * s); massBp.frequency.exponentialRampToValueAtTime(140, t + dur); massBp.Q.value = 1.1;
    const massG = ctx.createGain();
    massG.gain.setValueAtTime(0.0001, t);
    massG.gain.exponentialRampToValueAtTime(1.55 * 0.55, t + 0.11 * s);
    massG.gain.exponentialRampToValueAtTime(0.42 * 0.55, t + 0.26 * s);
    massG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    massSrc.connect(massBp); massBp.connect(massG); massG.connect(pan);
    massSrc.start(t); massSrc.stop(t + dur + 0.04);

    // 3. Pink-noise Doppler air-shear whoosh
    const airSrc = ctx.createBufferSource(); airSrc.buffer = pinkShotBuf;
    const airBp = ctx.createBiquadFilter(); airBp.type = "bandpass";
    airBp.frequency.setValueAtTime(520, t); airBp.frequency.exponentialRampToValueAtTime(2200, t + 0.12 * s); airBp.frequency.exponentialRampToValueAtTime(340, t + dur); airBp.Q.value = 1.5;
    const flBus = ctx.createGain(); flBus.gain.setValueAtTime(1.0, t);
    const fl = ctx.createOscillator(); fl.type = "sine";
    fl.frequency.setValueAtTime(36, t); fl.frequency.exponentialRampToValueAtTime(18, t + dur);
    const flg = ctx.createGain(); flg.gain.value = 0.24;
    fl.connect(flg); flg.connect(flBus.gain); fl.start(t); fl.stop(t + dur + 0.04);
    const airG = ctx.createGain();
    airG.gain.setValueAtTime(0.0001, t); airG.gain.exponentialRampToValueAtTime(1.15 * 0.55, t + 0.10 * s); airG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    airSrc.connect(airBp); airBp.connect(flBus); flBus.connect(airG); airG.connect(pan);
    airSrc.start(t); airSrc.stop(t + dur + 0.04);

    // 4. High air-rip edge
    const ripSrc = ctx.createBufferSource(); ripSrc.buffer = whiteBuf;
    const ripBp = ctx.createBiquadFilter(); ripBp.type = "bandpass";
    ripBp.frequency.setValueAtTime(3400, t + 0.04 * s); ripBp.frequency.exponentialRampToValueAtTime(1100, t + 0.28 * s); ripBp.Q.value = 1.8;
    const ripG = ctx.createGain();
    ripG.gain.setValueAtTime(0.0001, t + 0.03 * s); ripG.gain.exponentialRampToValueAtTime(0.38 * 0.46, t + 0.11 * s); ripG.gain.exponentialRampToValueAtTime(0.0001, t + 0.30 * s);
    ripSrc.connect(ripBp); ripBp.connect(ripG); ripG.connect(pan);
    ripSrc.start(t + 0.03 * s); ripSrc.stop(t + 0.33 * s);

    // 5. Stretched faintest hush wind tail (DG3-D: 1.45s, windGain 0.032, airyGain 0.008)
    const wStart = t + 0.15, wPeak = t + 0.30, wEnd = wStart + 1.45;
    const windPan = makeSweepPan(wStart, 1.45, 0.35, 0.0);

    const windSrc = ctx.createBufferSource(); windSrc.buffer = pinkShotBuf;
    const windBp = ctx.createBiquadFilter(); windBp.type = "bandpass"; windBp.Q.value = 0.90;
    windBp.frequency.setValueAtTime(780, wStart); windBp.frequency.exponentialRampToValueAtTime(220, wEnd);
    const windLp = ctx.createBiquadFilter(); windLp.type = "lowpass";
    windLp.frequency.setValueAtTime(780 * 2.4, wStart); windLp.frequency.exponentialRampToValueAtTime(220 * 2.0, wEnd);
    const windG = ctx.createGain();
    windG.gain.setValueAtTime(0.0001, wStart);
    windG.gain.linearRampToValueAtTime(0.032, wPeak);
    windG.gain.exponentialRampToValueAtTime(0.032 * 0.45, wPeak + (wEnd - wPeak) * 0.50);
    windG.gain.exponentialRampToValueAtTime(0.0001, wEnd);
    windSrc.connect(windBp); windBp.connect(windLp); windLp.connect(windG); windG.connect(windPan);
    windSrc.start(wStart, 0.35 + Math.random() * 0.45); windSrc.stop(wEnd + 0.05);

    const airySrc = ctx.createBufferSource(); airySrc.buffer = whiteBuf;
    const airyBp = ctx.createBiquadFilter(); airyBp.type = "bandpass"; airyBp.Q.value = 1.1;
    airyBp.frequency.setValueAtTime(1650, wStart); airyBp.frequency.exponentialRampToValueAtTime(1650 * 0.38, wEnd);
    const airyG = ctx.createGain();
    airyG.gain.setValueAtTime(0.0001, wStart); airyG.gain.linearRampToValueAtTime(0.008, wPeak); airyG.gain.exponentialRampToValueAtTime(0.0001, wEnd);
    airySrc.connect(airyBp); airyBp.connect(airyG); airyG.connect(windPan);
    airySrc.start(wStart, 0.25 + Math.random() * 0.45); airySrc.stop(wEnd + 0.05);
  }

  // ===========================================================================
  // 8. DEATH / KO — Locked KO2-A (Stretched High-Voltage Meltdown + Beep-Boops)
  // ===========================================================================
  function playDeath(t) {
    const s = 1.48;
    const dur = 0.40 * s;
    const pitch = 0.88;

    // 1. Sub-boom drop
    const sub = ctx.createOscillator(); sub.type = "triangle";
    sub.frequency.setValueAtTime(215 * pitch, t); sub.frequency.exponentialRampToValueAtTime(29 * pitch, t + dur * 0.88);
    const subWs = ctx.createWaveShaper(); subWs.curve = hardClipDeath;
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, t); subG.gain.linearRampToValueAtTime(1.28, t + 0.002);
    subG.gain.exponentialRampToValueAtTime(0.54, t + dur * 0.34); subG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    sub.connect(subWs); subWs.connect(subG); subG.connect(masterGain);
    sub.start(t); sub.stop(t + dur + 0.04);

    // 2. Concussion roar
    const roar = ctx.createBufferSource(); roar.buffer = brownSwingBuf;
    const rLp = ctx.createBiquadFilter(); rLp.type = "lowpass";
    rLp.frequency.setValueAtTime(1400 * pitch, t); rLp.frequency.exponentialRampToValueAtTime(180 * pitch, t + dur * 1.15);
    const rWs = ctx.createWaveShaper(); rWs.curve = hardClipDeath;
    const rG = ctx.createGain();
    rG.gain.setValueAtTime(0.0001, t); rG.gain.linearRampToValueAtTime(0.95, t + 0.003);
    rG.gain.exponentialRampToValueAtTime(0.30, t + dur * 0.46); rG.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.2);
    roar.connect(rLp); rLp.connect(rWs); rWs.connect(rG); rG.connect(masterGain);
    roar.start(t, Math.random() * 0.25); roar.stop(t + dur * 1.25);

    // 3. Hardware rupture crunch
    const cr = ctx.createBufferSource(); cr.buffer = crunchBuf;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.setValueAtTime(2200 * pitch, t); bp.frequency.exponentialRampToValueAtTime(420 * pitch, t + dur * 0.88); bp.Q.value = 0.75;
    const cWs = ctx.createWaveShaper(); cWs.curve = hardClipDeath;
    const cG = ctx.createGain();
    cG.gain.setValueAtTime(0.0001, t); cG.gain.linearRampToValueAtTime(1.18, t + 0.0018);
    cG.gain.exponentialRampToValueAtTime(0.40, t + dur * 0.36); cG.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.92);
    cr.connect(bp); bp.connect(cWs); cWs.connect(cG); cG.connect(masterGain);
    cr.start(t, Math.random() * 0.25); cr.stop(t + dur + 0.04);

    // 4. Metallic chassis clangs
    [420, 940, 1780, 2950].forEach((hz, idx) => {
      const o = ctx.createOscillator(); o.type = idx % 2 === 0 ? "square" : "sawtooth";
      o.frequency.setValueAtTime(hz * pitch * (0.95 + Math.random() * 0.1), t);
      o.frequency.exponentialRampToValueAtTime(hz * pitch * 0.62, t + 0.14 * s);
      const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = hz * pitch; f.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime((0.28 / (idx + 1)) * 1.18, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + (0.10 + idx * 0.02) * s);
      o.connect(f); f.connect(g); g.connect(masterGain); o.start(t); o.stop(t + 0.24 * s);
    });

    // 5. Stretched plasma sizzle burst
    const flash = ctx.createBufferSource(); flash.buffer = crackleBuf;
    const fBp = ctx.createBiquadFilter(); fBp.type = "bandpass";
    fBp.frequency.setValueAtTime(5400, t); fBp.frequency.exponentialRampToValueAtTime(1400, t + 1.05 * s); fBp.Q.value = 0.65;
    const fG = ctx.createGain();
    fG.gain.setValueAtTime(0.0001, t); fG.gain.linearRampToValueAtTime(1.02, t + 0.006);
    fG.gain.exponentialRampToValueAtTime(0.30, t + 0.42 * s); fG.gain.exponentialRampToValueAtTime(0.0001, t + 1.10 * s);
    flash.connect(fBp); fBp.connect(fG); fG.connect(masterGain);
    flash.start(t, Math.random() * 0.3); flash.stop(t + 1.14 * s);

    // 6. Dual stereo stretched raging arcs
    const runArc = (delay, aDur, baseHz, gain, jitter, hpHz, bpHz, wild, pan) => {
      const start = t + delay, end = start + aDur, dest = makeDest(pan);
      const osc = ctx.createOscillator(); osc.type = "sawtooth";
      const fm = ctx.createOscillator(); fm.type = "square";
      const fmG = ctx.createGain(); fmG.gain.value = baseHz * 1.85;
      fm.connect(fmG); fmG.connect(osc.frequency);
      const gate = ctx.createGain(); gate.gain.setValueAtTime(0.0001, start);
      let cursor = start, step = 0;
      while (cursor < end) {
        const p = (cursor - start) / aDur;
        const fHz = Math.max(38, baseHz * (1 + (Math.random() * 2 - 1) * wild) * (1.35 - p * 0.65));
        osc.frequency.setValueAtTime(fHz, cursor);
        fm.frequency.setValueAtTime(fHz * (1.4 + Math.random() * 3.0), cursor);
        const flare = step === 0 ? 1.1 : (Math.random() < 0.26 ? 0.10 : (0.55 + Math.random() * 0.72));
        gate.gain.setTargetAtTime(Math.max(0.0001, gain * Math.pow(1 - p, 1.32) * flare), cursor, 0.0024);
        cursor += jitter * (0.5 + Math.random() * 1.15);
        step++;
      }
      gate.gain.setTargetAtTime(0.0001, end - 0.04, 0.015);
      const ws = ctx.createWaveShaper(); ws.curve = asymArcDeath;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = hpHz;
      const bp2 = ctx.createBiquadFilter(); bp2.type = "bandpass"; bp2.frequency.value = bpHz; bp2.Q.value = 0.82;
      osc.connect(ws); ws.connect(hp); hp.connect(bp2); bp2.connect(gate); gate.connect(dest);
      osc.start(start); fm.start(start); osc.stop(end + 0.05); fm.stop(end + 0.05);
    };
    runArc(0.008, 1.02 * s, 118, 0.78, 0.016, 420, 2400, 0.82, -0.48);
    runArc(0.022, 0.96 * s, 196, 0.68, 0.014, 980, 3800, 0.88, 0.48);

    // 7. Stretched stereo spark fireworks
    [0.002, 0.036, 0.082, 0.145, 0.23, 0.34, 0.46, 0.60, 0.76, 0.94, 1.12, 1.32].forEach((dt, idx) => {
      const st = t + dt, fade = Math.max(0.18, 1 - idx * 0.075);
      const pan = makeDest((idx % 2 === 0 ? -1 : 1) * (0.25 + Math.random() * 0.55));
      const z = ctx.createOscillator(); z.type = "sawtooth";
      const f0 = 5600 * (0.7 + Math.random() * 0.75);
      z.frequency.setValueAtTime(f0, st); z.frequency.exponentialRampToValueAtTime(f0 * 0.14, st + 0.026);
      const zHp = ctx.createBiquadFilter(); zHp.type = "highpass"; zHp.frequency.value = 1300;
      const zG = ctx.createGain();
      zG.gain.setValueAtTime(0.0001, st); zG.gain.linearRampToValueAtTime(0.36 * fade, st + 0.001); zG.gain.exponentialRampToValueAtTime(0.0001, st + 0.032);
      z.connect(zHp); zHp.connect(zG); zG.connect(pan); z.start(st); z.stop(st + 0.038);

      const n = ctx.createBufferSource(); n.buffer = crackleBuf;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2500;
      const pk = ctx.createBiquadFilter(); pk.type = "peaking"; pk.frequency.value = 5600; pk.gain.value = 8; pk.Q.value = 1.5;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, st); ng.gain.linearRampToValueAtTime(0.84 * fade, st + 0.0012); ng.gain.exponentialRampToValueAtTime(0.0001, st + 0.052 + Math.random() * 0.036);
      n.connect(hp); hp.connect(pk); pk.connect(ng); ng.connect(pan);
      n.start(st, Math.random() * 0.6); n.stop(st + 0.11);
    });

    // 8. KO2-A Extended fading glitch beep-boop cascade
    const freqs = [
      2960, 1720, 3480, 1260, 2540, 880, 1940, 640, 1520, 520,
      1280, 440, 1040, 380, 860, 310, 720, 270, 580, 220,
      460, 190, 370, 160, 290, 140
    ];
    let cursor = t + 0.014;
    freqs.forEach((hz, idx) => {
      const prog = idx / (freqs.length - 1);
      const mult = 1 + 0.45 * prog * prog;
      const nDur = 0.044 * mult;
      const nGap = 0.014 * mult;
      const level = 0.50 * Math.pow(1 - prog * 0.92, 1.35);

      const osc = ctx.createOscillator(); osc.type = "sawtooth";
      osc.frequency.setValueAtTime(hz, cursor);
      if (idx === freqs.length - 1) osc.frequency.exponentialRampToValueAtTime(Math.max(60, hz * 0.45), cursor + nDur);
      const ws = ctx.createWaveShaper(); ws.curve = asymArcDeath;
      const bpf = ctx.createBiquadFilter(); bpf.type = "bandpass";
      bpf.frequency.value = 2900 + (850 - 2900) * prog; bpf.Q.value = 1.55;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, cursor);
      g.gain.linearRampToValueAtTime(Math.max(0.001, level), cursor + 0.0025);
      g.gain.setValueAtTime(Math.max(0.001, level * 0.85), cursor + nDur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, cursor + nDur);
      osc.connect(ws); ws.connect(bpf); bpf.connect(g); g.connect(masterGain);
      osc.start(cursor); osc.stop(cursor + nDur + 0.01);

      cursor += nDur + nGap;
    });
  }

  // ===========================================================================
  // 9. TILE STONE PUSH — Locked ST7-A (ST2-B Burrstone Wheel + Smooth 0.92s Tail)
  // ===========================================================================
  function applyStoneSmoothFade(gainParam, t, peak, attackSec, holdEndSec, midKneeSec, midFrac, endSec) {
    gainParam.setValueAtTime(0.0001, t);
    gainParam.linearRampToValueAtTime(peak, t + attackSec);
    gainParam.setValueAtTime(peak * 0.93, t + holdEndSec);
    gainParam.exponentialRampToValueAtTime(Math.max(0.0001, peak * midFrac), t + midKneeSec);
    gainParam.exponentialRampToValueAtTime(0.0001, t + endSec);
  }

  function playStonePush(t) {
    const dur = 0.92;
    const holdSec = 0.34;
    const midKneeFrac = 0.52;
    const midFrac = 0.28;
    const coastPitchEnd = 0.62;
    const tEnd = t + dur;
    const pitch = 0.90;
    const ceilingHz = 1120;
    const midKnee = holdSec + (dur - holdSec) * midKneeFrac;

    const millBus = ctx.createGain();
    millBus.gain.value = 1.05;

    const lp1 = ctx.createBiquadFilter(); lp1.type = "lowpass";
    lp1.frequency.setValueAtTime(ceilingHz * pitch, t);
    lp1.frequency.setValueAtTime(ceilingHz * 0.88 * pitch, t + holdSec);
    lp1.frequency.exponentialRampToValueAtTime(ceilingHz * 0.42 * pitch, tEnd);
    lp1.Q.value = 0.85;

    const lp2 = ctx.createBiquadFilter(); lp2.type = "lowpass";
    lp2.frequency.value = ceilingHz * 1.15 * pitch;

    const bodyBoost = ctx.createBiquadFilter(); bodyBoost.type = "peaking";
    bodyBoost.frequency.value = 230 * pitch; bodyBoost.Q.value = 1.1; bodyBoost.gain.value = 5.5;

    millBus.connect(lp1); lp1.connect(lp2); lp2.connect(bodyBoost); bodyBoost.connect(masterGain);

    // 1. Massive Bedstone Weight Rumble
    const massSrc = ctx.createBufferSource(); massSrc.buffer = deepMassBuf;
    const massBp = ctx.createBiquadFilter(); massBp.type = "bandpass";
    massBp.frequency.setValueAtTime(92 * pitch, t);
    massBp.frequency.linearRampToValueAtTime(118 * pitch, t + Math.min(0.22, holdSec * 0.6));
    massBp.frequency.exponentialRampToValueAtTime(56 * pitch, tEnd);
    massBp.Q.value = 0.9;
    const massWs = ctx.createWaveShaper(); massWs.curve = warmSatStone;
    const massG = ctx.createGain();
    applyStoneSmoothFade(massG.gain, t, 1.35, 0.045, holdSec, midKnee, midFrac * 1.15, dur);
    massSrc.connect(massBp); massBp.connect(massWs); massWs.connect(massG); massG.connect(millBus);
    massSrc.start(t, Math.random() * 0.45); massSrc.stop(tEnd + 0.05);

    // 2. Dual Stone-Wheel Grinding Churn
    [
      { off: 0.05 + Math.random() * 0.35, rate: 0.92 * pitch, gain: 1.08 },
      { off: 0.55 + Math.random() * 0.35, rate: 1.14 * pitch, gain: 1.08 * 0.72 }
    ].forEach((layer) => {
      const src = ctx.createBufferSource();
      src.buffer = millChurnBuf;
      src.playbackRate.setValueAtTime(layer.rate * 1.06, t);
      src.playbackRate.linearRampToValueAtTime(layer.rate * 0.96, t + holdSec);
      src.playbackRate.exponentialRampToValueAtTime(layer.rate * coastPitchEnd, tEnd);

      const env = ctx.createGain();
      applyStoneSmoothFade(env.gain, t, layer.gain, 0.038, holdSec, midKnee, midFrac, dur);

      [
        [165, 2.2, 1.05],
        [310, 2.6, 0.95],
        [560, 2.8, 0.78],
        [890, 2.4, 0.52]
      ].forEach(([hz, q, gVal]) => {
        const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
        bp.frequency.setValueAtTime(hz * pitch, t);
        bp.frequency.exponentialRampToValueAtTime(hz * 0.72 * pitch, tEnd);
        bp.Q.value = q;
        const mg = ctx.createGain(); mg.gain.value = gVal;
        src.connect(bp); bp.connect(mg); mg.connect(env);
      });
      env.connect(millBus);
      src.start(t, layer.off); src.stop(tEnd + 0.06);
    });

    // 3. Interlocking Carved-Groove Crunch
    const crSrc = ctx.createBufferSource();
    crSrc.buffer = stoneCrumbBuf;
    crSrc.playbackRate.setValueAtTime(0.86 * 1.08 * pitch, t);
    crSrc.playbackRate.linearRampToValueAtTime(0.86 * 0.94 * pitch, t + holdSec);
    crSrc.playbackRate.exponentialRampToValueAtTime(0.86 * coastPitchEnd * pitch, tEnd);
    const crBp = ctx.createBiquadFilter(); crBp.type = "bandpass";
    crBp.frequency.setValueAtTime(480 * pitch, t);
    crBp.frequency.exponentialRampToValueAtTime(210 * pitch, tEnd);
    crBp.Q.value = 1.05;
    const crWs = ctx.createWaveShaper(); crWs.curve = roughSatStone;
    const crG = ctx.createGain();
    applyStoneSmoothFade(crG.gain, t, 0.68, 0.030, holdSec, midKnee, midFrac * 0.85, dur * 0.95);
    crSrc.connect(crBp); crBp.connect(crWs); crWs.connect(crG); crG.connect(millBus);
    crSrc.start(t, Math.random() * 0.5); crSrc.stop(tEnd + 0.06);

    // 4. Heavy Stone-Under-Pressure Friction Groan
    const fmNoise = ctx.createBufferSource(); fmNoise.buffer = millChurnBuf;
    const fmGain = ctx.createGain(); fmGain.gain.value = 76 * 1.65;

    const groan = ctx.createOscillator();
    groan.type = "sawtooth";
    groan.frequency.setValueAtTime(76 * 1.12 * pitch, t);
    groan.frequency.linearRampToValueAtTime(76 * 0.95 * pitch, t + holdSec);
    groan.frequency.exponentialRampToValueAtTime(76 * coastPitchEnd * pitch, tEnd);
    fmNoise.connect(fmGain); fmGain.connect(groan.frequency);

    const gBp = ctx.createBiquadFilter(); gBp.type = "bandpass";
    gBp.frequency.setValueAtTime(240 * pitch, t);
    gBp.frequency.exponentialRampToValueAtTime(130 * pitch, tEnd);
    gBp.Q.value = 1.9;
    const gWs = ctx.createWaveShaper(); gWs.curve = roughSatStone;
    const gEnv = ctx.createGain();
    applyStoneSmoothFade(gEnv.gain, t, 0.62, 0.055, holdSec, midKnee, midFrac * 0.92, dur * 0.98);

    groan.connect(gWs); gWs.connect(gBp); gBp.connect(gEnv); gEnv.connect(millBus);
    fmNoise.start(t, Math.random() * 0.4); groan.start(t);
    fmNoise.stop(tEnd + 0.06); groan.stop(tEnd + 0.06);
  }

  const HANDLERS = {
    deflect: playDeflect,
    block: playBlock,
    barrier_break: playBarrierBreak,
    shot: playShot,
    damage: playDamage,
    melee: playMelee,
    dodge: playDodge,
    death: playDeath,
    stone_push: playStonePush
  };

  function recordCueEnd(soundName, delayMs) {
    const dur = DURATION_MS[soundName] || 500;
    const endAt = performance.now() + delayMs + dur;
    if (endAt > lastAudioEndPerfMs) lastAudioEndPerfMs = endAt;
    activeCueLog.push({ sound: soundName, delayMs, atPerf: performance.now() + delayMs, dur });
    if (activeCueLog.length > 60) activeCueLog.shift();
    return delayMs + dur;
  }

  function play(soundName, delayMs = 0) {
    const fn = HANDLERS[soundName];
    if (!fn) return 0;
    const dMs = Math.max(0, Number(delayMs) || 0);
    const totalMs = recordCueEnd(soundName, dMs);
    if (!ensureAudio()) return totalMs;
    try {
      const startAt = ctx.currentTime + 0.012 + (dMs / 1000);
      fn(startAt);
    } catch (_) {}
    return totalMs;
  }

  function playSequence(cues) {
    if (!Array.isArray(cues) || !cues.length) return 0;
    let maxEnd = 0;
    cues.forEach((c) => {
      if (!c || !c.sound) return;
      const endMs = play(c.sound, c.at || 0);
      if (endMs > maxEnd) maxEnd = endMs;
    });
    return maxEnd;
  }

  function setVolume(v) {
    const clamped = Math.max(0, Math.min(1, Number(v)));
    if (!Number.isFinite(clamped)) return;
    volume = clamped;
    if (volume > 0 && muted) muted = false;
    try {
      localStorage.setItem(STORAGE_VOL_KEY, String(volume));
      localStorage.setItem(STORAGE_MUTE_KEY, muted ? "1" : "0");
    } catch (_) {}
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(effectiveMasterLevel(), ctx.currentTime, 0.015);
    }
    notifyChange();
  }

  function setMuted(m) {
    muted = Boolean(m);
    try { localStorage.setItem(STORAGE_MUTE_KEY, muted ? "1" : "0"); } catch (_) {}
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(effectiveMasterLevel(), ctx.currentTime, 0.015);
    }
    notifyChange();
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  // Unlock AudioContext smoothly on first user interaction anywhere in the page
  if (typeof window !== "undefined") {
    const unlockOnce = () => {
      try { ensureAudio(); } catch (_) {}
      window.removeEventListener("pointerdown", unlockOnce, true);
      window.removeEventListener("keydown", unlockOnce, true);
    };
    window.addEventListener("pointerdown", unlockOnce, true);
    window.addEventListener("keydown", unlockOnce, true);
  }

  window.PLH_SFX = {
    play,
    playSequence,
    unlock: ensureAudio,
    setVolume,
    getVolume: () => volume,
    setMuted,
    isMuted: () => muted,
    toggleMute,
    getDurationMs: (name) => DURATION_MS[name] || 500,
    getRemainingAudioMs: () => Math.max(0, lastAudioEndPerfMs - performance.now()),
    getRecentCues: () => activeCueLog.slice(),
    clearRecentCues: () => { activeCueLog = []; },
    listSounds: () => Object.keys(HANDLERS),
    onChange: (fn) => { changeListeners.add(fn); return () => changeListeners.delete(fn); }
  };
})();
