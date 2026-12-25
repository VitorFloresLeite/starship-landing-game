import {
  FIXED_DT,
  GRAVITY,
  DRY_MASS,
  RAPTOR_THRUST,
  MIN_THROTTLE,
  ARM_NOMINAL_Y,
  TOWER_HEIGHT,
  CATCH_PIN_OFFSET,
  DIST_BASE_TO_PINS,
} from './constants.js';
import { airDensity, computeAeroCoefficients } from './atmosphere.js';
import { stepSimulation } from './simulation.js';

// =============================================================================
// BLOCO DE CONFIGURAÇÃO GNC (todos os ganhos, limites, offsets e geometria)
// =============================================================================
export const GNC_CONFIG = {
  geom: {
    distBaseToPins: DIST_BASE_TO_PINS, // m (saia dos motores -> pinos de captura = 36 m)
    catchPinOffset: CATCH_PIN_OFFSET, // m (CM -> pinos de captura = +11 m)
    towerTopY: TOWER_HEIGHT, // m (topo da torre Mechazilla = 142 m)
    towerClearanceX: -8.0, // m (fronteira oeste p/ exigir altitude > topo da torre)
    towerClearanceY: 192.0, // m (altitude mínima do CM ao cruzar sobre a torre de 142 m)
  },

  reentry: {
    interfaceMinAlt: 11200, // m (entrada em 1_REENTRY_INTERFACE no cenário do jogo; também cobre 120 km)
    qBlendMin: 1200, // Pa (abaixo: 100% RCS)
    qBlendMax: 11800, // Pa (acima: 100% Flaps)
    qGlideEntry: 11200, // Pa (estabilizou q -> libera transição 1 -> 2)
    aoaTargetDeg: 67.0, // ° (alvo nominal de escudo térmico à frente)
    glideAoAMinDeg: 61.0, // ° (limite inferior da janela térmica segura 56°–80°)
    glideAoAMaxDeg: 70.0, // ° (limite superior em regime hipersônico)
    maxBankDeg: 76.0, // ° (ângulo máximo de bank p/ dissipar sustentação vertical se longo)
    bankGainPerMeter: 0.032, // °/m (sensibilidade do bank ao erro de downrange)
    bankReversalDeadbandM: 350, // m (banda morta para reversão de sinal do bank)
  },

  aeroPid: {
    qRefPa: 5000, // Pa (pressão dinâmica de referência dos ganhos nominais)
    qMinPa: 1200, // Pa (piso de divisão p/ Gain Scheduling)
    gainScaleMin: 0.42, // clamp inferior inversamente proporcional a q
    gainScaleMax: 1.85, // clamp superior inversamente proporcional a q
    kp: 0.082, // 1/° (ganho proporcional base)
    ki: 0.008, // 1/(°·s) (compensação de deslocamento do CoM / vento persistente)
    kd: 0.105, // 1/(°/s) (amortecimento angular base)
    intMax: 0.35, // clamp anti-windup do integrador
  },

  transonic: {
    machHigh: 5.0, // Mach (entrada em 3_TRANSONIC_TRANSITION)
    machLow: 0.8, // Mach (saída p/ 4_SUBSONIC_BELLY_FLOP)
    aoaStartDeg: 65.0, // ° (AoA em Mach 5.0)
    aoaEndDeg: 85.0, // ° (AoA em Mach 0.8, compensando migração do CoP)
  },

  bellyFlop: {
    trimDeg: 45.0, // ° (trim neutro dos 4 flaps: 0° estendido, 90° recolhido)
    authDeg: 45.0, // ° (excursão máxima da mixagem diferencial)
    safetyOffsetX: -152.0, // m (corredor lateral de segurança 100–300 m a oeste da torre)
    windOffsetGain: 2.2, // s (compensa deriva de vento de superfície no ponto de flip)
    maxHorizVx: 24.0, // m/s (limite de velocidade horizontal rumo ao offset)
    kpPos: 0.24, // (m/s)/m (erro de posição -> velocidade alvo mais firme)
    vxErrToAoADeg: 1.75, // °/(m/s) (pequena inclinação p/ direcionar vetor de arrasto)
    minAoADeg: 64.0, // ° (pitch ~ +26° máx)
    maxAoADeg: 114.0, // ° (pitch ~ -24° máx)
    kiPitch: 0.14, // integrador leve de pitch p/ compensar migração de CoM
    intMax: 0.30, // clamp anti-windup
  },

  flip: {
    netThrustMargin: 0.75, // fator reservado de margem para o PID no cálculo de a_net
    tFlipSec: 3.15, // s (tempo característico de rotação completa)
    hHoverM: 52.0, // m (reserva adicional acima do catch no cálculo dinâmico de h_ign)
    minBaseAltM: 445.0, // m (piso de segurança de altitude da base na ignição p/ cruzar torre)
    maxBaseAltM: 530.0, // m (teto econômico p/ preservar Header Tanks)
    flipThrottle: 0.39, // ~2.8–3.0g com 3 Raptors (próximo do pico ~2.5g do Ship 42)
    dampStartPitchHorizDeg: 18.0, // ° acima do horizonte p/ iniciar frenagem angular antecipada
    overshootMinDeg: 10.0, // ° além da vertical (inclinado contra vx)
    overshootMaxDeg: 19.0, // ° máximo de overshoot controlado
    exitPitchHorizDeg: 75.0, // ° (gatilho mínimo de atitude 5 -> 6)
    exitMaxOmegaDegS: 32.0, // °/s (só sai do flip após amortecer bem a rotação!)
    flapStowPitchHorizDeg: 55.0, // ° (recolhe os 4 flaps p/ 90° antes de gerar overshoot aerodinâmico > 22°)
    kp: 4.5, // 1/rad (autoridade TVC na rotação)
    kd: 4.8, // 1/(rad/s) (amortecimento derivativo forte p/ travar em -10°..-19°)
  },

  landingBurn: {
    cutoffRatio1Engine: 0.85, // desliga externos (3 -> 1 central) abaixo de 85% de 1 Raptor
    maxTiltHighDeg: 22.0, // ° acima de 150 m
    maxTiltMidDeg: 10.0, // ° entre 60 m e 150 m
    maxTiltLowDeg: 2.4, // ° abaixo de 60 m
    kpPosLat: 0.18, // (m/s)/m (cascata externa: erro lateral -> velocidade alvo)
    maxLatVxHigh: 23.0, // m/s (limite de velocidade lateral acima de 150 m)
    maxLatVxMid: 8.0, // m/s (limite de velocidade lateral entre 60–150 m)
    aLatBrakeBudget: 1.30, // m/s² (envelope conservador p/ desacelerar antes dos braços)
    kpVelLat: 1.25, // (m/s²)/(m/s) (cascata intermediária: amortecimento crítico sem bang-bang)
    kpLat: 0.225, // (m/s²)/m (ganho efetivo equivalente de referência)
    kdLat: 1.25, // (m/s²)/(m/s) (amortecimento efetivo equivalente)
    windFeedGain: -0.055, // feed-forward do vento de superfície
    vertCurveGain: 4.5, // fator da curva v_z = -sqrt(h * g_curve) (economiza Header Tank)
    kpVert: 1.8, // (m/s²)/(m/s) (malha de velocidade vertical)
    kpTvc: 6.2, // 1/rad (malha interna de atitude -> gimbal)
    kdTvc: 4.6, // 1/(rad/s)
  },

  hoverCatch: {
    entryHToArmM: 40.0, // m (gatilho de entrada 6 -> 7: altitude <= h_arms + 40 m)
    entryMaxVy: 11.0, // m/s (gatilho de entrada 6 -> 7: v_z baixa)
    finalBandM: 4.5, // m (faixa final econômica de descida suave < 1 m/s)
    catchDescentMin: 0.68, // m/s (taxa mínima de assentamento nos braços)
    catchDescentMax: 0.94, // m/s (estritamente abaixo de 1.0 m/s nos últimos metros)
    maxCatchTiltDeg: 2.0, // ° (vertical pura 0° ± 2° na captura)
    minArmCloseToSettle: 0.62, // aguarda fechamento automático dos braços antes de baixar
    kpLat: 0.34, // (m/s²)/m (alinhamento fino sobre x = 0)
    kdLat: 1.75, // (m/s²)/(m/s)
    windFeedGain: -0.065, // compensação direta de rajadas rentes à torre
    kpVert: 2.5, // (m/s²)/(m/s)
    kpTvc: 6.2, // 1/rad
    kdTvc: 3.9, // 1/(rad/s)
  },
};

export const GNC_STATES = {
  REENTRY_INTERFACE: '1_REENTRY_INTERFACE',
  HYPERSONIC_GLIDE: '2_HYPERSONIC_GLIDE',
  TRANSONIC_TRANSITION: '3_TRANSONIC_TRANSITION',
  SUBSONIC_BELLY_FLOP: '4_SUBSONIC_BELLY_FLOP',
  IGNITION_AND_FLIP: '5_IGNITION_AND_FLIP',
  LANDING_BURN: '6_LANDING_BURN',
  HOVER_AND_CATCH: '7_HOVER_AND_CATCH',
};

const STATE_STEP_NUMBER = {
  [GNC_STATES.REENTRY_INTERFACE]: 1,
  [GNC_STATES.HYPERSONIC_GLIDE]: 2,
  [GNC_STATES.TRANSONIC_TRANSITION]: 3,
  [GNC_STATES.SUBSONIC_BELLY_FLOP]: 4,
  [GNC_STATES.IGNITION_AND_FLIP]: 5,
  [GNC_STATES.LANDING_BURN]: 6,
  [GNC_STATES.HOVER_AND_CATCH]: 7,
};

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad) {
  return (rad * 180) / Math.PI;
}

function desiredThetaForAlpha(sim, alphaDeg) {
  const rvx = sim.vx - sim.windX;
  const rvy = sim.vy;
  const fpa = Math.atan2(rvy, rvx);
  return Math.PI / 2 - fpa - degToRad(alphaDeg);
}

// =============================================================================
// FUNÇÕES GNC EXPORTADAS (testáveis isoladamente)
// =============================================================================

/**
 * Mixagem dos 4 flaps como freios aerodinâmicos diferenciais.
 * Convenção: 0° = totalmente estendido (arrasto máximo), 90° = recolhido (arrasto mínimo).
 * uPitch > 0 => comando de PITCH-UP (ancora nariz com flaps dianteiros em 0° e libera cauda em 90°).
 */
export function mixFourFlaps(
  uPitch,
  uRoll = 0,
  uYaw = 0,
  trim = GNC_CONFIG.bellyFlop.trimDeg,
  auth = GNC_CONFIG.bellyFlop.authDeg
) {
  return {
    fwdL: clamp(trim + auth * (-uPitch - uRoll - uYaw), 0, 90),
    fwdR: clamp(trim + auth * (-uPitch + uRoll + uYaw), 0, 90),
    aftL: clamp(trim + auth * (+uPitch - uRoll + uYaw), 0, 90),
    aftR: clamp(trim + auth * (+uPitch + uRoll - uYaw), 0, 90),
  };
}

/**
 * Escalonamento inversamente proporcional à pressão dinâmica q (Gain Scheduling).
 */
export function computeAeroGainScale(q) {
  const cfg = GNC_CONFIG.aeroPid;
  return clamp(cfg.qRefPa / Math.max(cfg.qMinPa, q), cfg.gainScaleMin, cfg.gainScaleMax);
}

/**
 * Transferência gradual de autoridade de controle: RCS (q baixo) -> Flaps (q alto).
 */
export function computeRcsFlapBlend(q) {
  const cfg = GNC_CONFIG.reentry;
  const flapWeight = clamp((q - cfg.qBlendMin) / (cfg.qBlendMax - cfg.qBlendMin), 0, 1);
  return { rcsWeight: 1 - flapWeight, flapWeight };
}

/**
 * Altitude dinâmica de ignição recalculada a cada tick:
 * h_ign = h_target_catch + v_z² / (2·a_net) + |v_z|·t_flip + h_hover
 */
export function computeDynamicIgnitionAltitude(sim, armY = ARM_NOMINAL_Y) {
  const mass = DRY_MASS + sim.fuel;
  const hTargetCatch = armY - GNC_CONFIG.geom.distBaseToPins;
  const aNet = Math.max(
    6.0,
    (GNC_CONFIG.flip.netThrustMargin * 3 * RAPTOR_THRUST) / mass - GRAVITY
  );
  const vz = Math.abs(Math.min(0, sim.vy));
  const raw = hTargetCatch + (vz * vz) / (2 * aNet) + vz * GNC_CONFIG.flip.tFlipSec + GNC_CONFIG.flip.hHoverM;
  return clamp(raw, GNC_CONFIG.flip.minBaseAltM, GNC_CONFIG.flip.maxBaseAltM);
}

/**
 * Determina automaticamente o estado inicial da FSM a partir da cinemática atual
 * (suporta início em 120 km / Mach 25, 11,8 km / Mach 6,2 ou já no belly flop).
 */
export function determineInitialState(sim) {
  const armY = sim.mechazilla ? sim.mechazilla.armY : ARM_NOMINAL_Y;
  const hToArm = sim.pinY - armY;
  const flipPitchUpDeg = 90 - radToDeg(sim.theta);

  if (sim.y >= GNC_CONFIG.reentry.interfaceMinAlt && sim.mach >= GNC_CONFIG.transonic.machHigh) {
    return GNC_STATES.REENTRY_INTERFACE;
  }
  if (sim.mach >= GNC_CONFIG.transonic.machHigh) {
    return GNC_STATES.HYPERSONIC_GLIDE;
  }
  if (sim.mach >= GNC_CONFIG.transonic.machLow) {
    return GNC_STATES.TRANSONIC_TRANSITION;
  }
  if (!sim.enginesEverFired) {
    return GNC_STATES.SUBSONIC_BELLY_FLOP;
  }
  if (flipPitchUpDeg < GNC_CONFIG.flip.exitPitchHorizDeg) {
    return GNC_STATES.IGNITION_AND_FLIP;
  }
  if (hToArm > GNC_CONFIG.hoverCatch.entryHToArmM || Math.abs(sim.vy) > GNC_CONFIG.hoverCatch.entryMaxVy) {
    return GNC_STATES.LANDING_BURN;
  }
  return GNC_STATES.HOVER_AND_CATCH;
}

export function createAutopilot(sim = null) {
  const initialState = sim ? determineInitialState(sim) : GNC_STATES.REENTRY_INTERFACE;
  return {
    state: initialState,
    initializedFromSim: Boolean(sim),
    visitedStates: [initialState],

    // Compatibilidade com flags lidas externamente (renderer / demo / testes)
    flipped: initialState === GNC_STATES.IGNITION_AND_FLIP ||
      initialState === GNC_STATES.LANDING_BURN ||
      initialState === GNC_STATES.HOVER_AND_CATCH,
    flipDone: initialState === GNC_STATES.LANDING_BURN ||
      initialState === GNC_STATES.HOVER_AND_CATCH,
    stagedDownToOne: initialState === GNC_STATES.HOVER_AND_CATCH,

    // Memórias do controlador
    aeroIntegral: 0,
    bellyIntegral: 0,
    bankSign: 1,
    bankAngleDeg: 0,
    lastBankReversalX: null,
    flapsStowed: false,
    cachedRangeErrM: 0,
    cachedTargetAlpha: GNC_CONFIG.reentry.aoaTargetDeg,
    stepCount: 0,

    // Telemetria exposta p/ painel didático
    lastTargetAlpha: GNC_CONFIG.reentry.aoaTargetDeg,
    lastTargetThetaDeg: 30,
    lastSafetyOffsetX: GNC_CONFIG.bellyFlop.safetyOffsetX,
    lastIgnitionAlt: GNC_CONFIG.flip.minBaseAltM,
    lastGainScale: 1,
    lastBlendRcs: 1,
    lastFlaps: { fwdL: 45, fwdR: 45, aftL: 45, aftR: 45 },
  };
}

function transitionState(ap, nextState) {
  if (ap.state === nextState) return;
  ap.state = nextState;
  if (!ap.visitedStates.includes(nextState)) {
    ap.visitedStates.push(nextState);
  }
  if (nextState === GNC_STATES.IGNITION_AND_FLIP) {
    ap.flipped = true;
    ap.flipDone = false;
  } else if (nextState === GNC_STATES.LANDING_BURN) {
    ap.flipped = true;
    ap.flipDone = true;
  } else if (nextState === GNC_STATES.HOVER_AND_CATCH) {
    ap.flipped = true;
    ap.flipDone = true;
    ap.stagedDownToOne = true;
    ap.flapsStowed = true;
  }
}

// Preditor balístico rápido para estimar alcance horizontal (downrange) até y = 520 m
function predictArrivalX(sim, alphaReentryDeg, bankAngleDeg = 0) {
  let x = sim.x;
  let y = sim.y;
  let vx = sim.vx;
  let vy = sim.vy;
  const mass = DRY_MASS + sim.fuel;
  const cosBank = Math.cos(degToRad(bankAngleDeg));
  const dt = 0.5;
  for (let i = 0; i < 240 && y > 520; i += 1) {
    const rho = airDensity(y);
    const rvx = vx - sim.windX * (y < 4500 ? 0.5 : 0.15);
    const V = Math.hypot(rvx, vy);
    const aDeg = y > 3800 ? alphaReentryDeg : 90;
    const { cd, cl } = computeAeroCoefficients(degToRad(aDeg));
    const q = 0.5 * rho * V * V;
    const Fd = q * 330 * cd;
    const Fl = q * 330 * cl * (y > 3800 ? cosBank : 1);
    const uxv = rvx / Math.max(1, V);
    const uyv = vy / Math.max(1, V);
    vx += ((-Fd * uxv + Fl * -uyv) / mass) * dt;
    vy += ((-Fd * uyv + Fl * uxv) / mass - GRAVITY) * dt;
    x += vx * dt;
    y += vy * dt;
  }
  return x;
}

function computeAeroAttitudeCommand(ap, sim, targetThetaRad, integralKey, kiScale = 1) {
  const errRad = targetThetaRad - sim.theta;
  const errDeg = radToDeg(errRad);
  const omegaDeg = radToDeg(sim.omega);

  const gainScale = computeAeroGainScale(sim.dynamicPressure);
  ap.lastGainScale = gainScale;

  const cfg = GNC_CONFIG.aeroPid;
  const intMax = integralKey === 'bellyIntegral' ? GNC_CONFIG.bellyFlop.intMax : cfg.intMax;
  // Integrador pequeno para compensar migração de CoM / vento persistente
  ap[integralKey] = clamp(ap[integralKey] + errDeg * cfg.ki * kiScale * FIXED_DT, -intMax, intMax);

  // Convenção: errDeg < 0 (nariz precisa subir) => uPitch > 0 (flaps fwd abrem p/ 0°, aft fecham p/ 90°)
  const uPitch = clamp(
    (-errDeg * cfg.kp - ap[integralKey] + omegaDeg * cfg.kd) * gainScale,
    -1,
    1
  );
  // Sinal compatível com o torque direto do simulador (pitch/rcs positivos => rotação horária / nariz desce)
  const pitchCw = -uPitch;
  return { uPitch, pitchCw, gainScale };
}

function stowedFlaps() {
  return { fwdL: 90, fwdR: 90, aftL: 90, aftR: 90 };
}

// =============================================================================
// PASSO PRINCIPAL DA FSM (7 ESTADOS)
// =============================================================================
export function computeAutopilotStep(ap, sim) {
  if (!ap.initializedFromSim) {
    ap.initializedFromSim = true;
    const init = determineInitialState(sim);
    ap.state = init;
    ap.visitedStates = [init];
    ap.flipped = init === GNC_STATES.IGNITION_AND_FLIP ||
      init === GNC_STATES.LANDING_BURN ||
      init === GNC_STATES.HOVER_AND_CATCH;
    ap.flipDone = init === GNC_STATES.LANDING_BURN || init === GNC_STATES.HOVER_AND_CATCH;
    ap.stagedDownToOne = init === GNC_STATES.HOVER_AND_CATCH;
  }

  const thDeg = radToDeg(sim.theta);
  const flipPitchUpDeg = 90 - thDeg; // 0° no belly flop (+90°), 90° na vertical (0°), 109° em overshoot (-19°)
  const armY = sim.mechazilla ? sim.mechazilla.armY : ARM_NOMINAL_Y;
  const hToArm = sim.pinY - armY;
  const baseAlt = sim.agl;
  const safetyOffsetX = GNC_CONFIG.bellyFlop.safetyOffsetX - sim.surfaceWindX * GNC_CONFIG.bellyFlop.windOffsetGain;
  ap.lastSafetyOffsetX = safetyOffsetX;

  const hIgn = computeDynamicIgnitionAltitude(sim, armY);
  ap.lastIgnitionAlt = hIgn;

  let pitch = 0;
  let gimbal = 0;
  let rcs = 0;
  let bankAngleDeg = 0;
  let flaps = stowedFlaps();
  let throttle = MIN_THROTTLE;
  let enginesOn = false;
  let activeEngines = 3;

  // ---------------------------------------------------------------------------
  // TRANSIÇÕES CINEMÁTICAS DA FSM
  // ---------------------------------------------------------------------------
  if (ap.state === GNC_STATES.REENTRY_INTERFACE) {
    if (sim.dynamicPressure >= GNC_CONFIG.reentry.qGlideEntry || sim.y < GNC_CONFIG.reentry.interfaceMinAlt) {
      transitionState(ap, GNC_STATES.HYPERSONIC_GLIDE);
    }
    if (sim.mach < GNC_CONFIG.transonic.machHigh) {
      transitionState(ap, GNC_STATES.TRANSONIC_TRANSITION);
    }
  } else if (ap.state === GNC_STATES.HYPERSONIC_GLIDE) {
    if (sim.mach < GNC_CONFIG.transonic.machHigh) {
      transitionState(ap, GNC_STATES.TRANSONIC_TRANSITION);
    }
  } else if (ap.state === GNC_STATES.TRANSONIC_TRANSITION) {
    if (sim.mach < GNC_CONFIG.transonic.machLow) {
      transitionState(ap, GNC_STATES.SUBSONIC_BELLY_FLOP);
    }
  } else if (ap.state === GNC_STATES.SUBSONIC_BELLY_FLOP) {
    if (baseAlt <= hIgn && sim.vy < -24) {
      transitionState(ap, GNC_STATES.IGNITION_AND_FLIP);
    }
  } else if (ap.state === GNC_STATES.IGNITION_AND_FLIP) {
    // Sai do flip após atingir >= 75° acima do horizonte E amortecer rotação (suporta overshoot negativo)
    const omegaDegAbs = Math.abs(radToDeg(sim.omega));
    const uprightEnough =
      flipPitchUpDeg >= GNC_CONFIG.flip.exitPitchHorizDeg &&
      (omegaDegAbs <= GNC_CONFIG.flip.exitMaxOmegaDegS ||
        (thDeg <= -6 && sim.omega >= -0.35) ||
        sim.vy > -26);
    if (uprightEnough) {
      transitionState(ap, GNC_STATES.LANDING_BURN);
    }
  } else if (ap.state === GNC_STATES.LANDING_BURN) {
    const alignedForCatch = Math.abs(sim.pinX) <= 3.6 && Math.abs(sim.vx) <= 2.2;
    if (
      hToArm <= GNC_CONFIG.hoverCatch.entryHToArmM &&
      Math.abs(sim.vy) <= GNC_CONFIG.hoverCatch.entryMaxVy &&
      sim.x >= GNC_CONFIG.geom.towerClearanceX - 2 &&
      (alignedForCatch || hToArm <= 16)
    ) {
      transitionState(ap, GNC_STATES.HOVER_AND_CATCH);
    }
  }

  // ---------------------------------------------------------------------------
  // LEIS DE CONTROLE POR ESTADO
  // ---------------------------------------------------------------------------
  switch (ap.state) {
    case GNC_STATES.REENTRY_INTERFACE: {
      // Estado 1: Estabilizar escudo térmico à frente (AoA 60°–70°) com blending linear RCS -> Flaps
      const { rcsWeight, flapWeight } = computeRcsFlapBlend(sim.dynamicPressure);
      ap.lastBlendRcs = rcsWeight;

      const targetAlpha = GNC_CONFIG.reentry.aoaTargetDeg;
      ap.lastTargetAlpha = targetAlpha;
      const tgtTheta = desiredThetaForAlpha(sim, targetAlpha);
      ap.lastTargetThetaDeg = radToDeg(tgtTheta);

      const { uPitch, pitchCw } = computeAeroAttitudeCommand(ap, sim, tgtTheta, 'aeroIntegral', 0.5);
      flaps = mixFourFlaps(uPitch * flapWeight, 0, 0);
      rcs = pitchCw * rcsWeight;
      pitch = pitchCw;
      gimbal = 0;
      bankAngleDeg = 0;
      break;
    }

    case GNC_STATES.HYPERSONIC_GLIDE: {
      // Estado 2: AoA travado em 61°–70°; modulação e reversões de bank controlam alcance
      const { rcsWeight, flapWeight } = computeRcsFlapBlend(sim.dynamicPressure);
      ap.lastBlendRcs = rcsWeight;

      if (ap.stepCount % 12 === 0) {
        const predX = predictArrivalX(sim, GNC_CONFIG.reentry.aoaTargetDeg, 0);
        ap.cachedRangeErrM = predX - safetyOffsetX;
        ap.cachedTargetAlpha = clamp(
          GNC_CONFIG.reentry.aoaTargetDeg + ap.cachedRangeErrM * 0.004,
          GNC_CONFIG.reentry.glideAoAMinDeg,
          GNC_CONFIG.reentry.glideAoAMaxDeg
        );
      }

      // Se curto (rangeErr < 0): bank ~ 0°. Se longo (rangeErr > 0): aumenta bank até 76° e faz reversões
      if (ap.cachedRangeErrM > 0) {
        const rawBank = clamp(
          ap.cachedRangeErrM * GNC_CONFIG.reentry.bankGainPerMeter,
          0,
          GNC_CONFIG.reentry.maxBankDeg
        );
        if (
          ap.lastBankReversalX === null ||
          Math.abs(sim.x - ap.lastBankReversalX) > GNC_CONFIG.reentry.bankReversalDeadbandM * 12
        ) {
          ap.bankSign *= -1;
          ap.lastBankReversalX = sim.x;
        }
        bankAngleDeg = rawBank * ap.bankSign;
      } else {
        bankAngleDeg = 0;
      }
      ap.bankAngleDeg = bankAngleDeg;

      const targetAlpha = ap.cachedTargetAlpha;
      ap.lastTargetAlpha = targetAlpha;
      const tgtTheta = desiredThetaForAlpha(sim, targetAlpha);
      ap.lastTargetThetaDeg = radToDeg(tgtTheta);

      const { uPitch, pitchCw } = computeAeroAttitudeCommand(ap, sim, tgtTheta, 'aeroIntegral', 0.8);
      flaps = mixFourFlaps(uPitch * flapWeight, 0, 0);
      rcs = pitchCw * rcsWeight * 0.6;
      pitch = pitchCw;
      break;
    }

    case GNC_STATES.TRANSONIC_TRANSITION: {
      // Estado 3: Rampa suave de AoA 65° -> 85° de Mach 5.0 até Mach 0.8 com Gain Scheduling
      const { rcsWeight, flapWeight } = computeRcsFlapBlend(sim.dynamicPressure);
      ap.lastBlendRcs = rcsWeight;

      const machFrac = clamp(
        (GNC_CONFIG.transonic.machHigh - sim.mach) /
          (GNC_CONFIG.transonic.machHigh - GNC_CONFIG.transonic.machLow),
        0,
        1
      );
      const nominalRamp =
        GNC_CONFIG.transonic.aoaStartDeg +
        machFrac * (GNC_CONFIG.transonic.aoaEndDeg - GNC_CONFIG.transonic.aoaStartDeg);

      // Correção de downrange dentro da janela térmica segura (prioriza alcance quando curto)
      if (ap.stepCount % 15 === 0) {
        const predX = predictArrivalX(sim, clamp(nominalRamp, 60, 74), 0);
        ap.cachedRangeErrM = predX - safetyOffsetX;
      }
      const rangeBiasDeg = clamp(ap.cachedRangeErrM * 0.0045, -18, 8);
      const maxTransonicAoA = sim.y > 4200 && ap.cachedRangeErrM < -150 ? 69 : 86;
      const targetAlpha = clamp(nominalRamp + rangeBiasDeg, 58.5, maxTransonicAoA);

      if (sim.mach > 1.3 && ap.cachedRangeErrM > 350) {
        bankAngleDeg = clamp(ap.cachedRangeErrM * 0.018, 0, 58) * ap.bankSign;
      } else {
        bankAngleDeg = 0;
      }
      ap.bankAngleDeg = bankAngleDeg;

      ap.lastTargetAlpha = targetAlpha;
      const tgtTheta = desiredThetaForAlpha(sim, targetAlpha);
      ap.lastTargetThetaDeg = radToDeg(tgtTheta);

      const { uPitch, pitchCw } = computeAeroAttitudeCommand(ap, sim, tgtTheta, 'aeroIntegral', 0.9);
      flaps = mixFourFlaps(uPitch * Math.max(0.45, flapWeight), 0, 0);
      rcs = pitchCw * rcsWeight * 0.5;
      pitch = pitchCw;
      break;
    }

    case GNC_STATES.SUBSONIC_BELLY_FLOP: {
      // Estado 4: Queda plana (~90 m/s terminal) mirando o CORREDOR DE SEGURANÇA (nunca a torre!)
      ap.lastBlendRcs = 0;
      ap.bankAngleDeg = 0;

      const distToOffset = safetyOffsetX - sim.x;
      // Permite manter planeio para a frente se ainda estiver longe a oeste do corredor de offset
      const maxVx = distToOffset > 250 ? 68 : GNC_CONFIG.bellyFlop.maxHorizVx;
      const targetVx = clamp(
        distToOffset * GNC_CONFIG.bellyFlop.kpPos,
        -GNC_CONFIG.bellyFlop.maxHorizVx,
        maxVx
      );
      const vxErr = targetVx - sim.vx;
      const localMaxAoA = distToOffset > 280 ? 84 : GNC_CONFIG.bellyFlop.maxAoADeg;
      const targetAlpha = clamp(
        90 - vxErr * GNC_CONFIG.bellyFlop.vxErrToAoADeg,
        GNC_CONFIG.bellyFlop.minAoADeg,
        localMaxAoA
      );

      ap.lastTargetAlpha = targetAlpha;
      const tgtTheta = desiredThetaForAlpha(sim, targetAlpha);
      ap.lastTargetThetaDeg = radToDeg(tgtTheta);

      const { uPitch, pitchCw } = computeAeroAttitudeCommand(
        ap,
        sim,
        tgtTheta,
        'bellyIntegral',
        GNC_CONFIG.bellyFlop.kiPitch / GNC_CONFIG.aeroPid.ki
      );
      flaps = mixFourFlaps(uPitch, 0, 0, GNC_CONFIG.bellyFlop.trimDeg, GNC_CONFIG.bellyFlop.authDeg);
      // Pequeno auxílio de RCS apenas se pressão dinâmica cair muito em rajada
      rcs = sim.dynamicPressure < 2200 ? pitchCw * 0.35 : 0;
      pitch = pitchCw;
      break;
    }

    case GNC_STATES.IGNITION_AND_FLIP: {
      // Estado 5: 3 Raptors centrais (TVC máx.) + Override assimétrico de flaps (fwd=0°, aft=90°)
      activeEngines = 3;
      enginesOn = true;
      throttle = GNC_CONFIG.flip.flipThrottle;
      ap.lastBlendRcs = 0;

      // Overshoot controlado de 10°–19° além da vertical (mais inclinado contra vx se mais perto da torre)
      const desiredOvershootDeg = clamp(
        19.0 - Math.max(0, Math.abs(sim.x) - 165) * 0.11 + Math.max(0, sim.vx) * 0.12,
        GNC_CONFIG.flip.overshootMinDeg,
        GNC_CONFIG.flip.overshootMaxDeg
      );
      const flipTargetTheta = -degToRad(desiredOvershootDeg);
      ap.lastTargetThetaDeg = radToDeg(flipTargetTheta);

      // Torque TVC com sinal validado de pêndulo invertido: err = target - theta
      const errRad = flipTargetTheta - sim.theta;
      if (flipPitchUpDeg < GNC_CONFIG.flip.dampStartPitchHorizDeg) {
        // Giro máximo de pitch-up antes da zona de amortecimento antecipado
        gimbal = clamp(errRad * GNC_CONFIG.flip.kp - sim.omega * 0.9, -1, 1);
      } else {
        // Amortecimento antecipado forte (Kd alto) para travar no overshoot desejado
        gimbal = clamp(errRad * GNC_CONFIG.flip.kp - sim.omega * GNC_CONFIG.flip.kd, -1, 1);
      }

      // Override dos flaps: dianteiros 0° (âncora nariz), traseiros 90° (libera cauda)
      // Recolhe todos p/ 90° assim que pitch >= 75° evitando arrasto parasita e colisão
      if (flipPitchUpDeg >= GNC_CONFIG.flip.flapStowPitchHorizDeg) {
        ap.flapsStowed = true;
        flaps = stowedFlaps();
      } else {
        flaps = { fwdL: 0, fwdR: 0, aftL: 90, aftR: 90 };
      }
      pitch = gimbal;
      break;
    }

    case GNC_STATES.LANDING_BURN: {
      // Estado 6: Controlador em Cascata (Posição -> Aceleração -> Inclinação/Empuxo -> Gimbal/Throttle)
      flaps = stowedFlaps();
      ap.flapsStowed = true;
      ap.lastBlendRcs = 0;

      const mass = DRY_MASS + sim.fuel;
      const pinErrX = sim.pinX;
      const cfg = GNC_CONFIG.landingBurn;

      // Prioridade lateral: zerar erro horizontal ACIMA do topo da torre (142 m + 25 m meia-altura + margem)
      const clearanceActive = sim.x < GNC_CONFIG.geom.towerClearanceX && sim.y < GNC_CONFIG.geom.towerClearanceY;
      let targetVy;
      if (clearanceActive) {
        targetVy = sim.y < 176 ? 3.5 : sim.y < 182 ? 0.5 : -1.5;
      } else {
        const distVert = Math.max(0, hToArm - 10);
        targetVy = -Math.max(2.4, Math.sqrt(distVert * cfg.vertCurveGain));
      }

      const cosT = Math.max(0.70, Math.cos(sim.theta));
      const aVertCmd = (GRAVITY + (targetVy - sim.vy) * cfg.kpVert) / cosT;
      const fReq = Math.max(0, mass * aVertCmd);

      // Corte escalonado 3 -> 1 Raptor central quando F_req < 85% de 1 motor
      if (!ap.stagedDownToOne && fReq < cfg.cutoffRatio1Engine * RAPTOR_THRUST && Math.abs(thDeg) < 26 && sim.vy > -38) {
        ap.stagedDownToOne = true;
      }
      activeEngines = ap.stagedDownToOne ? 1 : 3;
      const maxThrust = activeEngines * RAPTOR_THRUST;

      // Limite progressivo de inclinação: ~22° (>150m), ~10° (60–150m), ~2.4° (<60m)
      const maxTiltDeg = hToArm > 150
        ? cfg.maxTiltHighDeg
        : hToArm > 60
          ? cfg.maxTiltMidDeg
          : cfg.maxTiltLowDeg;
      const maxTiltRad = degToRad(maxTiltDeg);

      // Cascata real: Erro de posição -> Velocidade alvo (limitada!) -> Aceleração alvo -> Tilt
      const aThrustEst = Math.max(9.81, sim.effectiveThrust > 100000 ? sim.effectiveThrust / mass : 14.0);
      const brakeVxCap = Math.sqrt(2 * cfg.aLatBrakeBudget * Math.abs(pinErrX));
      const maxLatVx = Math.min(
        hToArm > 150 ? cfg.maxLatVxHigh : cfg.maxLatVxMid,
        brakeVxCap
      );
      const targetVx = clamp(-pinErrX * cfg.kpPosLat, -maxLatVx, maxLatVx);
      const axCmd = (targetVx - sim.vx) * cfg.kpVelLat + cfg.windFeedGain * sim.surfaceWindX;
      const targetTheta = clamp(Math.asin(clamp(axCmd / aThrustEst, -0.5, 0.5)), -maxTiltRad, maxTiltRad);
      ap.lastTargetThetaDeg = radToDeg(targetTheta);

      // Malha interna TVC (sinal validado do pêndulo invertido)
      gimbal = clamp((targetTheta - sim.theta) * cfg.kpTvc - sim.omega * cfg.kdTvc, -1, 1);
      pitch = gimbal;

      const thrNeeded = fReq / maxThrust;
      enginesOn = true;
      throttle = clamp(thrNeeded, MIN_THROTTLE, 1.0);
      break;
    }

    case GNC_STATES.HOVER_AND_CATCH: {
      // Estado 7: 1 Raptor central (25%–100%), vertical pura (0° ± 2°), descida < 1 m/s e SECO na captura
      flaps = stowedFlaps();
      ap.flapsStowed = true;
      activeEngines = 1;
      ap.lastBlendRcs = 0;

      if (sim.caught) {
        // Corte imediato do motor no contato/captura nos pinos!
        enginesOn = false;
        throttle = MIN_THROTTLE;
        gimbal = 0;
        pitch = 0;
        rcs = 0;
        ap.lastTargetThetaDeg = 0;
        break;
      }

      const mass = DRY_MASS + sim.fuel;
      const cfg = GNC_CONFIG.hoverCatch;
      const armClose = sim.mechazilla ? sim.mechazilla.armClose : 0;

      const maxTiltRad = degToRad(cfg.maxCatchTiltDeg);
      const axCmd = -cfg.kpLat * sim.pinX - cfg.kdLat * sim.vx + cfg.windFeedGain * sim.surfaceWindX;
      const aThrustEst = Math.max(9.0, sim.effectiveThrust > 100000 ? sim.effectiveThrust / mass : 10.0);
      const targetTheta =
        hToArm < 3.0 && Math.abs(sim.vx) < 0.35 && Math.abs(sim.pinX) < 0.8
          ? 0
          : clamp(Math.asin(clamp(axCmd / aThrustEst, -0.25, 0.25)), -maxTiltRad, maxTiltRad);
      ap.lastTargetThetaDeg = radToDeg(targetTheta);

      // RCS de roll/estabilização fina alinhado aos braços (em 2D auxilia amortecimento final de atitude)
      gimbal = clamp((targetTheta - sim.theta) * cfg.kpTvc - sim.omega * cfg.kdTvc, -1, 1);
      rcs = clamp((targetTheta - sim.theta) * 1.4 - sim.omega * 0.9, -0.5, 0.5);
      pitch = gimbal;

      // Descida suave < 1.0 m/s nos últimos 15 m até travar os pinos nos braços fechados
      let targetVy;
      if (hToArm <= 3.5 && armClose < cfg.minArmCloseToSettle) {
        // Aguarda fechamento automático dos braços mantendo hover
        targetVy = 0.0;
      } else if (hToArm <= cfg.finalBandM) {
        const frac = clamp(hToArm / cfg.finalBandM, 0, 1);
        targetVy = -(cfg.catchDescentMin + frac * (cfg.catchDescentMax - cfg.catchDescentMin));
      } else {
        targetVy = -Math.max(cfg.catchDescentMax, Math.sqrt(Math.max(0, hToArm - cfg.finalBandM) * 2.4));
      }

      const cosT = Math.max(0.85, Math.cos(sim.theta));
      const aVertCmd = (GRAVITY + (targetVy - sim.vy) * cfg.kpVert) / cosT;
      enginesOn = true;
      throttle = clamp((mass * aVertCmd) / RAPTOR_THRUST, MIN_THROTTLE, 1.0);
      break;
    }

    default:
      break;
  }

  ap.lastFlaps = { ...flaps };
  ap.stepCount += 1;

  return {
    pitch,
    gimbal,
    rcs,
    bankAngleDeg,
    flaps,
    throttle,
    enginesOn,
    activeEngines,
  };
}

// =============================================================================
// NARRAÇÃO DIDÁTICA EM 7 ESTADOS (MODO DEMONSTRAÇÃO)
// =============================================================================
export function getAutopilotNarration(ap, sim, cmd) {
  const stepNum = STATE_STEP_NUMBER[ap.state] || 1;
  const totalSteps = 7;

  if (sim.status === 'LANDED') {
    return {
      stepNum: 7,
      totalSteps,
      stageKey: 'LANDING',
      fsmState: ap.state,
      title: '7 · CAPTURA CONFIRMADA NA MECHAZILLA',
      doing: `Pinos assentados nos braços e SECO acionado a ${Math.abs(sim.catchOffset).toFixed(2)} m do centro (Vy ${Math.abs(sim.catchImpactVy).toFixed(2)} m/s).`,
      why: 'O Raptor central estrangulado a 25% permite hover suave (< 1 m/s) sobre os pinos dianteiros e corte instantâneo na trava sem empurrar o foguete.',
    };
  }

  switch (ap.state) {
    case GNC_STATES.REENTRY_INTERFACE:
      return {
        stepNum,
        totalSteps,
        stageKey: 'REENTRY',
        fsmState: ap.state,
        title: '1 · REENTRADA (BLENDING RCS → FLAPS)',
        doing: `AoA ${Math.round(ap.lastTargetAlpha)}°, q = ${Math.round(sim.dynamicPressure)} Pa, autoridade RCS ${Math.round(ap.lastBlendRcs * 100)}%.`,
        why: 'Em atmosfera rarefeita os flaps quase não geram torque; o sistema transfere o controle linearmente do RCS para os 4 flaps conforme q aumenta.',
      };
    case GNC_STATES.HYPERSONIC_GLIDE:
      return {
        stepNum,
        totalSteps,
        stageKey: 'REENTRY',
        fsmState: ap.state,
        title: '2 · PLANEIO HIPERSÔNICO (BANK)',
        doing: `AoA travado em ${Math.round(ap.lastTargetAlpha)}°, bank ${Math.round(ap.bankAngleDeg)}° (Mach ${sim.mach.toFixed(1)}).`,
        why: 'Reduzir o bank maximiza a sustentação para ganhar alcance; inclinar até ~76° com reversões dissipa energia lateral sem sair da janela térmica.',
      };
    case GNC_STATES.TRANSONIC_TRANSITION:
      return {
        stepNum,
        totalSteps,
        stageKey: 'REENTRY',
        fsmState: ap.state,
        title: '3 · TRANSIÇÃO TRANSÔNICA (GAIN SCHED.)',
        doing: `Rampa AoA → ${Math.round(ap.lastTargetAlpha)}° (Mach ${sim.mach.toFixed(2)}), escala PID ${ap.lastGainScale.toFixed(2)}×.`,
        why: 'Entre Mach 5 e 0,8 o Centro de Pressão migra; escalonar os ganhos inversamente à pressão dinâmica evita oscilações.',
      };
    case GNC_STATES.SUBSONIC_BELLY_FLOP:
      return {
        stepNum,
        totalSteps,
        stageKey: 'BELLY_FLOP',
        fsmState: ap.state,
        title: '4 · BELLY FLOP (4 FLAPS DIFERENCIAIS)',
        doing: `Mirando offset ${Math.round(ap.lastSafetyOffsetX)} m (fwd ${Math.round(ap.lastFlaps.fwdL)}° / aft ${Math.round(ap.lastFlaps.aftL)}°), h_ign ${Math.round(ap.lastIgnitionAlt)} m.`,
        why: 'Nunca miramos na torre antes da ignição. Os 4 flaps operam como freios diferenciais (0° aberto, 90° recolhido) com integrador leve para o CoM.',
      };
    case GNC_STATES.IGNITION_AND_FLIP:
      return {
        stepNum,
        totalSteps,
        stageKey: 'FLIP',
        fsmState: ap.state,
        title: '5 · IGNIÇÃO E FLIP (OVERSHOOT)',
        doing: `3 Raptors a ${Math.round(cmd.throttle * 100)}% com TVC; flaps fwd ${Math.round(ap.lastFlaps.fwdL)}° / aft ${Math.round(ap.lastFlaps.aftL)}°.`,
        why: 'Torque máximo de pitch-up seguido de frenagem derivativa antecipada e overshoot controlado (10°–18°) para matar a velocidade horizontal rumo à torre.',
      };
    case GNC_STATES.LANDING_BURN:
      return {
        stepNum,
        totalSteps,
        stageKey: 'LANDING',
        fsmState: ap.state,
        title: `6 · QUEIMA DE POUSO (${cmd.activeEngines} RAPTOR${cmd.activeEngines > 1 ? 'S' : ''})`,
        doing: `Flaps recolhidos (90°), empuxo ${Math.round(cmd.throttle * 100)}%, Δalt pinos ${Math.max(0, sim.pinToArmY).toFixed(0)} m, erro ${Math.abs(sim.pinX).toFixed(1)} m.`,
        why: 'Controlador em cascata zera o erro lateral acima do topo da torre (142 m) e desliga motores externos (3 → 1) quando o empuxo cai abaixo de 85% de 1 Raptor.',
      };
    case GNC_STATES.HOVER_AND_CATCH:
    default:
      return {
        stepNum: 7,
        totalSteps,
        stageKey: 'LANDING',
        fsmState: ap.state,
        title: '7 · HOVER E CAPTURA (1 RAPTOR)',
        doing: sim.caught
          ? 'Pinos encaixados — SECO imediato!'
          : `1 motor a ${Math.round(cmd.throttle * 100)}%, pinos Δalt ${sim.pinToArmY.toFixed(1)} m, Vy ${sim.vy.toFixed(2)} m/s.`,
        why: 'A referência final são os pinos de captura (+11 m acima do CM). Descida controlada < 1 m/s com vertical pura (0° ± 2°) até travar nos chopsticks.',
      };
  }
}

export function fastForwardToStage(sim, ap, stage) {
  if (stage === 'REENTRY') {
    const lastCmd = computeAutopilotStep(createAutopilot(sim), sim);
    return { sim, ap, lastCmd };
  }
  let lastCmd = computeAutopilotStep(createAutopilot(sim), sim);
  const maxSteps = 60 * 160;
  for (let i = 0; i < maxSteps && sim.status === 'FLYING'; i += 1) {
    const cmd = computeAutopilotStep(ap, sim);
    lastCmd = cmd;
    stepSimulation(sim, cmd, FIXED_DT);
    if (stage === 'BELLY_FLOP' && ap.state === GNC_STATES.SUBSONIC_BELLY_FLOP) break;
    if (stage === 'FLIP' && sim.agl <= ap.lastIgnitionAlt + 110) break;
    if (stage === 'LANDING' && ap.state === GNC_STATES.LANDING_BURN && sim.y <= 280) break;
  }
  sim.tileEvents.length = 0;
  sim.audioEvents.length = 0;
  return { sim, ap, lastCmd };
}
