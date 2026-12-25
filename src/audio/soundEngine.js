// Áudio procedural 100% Web Audio API (sem arquivos externos)

export function createSoundEngine() {
  let ctx = null;
  let master = null;
  let muted = false;
  let initialized = false;

  // Nós contínuos
  let plasmaGain = null;
  let plasmaFilter = null;
  let windGain = null;
  let windFilter = null;
  let raptorGain = null;
  let raptorFilter = null;
  let raptorOsc = null;
  let raptorOscGain = null;
  let rcsGain = null;

  let warningCooldown = 0;

  function createNoiseBuffer(audioCtx, kind = 'white') {
    const sampleRate = audioCtx.sampleRate;
    const length = sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.028 * white) / 1.028;
        data[i] = last * 3.2;
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  function unlock() {
    if (initialized) {
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;

    try {
      ctx = new AudioCtor();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.72;
      master.connect(ctx.destination);

      const brownBuf = createNoiseBuffer(ctx, 'brown');
      const whiteBuf = createNoiseBuffer(ctx, 'white');

      // Plasma / reentrada
      const pSrc = ctx.createBufferSource();
      pSrc.buffer = brownBuf;
      pSrc.loop = true;
      plasmaFilter = ctx.createBiquadFilter();
      plasmaFilter.type = 'bandpass';
      plasmaFilter.frequency.value = 320;
      plasmaFilter.Q.value = 0.7;
      plasmaGain = ctx.createGain();
      plasmaGain.gain.value = 0;
      pSrc.connect(plasmaFilter).connect(plasmaGain).connect(master);
      pSrc.start();

      // Vento / belly flop
      const wSrc = ctx.createBufferSource();
      wSrc.buffer = whiteBuf;
      wSrc.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 480;
      windFilter.Q.value = 2.4;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      wSrc.connect(windFilter).connect(windGain).connect(master);
      wSrc.start();

      // Motores Raptor (ruído grave + sub-sawtooth filtrado)
      const rSrc = ctx.createBufferSource();
      rSrc.buffer = brownBuf;
      rSrc.loop = true;
      raptorFilter = ctx.createBiquadFilter();
      raptorFilter.type = 'lowpass';
      raptorFilter.frequency.value = 220;
      raptorGain = ctx.createGain();
      raptorGain.gain.value = 0;
      rSrc.connect(raptorFilter).connect(raptorGain).connect(master);
      rSrc.start();

      raptorOsc = ctx.createOscillator();
      raptorOsc.type = 'sawtooth';
      raptorOsc.frequency.value = 46;
      raptorOscGain = ctx.createGain();
      raptorOscGain.gain.value = 0;
      raptorOsc.connect(raptorOscGain).connect(raptorFilter);
      raptorOsc.start();

      // RCS gás frio
      const rcsSrc = ctx.createBufferSource();
      rcsSrc.buffer = whiteBuf;
      rcsSrc.loop = true;
      const rcsFilter = ctx.createBiquadFilter();
      rcsFilter.type = 'highpass';
      rcsFilter.frequency.value = 2400;
      rcsGain = ctx.createGain();
      rcsGain.gain.value = 0;
      rcsSrc.connect(rcsFilter).connect(rcsGain).connect(master);
      rcsSrc.start();

      initialized = true;
    } catch {
      // Ambientes sem suporte a Web Audio seguem silenciosos sem quebrar o jogo
    }
  }

  function playTone(freq, duration, volume = 0.14, type = 'triangle') {
    if (!initialized || muted || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playIgnitionPop() {
    if (!initialized || muted || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  function playRudBoom() {
    if (!initialized || muted || !ctx) return;
    const now = ctx.currentTime;
    // Sub-drop
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.9);
    og.gain.setValueAtTime(0.65, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    osc.connect(og).connect(master);
    osc.start(now);
    osc.stop(now + 1.15);

    // Estouro filtrado
    const buf = createNoiseBuffer(ctx, 'brown');
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(900, now);
    flt.frequency.exponentialRampToValueAtTime(95, now + 1.8);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.75, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    src.connect(flt).connect(ng).connect(master);
    src.start(now);
    src.stop(now + 2.05);
  }

  function playTouchdown() {
    if (!initialized || muted || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    g.gain.setValueAtTime(0.38, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.3);
    playTone(587.3, 0.14, 0.08, 'sine');
    setTimeout(() => playTone(880, 0.28, 0.09, 'sine'), 140);
  }

  function playMechazillaCatch() {
    if (!initialized || muted || !ctx) return;
    const now = ctx.currentTime;
    // Batida metálica pesada nos pinos
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.32);
    g.gain.setValueAtTime(0.46, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.38);

    // Chiado hidráulico de amortecimento dos chopsticks
    const buf = createNoiseBuffer(ctx, 'white');
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1400, now + 0.04);
    flt.frequency.exponentialRampToValueAtTime(420, now + 0.55);
    flt.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.18, now + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    src.connect(flt).connect(ng).connect(master);
    src.start(now);
    src.stop(now + 0.65);

    playTone(587.3, 0.14, 0.08, 'sine');
    setTimeout(() => playTone(880, 0.3, 0.09, 'sine'), 150);
  }

  function silenceLoops() {
    if (!initialized || !ctx) return;
    const now = ctx.currentTime;
    plasmaGain.gain.setTargetAtTime(0, now, 0.08);
    windGain.gain.setTargetAtTime(0, now, 0.08);
    raptorGain.gain.setTargetAtTime(0, now, 0.06);
    raptorOscGain.gain.setTargetAtTime(0, now, 0.06);
    rcsGain.gain.setTargetAtTime(0, now, 0.04);
  }

  function update(sim, mode, paused, dt) {
    if (!initialized || !ctx) return;
    const now = ctx.currentTime;

    if (mode !== 'FLYING' || paused || !sim || sim.status !== 'FLYING') {
      silenceLoops();
      if (sim && sim.audioEvents && sim.audioEvents.length > 0) {
        while (sim.audioEvents.length > 0) {
          const ev = sim.audioEvents.pop();
          if (ev === 'rud') playRudBoom();
          else if (ev === 'catch') playMechazillaCatch();
          else if (ev === 'touchdown') playTouchdown();
        }
      }
      return;
    }

    // Eventos pontuais da física
    while (sim.audioEvents.length > 0) {
      const ev = sim.audioEvents.pop();
      if (ev === 'ignite') playIgnitionPop();
      else if (ev === 'flameout') playTone(210, 0.32, 0.15, 'sawtooth');
      else if (ev === 'rud') playRudBoom();
      else if (ev === 'catch') playMechazillaCatch();
      else if (ev === 'touchdown') playTouchdown();
    }

    // Plasma
    const pVol = Math.min(0.45, sim.plasmaIntensity * 0.32);
    plasmaGain.gain.setTargetAtTime(pVol, now, 0.06);
    plasmaFilter.frequency.setTargetAtTime(220 + sim.plasmaIntensity * 540, now, 0.08);

    // Vento subsônico
    const wMag = Math.min(1, sim.dynamicPressure / 4500);
    windGain.gain.setTargetAtTime(wMag * 0.16, now, 0.08);
    windFilter.frequency.setTargetAtTime(260 + wMag * 720 + Math.abs(sim.windX) * 18, now, 0.08);

    // Motores Raptor
    const engPower = sim.spool * (0.4 + 0.6 * sim.throttle) * (0.5 + 0.25 * sim.activeEngines);
    raptorGain.gain.setTargetAtTime(engPower * 0.68, now, 0.04);
    raptorOscGain.gain.setTargetAtTime(engPower * 0.18, now, 0.04);
    raptorFilter.frequency.setTargetAtTime(140 + engPower * 420, now, 0.05);
    raptorOsc.frequency.setTargetAtTime(36 + sim.activeEngines * 7 + sim.throttle * 18, now, 0.05);

    // RCS
    rcsGain.gain.setTargetAtTime(sim.rcsActive !== 0 ? 0.08 : 0, now, 0.03);

    // Alertas discretos de cabine
    warningCooldown = Math.max(0, warningCooldown - dt);
    if (warningCooldown <= 0 && sim.warnings.length > 0) {
      const critical = sim.warnings.some((w) => w.includes('CRÍTICO') || w.includes('SUPERAQUECENDO') || w.includes('BURN'));
      if (critical) {
        playTone(760, 0.11, 0.09, 'square');
        warningCooldown = 1.6;
      } else if (sim.warnings.some((w) => w.includes('JANELA DE FLIP'))) {
        playTone(540, 0.09, 0.07, 'sine');
        warningCooldown = 1.1;
      }
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.03);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  return {
    unlock,
    update,
    setMuted,
    toggleMute,
    isMuted: () => muted,
    silenceLoops,
  };
}
