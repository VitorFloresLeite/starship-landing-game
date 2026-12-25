import {
  TOWER_X,
  TOWER_HALF_W,
  TOWER_HEIGHT,
  CARRIAGE_MIN_X,
  CARRIAGE_MAX_X,
  CARRIAGE_HALF_H,
  ARM_TIP_X,
  ARM_HALF_THICK,
  ARM_NOMINAL_Y,
  OLM_HALF_W,
  OLM_HEIGHT,
} from '../physics/constants.js';
import { drawStarship } from './starshipDraw.js';
import {
  createParticlePool,
  clearParticles,
  spawnParticle,
  updateParticles,
  drawParticles,
  spawnRudExplosion,
} from './particles.js';
import {
  createHomeScene,
  getHomeShipLayout,
  updateHomeScene,
  renderHomeBackdrop,
} from './homeScene.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Funções puras exportadas (testáveis sem DOM em tests/physics.test.mjs)
export function enforceShipInFrame(cam, sim, width, height, demoMode = false) {
  const isNarrow = width < 640;
  const isShortLandscape = height < 500 && width > height;
  let minFracX = isNarrow ? 0.28 : 0.24;
  let maxFracX = isNarrow ? 0.72 : 0.76;
  let minFracY = 0.22;
  let maxFracY = isNarrow ? 0.62 : 0.66;

  if (demoMode && isNarrow) {
    minFracY = 0.56;
    maxFracY = 0.76;
  } else if (demoMode && isShortLandscape) {
    minFracX = 0.56;
    maxFracX = 0.80;
    minFracY = 0.28;
    maxFracY = 0.62;
  }

  const shipSx = width * 0.5 + (sim.x - cam.x) * cam.scale;
  const shipSy = height * 0.52 - (sim.y - cam.y) * cam.scale;

  const minSx = width * minFracX;
  const maxSx = width * maxFracX;
  const minSy = height * minFracY;
  const maxSy = height * maxFracY;

  let nextX = cam.x;
  let nextY = cam.y;

  if (shipSx < minSx) nextX = sim.x - (minSx - width * 0.5) / cam.scale;
  else if (shipSx > maxSx) nextX = sim.x - (maxSx - width * 0.5) / cam.scale;

  if (shipSy < minSy) nextY = sim.y + (minSy - height * 0.52) / cam.scale;
  else if (shipSy > maxSy) nextY = sim.y + (maxSy - height * 0.52) / cam.scale;

  return { x: nextX, y: nextY, scale: cam.scale };
}

export function computeSafeCamera(sim, width, height, demoMode = false) {
  const minDim = Math.min(width, height);
  const armY = sim.mechazilla ? sim.mechazilla.armY : ARM_NOMINAL_Y;

  // Curva contínua C1 de zoom (sem salto em 1100 m): close orbital -> aproximação aberta -> close de captura
  const zoomHigh = clamp(minDim / 205, 2.2, 4.2);
  const zoomApproach = clamp(minDim / 430, 1.15, 2.05);
  const zoomCatch = clamp(minDim / 185, 2.2, 4.3);

  const pullOut = 1 - smoothstep(650, 2400, sim.agl);
  const closeIn = 1 - smoothstep(75, 320, sim.agl);

  let scale = lerp(zoomHigh, zoomApproach, pullOut);
  scale = lerp(scale, zoomCatch, closeIn);

  let targetX = sim.x + clamp(sim.vx * 0.01, -22, 22) * smoothstep(400, 1800, sim.agl);
  let targetY = sim.y - lerp(6, 18, pullOut) * (1 - closeIn);

  // Enquadramento 2D conjunto Nave + Mechazilla quando próximo (|x| < 620 m e agl < 1300 m)
  const proxX = 1 - smoothstep(140, 620, Math.abs(sim.x));
  const proxY = 1 - smoothstep(380, 1300, sim.agl);
  const towerBlend = proxX * proxY;

  if (towerBlend > 0.001) {
    const leftBound = Math.min(TOWER_X - TOWER_HALF_W - 10, sim.x - 24);
    const rightBound = Math.max(ARM_TIP_X + 14, sim.x + 24);
    const lowBound = Math.min(0, sim.y - 32);
    const highBound = Math.max(TOWER_HEIGHT + 16, sim.y + 32);

    const groupCenterX = (leftBound + rightBound) * 0.5;
    const groupCenterY = lerp((lowBound + highBound) * 0.48, (sim.y + armY) * 0.52, closeIn);

    const isNarrow = width < 640;
    const isShortLandscape = height < 500 && width > height;
    const usableW = width * (demoMode && isShortLandscape ? 0.42 : isNarrow ? 0.74 : 0.68);
    const usableH = height * (demoMode && isNarrow ? 0.38 : 0.68);

    const fitScaleX = usableW / Math.max(95, rightBound - leftBound);
    const fitScaleY = usableH / Math.max(135, highBound - lowBound);
    const fitScale = clamp(Math.min(fitScaleX, fitScaleY), 0.85, zoomCatch);

    scale = lerp(scale, Math.min(scale, fitScale), towerBlend);
    targetX = lerp(targetX, groupCenterX, towerBlend * 0.78);
    targetY = lerp(targetY, groupCenterY, towerBlend * 0.85);
  }

  // Piso contínuo de câmera para evitar excesso de subsolo na base da tela
  const groundFloorBlend = 1 - smoothstep(250, 950, sim.agl);
  if (groundFloorBlend > 0.001) {
    const minCamY = (height * 0.34) / scale;
    targetY = lerp(targetY, Math.max(minCamY, targetY), groundFloorBlend);
  }

  return enforceShipInFrame({ x: targetX, y: targetY, scale }, sim, width, height, demoMode);
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const worldParticles = createParticlePool();
  const homeScene = createHomeScene();

  const clouds = [];
  for (let i = 0; i < 24; i += 1) {
    clouds.push({
      x: (i - 12) * 260 + Math.random() * 140,
      y: 1100 + Math.random() * 3400,
      w: 140 + Math.random() * 240,
      h: 24 + Math.random() * 44,
      a: 0.14 + Math.random() * 0.22,
    });
  }

  const stars = [];
  for (let i = 0; i < 120; i += 1) {
    stars.push({
      x: Math.random(),
      y: Math.random() * 0.9,
      r: 0.6 + Math.random() * 1.3,
      a: 0.25 + Math.random() * 0.65,
    });
  }

  let width = 1280;
  let height = 720;
  let dpr = 1;
  let shake = 0;
  let rudFlash = 0;
  let explosionDone = false;
  let streamAccum = 0;

  const camera = {
    x: 0,
    y: 11800,
    scale: 1.5,
  };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function resetEffects() {
    clearParticles(worldParticles);
    shake = 0;
    rudFlash = 0;
    explosionDone = false;
    streamAccum = 0;
  }

  function getHomeCamera(sim) {
    const hero = getHomeShipLayout(width, height);
    const scale = hero.shipHeight / 50;
    const x = sim.x - (hero.cx - width * 0.5) / scale;
    const y = sim.y + (hero.cy - height * 0.52) / scale;
    return { x, y, scale, hero };
  }

  function spawnReentryStreamParticles(sim, moving) {
    const cosT = Math.cos(sim.theta);
    const sinT = Math.sin(sim.theta);
    const intensity = moving ? clamp(sim.plasmaIntensity, 0.25, 1.4) : 1.0;
    const spawnCount = moving ? (sim.plasmaIntensity > 0.65 ? 3 : 2) : 4;

    for (let i = 0; i < spawnCount; i += 1) {
      const along = -24 + Math.random() * 48;
      const off = 4.6 + Math.random() * 3.1;
      const wx = sim.x + off * cosT - along * sinT;
      const wy = sim.y - off * sinT - along * cosT;
      const relVx = -(680 + Math.random() * 440);
      const relVy = 95 + Math.random() * 115;
      const isEmber = i === 0 && Math.random() < 0.55;
      spawnParticle(worldParticles, {
        kind: isEmber ? 'spark' : 'plasma',
        x: wx,
        y: wy,
        vx: moving ? sim.vx + relVx : relVx,
        vy: moving ? sim.vy + relVy : relVy,
        tailVx: relVx,
        tailVy: relVy,
        size: isEmber ? 0.28 + Math.random() * 0.26 : 0.16 + Math.random() * 0.24,
        maxLife: isEmber ? 0.32 + Math.random() * 0.32 : 0.18 + Math.random() * 0.18,
        alpha: isEmber ? 0.95 : clamp(0.48 * intensity, 0.22, 0.72),
        color: isEmber ? '#fff4cc' : Math.random() < 0.45 ? '#ffb347' : '#ff5e1a',
      });
    }
  }

  function prepareHomeScene(sim) {
    clearParticles(worldParticles);
    shake = 0;
    rudFlash = 0;
    explosionDone = false;
    streamAccum = 0;
    // Pré-aquece 32 quadros para a tela inicial abrir já repleta de faíscas e plasma vivos
    for (let i = 0; i < 32; i += 1) {
      spawnReentryStreamParticles(sim, false);
      updateParticles(worldParticles, 1 / 60, 0);
    }
  }

  function handoffTransitionParticles(sim) {
    // Soma a velocidade da nave mantendo tailVx/tailVy intactos → zero corte na passagem TRANSITION → FLYING
    const items = worldParticles.items;
    for (let i = 0; i < items.length; i += 1) {
      const p = items[i];
      if (!p.active) continue;
      p.vx += sim.vx;
      p.vy += sim.vy;
    }
  }

  function snapCamera(sim, demoMode = false) {
    const tgt = computeSafeCamera(sim, width, height, demoMode);
    camera.x = tgt.x;
    camera.y = tgt.y;
    camera.scale = tgt.scale;
  }

  function worldToScreenX(wx, camX, scale, sx) {
    return width * 0.5 + (wx - camX) * scale + sx;
  }

  function worldToScreenY(wy, camY, scale, sy) {
    return height * 0.52 - (wy - camY) * scale + sy;
  }

  function getShipScreenPos(sim) {
    return {
      x: worldToScreenX(sim.x, camera.x, camera.scale, 0),
      y: worldToScreenY(sim.y, camera.y, camera.scale, 0),
      camX: camera.x,
      camY: camera.y,
      width,
      height,
      scale: camera.scale,
    };
  }

  function updateWorldParticles(sim, dt, simDt = dt) {
    const pDt = sim.status === 'FLYING' ? simDt : dt;
    if (pDt > 0) {
      updateParticles(worldParticles, pDt, 9.81);
    }

    while (sim.tileEvents.length > 0) {
      const zoneKey = sim.tileEvents.pop();
      const cosT = Math.cos(sim.theta);
      const sinT = Math.sin(sim.theta);
      const ly = zoneKey === 'nose' ? -18 : zoneKey === 'flaps' ? 16 : 2;
      const lx = 4.6;
      const wx = sim.x + lx * cosT - ly * sinT;
      const wy = sim.y - lx * sinT - ly * cosT;
      for (let k = 0; k < 3; k += 1) {
        const relVx = -40 - Math.random() * 80;
        const relVy = (Math.random() - 0.5) * 45;
        spawnParticle(worldParticles, {
          kind: 'spark',
          x: wx,
          y: wy,
          vx: sim.vx * 0.35 + relVx,
          vy: sim.vy * 0.35 + relVy,
          tailVx: relVx * 3,
          tailVy: relVy * 3,
          size: 0.45 + Math.random() * 0.45,
          maxLife: 0.42 + Math.random() * 0.42,
          alpha: 0.95,
          color: k === 0 ? '#fff6d6' : '#ff8c24',
        });
      }
    }

    if (sim.status === 'FLYING' && sim.plasmaIntensity > 0.14) {
      streamAccum += pDt;
      const step = 1 / 60;
      while (streamAccum >= step) {
        spawnReentryStreamParticles(sim, true);
        streamAccum -= step;
      }
    } else {
      streamAccum = 0;
    }

    if (sim.status === 'FLYING' && sim.effectiveThrust > 50000) {
      const baseX = sim.x - Math.sin(sim.theta) * 26;
      const baseY = sim.y - Math.cos(sim.theta) * 26;
      spawnParticle(worldParticles, {
        kind: 'smoke',
        x: baseX + (Math.random() - 0.5) * 5,
        y: baseY + (Math.random() - 0.5) * 5,
        vx: -Math.sin(sim.theta) * (32 + sim.throttle * 26) + (Math.random() - 0.5) * 18,
        vy: -Math.cos(sim.theta) * (32 + sim.throttle * 26) + (Math.random() - 0.5) * 18,
        size: 3.5 + sim.activeEngines * 1.4,
        grow: 13 + sim.activeEngines * 3,
        maxLife: 0.75 + Math.random() * 0.65,
        alpha: 0.35,
        color: '#dbe4f0',
      });
    }

    if (sim.groundDustRate > 0.05) {
      const n = sim.groundDustRate > 0.8 ? 3 : 2;
      for (let i = 0; i < n; i += 1) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        spawnParticle(worldParticles, {
          kind: 'dust',
          x: sim.x + dir * (4 + Math.random() * 14),
          y: 2.5 + Math.random() * 4,
          vx: dir * (28 + Math.random() * 64) * sim.groundDustRate,
          vy: 5 + Math.random() * 18,
          size: 5 + Math.random() * 7,
          grow: 14 + Math.random() * 12,
          maxLife: 0.7 + Math.random() * 0.65,
          alpha: clamp(0.45 * sim.groundDustRate, 0, 0.68),
          color: '#cbd5e1',
        });
      }
    }

    if (sim.status === 'CRASHED' && !explosionDone) {
      explosionDone = true;
      rudFlash = 1.0;
      shake = 18;
      spawnRudExplosion(worldParticles, sim.x, Math.max(4, sim.y));
    }
  }

  function renderSky(alt) {
    const altFrac = clamp(alt / 11500, 0, 1);
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    if (altFrac > 0.65) {
      const k = (altFrac - 0.65) / 0.35;
      sky.addColorStop(0, '#020409');
      sky.addColorStop(0.55, lerpRgb([14, 34, 68], [4, 10, 22], k));
      sky.addColorStop(1, lerpRgb([36, 86, 138], [16, 40, 76], k));
    } else if (altFrac > 0.18) {
      const k = (altFrac - 0.18) / 0.47;
      sky.addColorStop(0, lerpRgb([24, 64, 118], [4, 10, 22], k));
      sky.addColorStop(0.58, lerpRgb([66, 128, 178], [14, 34, 68], k));
      sky.addColorStop(1, lerpRgb([165, 198, 218], [36, 86, 138], k));
    } else {
      const k = altFrac / 0.18;
      sky.addColorStop(0, lerpRgb([42, 92, 148], [24, 64, 118], k));
      sky.addColorStop(0.58, lerpRgb([118, 165, 202], [66, 128, 178], k));
      sky.addColorStop(1, lerpRgb([220, 212, 196], [165, 198, 218], k));
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const starAlpha = clamp((alt - 3200) / 5800, 0, 0.95);
    if (starAlpha > 0.02) {
      ctx.fillStyle = '#e2e8f0';
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        ctx.globalAlpha = s.a * starAlpha;
        ctx.beginPath();
        ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  function renderClouds(camX, camY, scale, sx, sy) {
    ctx.save();
    for (let i = 0; i < clouds.length; i += 1) {
      const c = clouds[i];
      const py = worldToScreenY(c.y, camY, scale * 0.18 + 0.08, sy);
      if (py < -120 || py > height + 120) continue;
      const px = ((worldToScreenX(c.x, camX * 0.25, 0.35, sx) % (width + 500)) + (width + 500)) % (width + 500) - 250;
      const cw = c.w * 0.85;
      const ch = c.h * 0.85;
      const grad = ctx.createRadialGradient(px, py, ch * 0.15, px, py, cw * 0.65);
      grad.addColorStop(0, `rgba(241, 245, 249, ${c.a})`);
      grad.addColorStop(1, 'rgba(241, 245, 249, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, cw * 0.65, ch, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderMechazillaBack(sim, camX, camY, scale, sx, sy, time) {
    const groundY = worldToScreenY(0, camY, scale, sy);
    const towerTop = worldToScreenY(TOWER_HEIGHT, camY, scale, sy);
    const rodTop = towerTop - Math.max(8, scale * 12);
    if (rodTop > height + 32) return;

    const mz = sim.mechazilla || { armY: ARM_NOMINAL_Y, armClose: 0 };
    const armY = mz.armY;
    const armClose = clamp(mz.armClose ?? 0, 0, 1);

    if (groundY <= height + 32) {
      // Oceano / horizonte costeiro
      ctx.fillStyle = '#0f3052';
      ctx.fillRect(0, groundY - 6, width, 16);

      // Solo / dunas de Boca Chica
      const sandGrad = ctx.createLinearGradient(0, groundY, 0, height + 20);
      sandGrad.addColorStop(0, '#5c5346');
      sandGrad.addColorStop(0.18, '#3f3a33');
      sandGrad.addColorStop(1, '#1d1c1a');
      ctx.fillStyle = sandGrad;
      ctx.fillRect(0, groundY, width, Math.max(0, height - groundY + 40));

      // Marcações sutis de distância a cada 250 m
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.48)';
      ctx.font = '600 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      const firstMark = Math.floor((camX - width / scale) / 250) * 250;
      const lastMark = Math.ceil((camX + width / scale) / 250) * 250;
      for (let m = firstMark; m <= lastMark; m += 250) {
        if (Math.abs(m) < 120) continue;
        const mx = worldToScreenX(m, camX, scale, sx);
        ctx.beginPath();
        ctx.moveTo(mx, groundY);
        ctx.lineTo(mx, groundY + 8);
        ctx.stroke();
        ctx.fillText(`${m > 0 ? '+' : ''}${m}m`, mx, groundY + 20);
      }

      // Avental de concreto da Starbase
      const apronLeft = worldToScreenX(-160, camX, scale, sx);
      const apronW = 320 * scale;
      ctx.fillStyle = '#2c313a';
      ctx.fillRect(apronLeft, groundY, apronW, Math.max(8, 12 * scale));

      // Fosso/placa do sistema de dilúvio sob a OLM
      const delugeLeft = worldToScreenX(-OLM_HALF_W - 4, camX, scale, sx);
      const delugeW = (OLM_HALF_W * 2 + 8) * scale;
      ctx.fillStyle = '#0c2a44';
      ctx.fillRect(delugeLeft, groundY, delugeW, Math.max(4, 3.6 * scale));
    }

    // Mesa de Lançamento Orbital (OLM: x ∈ [-10, +10], y ∈ [0, 22])
    const olmLeft = worldToScreenX(-OLM_HALF_W, camX, scale, sx);
    const olmRight = worldToScreenX(OLM_HALF_W, camX, scale, sx);
    const olmTop = worldToScreenY(OLM_HEIGHT, camY, scale, sy);
    const olmDeckH = Math.max(4, 4.2 * scale);
    const olmW = olmRight - olmLeft;
    if (olmTop <= height + 24 && olmRight > -80 && olmLeft < width + 80) {
      ctx.save();
      // 6 colunas robustas de concreto/aço
      ctx.fillStyle = '#1e242e';
      for (let leg = 0; leg < 4; leg += 1) {
        const frac = leg / 3;
        const lx = olmLeft + frac * olmW;
        const legW = Math.max(2.5, 2.2 * scale);
        ctx.fillRect(lx - legW * 0.5, olmTop + olmDeckH * 0.85, legW, groundY - (olmTop + olmDeckH * 0.85));
      }
      // Aro superior da mesa de lançamento
      const deckGrad = ctx.createLinearGradient(0, olmTop, 0, olmTop + olmDeckH);
      deckGrad.addColorStop(0, '#64748b');
      deckGrad.addColorStop(0.4, '#334155');
      deckGrad.addColorStop(1, '#111827');
      ctx.fillStyle = deckGrad;
      ctx.fillRect(olmLeft - Math.max(1, scale * 0.6), olmTop, olmW + Math.max(2, scale * 1.2), olmDeckH);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = Math.max(0.8, scale * 0.35);
      ctx.strokeRect(olmLeft - Math.max(1, scale * 0.6), olmTop, olmW + Math.max(2, scale * 1.2), olmDeckH);
      ctx.restore();
    }

    // Torre Mechazilla à esquerda (x = -26 m, largura 11 m, altura 142 m)
    const mastLeft = worldToScreenX(TOWER_X - TOWER_HALF_W, camX, scale, sx);
    const mastRight = worldToScreenX(TOWER_X + TOWER_HALF_W, camX, scale, sx);
    const mastW = mastRight - mastLeft;
    const towerCx = (mastLeft + mastRight) * 0.5;

    if (mastRight > -120 && mastLeft < width + 180) {
      ctx.save();
      // Interior sombrio do mastro
      ctx.fillStyle = '#151b24';
      ctx.fillRect(mastLeft, towerTop, mastW, groundY - towerTop);

      // 12 módulos treliçados em X
      const bays = 12;
      const bayH = (groundY - towerTop) / bays;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = Math.max(1.0, scale * 0.62);
      for (let b = 0; b < bays; b += 1) {
        const y0 = towerTop + b * bayH;
        const y1 = y0 + bayH;
        ctx.beginPath();
        ctx.moveTo(mastLeft, y0);
        ctx.lineTo(mastRight, y0);
        ctx.moveTo(mastLeft, y0);
        ctx.lineTo(mastRight, y1);
        ctx.moveTo(mastRight, y0);
        ctx.lineTo(mastLeft, y1);
        ctx.stroke();
      }

      // Colunas principais
      ctx.fillStyle = '#475569';
      const colW = Math.max(1.5, scale * 1.15);
      ctx.fillRect(mastLeft, towerTop, colW, groundY - towerTop);
      ctx.fillRect(mastRight - colW, towerTop, colW, groundY - towerTop);

      // Trilho vertical do carro na face direita
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(mastRight - colW * 0.25, towerTop + bayH * 0.5, Math.max(1.2, scale * 0.65), groundY - towerTop - bayH * 0.8);

      // Braço QD dobrado em ~56 m
      const qdY = worldToScreenY(56, camY, scale, sy);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(2, scale * 1.6);
      ctx.beginPath();
      ctx.moveTo(mastRight, qdY);
      ctx.lineTo(mastRight + Math.max(4, 6.5 * scale), qdY + Math.max(2, 3 * scale));
      ctx.stroke();

      // Cabos de aço da polia do topo até o carro
      const carriageTop = worldToScreenY(armY + CARRIAGE_HALF_H, camY, scale, sy);
      const cableX = worldToScreenX(CARRIAGE_MIN_X + 2.2, camX, scale, sx);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.lineWidth = Math.max(0.8, scale * 0.35);
      ctx.beginPath();
      ctx.moveTo(cableX - Math.max(1, scale * 0.5), towerTop);
      ctx.lineTo(cableX - Math.max(1, scale * 0.5), carriageTop);
      ctx.moveTo(cableX + Math.max(1, scale * 0.5), towerTop);
      ctx.lineTo(cableX + Math.max(1, scale * 0.5), carriageTop);
      ctx.stroke();

      // Casa de polias e para-raios no topo + luz vermelha de aviação (realista)
      ctx.fillStyle = '#334155';
      ctx.fillRect(mastLeft - Math.max(1, scale * 0.6), towerTop - Math.max(2, scale * 2.2), mastW + Math.max(2, scale * 1.2), Math.max(3, scale * 2.6));
      const rodTop = towerTop - Math.max(8, scale * 12);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1, scale * 0.45);
      ctx.beginPath();
      ctx.moveTo(towerCx, towerTop - Math.max(2, scale * 2.2));
      ctx.lineTo(towerCx, rodTop);
      ctx.stroke();

      ctx.fillStyle = Math.sin(time * 4) > 0 ? '#ef4444' : '#7f1d1d';
      ctx.beginPath();
      ctx.arc(towerCx, rodTop, Math.max(2, scale * 1.1), 0, Math.PI * 2);
      ctx.fill();

      // Carro móvel da Mechazilla (x ∈ [-20.5, -13.5], y ∈ [armY - 5.5, armY + 5.5])
      const carLeft = worldToScreenX(CARRIAGE_MIN_X, camX, scale, sx);
      const carRight = worldToScreenX(CARRIAGE_MAX_X, camX, scale, sx);
      const carBot = worldToScreenY(armY - CARRIAGE_HALF_H, camY, scale, sy);
      ctx.fillStyle = '#273142';
      ctx.fillRect(carLeft, carriageTop, carRight - carLeft, carBot - carriageTop);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1, scale * 0.45);
      ctx.strokeRect(carLeft, carriageTop, carRight - carLeft, carBot - carriageTop);

      // Braço TRASEIRO (camada 2.5D atrás do Starship)
      const openSpread = (1 - armClose) * Math.max(2.5, 4.4 * scale);
      const rearOffsetY = -openSpread * 0.45;
      drawChopstickArm(
        ctx,
        worldToScreenX(CARRIAGE_MAX_X, camX, scale, sx),
        worldToScreenX(ARM_TIP_X, camX, scale, sx),
        worldToScreenY(armY, camY, scale, sy) + rearOffsetY,
        Math.max(3, ARM_HALF_THICK * 2 * scale),
        scale,
        true
      );
      ctx.restore();
    }

    // Biruta animada pelo vento real à direita da OLM
    if (groundY <= height + 32) {
      const sockX = worldToScreenX(34, camX, scale, sx);
      const sockPoleH = Math.max(12, 14 * scale);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.2, scale * 0.5);
      ctx.beginPath();
      ctx.moveTo(sockX, groundY);
      ctx.lineTo(sockX, groundY - sockPoleH);
      ctx.stroke();

      const windDir = sim.surfaceWindX >= 0 ? 1 : -1;
      const windMag = clamp(Math.abs(sim.surfaceWindX) / 8, 0.15, 1);
      const wave = Math.sin(time * (6 + windMag * 10)) * 2.5 * scale * windMag;
      ctx.strokeStyle = '#ff7a18';
      ctx.lineWidth = Math.max(2.5, 2.1 * scale);
      ctx.beginPath();
      ctx.moveTo(sockX, groundY - sockPoleH);
      ctx.lineTo(sockX + windDir * (10 * scale * windMag), groundY - sockPoleH + (1 - windMag) * 6 * scale + wave * 0.35);
      ctx.stroke();
    }
  }

  function renderMechazillaFront(sim, camX, camY, scale, sx, sy) {
    const mz = sim.mechazilla || { armY: ARM_NOMINAL_Y, armClose: 0 };
    const armY = mz.armY;
    const armClose = clamp(mz.armClose ?? 0, 0, 1);
    const x0 = worldToScreenX(CARRIAGE_MAX_X, camX, scale, sx);
    const x1 = worldToScreenX(ARM_TIP_X, camX, scale, sx);
    if (x1 < -80 || x0 > width + 80) return;

    const armScreenY = worldToScreenY(armY, camY, scale, sy);
    const openSpread = (1 - armClose) * Math.max(2.5, 4.4 * scale);
    const thickness = Math.max(3, ARM_HALF_THICK * 2 * scale);
    const frontOffsetY = openSpread * 0.45;
    const armHalfPx = thickness * 0.5 + openSpread * 0.5;
    if (armScreenY - armHalfPx > height + 24 || armScreenY + armHalfPx < -24) return;

    drawChopstickArm(
      ctx,
      x0,
      x1,
      armScreenY + frontOffsetY,
      thickness,
      scale,
      false
    );
  }

  function drawChopstickArm(c, x0, x1, centerY, thickness, scale, isBack) {
    const len = x1 - x0;
    const h = thickness;
    const topY = centerY - h * 0.5;
    const tipH = Math.max(2, h * 0.68);
    const tipTopY = centerY - tipH * 0.5;

    c.save();
    // Corpo treliçado do braço (sem luzes de alinhamento — telemetria pura no HUD)
    c.beginPath();
    c.moveTo(x0, topY);
    c.lineTo(x1, tipTopY);
    c.lineTo(x1, tipTopY + tipH);
    c.lineTo(x0, topY + h);
    c.closePath();

    c.fillStyle = isBack ? 'rgba(20, 26, 36, 0.94)' : 'rgba(51, 65, 85, 0.96)';
    c.fill();

    // Diagonal truss bracing
    const segs = 7;
    c.strokeStyle = isBack ? '#475569' : '#94a3b8';
    c.lineWidth = Math.max(0.8, scale * 0.42);
    c.beginPath();
    for (let i = 0; i < segs; i += 1) {
      const f0 = i / segs;
      const f1 = (i + 1) / segs;
      const sx0 = x0 + len * f0;
      const sx1 = x0 + len * f1;
      const t0 = lerp(topY, tipTopY, f0);
      const t1 = lerp(topY, tipTopY, f1);
      const b0 = lerp(topY + h, tipTopY + tipH, f0);
      const b1 = lerp(topY + h, tipTopY + tipH, f1);
      c.moveTo(sx0, t0);
      c.lineTo(sx1, b1);
      if (!isBack) {
        c.moveTo(sx0, b0);
        c.lineTo(sx1, t1);
      }
    }
    c.stroke();

    // Faixa amortecedora superior (catch track onde os pinos encostam)
    c.fillStyle = isBack ? '#0b0f17' : '#1e293b';
    c.beginPath();
    c.moveTo(x0, topY - Math.max(0.6, scale * 0.35));
    c.lineTo(x1, tipTopY - Math.max(0.5, scale * 0.28));
    c.lineTo(x1, tipTopY + Math.max(0.8, scale * 0.35));
    c.lineTo(x0, topY + Math.max(1, scale * 0.45));
    c.closePath();
    c.fill();

    // Borda metálica sutil
    c.strokeStyle = isBack ? 'rgba(100, 116, 139, 0.55)' : 'rgba(226, 232, 240, 0.65)';
    c.lineWidth = Math.max(0.8, scale * 0.42);
    c.beginPath();
    c.moveTo(x0, topY);
    c.lineTo(x1, tipTopY);
    c.lineTo(x1, tipTopY + tipH);
    c.lineTo(x0, topY + h);
    c.closePath();
    c.stroke();
    c.restore();
  }

  function drawForceArrow(ox, oy, fx, fy, color, label, refForce, extraOffsetY = 0) {
    const mag = Math.hypot(fx, fy);
    if (mag < 25000) return;
    const len = clamp((mag / refForce) * 102, 46, 134);
    const ux = fx / mag;
    const uy = -fy / mag;
    const ex = ox + ux * len;
    const ey = oy + uy * len;
    const ang = Math.atan2(ey - oy, ex - ox);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.lineTo(-7, -4.5);
    ctx.lineTo(-7, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = ux >= 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    const lx = ex + ux * 12;
    const ly = ey + uy * 12 + extraOffsetY;
    ctx.fillStyle = 'rgba(5, 7, 12, 0.78)';
    const tw = ctx.measureText(label).width;
    ctx.fillRect(ux >= 0 ? lx - 3 : lx - tw - 3, ly - 7, tw + 6, 14);
    ctx.fillStyle = color;
    ctx.fillText(label, lx, ly);
    ctx.restore();
  }

  function renderDemoVectors(sim, shipPx, shipPy) {
    if (!sim.forces || sim.status !== 'FLYING') return;
    const refForce = Math.max(1.2e6, sim.effectiveThrust > 50000 ? 3.5e6 : 2.8e6);
    drawForceArrow(shipPx, shipPy, sim.forces.dragX, sim.forces.dragY, '#ffb347', 'ARRASTO', refForce, -8);
    drawForceArrow(shipPx, shipPy, sim.forces.liftX, sim.forces.liftY, '#22d3ee', 'SUSTENTAÇÃO', refForce, 8);
    drawForceArrow(shipPx, shipPy, sim.forces.thrustX, sim.forces.thrustY, '#60a5fa', 'EMPUXO', refForce, -16);
  }

  function renderFlightGuides(sim, camX, camY, scale, sx, sy, demoMode) {
    const armY = sim.mechazilla ? sim.mechazilla.armY : ARM_NOMINAL_Y;
    const towerSx = worldToScreenX(0, camX, scale, sx);
    const towerSy = worldToScreenY(armY, camY, scale, sy);
    const dxOut = Math.max(24 - towerSx, towerSx - (width - 24), 0);
    const dyOut = Math.max(40 - towerSy, towerSy - (height - 20), 0);
    const guideAlpha = clamp(Math.hypot(dxOut, dyOut) / 90, 0, 1);

    if (guideAlpha > 0.02 && sim.status === 'FLYING') {
      const isShortLandscape = height < 500 && width > height;
      const targetX = isShortLandscape
        ? clamp(towerSx, 150, Math.max(160, width - (demoMode ? 100 : 210)))
        : clamp(towerSx, 96, Math.max(110, width - 96));
      const targetY = isShortLandscape
        ? clamp(towerSy, 78, Math.max(96, height - 145))
        : clamp(towerSy, 118, Math.max(150, height - 210));
      const angle = Math.atan2(towerSy - targetY, towerSx - targetX);
      const distAbs = Math.abs(sim.x);
      const arrow = sim.x < 0 ? '→' : '←';

      ctx.save();
      ctx.globalAlpha = guideAlpha;
      ctx.translate(targetX, targetY);
      ctx.fillStyle = 'rgba(8, 12, 20, 0.86)';
      ctx.strokeStyle = 'rgba(255, 179, 71, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-48, -16, 96, 32, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffb347';
      ctx.font = '700 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `TORRE ${distAbs >= 1000 ? `${(distAbs / 1000).toFixed(1)}k` : `${Math.round(distAbs)}m`} ${arrow}`,
        0,
        0
      );

      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(58, 0);
      ctx.lineTo(50, -6);
      ctx.lineTo(50, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (sim.status === 'FLYING' && sim.speed > 10) {
      const px = worldToScreenX(sim.x, camX, scale, sx);
      const py = worldToScreenY(sim.y, camY, scale, sy);
      const vLen = clamp(sim.speed * 0.14, 18, 72);
      const vx = sim.vx / sim.speed;
      const vy = -sim.vy / sim.speed;
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + vx * vLen, py + vy * vLen);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
      ctx.beginPath();
      ctx.arc(px + vx * vLen, py + vy * vLen, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function render(mode, sim, dt, options = {}) {
    const reducedMotion = Boolean(options.reducedMotion);
    const transitionT = options.transitionT ?? 0;
    const showVectors = Boolean(options.showVectors);
    const demoMode = Boolean(options.demoMode);

    if (mode === 'HOME') {
      updateHomeScene(homeScene, dt);
      updateParticles(worldParticles, dt, 0);
      streamAccum += dt;
      while (streamAccum >= 1 / 60) {
        spawnReentryStreamParticles(sim, false);
        streamAccum -= 1 / 60;
      }

      const homeCam = getHomeCamera(sim);
      const hero = homeCam.hero;
      const shakeAmp = reducedMotion ? 0 : 1.9;
      const shakeX = Math.sin(homeScene.time * 29.7) * shakeAmp + Math.cos(homeScene.time * 43.1) * shakeAmp * 0.5;
      const shakeY = Math.cos(homeScene.time * 34.3) * shakeAmp + Math.sin(homeScene.time * 51.9) * shakeAmp * 0.5;

      renderHomeBackdrop(ctx, homeScene, width, height, {
        reducedMotion,
        transitionT: 0,
        shipLayout: hero,
      });

      const heroState = {
        flapDeflection: reducedMotion ? 0 : Math.sin(homeScene.time * 1.4) * 0.24,
        gimbalAngle: 0,
        spool: 0,
        activeEngines: 3,
        throttle: 0.75,
        plasmaIntensity: 1.08,
        rcsActive: 0,
        zones: {
          nose: { tiles: 98, temp: 1280 },
          belly: { tiles: 97, temp: 1310 },
          flaps: { tiles: 98, temp: 1230 },
        },
        dorsalTemp: 230,
      };

      ctx.save();
      ctx.translate(hero.cx + shakeX, hero.cy + shakeY);
      ctx.rotate(hero.theta);
      drawStarship(ctx, heroState, {
        height: hero.shipHeight,
        detailed: true,
        time: homeScene.time,
      });
      ctx.restore();

      // Mesmas partículas em espaço de mundo desenhadas no mesmo transform da câmera
      ctx.save();
      ctx.translate(width * 0.5 + shakeX, height * 0.52 + shakeY);
      ctx.scale(homeCam.scale, -homeCam.scale);
      ctx.translate(-homeCam.x, -homeCam.y);
      drawParticles(ctx, worldParticles, 'world', 1 / homeCam.scale);
      ctx.restore();
      return;
    }

    if (mode === 'TRANSITION') {
      // UMA ÚNICA nave, UMA ÚNICA câmera e UM ÚNICO pool de partículas do close até o voo real
      updateHomeScene(homeScene, dt);
      updateParticles(worldParticles, dt, 0);
      streamAccum += dt;
      while (streamAccum >= 1 / 60) {
        spawnReentryStreamParticles(sim, false);
        streamAccum -= 1 / 60;
      }

      const eased = easeInOutCubic(clamp(transitionT, 0, 1));
      const tgt = computeSafeCamera(sim, width, height, demoMode);
      const hero = getHomeShipLayout(width, height);

      const flightPx = worldToScreenX(sim.x, tgt.x, tgt.scale, 0);
      const flightPy = worldToScreenY(sim.y, tgt.y, tgt.scale, 0);
      const flightHeight = 50 * tgt.scale;

      const curX = lerp(hero.cx, flightPx, eased);
      const curY = lerp(hero.cy, flightPy, eased);
      const curH = Math.exp(lerp(Math.log(hero.shipHeight), Math.log(flightHeight), eased));
      const curTheta = lerp(hero.theta, sim.theta, eased);

      const camScale = curH / 50;
      const camX = sim.x - (curX - width * 0.5) / camScale;
      const camY = sim.y + (curY - height * 0.52) / camScale;

      camera.x = camX;
      camera.y = camY;
      camera.scale = camScale;

      // Céu real por baixo + fundo da tela inicial desvanecendo enquanto a Terra desce
      renderSky(sim.agl);
      renderClouds(camX, camY, camScale, 0, 0);
      renderHomeBackdrop(ctx, homeScene, width, height, {
        reducedMotion,
        transitionT: eased,
        shipLayout: { cx: curX, cy: curY, shipHeight: curH, theta: curTheta },
      });

      const blendedState = {
        flapDeflection: lerp(Math.sin(homeScene.time * 1.4) * 0.24, sim.flapDeflection, eased),
        gimbalAngle: sim.gimbalAngle,
        spool: sim.spool,
        activeEngines: sim.activeEngines,
        throttle: sim.throttle,
        plasmaIntensity: lerp(1.08, Math.max(0.85, sim.plasmaIntensity), eased),
        rcsActive: sim.rcsActive,
        zones: sim.zones,
        dorsalTemp: sim.dorsalTemp,
      };

      ctx.save();
      ctx.translate(curX, curY);
      ctx.rotate(curTheta);
      drawStarship(ctx, blendedState, {
        height: curH,
        detailed: curH > 140,
        time: homeScene.time,
      });
      ctx.restore();

      // Mesmas partículas vivas acompanhando zoom-out e deslocamento sem fade artificial
      ctx.save();
      ctx.translate(width * 0.5, height * 0.52);
      ctx.scale(camScale, -camScale);
      ctx.translate(-camX, -camY);
      drawParticles(ctx, worldParticles, 'world', 1 / camScale);
      ctx.restore();
      return;
    }

    // Modo FLYING / PAUSED / LANDED / CRASHED
    const tgt = computeSafeCamera(sim, width, height, demoMode);
    const camSmooth = 1 - Math.exp(-dt * 5.2);
    const lock = smoothstep(700, 1400, sim.agl);
    camera.x = lerp(camera.x + (tgt.x - camera.x) * camSmooth, tgt.x, lock);
    camera.y = lerp(camera.y + (tgt.y - camera.y) * camSmooth, tgt.y, lock);
    camera.scale += (tgt.scale - camera.scale) * camSmooth;

    // Garantia matemática absoluta: a nave NUNCA sai da área visível nem fica atrás do painel Demo
    const clampedCam = enforceShipInFrame(camera, sim, width, height, demoMode);
    camera.x = clampedCam.x;
    camera.y = clampedCam.y;

    if (!options.paused) {
      updateWorldParticles(sim, dt, options.simDt ?? dt);
    }

    let targetShake = 0;
    if (!reducedMotion) {
      targetShake += sim.plasmaIntensity * 2.1;
      if (sim.effectiveThrust > 50000) {
        targetShake += (sim.effectiveThrust / (3 * 2750000)) * 4.5 * clamp(1 - sim.agl / 1500, 0.25, 1);
      }
      shake = Math.max(shake * Math.pow(0.06, dt), targetShake);
    } else {
      shake = 0;
    }

    const sx = (Math.random() - 0.5) * 2 * shake;
    const sy = (Math.random() - 0.5) * 2 * shake;

    renderSky(sim.agl);
    renderClouds(camera.x, camera.y, camera.scale, sx, sy);
    renderMechazillaBack(sim, camera.x, camera.y, camera.scale, sx, sy, sim.time);

    ctx.save();
    ctx.translate(width * 0.5 + sx, height * 0.52 + sy);
    ctx.scale(camera.scale, -camera.scale);
    ctx.translate(-camera.x, -camera.y);
    drawParticles(ctx, worldParticles, 'world', 1 / camera.scale);
    ctx.restore();

    const shipPx = worldToScreenX(sim.x, camera.x, camera.scale, sx);
    const shipPy = worldToScreenY(sim.y, camera.y, camera.scale, sy);

    if (sim.status !== 'CRASHED') {
      ctx.save();
      ctx.translate(shipPx, shipPy);
      ctx.rotate(sim.theta);
      drawStarship(ctx, sim, {
        height: 50 * camera.scale,
        detailed: camera.scale >= 2.8,
        time: sim.time,
        highlightControl: demoMode && showVectors,
      });
      ctx.restore();
    }

    // Braço frontal da Mechazilla desenhado À FRENTE do Starship (profundidade 2.5D)
    renderMechazillaFront(sim, camera.x, camera.y, camera.scale, sx, sy);

    if (sim.status !== 'CRASHED' && showVectors) {
      renderDemoVectors(sim, shipPx, shipPy);
    }

    renderFlightGuides(sim, camera.x, camera.y, camera.scale, sx, sy, demoMode);

    if (rudFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 224, 178, ${rudFlash * (reducedMotion ? 0.25 : 0.72)})`;
      ctx.fillRect(0, 0, width, height);
      rudFlash = Math.max(0, rudFlash - dt * 2.8);
    }
  }

  return {
    resize,
    resetEffects,
    prepareHomeScene,
    handoffTransitionParticles,
    snapCamera,
    getShipScreenPos,
    render,
  };
}

function lerpRgb(c1, c2, t) {
  const r = Math.round(lerp(c1[0], c2[0], t));
  const g = Math.round(lerp(c1[1], c2[1], t));
  const b = Math.round(lerp(c1[2], c2[2], t));
  return `rgb(${r}, ${g}, ${b})`;
}
