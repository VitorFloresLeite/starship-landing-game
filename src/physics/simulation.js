import {
  GRAVITY,
  RHO_0,
  SHIP_HALF_H,
  SHIP_HALF_W,
  CATCH_PIN_OFFSET,
  REF_AREA,
  DRY_MASS,
  HEADER_FUEL_MAX,
  RAPTOR_THRUST,
  RAPTOR_MDOT,
  MIN_THROTTLE,
  MAX_THROTTLE,
  SPOOL_TIME,
  SHUTDOWN_TIME,
  FLAP_LAG_TAU,
  GIMBAL_LAG_TAU,
  MAX_GIMBAL_RAD,
  RCS_BURN_TIME,
  TOWER_X,
  TOWER_HALF_W,
  TOWER_HEIGHT,
  CARRIAGE_MIN_X,
  CARRIAGE_MAX_X,
  CARRIAGE_HALF_H,
  ARM_TIP_X,
  ARM_HALF_THICK,
  ARM_MIN_Y,
  ARM_MAX_Y,
  ARM_NOMINAL_Y,
  OLM_HALF_W,
  OLM_HEIGHT,
  INITIAL_X,
  INITIAL_Y,
  INITIAL_VX,
  INITIAL_VY,
  INITIAL_THETA,
  SAFE_AOA_MIN,
  SAFE_AOA_MAX,
  MAX_DORSAL_TEMP,
  TILE_DAMAGE_TEMP,
  MAX_CATCH_OFFSET,
  MAX_CATCH_VY,
  MAX_CATCH_VX,
  MAX_CATCH_ANGLE_DEG,
  MAX_CATCH_OMEGA_DEG,
  SETTLE_TIME,
  PHASE_LABELS,
} from './constants.js';
import {
  airDensity,
  speedOfSound,
  createWindField,
  sampleWind,
  computeAeroCoefficients,
} from './atmosphere.js';

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function normalizeAngleRad(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lowestHullOffset(theta) {
  const c = Math.abs(Math.cos(theta));
  const s = Math.abs(Math.sin(theta));
  return SHIP_HALF_H * c + SHIP_HALF_W * s;
}

export function getCatchPinWorldPos(sim) {
  return {
    pinX: sim.x + CATCH_PIN_OFFSET * Math.sin(sim.theta),
    pinY: sim.y + CATCH_PIN_OFFSET * Math.cos(sim.theta),
  };
}

// SAT exato: OBB do Starship (semieixos SHIP_HALF_H=25, SHIP_HALF_W=4.5) × AABB estático
function obbIntersectsAABB(sim, minX, maxX, minY, maxY) {
  const bx = (minX + maxX) * 0.5;
  const by = (minY + maxY) * 0.5;
  const bhx = (maxX - minX) * 0.5;
  const bhy = (maxY - minY) * 0.5;

  const dx = sim.x - bx;
  const dy = sim.y - by;

  const ux = Math.sin(sim.theta);
  const uy = Math.cos(sim.theta);
  const rx = Math.cos(sim.theta);
  const ry = -Math.sin(sim.theta);

  const absUx = Math.abs(ux);
  const absUy = Math.abs(uy);
  const absRx = Math.abs(rx);
  const absRy = Math.abs(ry);

  // Eixo X global
  if (Math.abs(dx) > bhx + absUx * SHIP_HALF_H + absRx * SHIP_HALF_W) return false;
  // Eixo Y global
  if (Math.abs(dy) > bhy + absUy * SHIP_HALF_H + absRy * SHIP_HALF_W) return false;
  // Eixo longitudinal da nave (u)
  if (Math.abs(dx * ux + dy * uy) > SHIP_HALF_H + absUx * bhx + absUy * bhy) return false;
  // Eixo transversal da nave (r)
  if (Math.abs(dx * rx + dy * ry) > SHIP_HALF_W + absRx * bhx + absRy * bhy) return false;

  return true;
}

export function createSimulation(options = {}) {
  const disableWind = Boolean(options.disableWind);
  const seed = options.seed !== undefined ? options.seed : Math.floor(Math.random() * 1e9);
  const startX = options.x ?? INITIAL_X;
  const startY = options.y ?? INITIAL_Y;
  const startVx = options.vx ?? INITIAL_VX;
  const startVy = options.vy ?? INITIAL_VY;
  const startTheta = options.theta ?? INITIAL_THETA;
  const startSpeed = Math.hypot(startVx, startVy);
  const startRho = airDensity(startY);
  const startMach = startSpeed / speedOfSound(startY);
  const isHotEntry = startY > 8000 && startSpeed > 1200;
  const heatBase = isHotEntry ? Math.sqrt(startRho / RHO_0) * Math.pow(startSpeed / 1000, 3) : 0;
  const startPlasma = isHotEntry ? clamp(heatBase * 2.15, 0, 1.5) : 0;
  const startQ = 0.5 * startRho * startSpeed * startSpeed;
  const startG = isHotEntry ? (startQ * REF_AREA * 1.15) / ((DRY_MASS + (options.fuel ?? HEADER_FUEL_MAX)) * GRAVITY) : 0;
  const startPinX = startX + CATCH_PIN_OFFSET * Math.sin(startTheta);
  const startPinY = startY + CATCH_PIN_OFFSET * Math.cos(startTheta);

  return {
    status: 'FLYING', // 'FLYING' | 'LANDED' | 'CRASHED'
    phase: 'REENTRY',
    time: 0,
    seed,
    disableWind,
    windField: createWindField(seed),

    // Estado cinemático (x=0 centro de captura da Mechazilla, y=0 superfície)
    x: startX,
    y: startY,
    vx: startVx,
    vy: startVy,
    theta: startTheta, // 0 = vertical de pé; +90° = barriga p/ baixo
    omega: options.omega ?? 0, // rad/s (positivo = horário / nariz desce)

    // Posição dos pinos dianteiros de captura (lifting lugs)
    pinX: startPinX,
    pinY: startPinY,
    pinToArmY: startPinY - ARM_NOMINAL_Y,

    // Massa e propulsão
    fuel: options.fuel ?? HEADER_FUEL_MAX,
    fuelExhausted: false,
    rcsFuel: 100,
    rcsActive: 0, // -1, 0, +1
    activeEngines: 3, // 1, 2 ou 3 motores Raptor
    enginesCommanded: false,
    enginesEverFired: false,
    throttle: 0.75, // sempre entre MIN_THROTTLE (0.25) e 1.00
    spool: 0, // 0..1
    spooling: false,
    effectiveThrust: 0, // N
    gimbalAngle: 0, // rad
    flaps: { fwdL: 45, fwdR: 45, aftL: 45, aftR: 45 }, // 0° = estendido (arrasto máx), 90° = recolhido
    flapDeflection: 0, // -1..1 equivalente líquido (com atraso hidráulico)
    bankAngleDeg: 0, // ângulo de bank efetivo p/ modulação de sustentação hipersônica
    lastPitchCmd: 0,

    // Sistema automático da torre Mechazilla
    mechazilla: {
      armY: ARM_NOMINAL_Y,
      armVy: 0,
      armClose: 0, // 0 = abertos, 1 = fechados sobre o casco
      trackingLocked: false,
      state: 'IDLE', // 'IDLE' | 'TRACKING' | 'CLOSING' | 'CAUGHT'
    },

    // Aerodinâmica e ambiente
    alphaDeg: 68,
    speed: startSpeed,
    mach: startMach,
    dynamicPressure: startQ,
    gLoad: startG,
    density: startRho,
    windX: 0,
    surfaceWindX: 0,
    agl: startY - lowestHullOffset(startTheta),
    plasmaIntensity: startPlasma,

    // Vetores instantâneos de força (N) para sobreposição didática no Modo Demonstração
    forces: {
      dragX: 0,
      dragY: 0,
      liftX: 0,
      liftY: 0,
      thrustX: 0,
      thrustY: 0,
    },

    // Integridade térmica por zonas (0..100% tiles, temperatura em °C)
    zones: {
      nose: { tiles: 100, temp: isHotEntry ? 1120 : 420 },
      belly: { tiles: 100, temp: isHotEntry ? 1180 : 460 },
      flaps: { tiles: 100, temp: isHotEntry ? 1050 : 380 },
    },
    dorsalTemp: isHotEntry ? 220 : 120,
    flapAuthority: 1, // cai abaixo de 70% de tiles nos flaps (burn-through)

    // Estado de captura nos braços Mechazilla
    caught: false,
    catchImpactVy: 0,
    catchOffset: 0,
    settleTimer: 0,
    everLeftAfterTouch: false,
    groundDustRate: 0,

    // Métricas de pico para o relatório técnico pós-voo
    maxG: startG,
    maxTemp: isHotEntry ? 1180 : 460,
    maxPlasma: startPlasma,
    warnings: [],
    tileEvents: [], // consumido pelo renderer para gerar faíscas
    audioEvents: [], // consumido pelo soundEngine
    report: null,
  };
}

function pushWarning(list, msg) {
  if (!list.includes(msg)) list.push(msg);
}

function computeFlightPhase(sim) {
  if (sim.enginesEverFired && sim.y <= 320 && Math.abs((sim.theta * 180) / Math.PI) <= 32) {
    return 'LANDING';
  }
  if (sim.enginesCommanded || sim.spool > 0.05 || (sim.enginesEverFired && sim.agl <= 760)) {
    return 'FLIP';
  }
  if (sim.speed > 260 || sim.plasmaIntensity > 0.12) {
    return 'REENTRY';
  }
  return 'BELLY_FLOP';
}

function computeLandingGrade(sim) {
  const offset = Math.abs(sim.caught ? sim.catchOffset : sim.pinX);
  const vy = Math.abs(sim.caught ? sim.catchImpactVy : sim.vy);
  const vx = Math.abs(sim.vx);
  const ang = Math.abs((sim.theta * 180) / Math.PI);
  const minTiles = Math.min(sim.zones.nose.tiles, sim.zones.belly.tiles, sim.zones.flaps.tiles);

  if (offset <= 1.2 && vy <= 1.5 && vx <= 0.5 && ang <= 1.5 && minTiles >= 75) return 'S';
  if (offset <= 2.4 && vy <= 2.1 && vx <= 0.9 && ang <= 2.4) return 'A';
  if (offset <= 3.5 && vy <= 2.6 && vx <= 1.2 && ang <= 3.3) return 'B';
  return 'C';
}

function finalizeReport(sim, outcome, causeCode, causeTitle, causeExplanation) {
  const minTiles = Math.min(sim.zones.nose.tiles, sim.zones.belly.tiles, sim.zones.flaps.tiles);
  const fuelPct = (sim.fuel / HEADER_FUEL_MAX) * 100;
  const angleDeg = (sim.theta * 180) / Math.PI;
  const omegaDeg = (sim.omega * 180) / Math.PI;
  const useCatchSnapshot = outcome === 'LANDED' && sim.caught;

  sim.report = {
    outcome, // 'LANDED' | 'CRASHED'
    grade: outcome === 'LANDED' ? computeLandingGrade(sim) : null,
    causeCode,
    causeTitle,
    causeExplanation,
    padOffset: useCatchSnapshot ? sim.catchOffset : sim.pinX,
    vy: useCatchSnapshot ? sim.catchImpactVy : sim.vy,
    vx: sim.vx,
    angleDeg,
    omegaDeg,
    fuelPct,
    minTiles,
    zones: {
      nose: sim.zones.nose.tiles,
      belly: sim.zones.belly.tiles,
      flaps: sim.zones.flaps.tiles,
    },
    maxTemp: sim.maxTemp,
    maxG: sim.maxG,
    flightTime: sim.time,
    phaseAtEnd: PHASE_LABELS[sim.phase] || sim.phase,
    altitudeAtEnd: Math.max(0, sim.agl),
  };
}

function evaluateThermalFailure(sim) {
  const angleHint = `Ângulo de ataque final: ${sim.alphaDeg.toFixed(0)}° (janela segura: ${SAFE_AOA_MIN}°–${SAFE_AOA_MAX}°).`;
  if (sim.zones.nose.tiles <= 0) {
    sim.status = 'CRASHED';
    sim.audioEvents.push('rud');
    finalizeReport(
      sim,
      'CRASHED',
      'THERMAL_NOSE',
      'DESINTEGRAÇÃO TÉRMICA — NARIZ',
      `O escudo térmico do nariz perdeu todos os tiles durante a reentrada hipersônica. ${angleHint} Mergulhar de ponta reduz o arrasto e concentra o choque de plasma no cone dianteiro.`
    );
    return true;
  }
  if (sim.zones.belly.tiles <= 0) {
    sim.status = 'CRASHED';
    sim.audioEvents.push('rud');
    finalizeReport(
      sim,
      'CRASHED',
      'THERMAL_BELLY',
      'FALHA TÉRMICA — BARRIGA',
      `Os tiles principais da barriga se esgotaram sob o fluxo de plasma prolongado. ${angleHint} Mantenha a reentrada controlada para evitar superexposição térmica em alta velocidade.`
    );
    return true;
  }
  if (sim.dorsalTemp >= MAX_DORSAL_TEMP) {
    sim.status = 'CRASHED';
    sim.audioEvents.push('rud');
    finalizeReport(
      sim,
      'CRASHED',
      'THERMAL_DORSAL',
      'DERRETIMENTO DORSAL (AÇO EXPOSTO)',
      `O lado dorsal de aço inoxidável 304L (sem escudo térmico) ultrapassou ${MAX_DORSAL_TEMP}°C após exposição direta ao plasma. ${angleHint} Nunca deixe a barriga girar para longe do vento relativo em regime hipersônico.`
    );
    return true;
  }
  return false;
}

function updateMechazilla(sim, dt) {
  const mz = sim.mechazilla;
  const { pinX, pinY } = getCatchPinWorldPos(sim);
  sim.pinX = pinX;
  sim.pinY = pinY;

  if (sim.caught) {
    mz.armClose = 1;
    mz.state = 'CAUGHT';
    mz.armVy *= Math.pow(0.04, dt);
    mz.armY = clamp(mz.armY + mz.armVy * dt, ARM_MIN_Y - 2, ARM_MAX_Y);
    sim.pinToArmY = sim.pinY - mz.armY;
    return;
  }

  const thetaDeg = Math.abs((sim.theta * 180) / Math.PI);
  const trackingActive = (sim.enginesEverFired || sim.agl < 340) && Math.abs(sim.x) < 220;

  if (trackingActive) {
    if (!mz.trackingLocked) {
      const targetY = pinY > 135 ? ARM_NOMINAL_Y : clamp(pinY - 12, ARM_MIN_Y, ARM_MAX_Y);
      const desiredVy = clamp((targetY - mz.armY) * 1.35, -5.5, 5.5);
      mz.armVy += (desiredVy - mz.armVy) * Math.min(1, dt * 6);
      mz.armY = clamp(mz.armY + mz.armVy * dt, ARM_MIN_Y, ARM_MAX_Y);

      if (
        Math.abs(sim.x) < 16 &&
        pinY <= mz.armY + 16 &&
        pinY >= ARM_MIN_Y - 2 &&
        Math.abs(sim.theta) < 0.38
      ) {
        mz.trackingLocked = true;
      }
    } else {
      mz.armVy *= Math.pow(0.015, dt);
      mz.armY = clamp(mz.armY + mz.armVy * dt, ARM_MIN_Y, ARM_MAX_Y);
      if (pinY > mz.armY + 30 || Math.abs(sim.x) > 28) {
        mz.trackingLocked = false;
      }
    }
  } else {
    const desiredVy = clamp((ARM_NOMINAL_Y - mz.armY) * 0.8, -3.5, 3.5);
    mz.armVy += (desiredVy - mz.armVy) * Math.min(1, dt * 4);
    mz.armY = clamp(mz.armY + mz.armVy * dt, ARM_MIN_Y, ARM_MAX_Y);
    mz.trackingLocked = false;
  }

  let targetClose = 0;
  if (Math.abs(sim.x) < 16 && thetaDeg < 28 && pinY <= mz.armY + 44 && pinY >= mz.armY - 10) {
    if (Math.abs(sim.x) <= 12 && pinY <= mz.armY + 26) {
      targetClose = 1.0;
    } else {
      targetClose = clamp(1 - (pinY - (mz.armY + 10)) / 34, 0.25, 1.0);
    }
  }

  const closeStep = 1.15 * dt;
  if (mz.armClose < targetClose) {
    mz.armClose = Math.min(targetClose, mz.armClose + closeStep);
  } else if (mz.armClose > targetClose) {
    mz.armClose = Math.max(targetClose, mz.armClose - closeStep);
  }

  if (mz.armClose > 0.2) mz.state = 'CLOSING';
  else if (trackingActive) mz.state = 'TRACKING';
  else mz.state = 'IDLE';

  sim.pinToArmY = pinY - mz.armY;
}

function triggerRud(sim, causeCode, causeTitle, causeExplanation) {
  sim.status = 'CRASHED';
  sim.audioEvents.push('rud');
  finalizeReport(sim, 'CRASHED', causeCode, causeTitle, causeExplanation);
}

function evaluateCollisions(sim, prevPinY) {
  const mz = sim.mechazilla;
  const armY = mz.armY;
  const { pinX, pinY } = getCatchPinWorldPos(sim);
  sim.pinX = pinX;
  sim.pinY = pinY;
  sim.pinToArmY = pinY - armY;

  const vyAbs = Math.abs(sim.vy);
  const vxAbs = Math.abs(sim.vx);
  const angleAbs = Math.abs((sim.theta * 180) / Math.PI);
  const omegaAbs = Math.abs((sim.omega * 180) / Math.PI);

  // 1) Mastro da torre ([-31.5, -20.5] × [0, 142]) ou carro móvel ([-20.5, -13.5] × [armY-5.5, armY+5.5])
  const hitMast = obbIntersectsAABB(
    sim,
    TOWER_X - TOWER_HALF_W,
    TOWER_X + TOWER_HALF_W,
    0,
    TOWER_HEIGHT
  );
  const hitCarriage = obbIntersectsAABB(
    sim,
    CARRIAGE_MIN_X,
    CARRIAGE_MAX_X,
    armY - CARRIAGE_HALF_H,
    armY + CARRIAGE_HALF_H
  );
  if (hitMast || hitCarriage) {
    triggerRud(
      sim,
      'TOWER_COLLISION',
      'COLISÃO COM A TORRE MECHAZILLA',
      `A estrutura do Starship atingiu ${hitCarriage ? 'o carro móvel' : 'o mastro principal'} da torre (x = ${sim.x.toFixed(1)} m, y = ${sim.y.toFixed(1)} m). Cruze acima dos 142 m do mastro antes de descer no corredor aberto à direita.`
    );
    return;
  }

  // 2) Braços Mechazilla (x ∈ [-13.5, +12.5], y ∈ [armY - 1.8, armY + 1.8])
  const crossedArmPlane =
    prevPinY >= armY - 0.8 &&
    pinY <= armY + 1.2 &&
    pinX >= CARRIAGE_MAX_X &&
    pinX <= ARM_TIP_X;

  if (crossedArmPlane) {
    const offsetAbs = Math.abs(pinX);
    const okOffset = offsetAbs <= MAX_CATCH_OFFSET;
    const okVy = vyAbs <= MAX_CATCH_VY;
    const okVx = vxAbs <= MAX_CATCH_VX;
    const okAngle = angleAbs <= MAX_CATCH_ANGLE_DEG;
    const okOmega = omegaAbs <= MAX_CATCH_OMEGA_DEG;
    const okClosed = mz.armClose >= 0.55;

    if (okOffset && okVy && okVx && okAngle && okOmega && okClosed) {
      sim.caught = true;
      sim.catchImpactVy = sim.vy;
      sim.catchOffset = pinX;
      mz.armVy = sim.vy * 0.4;
      mz.armClose = 1;
      mz.state = 'CAUGHT';
      sim.vy = 0;
      sim.vx *= 0.45;
      sim.omega *= 0.35;
      sim.theta *= 0.85;
      sim.y = armY - CATCH_PIN_OFFSET * Math.cos(sim.theta);
      const locked = getCatchPinWorldPos(sim);
      sim.pinX = locked.pinX;
      sim.pinY = locked.pinY;
      sim.pinToArmY = locked.pinY - armY;
      sim.audioEvents.push('catch');
      return;
    }

    if (mz.armClose >= 0.35) {
      if (sim.fuelExhausted && !okVy) {
        triggerRud(
          sim,
          'FUEL_EXHAUSTED',
          'HEADER TANKS ESGOTADOS',
          `Os motores apagaram por falta de propelente antes do encaixe, fazendo os pinos atingirem os braços a ${vyAbs.toFixed(1)} m/s (máx ${MAX_CATCH_VY.toFixed(1)} m/s).`
        );
        return;
      }

      const reasons = [];
      if (!okOffset) reasons.push(`desvio lateral ${pinX.toFixed(1)} m (máx ±${MAX_CATCH_OFFSET.toFixed(1)} m)`);
      if (!okVy) reasons.push(`Vel V ${vyAbs.toFixed(1)} m/s (máx ${MAX_CATCH_VY.toFixed(1)} m/s)`);
      if (!okVx) reasons.push(`Vel H ${vxAbs.toFixed(1)} m/s (máx ${MAX_CATCH_VX.toFixed(1)} m/s)`);
      if (!okAngle) reasons.push(`inclinação ${angleAbs.toFixed(1)}° (máx ±${MAX_CATCH_ANGLE_DEG.toFixed(1)}°)`);
      if (!okOmega) reasons.push(`rotação ${omegaAbs.toFixed(1)}°/s (máx ${MAX_CATCH_OMEGA_DEG.toFixed(0)}°/s)`);
      if (!okClosed) reasons.push('braços ainda abertos no instante da passagem');

      triggerRud(
        sim,
        'ARM_COLLISION',
        'IMPACTO NOS BRAÇOS MECHAZILLA',
        `Os pinos atingiram os braços fora do envelope ultra-restrito: ${reasons.join(', ')}. Alinhe devagar e verticalizado sobre x = 0.`
      );
      return;
    }
  }

  // 2B) Impacto do casco/motores nos braços (sem capturar)
  const hitArms = obbIntersectsAABB(
    sim,
    CARRIAGE_MAX_X,
    ARM_TIP_X,
    armY - ARM_HALF_THICK,
    armY + ARM_HALF_THICK
  );
  if (hitArms) {
    const tiltedIntoArms = angleAbs > 18;
    const hitClosedSide = mz.armClose >= 0.72 && Math.abs(sim.x) > 6.5 && pinY > armY + 1.4;
    const hitFromBelow = pinY < armY - 3.5;

    if (tiltedIntoArms || hitClosedSide || hitFromBelow) {
      const detail = tiltedIntoArms
        ? `A nave entrou inclinada (${angleAbs.toFixed(1)}°) e o casco colidiu com os chopsticks.`
        : hitFromBelow
          ? 'Os pinos passaram da altura dos braços e o casco atingiu a estrutura por baixo.'
          : `O casco atingiu lateralmente os braços fechados em x = ${sim.x.toFixed(1)} m.`;
      triggerRud(sim, 'ARM_COLLISION', 'IMPACTO NOS BRAÇOS MECHAZILLA', detail);
      return;
    }
  }

  // 3) Mesa de Lançamento (OLM: [-10, +10] × [0, 22])
  if (obbIntersectsAABB(sim, -OLM_HALF_W, OLM_HALF_W, 0, OLM_HEIGHT)) {
    triggerRud(
      sim,
      'OLM_COLLISION',
      'COLISÃO COM A MESA OLM',
      `O Starship atravessou os braços e colidiu com a mesa de lançamento orbital (x = ${sim.x.toFixed(1)} m, y = ${sim.y.toFixed(1)} m). Sem pernas de pouso, a captura aérea nos pinos é obrigatória.`
    );
    return;
  }

  // 4) Solo / concreto — sem pernas de pouso é sempre RUD
  if (sim.agl <= 0) {
    sim.y = lowestHullOffset(sim.theta);
    sim.agl = 0;
    if (sim.fuelExhausted) {
      triggerRud(
        sim,
        'FUEL_EXHAUSTED',
        'HEADER TANKS ESGOTADOS',
        `Os motores apagaram por falta de propelente e a nave caiu no solo a ${vyAbs.toFixed(1)} m/s.`
      );
      return;
    }
    triggerRud(
      sim,
      'GROUND_CRASH',
      'IMPACTO NO SOLO — SEM PERNAS DE POUSO',
      `O Starship tocou o solo a ${sim.x.toFixed(1)} m da torre (${vyAbs.toFixed(1)} m/s). O veículo não possui pernas de pouso: o único pouso seguro é a captura aérea pelos braços da Mechazilla.`
    );
  }
}

function stepSub(sim, input, dt) {
  const pitchInput = clamp(Number(input.pitch) || 0, -1, 1);
  const targetThrottle = clamp(Number(input.throttle) || sim.throttle, MIN_THROTTLE, MAX_THROTTLE);
  sim.throttle = targetThrottle;

  if (input.activeEngines === 1 || input.activeEngines === 2 || input.activeEngines === 3) {
    sim.activeEngines = input.activeEngines;
  }

  const prevCommanded = sim.enginesCommanded;
  const wantIgnition = Boolean(input.enginesOn) && !sim.fuelExhausted;
  sim.enginesCommanded = wantIgnition;

  if (wantIgnition && !prevCommanded) {
    sim.enginesEverFired = true;
    sim.audioEvents.push('ignite');
  }

  // Spool-up / corte dos motores Raptor
  if (wantIgnition && sim.fuel > 0) {
    const prevSpool = sim.spool;
    sim.spool = Math.min(1, sim.spool + dt / SPOOL_TIME);
    sim.spooling = sim.spool < 0.96;
    if (prevSpool < 0.96 && sim.spool >= 0.96) {
      sim.audioEvents.push('spoolComplete');
    }
  } else {
    sim.spool = Math.max(0, sim.spool - dt / SHUTDOWN_TIME);
    sim.spooling = false;
  }

  // Atraso hidráulico dos 4 flaps diferenciais (0° = estendido / arrasto máx; 90° = recolhido)
  sim.lastPitchCmd = pitchInput;
  const flapAlpha = 1 - Math.exp(-dt / FLAP_LAG_TAU);
  if (input.flaps) {
    sim.flaps.fwdL += (clamp(Number(input.flaps.fwdL) ?? 45, 0, 90) - sim.flaps.fwdL) * flapAlpha;
    sim.flaps.fwdR += (clamp(Number(input.flaps.fwdR) ?? 45, 0, 90) - sim.flaps.fwdR) * flapAlpha;
    sim.flaps.aftL += (clamp(Number(input.flaps.aftL) ?? 45, 0, 90) - sim.flaps.aftL) * flapAlpha;
    sim.flaps.aftR += (clamp(Number(input.flaps.aftR) ?? 45, 0, 90) - sim.flaps.aftR) * flapAlpha;
  } else {
    const fwdTarget = clamp(45 + pitchInput * 45, 0, 90);
    const aftTarget = clamp(45 - pitchInput * 45, 0, 90);
    sim.flaps.fwdL += (fwdTarget - sim.flaps.fwdL) * flapAlpha;
    sim.flaps.fwdR += (fwdTarget - sim.flaps.fwdR) * flapAlpha;
    sim.flaps.aftL += (aftTarget - sim.flaps.aftL) * flapAlpha;
    sim.flaps.aftR += (aftTarget - sim.flaps.aftR) * flapAlpha;
  }
  const fwdExt = 1 - (sim.flaps.fwdL + sim.flaps.fwdR) / 180;
  const aftExt = 1 - (sim.flaps.aftL + sim.flaps.aftR) / 180;
  sim.flapDeflection = clamp(aftExt - fwdExt, -1, 1);

  // Gimbal TVC independente dos flaps (permite override assimétrico de flaps durante o flip)
  const gimbalCmd = input.gimbal !== undefined ? clamp(Number(input.gimbal) || 0, -1, 1) : pitchInput;
  const gimbalTarget = gimbalCmd * MAX_GIMBAL_RAD;
  const gimbalAlpha = 1 - Math.exp(-dt / GIMBAL_LAG_TAU);
  sim.gimbalAngle += (gimbalTarget - sim.gimbalAngle) * gimbalAlpha;

  // Modulação de Bank Angle (para controle de downrange hipersônico)
  const bankTarget = input.bankAngleDeg !== undefined ? clamp(Number(input.bankAngleDeg) || 0, -82, 82) : 0;
  const maxBankStep = 35 * dt;
  const bankDelta = bankTarget - sim.bankAngleDeg;
  sim.bankAngleDeg += clamp(bankDelta, -maxBankStep, maxBankStep);

  // Massa e inércia
  const mass = DRY_MASS + sim.fuel;
  const momentOfInertia = (1 / 12) * mass * 50 * 50;

  // Empuxo real e consumo dos Header Tanks
  let thrustForce = 0;
  if (sim.spool > 0.005 && sim.fuel > 0) {
    // Curva de rampa realista: ignição produz pouca força nos primeiros 40% do spool
    const spoolCurve = Math.pow(sim.spool, 1.35);
    const engineFraction = wantIgnition ? sim.throttle : Math.max(0.25, sim.throttle * 0.5);
    thrustForce = sim.activeEngines * RAPTOR_THRUST * engineFraction * spoolCurve;
    const fuelBurn = sim.activeEngines * RAPTOR_MDOT * engineFraction * spoolCurve * dt;
    sim.fuel = Math.max(0, sim.fuel - fuelBurn);
    if (sim.fuel <= 0) {
      sim.fuelExhausted = true;
      sim.enginesCommanded = false;
      sim.audioEvents.push('flameout');
    }
  }
  sim.effectiveThrust = thrustForce;

  // Ambiente e vento turbulento
  const altForAtmo = Math.max(0, sim.y);
  const rho = airDensity(altForAtmo);
  sim.density = rho;
  const aSound = speedOfSound(altForAtmo);
  const { windX, gustTorqueFactor, surfaceWindX } = sampleWind(
    sim.windField,
    altForAtmo,
    sim.time,
    sim.disableWind
  );
  sim.windX = windX;
  sim.surfaceWindX = surfaceWindX;

  // Velocidade relativa ao ar
  const rvx = sim.vx - windX;
  const rvy = sim.vy;
  const V = Math.hypot(rvx, rvy);
  sim.speed = Math.hypot(sim.vx, sim.vy);
  sim.mach = V / aSound;

  // Vetores do corpo: u = eixo nariz (+y quando θ=0); b = normal do escudo (+x quando θ=0)
  const ux = Math.sin(sim.theta);
  const uy = Math.cos(sim.theta);
  const bx = Math.cos(sim.theta);
  const by = -Math.sin(sim.theta);

  const relDotU = ux * rvx + uy * rvy;
  const relDotB = bx * rvx + by * rvy;
  const alphaRad = V > 0.5 ? Math.atan2(relDotB, relDotU) : Math.PI / 2;
  const alphaDeg = (alphaRad * 180) / Math.PI;
  sim.alphaDeg = alphaDeg;

  // Aerodinâmica (sustentação no plano vertical modulada por cos(bank))
  const aero = computeAeroCoefficients(alphaRad);
  const q = 0.5 * rho * V * V;
  sim.dynamicPressure = q;
  const Fd = q * REF_AREA * aero.cd;
  const Fl = q * REF_AREA * aero.cl * Math.cos((sim.bankAngleDeg * Math.PI) / 180);

  let axAero = 0;
  let ayAero = 0;
  let dragX = 0;
  let dragY = 0;
  let liftX = 0;
  let liftY = 0;
  if (V > 0.5) {
    const uxv = rvx / V;
    const uyv = rvy / V;
    // Arrasto oposto ao vento relativo; sustentação perpendicular (para cima/esquerda do vetor)
    const lx = -uyv;
    const ly = uxv;
    dragX = -Fd * uxv;
    dragY = -Fd * uyv;
    liftX = Fl * lx;
    liftY = Fl * ly;
    axAero = (dragX + liftX) / mass;
    ayAero = (dragY + liftY) / mass;
  }

  // Empuxo ao longo do eixo da nave inclinado pelo gimbal
  const thrustAxisAngle = sim.theta + sim.gimbalAngle * 0.25;
  const fxThrust = thrustForce * Math.sin(thrustAxisAngle);
  const fyThrust = thrustForce * Math.cos(thrustAxisAngle);

  sim.forces.dragX = dragX;
  sim.forces.dragY = dragY;
  sim.forces.liftX = liftX;
  sim.forces.liftY = liftY;
  sim.forces.thrustX = fxThrust;
  sim.forces.thrustY = fyThrust;

  const ax = axAero + fxThrust / mass;
  const ay = ayAero + fyThrust / mass - GRAVITY;

  // Força G sentida (excluindo gravidade em queda livre)
  const feltAx = axAero + fxThrust / mass;
  const feltAy = ayAero + fyThrust / mass;
  sim.gLoad = Math.hypot(feltAx, feltAy) / GRAVITY;
  if (sim.gLoad > sim.maxG) sim.maxG = sim.gLoad;

  // --- Torques de controle (100% manual, sem SAS) ---
  let torque = 0;

  // 1) Flaps aerodinâmicos (com atraso hidráulico e perda por burn-through)
  sim.flapAuthority = sim.zones.flaps.tiles >= 70
    ? 1.0
    : 0.65 + 0.35 * (sim.zones.flaps.tiles / 70);
  // Mesmo em q moderado/baixo, flaps dão torque suficiente mas com defasagem clara
  const qControlFactor = clamp(q / 1800, 0, 2.2);
  const flapTorqueMax = 9.2e6; // N·m em q nominal -> ~0.42 rad/s² de autoridade
  torque += sim.flapDeflection * flapTorqueMax * qControlFactor * sim.flapAuthority;

  // Torque assimétrico de flap derretido abaixo de 70%
  if (sim.zones.flaps.tiles < 70 && V > 120) {
    const damageRatio = (70 - sim.zones.flaps.tiles) / 70;
    torque += damageRatio * 2.4e6 * clamp(q / 2000, 0, 1.5);
  }

  // 2) RCS de gás frio (com blending contínuo se input.rcs for informado)
  sim.rcsActive = 0;
  if (sim.rcsFuel > 0) {
    if (input.rcs !== undefined) {
      const rcsCmd = clamp(Number(input.rcs) || 0, -1, 1);
      if (Math.abs(rcsCmd) > 0.02) {
        const rcsTorque = 8.4e6;
        torque += rcsCmd * rcsTorque;
        sim.rcsFuel = Math.max(0, sim.rcsFuel - (100 / RCS_BURN_TIME) * Math.abs(rcsCmd) * dt);
        sim.rcsActive = rcsCmd > 0 ? 1 : -1;
      }
    } else if (Math.abs(pitchInput) > 0.05) {
      const needRcs = q < 3800 || thrustForce < 100000;
      if (needRcs) {
        const rcsTorque = 8.4e6;
        torque += pitchInput * rcsTorque;
        sim.rcsFuel = Math.max(0, sim.rcsFuel - (100 / RCS_BURN_TIME) * Math.abs(pitchInput) * dt);
        sim.rcsActive = pitchInput > 0 ? 1 : -1;
      }
    }
  }

  // 3) Gimbal dos motores Raptor (brutal para executar o flip de 90° -> 0°)
  if (thrustForce > 1000) {
    // Braço de alavanca efetivo do motor ao centro de massa (~16.5 m)
    const gimbalTorque = thrustForce * Math.sin(sim.gimbalAngle) * 16.5;
    torque += gimbalTorque;
  }

  // 4) Perturbação de rajadas turbulentas
  if (!sim.disableWind && sim.agl > 12) {
    const gustStrength = clamp(q / 2400, 0.08, 1.25);
    torque += gustTorqueFactor * 2.1e6 * gustStrength;
  }

  // 5) Amortecimento aerodinâmico natural suave (não substitui SAS!)
  const aeroDamp = (1.6e6 + 5.2e6 * clamp(q / 2600, 0, 1.4)) * sim.omega;
  torque -= aeroDamp;

  // --- Modelo térmico por zonas (Nariz, Barriga, Flaps) + Aço dorsal ---
  const heatBase = V > 340 ? Math.sqrt(rho / RHO_0) * Math.pow(V / 1000, 3) : 0;
  sim.plasmaIntensity = clamp(heatBase * 2.15, 0, 1.5);
  if (sim.plasmaIntensity > sim.maxPlasma) sim.maxPlasma = sim.plasmaIntensity;

  const coolingRate = 48 + Math.min(90, V * 0.05);
  // Alvo de temperatura por zona em função do Ângulo de Ataque real
  const inSafeWindow = alphaDeg >= SAFE_AOA_MIN && alphaDeg <= SAFE_AOA_MAX;

  // Nariz: pico severo quando α < 54° (mergulho de ponta)
  const noseAngleFactor = alphaDeg < SAFE_AOA_MIN
    ? 1.0 + Math.pow((SAFE_AOA_MIN - Math.max(0, alphaDeg)) / 18, 1.45) * 1.5
    : 0.72;
  const noseFeedback = 1 + ((100 - sim.zones.nose.tiles) / 100) * 1.25;
  const noseTargetTemp = 260 + heatBase * 2220 * noseAngleFactor * noseFeedback * (aero.noseExposed > 0 ? 1 : 0.35);

  // Barriga: absorve o pico nominal dentro da janela segura (~1.210–1.290 °C)
  const bellyExposure = Math.max(0.18, aero.bellyExposed);
  const bellyFeedback = 1 + ((100 - sim.zones.belly.tiles) / 100) * 1.3;
  const bellyAnglePenalty = inSafeWindow ? 1.0 : 1.22;
  const bellyTargetTemp = 260 + heatBase * 2340 * bellyExposure * bellyAnglePenalty * bellyFeedback;

  // Flaps: sofrem quando α > 82° ou deflexão agressiva em velocidade hipersônica
  const flapAngleFactor = alphaDeg > SAFE_AOA_MAX
    ? 1.0 + Math.pow((alphaDeg - SAFE_AOA_MAX) / 16, 1.4) * 1.5
    : 0.68;
  const flapDeflectHeat = 1 + Math.abs(sim.flapDeflection) * 0.36;
  const flapFeedback = 1 + ((100 - sim.zones.flaps.tiles) / 100) * 1.25;
  const flapTargetTemp = 250 + heatBase * 2240 * flapAngleFactor * flapDeflectHeat * flapFeedback;

  // Dorsal (aço 304L nu!): crítico se a barriga virar de costas para o fluxo
  const dorsalExposed = alphaDeg < 15 || alphaDeg > 115 || aero.dorsalExposed > 0.15;
  const dorsalTargetTemp = dorsalExposed && heatBase > 0.04
    ? 220 + heatBase * 5200 * Math.max(0.6, aero.dorsalExposed)
    : 120 + heatBase * 420;

  const zoneUpdate = (key, target, wearScale) => {
    const z = sim.zones[key];
    const rate = target > z.temp ? 2.4 : 0.55;
    z.temp += (target - z.temp) * Math.min(1, rate * dt);
    if (z.temp > sim.maxTemp) sim.maxTemp = z.temp;

    if (z.temp > TILE_DAMAGE_TEMP && heatBase > 0.03) {
      const excess = (z.temp - TILE_DAMAGE_TEMP) / 280;
      const loss = excess * 18.5 * wearScale * dt;
      if (loss > 0.001) {
        const prevFloor = Math.floor(z.tiles / 2);
        z.tiles = Math.max(0, z.tiles - loss);
        if (Math.floor(z.tiles / 2) < prevFloor) {
          sim.tileEvents.push(key);
        }
      }
    } else if (z.temp > 1160 && heatBase > 0.18) {
      // Desgaste leve realista mesmo no regime nominal intenso
      z.tiles = Math.max(0, z.tiles - 0.14 * dt);
    }
  };

  zoneUpdate('nose', noseTargetTemp, 1.15);
  zoneUpdate('belly', bellyTargetTemp, 0.92);
  zoneUpdate('flaps', flapTargetTemp, 1.25);

  const dorsalRate = dorsalTargetTemp > sim.dorsalTemp ? 2.9 : 0.4;
  sim.dorsalTemp += (dorsalTargetTemp - sim.dorsalTemp) * Math.min(1, dorsalRate * dt);
  if (sim.dorsalTemp > sim.maxTemp) sim.maxTemp = sim.dorsalTemp;
  void coolingRate;

  // Integração cinemática (se já está travado nos braços da Mechazilla e sem TWR > 1, amortece e aguarda SECO)
  if (sim.caught) {
    const twr = thrustForce / (mass * GRAVITY);
    if (sim.enginesCommanded && twr > 1.02 && sim.spool > 0.25 && sim.settleTimer > 0.12) {
      // Arrancou para cima por manter os motores comandados ligados após a trava!
      sim.caught = false;
      sim.mechazilla.state = 'CLOSING';
      sim.settleTimer = 0;
      sim.everLeftAfterTouch = true;
    } else {
      updateMechazilla(sim, dt);
      sim.settleTimer += dt;
      sim.vx *= Math.pow(0.08, dt);
      sim.omega *= Math.pow(0.05, dt);
      sim.theta *= Math.pow(0.1, dt);
      sim.y = sim.mechazilla.armY - CATCH_PIN_OFFSET * Math.cos(sim.theta);
      const locked = getCatchPinWorldPos(sim);
      sim.pinX = locked.pinX;
      sim.pinY = locked.pinY;
      sim.pinToArmY = locked.pinY - sim.mechazilla.armY;
      sim.agl = Math.max(0, sim.y - lowestHullOffset(sim.theta));
      sim.vy = 0;

      if (sim.spool < 0.05 || sim.settleTimer >= SETTLE_TIME) {
        if (sim.spool > 0.25 && twr > 0.92) {
          // Segurou motor ligado tempo demais após o encaixe -> RUD nos braços
          triggerRud(
            sim,
            'ENGINE_NOT_CUT',
            'MOTORES NÃO CORTADOS NA CAPTURA',
            'Com TWR próximo ou acima de 1,0 nos braços, manter os motores Raptor ligados sobrecarrega a estrutura dos chopsticks e causa ejeção ou tombamento. Acione o corte (SECO) ao travar nos pinos.'
          );
          return;
        }
        sim.status = 'LANDED';
        finalizeReport(
          sim,
          'LANDED',
          'MECHAZILLA_CATCH',
          'CAPTURA CONFIRMADA NA MECHAZILLA',
          `Reentrada, belly flop, manobra de flip e captura aérea concluídos manualmente nos braços da Mechazilla a ${Math.abs(sim.catchOffset).toFixed(1)} m do centro.`
        );
      }
      return;
    }
  }

  const prevPinY = sim.pinY;

  sim.vx += ax * dt;
  sim.vy += ay * dt;
  sim.x += sim.vx * dt;
  sim.y += sim.vy * dt;

  const angAccel = torque / momentOfInertia;
  sim.omega += angAccel * dt;
  sim.omega = clamp(sim.omega, -3.2, 3.2);
  sim.theta = normalizeAngleRad(sim.theta + sim.omega * dt);

  const hullBottom = lowestHullOffset(sim.theta);
  sim.agl = sim.y - hullBottom;

  // Atualiza rastreamento vertical e fechamento automático dos braços Mechazilla
  updateMechazilla(sim, dt);

  // Vapor / neblina do dilúvio da OLM quando Raptors sopram perto da torre
  sim.groundDustRate = sim.agl < 130 && thrustForce > 50000
    ? clamp((1 - sim.agl / 130) * (thrustForce / RAPTOR_THRUST), 0, 2.5)
    : 0;

  // Atualiza tempo e fase
  sim.time += dt;
  sim.phase = computeFlightPhase(sim);

  // Falha térmica em voo
  if (evaluateThermalFailure(sim)) {
    return;
  }

  // Colisão física completa: Torre, Braços (ou captura), OLM e Solo sem pernas
  evaluateCollisions(sim, prevPinY);
}

export function stepSimulation(sim, input, dt) {
  if (sim.status !== 'FLYING') {
    sim.groundDustRate = 0;
    return sim;
  }

  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  const subSteps = sim.y < 220 ? 4 : 1;
  const h = safeDt / subSteps;

  sim.warnings.length = 0;

  for (let i = 0; i < subSteps; i += 1) {
    if (sim.status !== 'FLYING') break;
    stepSub(sim, input, h);
  }

  // Alertas de cabine para o HUD
  if (sim.status === 'FLYING') {
    const fuelPct = (sim.fuel / HEADER_FUEL_MAX) * 100;
    if (sim.plasmaIntensity > 0.25) {
      if (sim.alphaDeg < SAFE_AOA_MIN - 2) {
        pushWarning(sim.warnings, 'NARIZ SUPERAQUECENDO — PUXE ↺');
      } else if (sim.alphaDeg > SAFE_AOA_MAX + 2) {
        pushWarning(sim.warnings, 'FLAPS SUPERAQUECENDO — EMPURRE ↻');
      }
    }
    if (sim.zones.flaps.tiles < 70) {
      pushWarning(sim.warnings, 'BURN-THROUGH NOS FLAPS — AUTORIDADE REDUZIDA');
    }
    if (sim.dorsalTemp > 750) {
      pushWarning(sim.warnings, 'CALOR CRÍTICO NO AÇO DORSAL');
    }
    if (sim.fuelExhausted) {
      pushWarning(sim.warnings, 'HEADER TANKS ESGOTADOS');
    } else if (fuelPct < 22 && sim.enginesEverFired) {
      pushWarning(sim.warnings, 'COMBUSTÍVEL CRÍTICO (< 22%)');
    }
    if (!sim.enginesEverFired && sim.agl <= 680 && sim.agl > 220) {
      pushWarning(sim.warnings, 'JANELA DE FLIP — ACIONE OS 3 RAPTORS');
    }
  }

  return sim;
}

export function getFlightStateSummary(sim) {
  return {
    phaseLabel: PHASE_LABELS[sim.phase] || sim.phase,
    angleDeg: (sim.theta * 180) / Math.PI,
    fuelPct: (sim.fuel / HEADER_FUEL_MAX) * 100,
    minTiles: Math.min(sim.zones.nose.tiles, sim.zones.belly.tiles, sim.zones.flaps.tiles),
  };
}
