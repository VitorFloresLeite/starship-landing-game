import { MIN_THROTTLE, MAX_THROTTLE } from '../physics/constants.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createControls(callbacks = {}) {
  const keys = new Set();
  const touchPitchPointers = new Map(); // pointerId -> -1 | +1
  let throttlePointerId = null;

  let throttle = 0.75;
  let enginesOn = false;
  let activeEngines = 3;
  let showTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  let flightActive = false;

  const touchRoot = document.getElementById('touch-controls');
  const btnCcw = document.getElementById('btn-pitch-ccw');
  const btnCw = document.getElementById('btn-pitch-cw');
  const btnIgnite = document.getElementById('btn-ignite');
  const btnEngines = document.getElementById('btn-engines');
  const throttleTrack = document.getElementById('touch-throttle');
  const throttleFill = document.getElementById('touch-throttle-fill');
  const throttleKnob = document.getElementById('touch-throttle-knob');
  const toggleTouchCheckbox = document.getElementById('toggle-touch-controls');

  function applyTouchVisibility() {
    document.body.classList.toggle('has-touch-controls', showTouch && flightActive);
    if (touchRoot) {
      touchRoot.hidden = !(showTouch && flightActive);
    }
    if (toggleTouchCheckbox) {
      toggleTouchCheckbox.checked = showTouch;
    }
  }

  function updateThrottleVisual() {
    const pct = ((throttle - MIN_THROTTLE) / (MAX_THROTTLE - MIN_THROTTLE)) * 100;
    if (throttleFill) throttleFill.style.blockSize = `${pct.toFixed(1)}%`;
    if (throttleKnob) throttleKnob.style.insetBlockEnd = `${pct.toFixed(1)}%`;
    if (throttleTrack) {
      throttleTrack.setAttribute('aria-valuenow', String(Math.round(throttle * 100)));
    }
  }

  function updateEnginesButton() {
    if (btnEngines) {
      btnEngines.textContent = `${activeEngines} MOT`;
    }
  }

  function setThrottleFromPointer(clientY) {
    if (!throttleTrack) return;
    const rect = throttleTrack.getBoundingClientRect();
    const ratio = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    throttle = MIN_THROTTLE + ratio * (MAX_THROTTLE - MIN_THROTTLE);
    updateThrottleVisual();
  }

  function onKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const code = e.code;

    if (code === 'KeyM' && !e.repeat) {
      if (callbacks.onToggleMute) callbacks.onToggleMute();
      return;
    }

    if (!flightActive) return;

    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (code === 'KeyR' && !e.repeat) {
      if (callbacks.onRestart) callbacks.onRestart();
      return;
    }
    if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
      if (callbacks.onTogglePause && !document.querySelector('dialog[open]')) {
        callbacks.onTogglePause();
      }
      return;
    }
    if ((code === 'Slash' && e.shiftKey) && !e.repeat) {
      if (callbacks.onOpenHelp) callbacks.onOpenHelp();
      return;
    }
    if (code === 'Space' && !e.repeat) {
      enginesOn = !enginesOn;
      return;
    }
    if (code === 'Digit1' && !e.repeat) {
      activeEngines = 1;
      updateEnginesButton();
      return;
    }
    if (code === 'Digit2' && !e.repeat) {
      activeEngines = 2;
      updateEnginesButton();
      return;
    }
    if (code === 'Digit3' && !e.repeat) {
      activeEngines = 3;
      updateEnginesButton();
      return;
    }
    if (code === 'KeyE' && !e.repeat) {
      activeEngines = activeEngines === 3 ? 2 : activeEngines === 2 ? 1 : 3;
      updateEnginesButton();
      return;
    }

    keys.add(code);
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  function clearInputs() {
    keys.clear();
    touchPitchPointers.clear();
    throttlePointerId = null;
    if (btnCcw) btnCcw.classList.remove('is-pressed');
    if (btnCw) btnCw.classList.remove('is-pressed');
  }

  function bindPitchButton(btn, dir) {
    if (!btn) return;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (btn.setPointerCapture) btn.setPointerCapture(e.pointerId);
      touchPitchPointers.set(e.pointerId, dir);
      btn.classList.add('is-pressed');
    });
    const release = (e) => {
      touchPitchPointers.delete(e.pointerId);
      const stillActive = Array.from(touchPitchPointers.values()).includes(dir);
      if (!stillActive) btn.classList.remove('is-pressed');
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
  }

  bindPitchButton(btnCcw, -1);
  bindPitchButton(btnCw, 1);

  if (btnIgnite) {
    btnIgnite.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      enginesOn = !enginesOn;
      btnIgnite.classList.add('is-pressed');
    });
    const rel = () => btnIgnite.classList.remove('is-pressed');
    btnIgnite.addEventListener('pointerup', rel);
    btnIgnite.addEventListener('pointercancel', rel);
  }

  if (btnEngines) {
    btnEngines.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      activeEngines = activeEngines === 3 ? 2 : activeEngines === 2 ? 1 : 3;
      updateEnginesButton();
    });
  }

  if (throttleTrack) {
    throttleTrack.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      throttlePointerId = e.pointerId;
      if (throttleTrack.setPointerCapture) throttleTrack.setPointerCapture(e.pointerId);
      setThrottleFromPointer(e.clientY);
    });
    throttleTrack.addEventListener('pointermove', (e) => {
      if (e.pointerId === throttlePointerId) {
        setThrottleFromPointer(e.clientY);
      }
    });
    const rel = (e) => {
      if (e.pointerId === throttlePointerId) throttlePointerId = null;
    };
    throttleTrack.addEventListener('pointerup', rel);
    throttleTrack.addEventListener('pointercancel', rel);
    throttleTrack.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        throttle = clamp(throttle + 0.05, MIN_THROTTLE, MAX_THROTTLE);
        updateThrottleVisual();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        throttle = clamp(throttle - 0.05, MIN_THROTTLE, MAX_THROTTLE);
        updateThrottleVisual();
      }
    });
  }

  if (toggleTouchCheckbox) {
    toggleTouchCheckbox.addEventListener('change', () => {
      showTouch = toggleTouchCheckbox.checked;
      applyTouchVisibility();
    });
  }

  function onFirstTouch(e) {
    if (e.pointerType === 'touch' && !showTouch) {
      showTouch = true;
      applyTouchVisibility();
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearInputs);
  window.addEventListener('pointerdown', onFirstTouch, { passive: true });

  updateThrottleVisual();
  updateEnginesButton();
  applyTouchVisibility();

  function sample(dt) {
    // Controle contínuo de empuxo via teclado (W/S ou setas cima/baixo)
    let throttleDelta = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) throttleDelta += 0.55;
    if (keys.has('KeyS') || keys.has('ArrowDown')) throttleDelta -= 0.55;
    if (throttleDelta !== 0) {
      throttle = clamp(throttle + throttleDelta * dt, MIN_THROTTLE, MAX_THROTTLE);
      updateThrottleVisual();
    }

    // Atitude (A/D, setas esquerda/direita ou botões táteis)
    let pitch = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) pitch -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) pitch += 1;
    for (const dir of touchPitchPointers.values()) {
      pitch += dir;
    }
    pitch = clamp(pitch, -1, 1);

    return {
      pitch,
      throttle,
      enginesOn,
      activeEngines,
    };
  }

  function syncFromSim(sim) {
    if (sim.fuelExhausted) {
      enginesOn = false;
    }
    if (btnIgnite) {
      btnIgnite.classList.toggle('is-spooling', Boolean(sim.spooling));
      btnIgnite.classList.toggle('is-active', sim.spool > 0.05 && !sim.spooling);
      btnIgnite.textContent = sim.spooling
        ? 'SPOOL'
        : enginesOn && !sim.fuelExhausted
          ? 'CORTE'
          : 'IGNIÇÃO';
    }
  }

  function syncTakeover(sim) {
    clearInputs();
    enginesOn = Boolean(sim.enginesCommanded) && !sim.fuelExhausted;
    activeEngines = sim.activeEngines;
    throttle = clamp(sim.throttle, MIN_THROTTLE, MAX_THROTTLE);
    updateThrottleVisual();
    updateEnginesButton();
    syncFromSim(sim);
  }

  function resetFlight() {
    clearInputs();
    enginesOn = false;
    activeEngines = 3;
    throttle = 0.75;
    updateThrottleVisual();
    updateEnginesButton();
  }

  function setFlightActive(active) {
    flightActive = Boolean(active);
    if (!flightActive) clearInputs();
    applyTouchVisibility();
  }

  return {
    sample,
    syncFromSim,
    syncTakeover,
    resetFlight,
    setFlightActive,
    isTouchMode: () => showTouch,
  };
}
