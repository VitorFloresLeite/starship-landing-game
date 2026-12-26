import { DEMO_SEED, FIXED_DT } from './physics/constants.js';
import { createSimulation, stepSimulation } from './physics/simulation.js';
import {
  createAutopilot,
  computeAutopilotStep,
  getAutopilotNarration,
  fastForwardToStage,
} from './physics/autopilot.js';
import { createRenderer } from './render/renderer.js';
import { createSoundEngine } from './audio/soundEngine.js';
import { createControls } from './ui/controls.js';
import { createHud } from './ui/hud.js';
import { createDialogs } from './ui/dialogs.js';
import { createDemoOverlay } from './ui/demoOverlay.js';

const TRANSITION_DURATION = 1.8; // s: câmera única em zoom-out contínuo do close até o voo

function bootstrap() {
  const canvas = document.getElementById('sim-canvas');
  const homeMenu = document.getElementById('home-menu');
  const startBtn = document.getElementById('start-btn');
  const demoBtn = document.getElementById('demo-btn');
  const btnHome = document.getElementById('btn-home');
  const btnDemoHud = document.getElementById('btn-demo');
  const btnMute = document.getElementById('btn-mute');
  const btnHelp = document.getElementById('btn-help');
  const btnRestart = document.getElementById('btn-restart');
  const btnPause = document.getElementById('btn-pause');

  const iconSoundOn = btnMute ? btnMute.querySelector('.icon-sound-on') : null;
  const iconSoundOff = btnMute ? btnMute.querySelector('.icon-sound-off') : null;
  const iconPause = btnPause ? btnPause.querySelector('.icon-pause') : null;
  const iconPlay = btnPause ? btnPause.querySelector('.icon-play') : null;

  const reducedMotionQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
    reducedMotionQuery.addEventListener('change', (ev) => {
      reducedMotion = ev.matches;
    });
  }

  const renderer = createRenderer(canvas);
  const sound = createSoundEngine();
  const hud = createHud();

  let mode = 'HOME'; // 'HOME' | 'TRANSITION' | 'FLYING'
  let demoMode = false;
  let demoSpeed = 1;
  let showVectors = true;
  let paused = false;
  let pausedByHelp = false;
  let transitionElapsed = 0;
  let reportShown = false;
  let reportDelay = 0;
  let sim = createSimulation();
  let autopilot = createAutopilot();
  let lastCmd = { pitch: 0, throttle: 0.75, enginesOn: false, activeEngines: 3 };

  function syncMuteUi() {
    const muted = sound.isMuted();
    if (btnMute) {
      btnMute.setAttribute('aria-pressed', String(muted));
      btnMute.setAttribute('aria-label', muted ? 'Ativar áudio' : 'Silenciar áudio');
    }
    if (iconSoundOn) iconSoundOn.hidden = muted;
    if (iconSoundOff) iconSoundOff.hidden = !muted;
  }

  function syncPauseUi() {
    if (btnPause) {
      btnPause.setAttribute('aria-pressed', String(paused));
      btnPause.setAttribute('aria-label', paused ? 'Retomar simulação' : 'Pausar simulação');
    }
    if (iconPause) iconPause.hidden = paused;
    if (iconPlay) iconPlay.hidden = !paused;
    hud.showPauseBanner(paused && !dialogs.isAnyOpen() && mode === 'FLYING');
  }

  function syncDemoUi() {
    if (btnDemoHud) {
      btnDemoHud.setAttribute('aria-pressed', String(demoMode));
    }
    demoOverlay.show(demoMode && mode === 'FLYING');
    demoOverlay.syncControls({ speed: demoSpeed, showVectors });
  }

  function toggleMute() {
    sound.unlock();
    sound.toggleMute();
    syncMuteUi();
  }

  function setPaused(nextPaused) {
    if (mode !== 'FLYING' || sim.status !== 'FLYING') return;
    paused = Boolean(nextPaused);
    if (paused) sound.silenceLoops();
    syncPauseUi();
  }

  function startNewFlight({ fromHome = false, isDemo = false, initialStage = 'REENTRY' } = {}) {
    sound.unlock();
    demoMode = Boolean(isDemo);
    demoSpeed = 1;
    showVectors = demoMode;
    sim = demoMode
      ? createSimulation({ seed: DEMO_SEED, disableWind: false })
      : createSimulation({ disableWind: false });
    autopilot = createAutopilot(sim);
    if (demoMode) {
      const { lastCmd: stageCmd } = fastForwardToStage(sim, autopilot, initialStage);
      lastCmd = stageCmd;
    } else {
      lastCmd = { pitch: 0, throttle: sim.throttle, enginesOn: sim.enginesCommanded, activeEngines: sim.activeEngines };
    }
    accumulator = 0;
    controls.resetFlight();
    if (!fromHome) {
      renderer.resetEffects();
    }
    paused = false;
    pausedByHelp = false;
    reportShown = false;
    reportDelay = 0;
    syncPauseUi();

    if (fromHome) {
      mode = 'TRANSITION';
      transitionElapsed = 0;
      if (homeMenu) {
        homeMenu.classList.add('is-exiting');
        setTimeout(() => {
          if (mode !== 'HOME') homeMenu.hidden = true;
        }, 680);
      }
      hud.show(false);
      demoOverlay.show(false);
      controls.setFlightActive(false);
    } else {
      mode = 'FLYING';
      if (homeMenu) {
        homeMenu.hidden = true;
        homeMenu.classList.add('is-exiting');
      }
      renderer.snapCamera(sim, demoMode);
      hud.show(true);
      controls.setFlightActive(!demoMode);
      syncDemoUi();
      hud.update(sim, performance.now(), true);
      if (demoMode) {
        demoOverlay.update(getAutopilotNarration(autopilot, sim, lastCmd), performance.now(), true);
      } else {
        hud.showBriefHint(controls.isTouchMode());
      }
    }
  }

  function takeoverFromDemo() {
    if (!demoMode || mode !== 'FLYING') return;
    demoMode = false;
    showVectors = false;
    controls.syncTakeover(sim);
    controls.setFlightActive(true);
    syncDemoUi();
    hud.showCustomHint('CONTROLE MANUAL ATIVO — boa sorte!', 3200);
  }

  function jumpDemoStage(stage) {
    if (!demoMode) return;
    dialogs.closeReport();
    sim = createSimulation({ seed: DEMO_SEED, disableWind: false });
    autopilot = createAutopilot(sim);
    const { lastCmd: stageCmd } = fastForwardToStage(sim, autopilot, stage);
    lastCmd = stageCmd;
    accumulator = 0;
    sound.silenceLoops();
    renderer.resetEffects();
    renderer.snapCamera(sim, demoMode);
    paused = false;
    reportShown = false;
    reportDelay = 0;
    syncPauseUi();
    hud.update(sim, performance.now(), true);
    demoOverlay.update(getAutopilotNarration(autopilot, sim, lastCmd), performance.now(), true);
  }

  function returnToHome() {
    mode = 'HOME';
    demoMode = false;
    paused = false;
    pausedByHelp = false;
    reportShown = false;
    reportDelay = 0;
    accumulator = 0;
    sim = createSimulation({ disableWind: false });
    autopilot = createAutopilot();
    renderer.prepareHomeScene(sim);
    sound.silenceLoops();
    controls.setFlightActive(false);
    syncDemoUi();
    hud.show(false);
    hud.setOpacity(1);
    syncPauseUi();
    if (homeMenu) {
      homeMenu.hidden = false;
      requestAnimationFrame(() => {
        homeMenu.classList.remove('is-exiting');
      });
    }
  }

  const controls = createControls({
    onToggleMute: toggleMute,
    onRestart: () => {
      dialogs.closeReport();
      dialogs.closeHelp();
      startNewFlight({ fromHome: false, isDemo: demoMode });
    },
    onTogglePause: () => setPaused(!paused),
    onOpenHelp: () => {
      if (mode === 'FLYING') dialogs.openHelp();
    },
  });

  const demoOverlay = createDemoOverlay({
    onToggleSpeed: () => {
      demoSpeed = demoSpeed === 1 ? 2 : 1;
      syncDemoUi();
    },
    onToggleVectors: () => {
      showVectors = !showVectors;
      syncDemoUi();
    },
    onJumpStage: jumpDemoStage,
    onTakeover: takeoverFromDemo,
  });

  const dialogs = createDialogs({
    onHelpOpen: () => {
      if (mode === 'FLYING' && sim.status === 'FLYING' && !paused) {
        pausedByHelp = true;
        setPaused(true);
      }
    },
    onHelpClose: () => {
      if (pausedByHelp) {
        pausedByHelp = false;
        setPaused(false);
      }
    },
    onRetry: () => startNewFlight({ fromHome: false, isDemo: false }),
    onWatchDemo: () => startNewFlight({ fromHome: false, isDemo: true }),
    onHome: returnToHome,
  });

  if (startBtn) {
    startBtn.addEventListener('click', () => startNewFlight({ fromHome: true, isDemo: false }));
  }
  if (demoBtn) {
    demoBtn.addEventListener('click', () => startNewFlight({ fromHome: true, isDemo: true }));
  }
  if (btnHome) {
    btnHome.addEventListener('click', () => {
      dialogs.closeHelp();
      dialogs.closeReport();
      returnToHome();
    });
  }
  if (btnDemoHud) {
    btnDemoHud.addEventListener('click', () => {
      if (demoMode) takeoverFromDemo();
      else startNewFlight({ fromHome: false, isDemo: true });
    });
  }
  if (btnMute) btnMute.addEventListener('click', toggleMute);
  if (btnHelp) btnHelp.addEventListener('click', () => dialogs.openHelp());
  if (btnRestart) btnRestart.addEventListener('click', () => startNewFlight({ fromHome: false, isDemo: demoMode }));
  if (btnPause) btnPause.addEventListener('click', () => setPaused(!paused));

  renderer.resize();
  renderer.prepareHomeScene(sim);
  window.addEventListener('resize', () => renderer.resize());

  let lastFrameMs = performance.now();
  let accumulator = 0;

  function tick(nowMs) {
    const rawDt = (nowMs - lastFrameMs) / 1000;
    lastFrameMs = nowMs;
    const frameDt = Math.min(Math.max(rawDt, 0), 0.05);

    if (mode === 'HOME') {
      renderer.render('HOME', sim, frameDt, { reducedMotion });
    } else if (mode === 'TRANSITION') {
      const dur = reducedMotion ? 0.55 : TRANSITION_DURATION;
      transitionElapsed += frameDt;
      const t = Math.min(1, transitionElapsed / dur);
      renderer.render('TRANSITION', sim, frameDt, { reducedMotion, transitionT: t, demoMode });

      // Fade-in suave do HUD nos últimos 35% da transição
      if (t >= 0.65) {
        const hudAlpha = (t - 0.65) / 0.35;
        hud.show(true);
        hud.setOpacity(hudAlpha);
        hud.update(sim, nowMs, false);
      }

      if (t >= 1) {
        renderer.handoffTransitionParticles(sim);
        accumulator = 0;
        mode = 'FLYING';
        renderer.snapCamera(sim, demoMode);
        hud.show(true);
        hud.setOpacity(1);
        controls.setFlightActive(!demoMode);
        syncDemoUi();
        hud.update(sim, nowMs, true);
        if (demoMode) {
          demoOverlay.update(getAutopilotNarration(autopilot, sim, lastCmd), nowMs, true);
        } else {
          hud.showBriefHint(controls.isTouchMode());
        }
      }
    } else {
      // Modo FLYING (manual ou autopiloto demo)
      let steppedDt = 0;
      if (!paused) {
        const speedMult = demoMode ? demoSpeed : 1;
        accumulator += frameDt * speedMult;
        while (accumulator >= FIXED_DT) {
          if (demoMode && sim.status === 'FLYING') {
            lastCmd = computeAutopilotStep(autopilot, sim);
            stepSimulation(sim, lastCmd, FIXED_DT);
          } else {
            lastCmd = controls.sample(FIXED_DT);
            stepSimulation(sim, lastCmd, FIXED_DT);
          }
          accumulator -= FIXED_DT;
          steppedDt += FIXED_DT;
        }
        if (!demoMode) controls.syncFromSim(sim);
      }

      sound.update(sim, mode, paused, frameDt);
      renderer.render('FLYING', sim, frameDt, {
        reducedMotion,
        paused,
        showVectors: demoMode && showVectors,
        demoMode,
        simDt: paused ? 0 : steppedDt,
      });
      hud.update(sim, nowMs);
      if (demoMode) {
        demoOverlay.update(getAutopilotNarration(autopilot, sim, lastCmd), nowMs);
      }

      if (sim.status !== 'FLYING' && !reportShown) {
        reportDelay += frameDt;
        const waitTime = sim.status === 'CRASHED' ? 1.15 : 0.75;
        if (reportDelay >= waitTime && sim.report) {
          reportShown = true;
          const updatedRecords = demoMode ? hud.getRecords() : hud.recordOutcome(sim.report);
          controls.setFlightActive(false);
          dialogs.openReport(sim.report, updatedRecords, { isDemo: demoMode });
        }
      }
    }

    requestAnimationFrame(tick);
  }

  // Hooks seguros para verificação automatizada
  window.__starshipDebug = {
    getMode: () => mode,
    isDemo: () => demoMode,
    getState: () => ({
      status: sim.status,
      phase: sim.phase,
      time: sim.time,
      x: sim.x,
      y: sim.y,
      pinX: sim.pinX,
      pinY: sim.pinY,
      pinToArmY: sim.pinToArmY,
      agl: sim.agl,
      vx: sim.vx,
      vy: sim.vy,
      alphaDeg: sim.alphaDeg,
      thetaDeg: (sim.theta * 180) / Math.PI,
      fuel: sim.fuel,
      activeEngines: sim.activeEngines,
      spool: sim.spool,
      throttle: sim.throttle,
      caught: sim.caught,
      mechazilla: { ...sim.mechazilla },
      zones: sim.zones,
      warnings: sim.warnings,
      report: sim.report,
    }),
    getCameraScreenShip: () => renderer.getShipScreenPos(sim),
    startDemo: (stage = 'REENTRY') => startNewFlight({ fromHome: false, isDemo: true, initialStage: stage }),
    jumpDemoStage: (stage) => jumpDemoStage(stage),
    setOffPadNearGround: (x, agl) => {
      if (mode !== 'FLYING') startNewFlight({ fromHome: false, isDemo: false });
      sim.x = x;
      sim.theta = 0;
      sim.omega = 0;
      sim.vx = 0;
      sim.vy = -12;
      sim.y = 25 + agl;
      sim.pinX = x;
      sim.pinY = sim.y + 11;
      sim.pinToArmY = sim.pinY - sim.mechazilla.armY;
      sim.agl = agl;
      sim.plasmaIntensity = 0;
      sim.enginesEverFired = true;
      renderer.snapCamera(sim, demoMode);
      hud.update(sim, performance.now(), true);
    },
    forceTestCrash: (reason = 'GROUND_CRASH') => {
      if (mode !== 'FLYING') return;
      if (reason === 'TOWER_COLLISION') {
        sim.x = -24;
        sim.y = 95;
        sim.vx = -4;
        sim.vy = -2;
        sim.theta = 0;
      } else if (reason === 'ARM_COLLISION') {
        sim.mechazilla.armClose = 1;
        sim.x = 2;
        sim.y = sim.mechazilla.armY - 10.6;
        sim.pinX = 2;
        sim.pinY = sim.mechazilla.armY + 0.4;
        sim.vx = 0.2;
        sim.vy = -14;
        sim.theta = 0;
      } else if (reason === 'OLM_COLLISION') {
        sim.x = 0;
        sim.y = 40;
        sim.vx = 0;
        sim.vy = -12;
        sim.theta = 0;
      } else {
        sim.agl = 0;
        sim.y = 25;
        sim.x = 65;
        sim.vx = 0.5;
        sim.vy = -2;
        sim.theta = 0;
      }
      sim.omega = 0;
      stepSimulation(sim, { pitch: 0, throttle: 0.75, enginesOn: false, activeEngines: 1 }, FIXED_DT);
      reportDelay = 2;
    },
  };

  requestAnimationFrame(tick);
}

bootstrap();
