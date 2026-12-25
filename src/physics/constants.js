// Constantes físicas calibradas do Starship (descida orbital condensada 1:1 contínua)

export const GRAVITY = 9.81;
export const RHO_0 = 1.225;
export const SCALE_HEIGHT = 2200; // atmosfera condensada para ~75-95s de voo real

export const SHIP_HEIGHT = 50;
export const SHIP_WIDTH = 9;
export const SHIP_HALF_H = 25;
export const SHIP_HALF_W = 4.5;
export const CATCH_PIN_OFFSET = 11.0; // m acima do CM (36 m acima da saia dos motores, 14 m abaixo do nariz)
export const DIST_BASE_TO_PINS = SHIP_HALF_H + CATCH_PIN_OFFSET; // 36 m (base dos motores aos pinos de captura)
export const REF_AREA = 330; // m² (área efetiva projetada no belly flop)

export const DRY_MASS = 104000; // kg
export const HEADER_FUEL_MAX = 15000; // kg (orçamento crítico)
export const RAPTOR_THRUST = 2750000; // N por motor Raptor 3 (~280 tf)
export const RAPTOR_ISP = 330; // s
export const RAPTOR_MDOT = RAPTOR_THRUST / (RAPTOR_ISP * GRAVITY); // ~849 kg/s a 100%

export const MIN_THROTTLE = 0.25; // estrangulamento real de 25% do Raptor 3 central (permite hover T/W=1 em ~39%)
export const MAX_THROTTLE = 1.00;
export const SPOOL_TIME = 0.60; // s de atraso de ignição TEA-TEB
export const SHUTDOWN_TIME = 0.08; // s de corte rápido SECO

export const FLAP_LAG_TAU = 0.32; // s atraso hidráulico dos flaps
export const GIMBAL_LAG_TAU = 0.12; // s resposta hidráulica do gimbal
export const MAX_GIMBAL_RAD = (15 * Math.PI) / 180;
export const RCS_BURN_TIME = 18.0; // s de disparo contínuo de gás frio

// Torre Mechazilla (à esquerda de x = 0) e Mesa de Lançamento (OLM)
export const TOWER_X = -26; // centro do mastro
export const TOWER_HALF_W = 5.5; // mastro sólido: x ∈ [-31.5, -20.5]
export const TOWER_HEIGHT = 142;

export const CARRIAGE_MIN_X = -20.5;
export const CARRIAGE_MAX_X = -13.5;
export const CARRIAGE_HALF_H = 5.5;

export const ARM_TIP_X = 12.5;
export const ARM_HALF_THICK = 1.8;
export const ARM_MIN_Y = 65;
export const ARM_MAX_Y = 115;
export const ARM_NOMINAL_Y = 92;

export const OLM_HALF_W = 10; // x ∈ [-10, +10]
export const OLM_HEIGHT = 22; // y ∈ [0, 22]

// Estado inicial da reentrada (alinhado com o close da tela inicial)
export const INITIAL_X = -44730;
export const INITIAL_Y = 11800;
export const INITIAL_VX = 1850;
export const INITIAL_VY = -250;
export const INITIAL_THETA = (30 * Math.PI) / 180; // AoA inicial ~68° (nariz 60° acima do horizonte)

// Janela térmica nominal de Ângulo de Ataque (graus)
export const SAFE_AOA_MIN = 56;
export const SAFE_AOA_MAX = 80;
export const MAX_DORSAL_TEMP = 1450; // °C (fuselagem de aço 304L sem tiles)
export const TILE_DAMAGE_TEMP = 1340; // °C (início de perda de tiles)

// Envelope ultra-restrito de captura nos braços Mechazilla
export const MAX_CATCH_OFFSET = 4.5; // m
export const MAX_CATCH_VY = 3.0; // m/s
export const MAX_CATCH_VX = 1.5; // m/s
export const MAX_CATCH_ANGLE_DEG = 4.0; // °
export const MAX_CATCH_OMEGA_DEG = 10.0; // °/s
export const SETTLE_TIME = 0.8; // s de amortecimento hidráulico nos braços

export const DEMO_SEED = 207; // semente canônica determinística do Modo Demonstração (vento realista reproduzível)

export const FIXED_DT = 1 / 60;
export const PHASE_LABELS = {
  REENTRY: 'REENTRADA',
  BELLY_FLOP: 'BELLY FLOP',
  FLIP: 'MANOBRA FLIP',
  LANDING: 'CAPTURA FINAL',
};
