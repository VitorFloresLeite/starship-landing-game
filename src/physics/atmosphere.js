import { RHO_0, SCALE_HEIGHT } from './constants.js';

// PRNG determinístico Mulberry32 para perfis de vento reprodutíveis e testes
function mulberry32(seed) {
  let state = (seed >>> 0) || 0x1a2b3c4d;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function airDensity(altitude) {
  const y = Math.max(0, altitude);
  return RHO_0 * Math.exp(-y / SCALE_HEIGHT);
}

export function speedOfSound(altitude) {
  const y = Math.max(0, Math.min(14000, altitude));
  // Queda realista de ~340 m/s ao nível do mar até ~295 m/s na estratosfera
  return 340.3 - (y / 14000) * 45.3;
}

export function createWindField(seed = Math.floor(Math.random() * 1e9)) {
  const rand = mulberry32(seed);
  const jetBase = (rand() * 2 - 1) * 14;
  const jetPhase = rand() * Math.PI * 2;
  const cloudBase = (rand() * 2 - 1) * 11;
  const cloudPhase = rand() * Math.PI * 2;
  const surfaceBase = (rand() * 2 - 1) * 6.5;
  const surfacePhase = rand() * Math.PI * 2;
  const gustFreq1 = 0.22 + rand() * 0.25;
  const gustFreq2 = 0.65 + rand() * 0.55;
  const gustAmp = 2.6 + rand() * 3.8;

  return {
    seed,
    jetBase,
    jetPhase,
    cloudBase,
    cloudPhase,
    surfaceBase,
    surfacePhase,
    gustFreq1,
    gustFreq2,
    gustAmp,
  };
}

function gaussianLayer(alt, center, width) {
  const d = (alt - center) / width;
  return Math.exp(-(d * d));
}

export function sampleWind(windField, altitude, time, disabled = false) {
  if (disabled || !windField) {
    return { windX: 0, gustTorqueFactor: 0, surfaceWindX: 0 };
  }
  const y = Math.max(0, altitude);
  const jet = gaussianLayer(y, 4100, 1450) * windField.jetBase;
  const cloud = gaussianLayer(y, 1650, 720) * windField.cloudBase;
  const surfaceWeight = Math.exp(-y / 580);
  const surface = surfaceWeight * windField.surfaceBase;

  const wave1 = Math.sin(time * windField.gustFreq1 + windField.jetPhase);
  const wave2 = Math.sin(time * windField.gustFreq2 + windField.cloudPhase);
  const wave3 = Math.cos(time * 0.41 + windField.surfacePhase + y * 0.0022);
  const gust = (wave1 * 0.48 + wave2 * 0.34 + wave3 * 0.18) * windField.gustAmp * (0.45 + 0.55 * (1 - Math.exp(-y / 700)));

  // Rajada súbita mais curta em camadas médias/baixas
  const squallRaw = Math.sin(time * 0.19 + windField.surfacePhase) * Math.sin(time * 0.93 + windField.jetPhase);
  const squall = Math.max(0, squallRaw - 0.35) * 9.5 * (windField.jetBase >= 0 ? 1 : -1) * (0.35 + 0.65 * Math.exp(-y / 2600));

  const windX = jet + cloud + surface + gust + squall;
  const gustTorqueFactor = (wave2 * 0.55 + squall * 0.08 + wave3 * 0.35);
  const surfaceWindX = windField.surfaceBase + Math.sin(time * 0.38 + windField.surfacePhase) * 1.9;

  return { windX, gustTorqueFactor, surfaceWindX };
}

export function computeAeroCoefficients(alphaRad) {
  const sinA = Math.sin(alphaRad);
  const cosA = Math.cos(alphaRad);
  const absSin = Math.abs(sinA);
  const absCos = Math.abs(cosA);

  // Cilindro longo em escoamento cruzado: baixo arrasto de ponta, alto arrasto de barriga
  const cd = 0.45 * absCos + 1.24 * Math.pow(absSin, 1.5);
  // Sustentação positiva em 0 < α < 90° (planagem), negativa em 90° < α < 180° (frenagem)
  const cl = 0.36 * Math.sin(2 * alphaRad);

  return {
    cd,
    cl,
    bellyExposed: Math.max(0, sinA),
    dorsalExposed: Math.max(0, -sinA),
    noseExposed: Math.max(0, cosA),
    tailExposed: Math.max(0, -cosA),
  };
}
