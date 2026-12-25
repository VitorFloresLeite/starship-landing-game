import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIXED_DT,
  DEMO_SEED,
  DRY_MASS,
  HEADER_FUEL_MAX,
  RAPTOR_THRUST,
  MIN_THROTTLE,
  GRAVITY,
  CATCH_PIN_OFFSET,
  DIST_BASE_TO_PINS,
  ARM_NOMINAL_Y,
  MAX_CATCH_OFFSET,
  TOWER_X,
  TOWER_HALF_W,
  TOWER_HEIGHT,
  ARM_TIP_X,
} from '../src/physics/constants.js';
import { createSimulation, stepSimulation } from '../src/physics/simulation.js';
import {
  GNC_STATES,
  GNC_CONFIG,
  mixFourFlaps,
  computeAeroGainScale,
  computeRcsFlapBlend,
  computeDynamicIgnitionAltitude,
  determineInitialState,
  createAutopilot,
  computeAutopilotStep,
  fastForwardToStage,
} from '../src/physics/autopilot.js';
import { computeSafeCamera, enforceShipInFrame } from '../src/render/renderer.js';

function pitchController(sim, targetThetaRad) {
  const err = targetThetaRad - sim.theta;
  const cmd = err * 2.8 - sim.omega * 2.2;
  return Math.max(-1, Math.min(1, cmd));
}

function desiredThetaForAlpha(sim, alphaDeg) {
  const fpa = Math.atan2(sim.vy, sim.vx);
  return Math.PI / 2 - fpa - (alphaDeg * Math.PI) / 180;
}

test('Reentrada nominal (68° -> 90°, sem vento) chega sobre a zona da Mechazilla (~x=0) em 65-105s com tiles intactos', () => {
  const sim = createSimulation({ disableWind: true, seed: 42 });
  let reachedFlipAlt = false;

  for (let i = 0; i < 60 * 140 && sim.status === 'FLYING'; i += 1) {
    const targetAlpha = sim.y > 3800 ? 68 : 90;
    const tgtTheta = desiredThetaForAlpha(sim, targetAlpha);
    const pitch = pitchController(sim, tgtTheta);
    stepSimulation(sim, { pitch, throttle: 0.75, enginesOn: false, activeEngines: 3 }, FIXED_DT);

    if (sim.y <= 550) {
      reachedFlipAlt = true;
      break;
    }
  }

  assert.equal(sim.status, 'FLYING', `Nave deveria estar voando em 550m, mas ficou: ${sim.status} (${sim.report?.causeCode})`);
  assert.ok(reachedFlipAlt, 'Deveria atingir altitude de flip (550m)');
  assert.ok(sim.time >= 65 && sim.time <= 105, `Tempo inesperado: ${sim.time.toFixed(1)}s`);
  assert.ok(Math.abs(sim.x) <= 800, `Deriva excessiva da torre: x=${sim.x.toFixed(1)}m`);
  assert.ok(sim.maxG >= 3.5 && sim.maxG <= 9.0, `Pico de G inesperado: ${sim.maxG.toFixed(2)}G`);
  assert.ok(sim.zones.nose.tiles > 70, `Nariz danificado demais no nominal: ${sim.zones.nose.tiles.toFixed(1)}%`);
  assert.ok(sim.zones.belly.tiles > 70, `Barriga danificada demais no nominal: ${sim.zones.belly.tiles.toFixed(1)}%`);
  assert.ok(sim.zones.flaps.tiles > 70, `Flaps danificados demais no nominal: ${sim.zones.flaps.tiles.toFixed(1)}%`);
});

test('Degradação térmica por zonas: mergulho de nariz, flaps e inversão dorsal', () => {
  const simNose = createSimulation({ disableWind: true, y: 7800, vx: 1550, vy: -220, theta: (52 * Math.PI) / 180 });
  for (let i = 0; i < 60 * 12 && simNose.status === 'FLYING'; i += 1) {
    stepSimulation(simNose, { pitch: pitchController(simNose, desiredThetaForAlpha(simNose, 30)), throttle: 0.75, enginesOn: false, activeEngines: 3 }, FIXED_DT);
  }
  assert.ok(simNose.zones.nose.tiles < 95 && simNose.zones.nose.tiles < simNose.zones.flaps.tiles, `Nariz deveria desgastar mais: nose=${simNose.zones.nose.tiles.toFixed(1)}, flaps=${simNose.zones.flaps.tiles.toFixed(1)}`);

  const simFlaps = createSimulation({ disableWind: true, y: 7800, vx: 1550, vy: -220, theta: (-24 * Math.PI) / 180 });
  for (let i = 0; i < 60 * 18 && simFlaps.status === 'FLYING'; i += 1) {
    stepSimulation(simFlaps, { pitch: pitchController(simFlaps, desiredThetaForAlpha(simFlaps, 108)), throttle: 0.75, enginesOn: false, activeEngines: 3 }, FIXED_DT);
  }
  assert.ok(simFlaps.zones.flaps.tiles < simFlaps.zones.nose.tiles, `Flaps deveriam desgastar mais: flaps=${simFlaps.zones.flaps.tiles.toFixed(1)}, nose=${simFlaps.zones.nose.tiles.toFixed(1)}`);
  if (simFlaps.zones.flaps.tiles < 70) {
    assert.ok(simFlaps.flapAuthority < 1.0, 'Autoridade dos flaps deveria cair com burn-through');
  }

  const simDorsal = createSimulation({ disableWind: true, y: 7200, vx: 1650, vy: -240, theta: (-120 * Math.PI) / 180 });
  for (let i = 0; i < 60 * 20 && simDorsal.status === 'FLYING'; i += 1) {
    stepSimulation(simDorsal, { pitch: 0, throttle: 0.75, enginesOn: false, activeEngines: 3 }, FIXED_DT);
  }
  assert.equal(simDorsal.status, 'CRASHED');
  assert.equal(simDorsal.report?.causeCode, 'THERMAL_DORSAL');
});

test('Propulsão Raptor 3: atraso de ignição 0.6s, piso 25% (hover TWR<1..>1), consumo 3x e flameout', () => {
  const sim1 = createSimulation({ disableWind: true, y: 2000, vx: 0, vy: -20, theta: 0 });
  stepSimulation(sim1, { pitch: 0, throttle: 0.1, enginesOn: true, activeEngines: 1 }, FIXED_DT);
  assert.equal(sim1.throttle, MIN_THROTTLE, 'Empuxo deve respeitar o piso real de 25%');
  assert.equal(MIN_THROTTLE, 0.25, 'MIN_THROTTLE deve ser 0.25');
  assert.ok(sim1.spool < 0.1, 'Ignição não deve ser instantânea');
  assert.equal(sim1.spooling, true);

  for (let i = 0; i < 40; i += 1) {
    stepSimulation(sim1, { pitch: 0, throttle: MIN_THROTTLE, enginesOn: true, activeEngines: 1 }, FIXED_DT);
  }
  assert.ok(sim1.spool >= 0.99, 'Spool deve completar em ~0.60s');
  const twrMinAtLand = (RAPTOR_THRUST * MIN_THROTTLE) / ((DRY_MASS + 5000) * GRAVITY);
  const twrMaxAtLand = RAPTOR_THRUST / ((DRY_MASS + 5000) * GRAVITY);
  assert.ok(twrMinAtLand < 1.0 && twrMaxAtLand > 1.5, `1 Raptor deve permitir hover (TWR ${twrMinAtLand.toFixed(3)}..${twrMaxAtLand.toFixed(3)})`);

  const a1 = createSimulation({ disableWind: true, y: 2000, vx: 0, vy: -20, theta: 0 });
  const a3 = createSimulation({ disableWind: true, y: 2000, vx: 0, vy: -20, theta: 0 });
  a1.spool = 1;
  a3.spool = 1;
  stepSimulation(a1, { pitch: 0, throttle: 0.8, enginesOn: true, activeEngines: 1 }, FIXED_DT);
  stepSimulation(a3, { pitch: 0, throttle: 0.8, enginesOn: true, activeEngines: 3 }, FIXED_DT);
  const burn1 = HEADER_FUEL_MAX - a1.fuel;
  const burn3 = HEADER_FUEL_MAX - a3.fuel;
  assert.ok(Math.abs(burn3 / burn1 - 3) < 0.05, `3 motores devem consumir 3x mais (razão: ${(burn3 / burn1).toFixed(2)})`);

  const dry = createSimulation({ disableWind: true, y: 2000, vx: 0, vy: -20, theta: 0, fuel: 50 });
  dry.spool = 1;
  for (let i = 0; i < 30; i += 1) {
    stepSimulation(dry, { pitch: 0, throttle: 0.8, enginesOn: true, activeEngines: 3 }, FIXED_DT);
  }
  assert.equal(dry.fuelExhausted, true);
  assert.equal(dry.fuel, 0);
});

test('Colisões Mechazilla: mastro, braços fora do envelope, OLM e solo sem pernas geram RUD específica', () => {
  // 1) Mastro da torre (x = -26 ± 5.5, y ∈ [0, 142])
  const towerHit = createSimulation({ disableWind: true, x: -24, y: 95, vx: -5, vy: -2, theta: 0 });
  stepSimulation(towerHit, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(towerHit.status, 'CRASHED');
  assert.equal(towerHit.report?.causeCode, 'TOWER_COLLISION');

  // 2) Braços em alta velocidade vertical
  const armFast = createSimulation({ disableWind: true, x: 0, y: ARM_NOMINAL_Y - CATCH_PIN_OFFSET + 0.02, vx: 0, vy: -12, theta: 0 });
  armFast.mechazilla.armClose = 1;
  stepSimulation(armFast, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(armFast.status, 'CRASHED');
  assert.equal(armFast.report?.causeCode, 'ARM_COLLISION');

  // 3) Braços com inclinação > 4°
  const thBad = (7 * Math.PI) / 180;
  const armTilt = createSimulation({
    disableWind: true,
    x: 0,
    y: ARM_NOMINAL_Y - CATCH_PIN_OFFSET * Math.cos(thBad) + 0.02,
    vx: 0,
    vy: -2.0,
    theta: thBad,
  });
  armTilt.mechazilla.armClose = 1;
  stepSimulation(armTilt, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(armTilt.status, 'CRASHED');
  assert.equal(armTilt.report?.causeCode, 'ARM_COLLISION');

  // 4) Braços com desvio lateral > 4.5 m
  const armOff = createSimulation({ disableWind: true, x: 6.2, y: ARM_NOMINAL_Y - CATCH_PIN_OFFSET + 0.02, vx: 0, vy: -1.8, theta: 0 });
  armOff.mechazilla.armClose = 1;
  stepSimulation(armOff, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(armOff.status, 'CRASHED');
  assert.equal(armOff.report?.causeCode, 'ARM_COLLISION');

  // 5) Mesa de lançamento OLM ([-10, +10] × [0, 22])
  const olmHit = createSimulation({ disableWind: true, x: 0, y: 40, vx: 0, vy: -10, theta: 0 });
  stepSimulation(olmHit, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(olmHit.status, 'CRASHED');
  assert.equal(olmHit.report?.causeCode, 'OLM_COLLISION');

  // 6) Solo sem pernas de pouso (mesmo devagar e vertical em x = +45 m)
  const groundHit = createSimulation({ disableWind: true, x: 45, y: 25.01, vx: 0, vy: -1.2, theta: 0 });
  stepSimulation(groundHit, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(groundHit.status, 'CRASHED');
  assert.equal(groundHit.report?.causeCode, 'GROUND_CRASH');

  // 7) Captura com Header Tanks vazios em alta velocidade
  const dryCatch = createSimulation({ disableWind: true, x: 0, y: ARM_NOMINAL_Y - CATCH_PIN_OFFSET + 0.02, vx: 0, vy: -14, theta: 0, fuel: 0 });
  dryCatch.fuelExhausted = true;
  dryCatch.mechazilla.armClose = 1;
  stepSimulation(dryCatch, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  assert.equal(dryCatch.status, 'CRASHED');
  assert.equal(dryCatch.report?.causeCode, 'FUEL_EXHAUSTED');
});

test('Captura limpa nos pinos + SECO confirma MECHAZILLA_CATCH; manter motores ligados gera falha', () => {
  // Captura válida com SECO
  const good = createSimulation({
    disableWind: true,
    x: 0.8,
    y: ARM_NOMINAL_Y - CATCH_PIN_OFFSET + 0.02,
    vx: 0.2,
    vy: -1.9,
    theta: (1.2 * Math.PI) / 180,
  });
  good.mechazilla.armClose = 1;
  good.mechazilla.trackingLocked = true;
  for (let i = 0; i < 60 * 2 && good.status === 'FLYING'; i += 1) {
    stepSimulation(good, { pitch: 0, throttle: 0.4, enginesOn: false, activeEngines: 1 }, FIXED_DT);
  }
  assert.equal(good.status, 'LANDED');
  assert.equal(good.report?.causeCode, 'MECHAZILLA_CATCH');
  assert.ok(Math.abs(good.catchImpactVy + 1.9) < 0.35, `catchImpactVy deveria refletir impacto real, obteve ${good.catchImpactVy}`);

  // Esquecer motores ligados após captura (TWR >= 0.92)
  const noCut = createSimulation({
    disableWind: true,
    x: 0.5,
    y: ARM_NOMINAL_Y - CATCH_PIN_OFFSET + 0.02,
    vx: 0,
    vy: -1.8,
    theta: 0,
    fuel: 10000,
  });
  noCut.mechazilla.armClose = 1;
  noCut.mechazilla.trackingLocked = true;
  noCut.spool = 1;
  noCut.enginesCommanded = true;
  for (let i = 0; i < 60 * 2 && noCut.status === 'FLYING'; i += 1) {
    stepSimulation(noCut, { pitch: 0, throttle: 0.4, enginesOn: true, activeEngines: 1 }, FIXED_DT);
  }
  assert.equal(noCut.status, 'CRASHED');
  assert.equal(noCut.report?.causeCode, 'ENGINE_NOT_CUT');
});

test('FSM GNC: entrada cinemática (120km/M25..belly flop), mixagem 4 flaps, Gain Scheduling, blending e h_ign dinâmico', () => {
  assert.equal(
    determineInitialState({ y: 120000, mach: 25, pinY: 120011, theta: 0.4, enginesEverFired: false, vy: -200 }),
    GNC_STATES.REENTRY_INTERFACE
  );
  assert.equal(
    determineInitialState({ y: 9000, mach: 6.5, pinY: 9011, theta: 0.4, enginesEverFired: false, vy: -200 }),
    GNC_STATES.HYPERSONIC_GLIDE
  );
  assert.equal(
    determineInitialState({ y: 6500, mach: 2.5, pinY: 6511, theta: 0.8, enginesEverFired: false, vy: -180 }),
    GNC_STATES.TRANSONIC_TRANSITION
  );
  assert.equal(
    determineInitialState({ y: 2000, mach: 0.3, pinY: 2011, theta: 1.5, enginesEverFired: false, vy: -90 }),
    GNC_STATES.SUBSONIC_BELLY_FLOP
  );
  assert.equal(
    determineInitialState({ y: 300, mach: 0.2, pinY: 311, theta: 0.6, enginesEverFired: true, vy: -50 }),
    GNC_STATES.IGNITION_AND_FLIP
  );
  assert.equal(
    determineInitialState({ y: 250, mach: 0.1, pinY: 261, theta: -0.2, enginesEverFired: true, vy: -25 }),
    GNC_STATES.LANDING_BURN
  );
  assert.equal(
    determineInitialState({ y: 105, mach: 0.02, pinY: 116, theta: 0.01, enginesEverFired: true, vy: -3 }),
    GNC_STATES.HOVER_AND_CATCH
  );

  // Mixagem dos 4 flaps (trim 45°, 0° aberto/arrasto máx, 90° recolhido)
  const neutral = mixFourFlaps(0, 0, 0);
  assert.deepEqual(neutral, { fwdL: 45, fwdR: 45, aftL: 45, aftR: 45 });
  const pitchUp = mixFourFlaps(1, 0, 0);
  assert.deepEqual(pitchUp, { fwdL: 0, fwdR: 0, aftL: 90, aftR: 90 });
  const rollRight = mixFourFlaps(0, 0.5, 0);
  assert.ok(rollRight.fwdL < rollRight.fwdR && rollRight.aftL < rollRight.aftR);
  const yawCmd = mixFourFlaps(0, 0, 0.5);
  assert.ok(yawCmd.fwdL < yawCmd.fwdR && yawCmd.aftL > yawCmd.aftR);

  // Gain Scheduling decrescente com q dentro dos clamps
  const gLow = computeAeroGainScale(500);
  const gMid = computeAeroGainScale(5000);
  const gHigh = computeAeroGainScale(50000);
  assert.ok(gLow > gMid && gMid > gHigh);
  assert.equal(gLow, GNC_CONFIG.aeroPid.gainScaleMax);
  assert.equal(gHigh, GNC_CONFIG.aeroPid.gainScaleMin);

  // Blending linear RCS -> Flaps
  const bLow = computeRcsFlapBlend(0);
  const bMid = computeRcsFlapBlend((GNC_CONFIG.reentry.qBlendMin + GNC_CONFIG.reentry.qBlendMax) / 2);
  const bHigh = computeRcsFlapBlend(50000);
  assert.equal(bLow.rcsWeight, 1);
  assert.equal(bLow.flapWeight, 0);
  assert.ok(Math.abs(bMid.rcsWeight - 0.5) < 0.01 && Math.abs(bMid.flapWeight - 0.5) < 0.01);
  assert.equal(bHigh.rcsWeight, 0);
  assert.equal(bHigh.flapWeight, 1);

  // h_ign dinâmico cresce com |vy| e usa DIST_BASE_TO_PINS
  assert.equal(DIST_BASE_TO_PINS, 36);
  const hSlow = computeDynamicIgnitionAltitude({ fuel: 15000, vy: -50 }, ARM_NOMINAL_Y);
  const hFast = computeDynamicIgnitionAltitude({ fuel: 15000, vy: -95 }, ARM_NOMINAL_Y);
  assert.ok(hFast > hSlow, `h_ign deveria crescer com |vy| (${hSlow.toFixed(1)} -> ${hFast.toFixed(1)})`);
});

test('Autopiloto FSM 7 estados captura 25/25 sementes com flaps recolhidos, pouso suave (<1.2 m/s) e reserva de combustível', () => {
  const expectedStates = Object.values(GNC_STATES);
  let caught = 0;
  for (let s = 1; s <= 25; s += 1) {
    const seed = s * 97 + 13;
    const sim = createSimulation({ seed, disableWind: false });
    const ap = createAutopilot(sim);
    let landingFlapsChecked = false;
    for (let step = 0; step < 60 * 170 && sim.status === 'FLYING'; step += 1) {
      const cmd = computeAutopilotStep(ap, sim);
      if (ap.state === GNC_STATES.LANDING_BURN || ap.state === GNC_STATES.HOVER_AND_CATCH) {
        assert.deepEqual(
          cmd.flaps,
          { fwdL: 90, fwdR: 90, aftL: 90, aftR: 90 },
          `Flaps devem estar recolhidos (90°) em ${ap.state} (semente ${seed})`
        );
        landingFlapsChecked = true;
      }
      stepSimulation(sim, cmd, FIXED_DT);
    }
    assert.ok(landingFlapsChecked, `Flaps pós-flip não verificados na semente ${seed}`);
    for (const st of expectedStates) {
      assert.ok(ap.visitedStates.includes(st), `Estado ${st} não visitado na semente ${seed}: ${ap.visitedStates.join(',')}`);
    }
    if (sim.status === 'LANDED' && sim.report?.causeCode === 'MECHAZILLA_CATCH') {
      assert.ok(Math.abs(sim.catchOffset) <= MAX_CATCH_OFFSET, `Desvio excessivo na semente ${seed}: ${sim.catchOffset}`);
      assert.ok(Math.abs(sim.catchImpactVy) <= 1.2, `Impacto vertical alto na semente ${seed}: ${sim.catchImpactVy.toFixed(2)} m/s`);
      assert.ok(sim.fuel > 0, `Sem reserva de combustível na semente ${seed}`);
      caught += 1;
    } else {
      assert.fail(`Autopiloto falhou na semente ${seed}: ${sim.report?.causeCode} | x=${sim.x.toFixed(1)}, pinX=${sim.pinX.toFixed(1)}, vy=${sim.vy.toFixed(2)}, fuel=${sim.fuel.toFixed(0)}`);
    }
  }
  assert.equal(caught, 25);
});

test('Saltos por fase do Modo Demonstração (BELLY_FLOP, FLIP, LANDING) concluem em captura na Mechazilla', () => {
  for (const stage of ['BELLY_FLOP', 'FLIP', 'LANDING']) {
    const sim = createSimulation({ seed: 207, disableWind: false });
    const ap = createAutopilot();
    fastForwardToStage(sim, ap, stage);
    assert.equal(sim.status, 'FLYING', `Nave deveria estar voando após salto para ${stage}`);
    for (let step = 0; step < 60 * 160 && sim.status === 'FLYING'; step += 1) {
      const cmd = computeAutopilotStep(ap, sim);
      stepSimulation(sim, cmd, FIXED_DT);
    }
    assert.equal(sim.status, 'LANDED', `Falhou ao concluir a partir do salto ${stage}: ${sim.report?.causeCode}`);
    assert.equal(sim.report?.causeCode, 'MECHAZILLA_CATCH');
  }
});

test('Câmera mantém o Starship dentro da viewport perto do solo mesmo longe da torre', () => {
  const viewports = [
    [1440, 900],
    [390, 844],
    [844, 390],
  ];
  const offPadCases = [
    { x: -2500, agl: 40 },
    { x: 1800, agl: 12 },
    { x: -420, agl: 120 },
    { x: 12, agl: 65 },
  ];

  for (const [w, h] of viewports) {
    for (const c of offPadCases) {
      const sim = createSimulation({ disableWind: true, x: c.x, y: 25 + c.agl, vx: 0, vy: -8, theta: 0 });
      sim.agl = c.agl;
      const cam = computeSafeCamera(sim, w, h);
      const checked = enforceShipInFrame(cam, sim, w, h);
      const shipSx = w * 0.5 + (sim.x - checked.x) * checked.scale;
      const shipSy = h * 0.52 - (sim.y - checked.y) * checked.scale;

      assert.ok(shipSx >= w * 0.239 && shipSx <= w * 0.761, `Nave fora em X (${shipSx.toFixed(1)}/${w}) para x=${c.x}, agl=${c.agl}`);
      assert.ok(shipSy >= h * 0.219 && shipSy <= h * 0.661, `Nave fora em Y (${shipSy.toFixed(1)}/${h}) para x=${c.x}, agl=${c.agl}`);
    }
  }
});

test('Saltos de etapa Demo (REENTRY, BELLY_FLOP, FLIP, LANDING) são 100% determinísticos com DEMO_SEED', () => {
  for (const stage of ['REENTRY', 'BELLY_FLOP', 'FLIP', 'LANDING']) {
    const snapshots = [];
    for (let run = 0; run < 3; run += 1) {
      const sim = createSimulation({ seed: DEMO_SEED, disableWind: false });
      const ap = createAutopilot(sim);
      const { lastCmd } = fastForwardToStage(sim, ap, stage);
      const cam = computeSafeCamera(sim, 1440, 900, true);
      snapshots.push({
        time: sim.time,
        x: sim.x,
        y: sim.y,
        vx: sim.vx,
        vy: sim.vy,
        theta: sim.theta,
        omega: sim.omega,
        fuel: sim.fuel,
        armY: sim.mechazilla.armY,
        fsmState: ap.state,
        lastCmd,
        cam,
      });
    }
    assert.deepEqual(snapshots[1], snapshots[0], `Execução 2 divergiu na etapa ${stage}`);
    assert.deepEqual(snapshots[2], snapshots[0], `Execução 3 divergiu na etapa ${stage}`);
  }
});

test('Câmera contínua enquadra a Mechazilla gradualmente pela borda inferior sem pop-in nem saltos de zoom', () => {
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  for (const [w, h] of [[1440, 900], [844, 390], [390, 844]]) {
    const sim = createSimulation({ seed: DEMO_SEED, disableWind: false });
    const ap = createAutopilot(sim);
    let cam = computeSafeCamera(sim, w, h, true);
    let prevScale = cam.scale;
    let maxScaleStep = 0;
    let firstEntryRodTopY = null;

    for (let i = 0; i < 60 * 140 && sim.status === 'FLYING'; i += 1) {
      stepSimulation(sim, computeAutopilotStep(ap, sim), FIXED_DT);
      const tgt = computeSafeCamera(sim, w, h, true);
      const camSmooth = 1 - Math.exp(-FIXED_DT * 5.2);
      const lock = smoothstep(700, 1400, sim.agl);
      cam.x = lerp(cam.x + (tgt.x - cam.x) * camSmooth, tgt.x, lock);
      cam.y = lerp(cam.y + (tgt.y - cam.y) * camSmooth, tgt.y, lock);
      cam.scale += (tgt.scale - cam.scale) * camSmooth;
      const cl = enforceShipInFrame(cam, sim, w, h, true);
      cam.x = cl.x;
      cam.y = cl.y;

      const dScale = Math.abs(cam.scale - prevScale);
      if (dScale > maxScaleStep) maxScaleStep = dScale;
      prevScale = cam.scale;

      const rodTopY = h * 0.52 - (TOWER_HEIGHT - cam.y) * cam.scale - Math.max(8, cam.scale * 12);
      const mastLeft = w * 0.5 + (TOWER_X - TOWER_HALF_W - cam.x) * cam.scale;
      const armRight = w * 0.5 + (ARM_TIP_X - cam.x) * cam.scale;
      if (firstEntryRodTopY === null && rodTopY <= h && armRight > 0 && mastLeft < w) {
        firstEntryRodTopY = rodTopY;
      }
    }

    assert.ok(maxScaleStep < 0.03, `Salto brusco de zoom em ${w}x${h}: maxScaleStep=${maxScaleStep.toFixed(4)}`);
    assert.ok(firstEntryRodTopY !== null, `Topo da Mechazilla nunca entrou na tela em ${w}x${h}`);
    assert.ok(
      firstEntryRodTopY >= h - 14 && firstEntryRodTopY <= h,
      `Pop-in detectado em ${w}x${h}: topo entrou em y=${firstEntryRodTopY.toFixed(1)}/${h}`
    );
  }
});
