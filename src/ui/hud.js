import { HEADER_FUEL_MAX, PHASE_LABELS } from '../physics/constants.js';

const STORAGE_KEY = 'starship-reentrada-records-v1';

function loadRecords() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { attempts: 0, landings: 0, bestGrade: null, bestOffset: null };
    const parsed = JSON.parse(raw);
    return {
      attempts: Number(parsed.attempts) || 0,
      landings: Number(parsed.landings) || 0,
      bestGrade: parsed.bestGrade || null,
      bestOffset: typeof parsed.bestOffset === 'number' ? parsed.bestOffset : null,
    };
  } catch {
    return { attempts: 0, landings: 0, bestGrade: null, bestOffset: null };
  }
}

function saveRecords(rec) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // Storage indisponível (iframe sandbox); ignora silenciosamente
  }
}

function zoneFillColor(tiles, temp) {
  if (tiles < 35 || temp > 1380) return '#ef4444';
  if (tiles < 72 || temp > 1240) return '#f59e0b';
  if (temp > 920) return '#ff7a18';
  return '#22c55e';
}

function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `T+${mm}:${ss}`;
}

export function createHud() {
  const hudRoot = document.getElementById('hud');
  const elPhase = document.getElementById('hud-phase');
  const elTime = document.getElementById('hud-time');
  const elAltLabel = document.getElementById('hud-alt-label');
  const elAlt = document.getElementById('hud-alt');
  const elVy = document.getElementById('hud-vy');
  const elVx = document.getElementById('hud-vx');
  const elMachLabel = document.getElementById('hud-mach-label');
  const elMach = document.getElementById('hud-mach');
  const elDist = document.getElementById('hud-dist');
  const elWind = document.getElementById('hud-wind');

  const zoneNosePath = document.getElementById('zone-nose-path');
  const zoneBellyPath = document.getElementById('zone-belly-path');
  const zoneFlapsFwd = document.getElementById('zone-flaps-fwd');
  const zoneFlapsAft = document.getElementById('zone-flaps-aft');
  const zoneFlapsAftR = document.getElementById('zone-flaps-aft-r');
  const zoneNoseVal = document.getElementById('zone-nose-val');
  const zoneBellyVal = document.getElementById('zone-belly-val');
  const zoneFlapsVal = document.getElementById('zone-flaps-val');
  const elAoa = document.getElementById('hud-aoa');
  const elAoaMarker = document.getElementById('aoa-marker');

  const raptorDots = [
    document.getElementById('raptor-dot-0'),
    document.getElementById('raptor-dot-1'),
    document.getElementById('raptor-dot-2'),
  ];
  const elEngineState = document.getElementById('hud-engine-state');
  const elThrottleVal = document.getElementById('hud-throttle-val');
  const elThrottleFill = document.getElementById('hud-throttle-fill');
  const elFuelVal = document.getElementById('hud-fuel-val');
  const elFuelFill = document.getElementById('hud-fuel-fill');
  const elRcsVal = document.getElementById('hud-rcs-val');
  const elRcsFill = document.getElementById('hud-rcs-fill');

  const elWarning = document.getElementById('hud-warning');
  const elHint = document.getElementById('flight-hint');
  const elPause = document.getElementById('pause-banner');
  const elAnnouncer = document.getElementById('sr-announcer');

  const records = loadRecords();
  let lastPhase = '';
  let hintTimer = null;
  let hintFadeTimer = null;
  let lastUpdateMs = 0;

  function show(visible) {
    if (hudRoot) {
      hudRoot.hidden = !visible;
      if (visible) hudRoot.style.opacity = '1';
    }
  }

  function setOpacity(alpha) {
    if (hudRoot) {
      hudRoot.style.opacity = String(Math.max(0, Math.min(1, alpha)));
    }
  }

  function showPauseBanner(paused) {
    if (elPause) elPause.hidden = !paused;
  }

  function announce(text) {
    if (elAnnouncer) elAnnouncer.textContent = text;
  }

  function showCustomHint(text, durationMs = 3400) {
    if (!elHint) return;
    if (hintTimer) clearTimeout(hintTimer);
    if (hintFadeTimer) clearTimeout(hintFadeTimer);

    elHint.textContent = text;
    elHint.classList.remove('is-fading');
    elHint.hidden = false;

    hintFadeTimer = setTimeout(() => {
      elHint.classList.add('is-fading');
    }, Math.max(800, durationMs - 450));
    hintTimer = setTimeout(() => {
      elHint.hidden = true;
    }, durationMs);
  }

  function showBriefHint(isTouch) {
    showCustomHint(
      isTouch
        ? '↺ / ↻ inclinar (AoA 56°–80°) · Arraste o empuxo · IGNIÇÃO no flip (~505 m)'
        : 'A/D inclinar (AoA 56°–80°) · W/S empuxo · Espaço IGNIÇÃO · 1/2/3 motores',
      4400
    );
  }

  function recordOutcome(report) {
    records.attempts += 1;
    if (report.outcome === 'LANDED') {
      records.landings += 1;
      const gradeRank = { S: 4, A: 3, B: 2, C: 1 };
      const curRank = gradeRank[report.grade] || 0;
      const prevRank = gradeRank[records.bestGrade] || 0;
      if (curRank > prevRank) records.bestGrade = report.grade;
      const off = Math.abs(report.padOffset);
      if (records.bestOffset === null || off < records.bestOffset) {
        records.bestOffset = off;
      }
    }
    saveRecords(records);
    return { ...records };
  }

  function update(sim, nowMs, force = false) {
    if (!hudRoot || hudRoot.hidden) return;
    // Atualiza DOM em ~24Hz para manter 60fps suaves no mobile
    if (!force && nowMs - lastUpdateMs < 40) return;
    lastUpdateMs = nowMs;

    const phaseLabel = PHASE_LABELS[sim.phase] || sim.phase;
    if (elPhase) elPhase.textContent = phaseLabel;
    if (phaseLabel !== lastPhase) {
      lastPhase = phaseLabel;
      announce(`Fase: ${phaseLabel}`);
    }
    if (elTime) elTime.textContent = formatClock(sim.time);

    const nearTower = sim.agl < 300 && sim.status === 'FLYING';
    if (elAltLabel) elAltLabel.textContent = nearTower ? 'ALT BRAÇOS' : 'ALT';
    if (elAlt) {
      if (nearTower && typeof sim.pinToArmY === 'number') {
        const d = sim.pinToArmY;
        const sign = d >= 0 ? '+' : '';
        elAlt.textContent = Math.abs(d) < 20 ? `${sign}${d.toFixed(1)} m` : `${sign}${Math.round(d)} m`;
      } else {
        elAlt.textContent = sim.agl >= 1000
          ? `${(sim.agl / 1000).toFixed(2)} km`
          : `${Math.round(Math.max(0, sim.agl))} m`;
      }
    }
    if (elVy) {
      elVy.textContent = `${sim.vy >= 0 ? '+' : ''}${sim.vy.toFixed(1)} m/s`;
    }
    if (elVx) {
      elVx.textContent = `${sim.vx >= 0 ? '+' : ''}${sim.vx.toFixed(1)} m/s`;
    }
    const showTilt = nearTower && sim.mach < 0.5;
    if (elMachLabel) elMachLabel.textContent = showTilt ? 'INCL / G' : 'MACH / G';
    if (elMach) {
      if (showTilt) {
        const deg = (sim.theta * 180) / Math.PI;
        elMach.textContent = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}° · ${sim.gLoad.toFixed(1)}G`;
      } else {
        elMach.textContent = `M${sim.mach.toFixed(1)} · ${sim.gLoad.toFixed(1)}G`;
      }
    }
    if (elDist) {
      const distAbs = Math.abs(sim.pinX ?? sim.x);
      const arrow = distAbs < 4.5 ? '●' : (sim.pinX ?? sim.x) < 0 ? '→' : '←';
      elDist.textContent = distAbs >= 1000
        ? `${(distAbs / 1000).toFixed(2)} km ${arrow}`
        : distAbs < 20
          ? `${distAbs.toFixed(1)} m ${arrow}`
          : `${Math.round(distAbs)} m ${arrow}`;
    }
    if (elWind) {
      const arrow = Math.abs(sim.windX) < 0.8 ? '•' : sim.windX > 0 ? '→' : '←';
      elWind.textContent = `${Math.abs(sim.windX).toFixed(1)} m/s ${arrow}`;
    }

    // Zonas térmicas
    const noseColor = zoneFillColor(sim.zones.nose.tiles, sim.zones.nose.temp);
    const bellyColor = zoneFillColor(sim.zones.belly.tiles, sim.zones.belly.temp);
    const flapsColor = zoneFillColor(sim.zones.flaps.tiles, sim.zones.flaps.temp);
    if (zoneNosePath) zoneNosePath.setAttribute('fill', noseColor);
    if (zoneBellyPath) zoneBellyPath.setAttribute('fill', bellyColor);
    if (zoneFlapsFwd) zoneFlapsFwd.setAttribute('fill', flapsColor);
    if (zoneFlapsAft) zoneFlapsAft.setAttribute('fill', flapsColor);
    if (zoneFlapsAftR) zoneFlapsAftR.setAttribute('fill', flapsColor);

    if (zoneNoseVal) zoneNoseVal.textContent = `${Math.round(sim.zones.nose.tiles)}%`;
    if (zoneBellyVal) zoneBellyVal.textContent = `${Math.round(sim.zones.belly.tiles)}%`;
    if (zoneFlapsVal) zoneFlapsVal.textContent = `${Math.round(sim.zones.flaps.tiles)}%`;

    if (elAoa) elAoa.textContent = `${Math.round(sim.alphaDeg)}°`;
    if (elAoaMarker) {
      const clampedAoa = Math.max(0, Math.min(120, sim.alphaDeg));
      elAoaMarker.style.insetInlineStart = `${(clampedAoa / 120) * 100}%`;
    }

    // Status dos 3 motores Raptor
    for (let i = 0; i < 3; i += 1) {
      const dot = raptorDots[i];
      if (!dot) continue;
      const selected = sim.activeEngines === 1 ? i === 1 : sim.activeEngines === 2 ? (i === 0 || i === 2) : true;
      dot.classList.toggle('is-selected', selected);
      dot.classList.toggle('is-spooling', selected && sim.spooling);
      dot.classList.toggle('is-firing', selected && sim.spool > 0.05 && !sim.spooling);
    }

    if (elEngineState) {
      if (sim.fuelExhausted) elEngineState.textContent = 'MECO · VAZIO';
      else if (sim.spooling) elEngineState.textContent = `SPOOL · ${sim.activeEngines}M`;
      else if (sim.spool > 0.05) elEngineState.textContent = `ATIVO · ${sim.activeEngines}M`;
      else elEngineState.textContent = `OFF · ${sim.activeEngines} SEL`;
    }

    const fuelPct = (sim.fuel / HEADER_FUEL_MAX) * 100;
    if (elThrottleVal) elThrottleVal.textContent = `${Math.round(sim.throttle * 100)}%`;
    if (elThrottleFill) elThrottleFill.style.transform = `scaleX(${sim.throttle.toFixed(3)})`;
    if (elFuelVal) elFuelVal.textContent = `${Math.round(fuelPct)}%`;
    if (elFuelFill) {
      elFuelFill.style.transform = `scaleX(${(fuelPct / 100).toFixed(3)})`;
      elFuelFill.style.background = fuelPct < 22
        ? 'linear-gradient(90deg, #dc2626, #f87171)'
        : 'linear-gradient(90deg, #3b82f6, #93c5fd)';
    }
    if (elRcsVal) elRcsVal.textContent = `${Math.round(sim.rcsFuel)}%`;
    if (elRcsFill) elRcsFill.style.transform = `scaleX(${(sim.rcsFuel / 100).toFixed(3)})`;

    // Aviso prioritário no topo
    if (elWarning) {
      if (sim.warnings.length > 0 && sim.status === 'FLYING') {
        const msg = sim.warnings[0];
        elWarning.textContent = msg;
        elWarning.classList.toggle('is-info', msg.includes('JANELA DE FLIP'));
        elWarning.hidden = false;
      } else {
        elWarning.hidden = true;
      }
    }
  }

  return {
    show,
    setOpacity,
    showPauseBanner,
    showBriefHint,
    showCustomHint,
    update,
    recordOutcome,
    getRecords: () => ({ ...records }),
  };
}
