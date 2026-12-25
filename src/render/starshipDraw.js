// Desenho procedural de alta fidelidade do Starship Block 2 / V2 (perfil técnico 50m × 9m)

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function thermalColor(temp, alpha = 1) {
  const t = Math.max(0, Math.min(1, (temp - 550) / 1000));
  if (t <= 0.02) return 'rgba(255, 110, 20, 0)';
  const g = Math.min(255, Math.round(70 + t * 175));
  const b = Math.min(255, Math.round(t > 0.65 ? (t - 0.65) * 480 : 12 + t * 40));
  return `rgba(255, ${g}, ${b}, ${Math.min(1, alpha * t)})`;
}

function traceHullPath(ctx, h, w) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  // Ogiva tangente suave Block 2 (cone de ~18 m sobre corpo de 50 m)
  const noseStart = -hh + h * 0.36;
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.bezierCurveTo(hw * 0.34, -hh + h * 0.015, hw * 0.88, -hh + h * 0.14, hw, noseStart);
  ctx.lineTo(hw, hh - h * 0.015);
  ctx.quadraticCurveTo(hw, hh, hw * 0.92, hh);
  ctx.lineTo(-hw * 0.92, hh);
  ctx.quadraticCurveTo(-hw, hh, -hw, hh - h * 0.015);
  ctx.lineTo(-hw, noseStart);
  ctx.bezierCurveTo(-hw * 0.88, -hh + h * 0.14, -hw * 0.34, -hh + h * 0.015, 0, -hh);
  ctx.closePath();
}

export function drawStarship(ctx, state, options = {}) {
  const height = options.height ?? 50; // m no mundo ou px no close
  const width = height * (9 / 50);
  const hw = width * 0.5;
  const hh = height * 0.5;
  const detailed = Boolean(options.detailed);
  const time = options.time ?? 0;
  const highlightControl = Boolean(options.highlightControl);

  const flapDef = clamp(state.flapDeflection ?? 0, -1, 1);
  const gimbal = state.gimbalAngle ?? 0;
  const spool = state.spool ?? 0;
  const activeEngines = state.activeEngines ?? 3;
  const throttle = state.throttle ?? 0.75;
  const plasma = state.plasmaIntensity ?? 0;
  const rcs = state.rcsActive ?? 0;
  const zones = state.zones || {
    nose: { tiles: 100, temp: 300 },
    belly: { tiles: 100, temp: 300 },
    flaps: { tiles: 100, temp: 300 },
  };
  const dorsalTemp = state.dorsalTemp ?? 120;

  // Espaço local: -y = NARIZ, +y = CAUDA/MOTORES, +x = BARRIGA (TPS), -x = DORSO (aço inox 304L)

  // 1) Bainha de plasma e onda de choque (additive)
  if (plasma > 0.04) {
    drawPlasmaSheath(ctx, height, width, plasma, time, detailed, zones);
  }

  // 2) Flaps proporcionais Block 2 (APENAS dorso/borda -x, estilo skydiver 2.5D)
  // Convenção GNC: 0° = estendido (arrasto máximo), 90° = recolhido/dobrado (arrasto mínimo)
  const flapDamage = Math.max(0, 1 - zones.flaps.tiles / 100);
  const fwdExtend = state.flaps
    ? clamp(0.14 + (1 - (state.flaps.fwdL + state.flaps.fwdR) / 180) * 0.86, 0.14, 1.0)
    : clamp(0.56 - flapDef * 0.44, 0.14, 1.0);
  const aftExtend = state.flaps
    ? clamp(0.14 + (1 - (state.flaps.aftL + state.flaps.aftR) / 180) * 0.86, 0.14, 1.0)
    : clamp(0.56 + flapDef * 0.44, 0.14, 1.0);

  // Flap dianteiro compacto Block 2 (~5,0 m máx) montado no topo da ogiva
  drawSkydiverFlap(ctx, {
    mountX: -hw * 0.76,
    topY: -hh + height * 0.175,
    botY: -hh + height * 0.305,
    maxSpan: width * 0.56,
    extend: fwdExtend,
    temp: zones.flaps.temp * (0.9 + fwdExtend * 0.2),
    damageRatio: flapDamage,
    isForward: true,
    detailed,
    highlight: highlightControl && flapDef < -0.18,
  });

  // Flap traseiro esguio Block 2 (~7,7 m máx) montado junto à saia traseira
  drawSkydiverFlap(ctx, {
    mountX: -hw * 0.90,
    topY: hh - height * 0.285,
    botY: hh - height * 0.015,
    maxSpan: width * 0.86,
    extend: aftExtend,
    temp: zones.flaps.temp * (0.9 + aftExtend * 0.22),
    damageRatio: flapDamage,
    isForward: false,
    detailed,
    highlight: highlightControl && flapDef > 0.18,
  });

  // 3) 3 motores Raptor 3 na saia traseira com gimbal FISICAMENTE CORRETO (-gimbal * 0.92)
  // Pela 3ª lei de Newton: torque anti-horário (gimbal < 0) aponta bocais p/ ESQUERDA (-x)
  const engineOffsets = [-hw * 0.44, 0, hw * 0.44];
  const firingCount = spool > 0.02 ? activeEngines : 0;

  // Interior escuro da baia de motores (skirt recess)
  ctx.fillStyle = '#070a10';
  ctx.fillRect(-hw * 0.82, hh - width * 0.18, width * 0.82, width * 0.24);

  for (let i = 0; i < 3; i += 1) {
    const ex = engineOffsets[i];
    const activeByConfig = activeEngines === 1 ? i === 1 : activeEngines === 2 ? (i === 0 || i === 2) : true;
    const lit = firingCount > 0 && activeByConfig;

    ctx.save();
    ctx.translate(ex, hh - width * 0.06);
    ctx.rotate(-gimbal * 0.92);

    if (lit) {
      drawRaptorPlume(ctx, width, spool, throttle, Boolean(state.spooling), time + i * 0.37, detailed);
    }

    // Sino esculpido do Raptor 3 (câmara + bocal com nervuras regenerativas)
    const bellW = width * 0.23;
    const bellH = width * 0.34;
    const bellGrad = ctx.createLinearGradient(-bellW, 0, bellW, 0);
    bellGrad.addColorStop(0, '#111827');
    bellGrad.addColorStop(0.32, '#475569');
    bellGrad.addColorStop(0.55, '#94a3b8');
    bellGrad.addColorStop(0.85, '#1f2937');
    bellGrad.addColorStop(1, '#0b0f17');
    ctx.fillStyle = bellGrad;
    ctx.beginPath();
    ctx.moveTo(-bellW * 0.48, 0);
    ctx.lineTo(bellW * 0.48, 0);
    ctx.quadraticCurveTo(bellW * 0.72, bellH * 0.45, bellW, bellH);
    ctx.lineTo(-bellW, bellH);
    ctx.quadraticCurveTo(-bellW * 0.72, bellH * 0.45, -bellW * 0.48, 0);
    ctx.closePath();
    ctx.fill();

    // Anel de reforço do bocal
    ctx.strokeStyle = detailed ? 'rgba(226, 232, 240, 0.28)' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = Math.max(0.4, width * 0.025);
    ctx.beginPath();
    ctx.moveTo(-bellW * 0.88, bellH * 0.72);
    ctx.lineTo(bellW * 0.88, bellH * 0.72);
    ctx.stroke();

    if (highlightControl && lit && Math.abs(gimbal) > 0.05) {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.lineWidth = Math.max(0.8, width * 0.045);
      ctx.strokeRect(-bellW * 1.05, 0, bellW * 2.1, bellH * 1.02);
    }
    ctx.restore();
  }

  // 4) Fuselagem principal em aço inoxidável 304L
  ctx.save();
  traceHullPath(ctx, height, width);
  ctx.clip();

  const steelGrad = ctx.createLinearGradient(-hw, 0, hw, 0);
  steelGrad.addColorStop(0, '#141c28');
  steelGrad.addColorStop(0.14, '#3e4c5f');
  steelGrad.addColorStop(0.32, '#cbd5e1');
  steelGrad.addColorStop(0.42, '#f1f5f9');
  steelGrad.addColorStop(0.56, '#94a3b8');
  steelGrad.addColorStop(0.76, '#334155');
  steelGrad.addColorStop(1, '#0b101b');
  ctx.fillStyle = steelGrad;
  ctx.fillRect(-hw, -hh, width, height);

  // Variação sutil de tonalidade entre anéis de aço soldado
  const rings = detailed ? 16 : 10;
  for (let i = 0; i < rings; i += 1) {
    const ry = -hh + (i / rings) * height;
    const rh = height / rings;
    const tone = ((i * 7 + 3) % 5) - 2; // -2..+2
    ctx.fillStyle = tone > 0
      ? `rgba(255, 255, 255, ${0.018 * tone})`
      : `rgba(15, 23, 42, ${0.024 * -tone})`;
    ctx.fillRect(-hw, ry, width * 0.56, rh);
  }

  // Geada criogênica suave nos tanques LOX / CH4 durante queda subsônica/fria
  if (plasma < 0.14) {
    const frostAlpha = clamp((0.14 - plasma) / 0.14, 0, 1) * 0.32;
    const frostGrad = ctx.createLinearGradient(-hw, hh - height * 0.56, -hw, hh - height * 0.08);
    frostGrad.addColorStop(0, 'rgba(226, 240, 255, 0)');
    frostGrad.addColorStop(0.14, `rgba(226, 242, 255, ${frostAlpha})`);
    frostGrad.addColorStop(0.55, `rgba(241, 248, 255, ${frostAlpha * 0.85})`);
    frostGrad.addColorStop(0.88, `rgba(226, 240, 255, ${frostAlpha * 0.65})`);
    frostGrad.addColorStop(1, 'rgba(226, 240, 255, 0)');
    ctx.fillStyle = frostGrad;
    ctx.fillRect(-hw, hh - height * 0.56, hw * 1.12, height * 0.48);
  }

  // Brilho de reentrada refletido no aço dorsal/lateral + luz fria da Terra no dorso
  if (plasma > 0.06) {
    const rimGrad = ctx.createLinearGradient(-hw, 0, hw, 0);
    rimGrad.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    rimGrad.addColorStop(0.28, 'rgba(56, 189, 248, 0.06)');
    rimGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    rimGrad.addColorStop(0.82, thermalColor(Math.max(zones.belly.temp, 820), 0.38 * plasma));
    rimGrad.addColorStop(1, thermalColor(Math.max(zones.belly.temp, 1150), 0.88 * plasma));
    ctx.fillStyle = rimGrad;
    ctx.fillRect(-hw, -hh, width, height);
  }

  // Superaquecimento dorsal crítico (aço exposto)
  if (dorsalTemp > 420) {
    const dGrad = ctx.createLinearGradient(-hw, 0, 0, 0);
    dGrad.addColorStop(0, thermalColor(dorsalTemp, 0.92));
    dGrad.addColorStop(1, 'rgba(255, 80, 0, 0)');
    ctx.fillStyle = dGrad;
    ctx.fillRect(-hw, -hh, hw, height);
  }

  // Costuras de solda circunferenciais e divisórias internas (Payload / CH4 / LOX)
  const shieldX = hw * 0.02;
  ctx.lineWidth = Math.max(0.4, height * 0.0026);
  for (let i = 1; i < rings; i += 1) {
    const ry = -hh + (i / rings) * height;
    ctx.strokeStyle = detailed ? 'rgba(15, 23, 42, 0.42)' : 'rgba(15, 23, 42, 0.3)';
    ctx.beginPath();
    ctx.moveTo(-hw, ry);
    ctx.lineTo(shieldX, ry);
    ctx.stroke();
    if (detailed) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.moveTo(-hw, ry + height * 0.002);
      ctx.lineTo(shieldX, ry + height * 0.002);
      ctx.stroke();
    }
  }

  // Detalhes estruturais no lado inoxidável (-x)
  if (detailed) {
    // Duto longitudinal (raceway)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
    ctx.fillRect(-hw * 0.72, -hh + height * 0.36, hw * 0.11, height * 0.59);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.fillRect(-hw * 0.61, -hh + height * 0.36, hw * 0.03, height * 0.59);

    // Linhas da porta de carga Starlink (payload bay)
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.lineWidth = Math.max(0.5, width * 0.022);
    ctx.strokeRect(-hw * 0.62, -hh + height * 0.26, hw * 0.48, height * 0.13);

    // Portas RCS / válvulas de respiro traseiras e dianteiras
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-hw * 0.86, -hh + height * 0.34, hw * 0.16, height * 0.016);
    ctx.fillRect(-hw * 0.86, hh - height * 0.11, hw * 0.18, height * 0.014);
    ctx.fillRect(-hw * 0.48, hh - height * 0.075, hw * 0.18, height * 0.02);

    // Anel sutil de divisória dos tanques (bulkhead)
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.52)';
    ctx.lineWidth = Math.max(0.7, height * 0.004);
    for (const frac of [0.43, 0.69]) {
      const yB = -hh + height * frac;
      ctx.beginPath();
      ctx.moveTo(-hw, yB);
      ctx.lineTo(shieldX, yB);
      ctx.stroke();
    }

    // Faixa sutil de acabamento / reflexo especular vertical
    const specGrad = ctx.createLinearGradient(-hw * 0.4, 0, -hw * 0.18, 0);
    specGrad.addColorStop(0, 'rgba(255,255,255,0)');
    specGrad.addColorStop(0.5, 'rgba(255,255,255,0.42)');
    specGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = specGrad;
    ctx.fillRect(-hw * 0.4, -hh + height * 0.1, hw * 0.22, height * 0.89);
  }

  // Escudo térmico preto (TPS) ocupando rigorosamente a face barlavento (+x)
  const shieldGrad = ctx.createLinearGradient(shieldX, 0, hw, 0);
  shieldGrad.addColorStop(0, '#090c12');
  shieldGrad.addColorStop(0.52, '#121722');
  shieldGrad.addColorStop(1, '#06080d');
  ctx.fillStyle = shieldGrad;
  ctx.fillRect(shieldX, -hh, hw - shieldX + 1, height);

  if (detailed) {
    drawHeatTilesDetailed(ctx, shieldX, hw, -hh, height, zones, plasma, time);
  } else {
    if (zones.nose.temp > 620) {
      ctx.fillStyle = thermalColor(zones.nose.temp, 0.85);
      ctx.fillRect(shieldX, -hh, hw - shieldX + 1, height * 0.36);
    }
    if (zones.belly.temp > 620) {
      ctx.fillStyle = thermalColor(zones.belly.temp, 0.78);
      ctx.fillRect(hw * 0.28, -hh + height * 0.36, hw * 0.74, height * 0.64);
    }
  }

  // Faixa de vedação da saia metálica entre aço e tiles
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
  ctx.lineWidth = Math.max(0.5, width * 0.025);
  ctx.beginPath();
  ctx.moveTo(shieldX, -hh);
  ctx.lineTo(shieldX, hh);
  ctx.stroke();

  // Escotilha/aro da saia de motores na base
  ctx.fillStyle = 'rgba(7, 10, 16, 0.78)';
  ctx.fillRect(-hw, hh - height * 0.028, width, height * 0.03);

  ctx.restore();

  // 5) Carenagens das dobradiças dos flaps (aero-hinges) por cima da junção dorso/flap
  drawHingeFairing(ctx, -hw * 0.82, -hh + height * 0.175, -hh + height * 0.305, width * 0.14);
  drawHingeFairing(ctx, -hw * 0.94, hh - height * 0.285, hh - height * 0.015, width * 0.16);

  // 6) Pinos de captura (lifting lugs) para a Mechazilla (+11 m acima do CM, logo abaixo dos flaps dianteiros)
  const yPin = -hh + height * 0.28;
  const pinLen = width * 0.135;
  const pinThick = Math.max(1.1, width * 0.085);
  const collarH = Math.max(2.0, height * 0.022);
  ctx.save();
  for (const side of [-1, 1]) {
    const px = side * hw;
    // Colarinho térmico escuro de reforço soldado ao casco
    ctx.fillStyle = side > 0 ? '#0b0f18' : '#1e293b';
    ctx.fillRect(
      side > 0 ? px - width * 0.08 : px - width * 0.06,
      yPin - collarH * 0.55,
      width * 0.14,
      collarH * 1.1
    );
    // Pino de aço/titânio saliente onde os braços chopsticks travam
    const lugGrad = ctx.createLinearGradient(px, yPin - pinThick * 0.6, px, yPin + pinThick * 0.6);
    lugGrad.addColorStop(0, '#f8fafc');
    lugGrad.addColorStop(0.55, '#94a3b8');
    lugGrad.addColorStop(1, '#334155');
    ctx.fillStyle = lugGrad;
    ctx.beginPath();
    ctx.roundRect(
      side > 0 ? px - width * 0.01 : px - pinLen,
      yPin - pinThick * 0.5,
      pinLen + width * 0.01,
      pinThick,
      Math.max(0.6, pinThick * 0.35)
    );
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.lineWidth = Math.max(0.4, width * 0.018);
    ctx.stroke();

    // Suporte / tampa de retenção na ponta do pino
    if (detailed) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(
        side > 0 ? px + pinLen * 0.85 : px - pinLen * 1.05,
        yPin - pinThick * 0.72,
        pinLen * 0.22,
        pinThick * 1.44
      );
    }
  }
  ctx.restore();

  // Contorno externo sutil do casco
  traceHullPath(ctx, height, width);
  ctx.strokeStyle =
    plasma > 0.25
      ? thermalColor(Math.max(zones.belly.temp, 1180), 0.72 * plasma)
      : 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = Math.max(0.5, width * 0.03);
  ctx.stroke();

  // 7) Jatos RCS de gás frio (quando ativos)
  if (rcs !== 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const jetLen = width * (1.15 + Math.sin(time * 60) * 0.16);
    // rcs > 0 (rotação horária) -> empurra nariz p/ direita (+x), jato sai em -x no nariz e +x na cauda
    if (rcs > 0) {
      drawRcsJet(ctx, -hw * 0.85, -hh + height * 0.22, -jetLen, -jetLen * 0.06, width * 0.22);
      drawRcsJet(ctx, hw, hh - height * 0.14, jetLen, jetLen * 0.06, width * 0.22);
    } else {
      drawRcsJet(ctx, hw * 0.85, -hh + height * 0.22, jetLen, -jetLen * 0.06, width * 0.22);
      drawRcsJet(ctx, -hw, hh - height * 0.14, -jetLen, jetLen * 0.06, width * 0.22);
    }
    ctx.restore();
  }
}

function drawSkydiverFlap(ctx, opts) {
  const { mountX, topY, botY, maxSpan, extend, temp, damageRatio, isForward, detailed, highlight } = opts;
  const span = maxSpan * extend;
  const h = botY - topY;

  ctx.save();
  ctx.beginPath();
  if (isForward) {
    // Perfil trapezoidal compacto do flap dianteiro Block 2
    ctx.moveTo(mountX, topY);
    ctx.lineTo(mountX - span * 0.72, topY + h * 0.42);
    ctx.lineTo(mountX - span, topY + h * 0.86);
    ctx.lineTo(mountX, botY);
  } else {
    // Perfil delta esguio do flap traseiro Block 2
    ctx.moveTo(mountX, topY);
    ctx.lineTo(mountX - span * 0.96, topY + h * 0.44);
    ctx.lineTo(mountX - span, botY - h * 0.08);
    ctx.lineTo(mountX, botY);
  }
  ctx.closePath();

  // Escurece quando dobrado para trás (perspectiva 2.5D de profundidade)
  const shadeLight = Math.round(30 + extend * 26);
  const grad = ctx.createLinearGradient(mountX, topY, mountX - span, botY);
  grad.addColorStop(0, `rgb(${shadeLight + 12}, ${shadeLight + 20}, ${shadeLight + 34})`);
  grad.addColorStop(0.65, damageRatio > 0.25 ? '#431407' : `rgb(${shadeLight}, ${shadeLight + 8}, ${shadeLight + 20})`);
  grad.addColorStop(1, damageRatio > 0.35 ? '#7c2d12' : '#0f172a');
  ctx.fillStyle = grad;
  ctx.fill();

  // Nervura de sombra quando parcialmente dobrado
  if (detailed && extend < 0.78) {
    ctx.fillStyle = `rgba(2, 6, 23, ${(0.78 - extend) * 0.48})`;
    ctx.fill();
  }

  // Borda de ataque aquecida apenas quando exposta ao fluxo
  const edgeHeat = temp * (0.78 + extend * 0.26);
  if (highlight) {
    ctx.strokeStyle = 'rgba(255, 179, 71, 0.95)';
    ctx.lineWidth = Math.max(1.4, span * 0.06);
  } else {
    ctx.strokeStyle = edgeHeat > 720 ? thermalColor(edgeHeat, 0.95) : 'rgba(148, 163, 184, 0.48)';
    ctx.lineWidth = edgeHeat > 940 ? Math.max(1.3, span * 0.045) : 0.85;
  }
  ctx.stroke();

  // Marca de burn-through se os tiles do flap caíram abaixo de 70%
  if (damageRatio > 0.2) {
    ctx.fillStyle = `rgba(255, 130, 30, ${Math.min(0.85, damageRatio * 0.9)})`;
    ctx.beginPath();
    ctx.arc(mountX - span * 0.74, topY + h * 0.56, Math.min(span, h) * 0.19 * damageRatio, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHingeFairing(ctx, x, topY, botY, thickness) {
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(x + thickness * 0.2, topY);
  ctx.lineTo(x - thickness * 0.75, topY + (botY - topY) * 0.08);
  ctx.lineTo(x - thickness * 0.75, botY - (botY - topY) * 0.06);
  ctx.lineTo(x + thickness * 0.2, botY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
}

function drawHeatTilesDetailed(ctx, x0, x1, y0, height, zones, plasma, time) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0 + 1, height);
  ctx.clip();

  const tileH = height / 34;
  const tileW = (x1 - x0) / 4.6;
  const pulse = 0.92 + Math.sin(time * 24) * 0.08;

  ctx.lineWidth = Math.max(0.32, tileW * 0.08);

  for (let row = 0; row < 34; row += 1) {
    const ry = y0 + row * tileH;
    const isNose = row < 12;
    const z = isNose ? zones.nose : zones.belly;
    const missingThreshold = (100 - z.tiles) / 100;
    const offset = row % 2 === 0 ? 0 : tileW * 0.5;

    for (let col = -1; col < 6; col += 1) {
      const rx = x0 + col * tileW + offset;
      const hash = Math.abs(Math.sin((row * 31.7 + col * 17.3) * 1.13));
      const isMissing = hash < missingThreshold;

      const glowAlpha = Math.max(0, (z.temp - 720) / 920) * pulse;
      if (isMissing) {
        ctx.fillStyle = plasma > 0.15 ? 'rgba(255, 224, 150, 0.85)' : '#1a1817';
      } else {
        const shade = 11 + Math.floor(hash * 14);
        ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 8})`;
      }

      const cx = rx + tileW * 0.5;
      const cy = ry + tileH * 0.5;
      const thw = tileW * 0.47;
      const thh = tileH * 0.49;
      ctx.beginPath();
      ctx.moveTo(cx - thw * 0.5, cy - thh);
      ctx.lineTo(cx + thw * 0.5, cy - thh);
      ctx.lineTo(cx + thw, cy);
      ctx.lineTo(cx + thw * 0.5, cy + thh);
      ctx.lineTo(cx - thw * 0.5, cy + thh);
      ctx.lineTo(cx - thw, cy);
      ctx.closePath();
      ctx.fill();

      if (glowAlpha > 0.04 || plasma > 0.15) {
        ctx.strokeStyle = thermalColor(Math.max(z.temp, 1020), Math.max(glowAlpha * 0.85, plasma * 0.42));
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
        ctx.stroke();
      }
    }
  }

  const leadGlow = ctx.createLinearGradient(x0, 0, x1, 0);
  leadGlow.addColorStop(0, 'rgba(255, 110, 20, 0)');
  leadGlow.addColorStop(0.55, thermalColor(zones.belly.temp, 0.12 + plasma * 0.2));
  leadGlow.addColorStop(1, thermalColor(Math.max(zones.belly.temp, zones.nose.temp, 1180), Math.min(0.88, 0.26 + plasma * 0.58)));
  ctx.fillStyle = leadGlow;
  ctx.fillRect(x0, y0, x1 - x0 + 2, height);
  ctx.restore();
}

function drawPlasmaSheath(ctx, height, width, plasma, time, detailed, zones) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const flicker = 0.92 + Math.sin(time * 36) * 0.06 + Math.cos(time * 59) * 0.04;
  const p = Math.min(1.25, plasma * flicker);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Camada 1: Halo atmosférico ionizado completamente esfumado
  ctx.save();
  ctx.translate(hw * 1.15, -hh * 0.02);
  ctx.scale(detailed ? 0.52 : 0.65, 1.0);
  const outerR = hh * 1.38;
  const outerGrad = ctx.createRadialGradient(hw * 0.25, 0, width * 0.12, 0, 0, outerR);
  outerGrad.addColorStop(0, `rgba(255, 240, 196, ${0.42 * p})`);
  outerGrad.addColorStop(0.28, `rgba(255, 128, 32, ${0.38 * p})`);
  outerGrad.addColorStop(0.58, `rgba(220, 48, 28, ${0.18 * p})`);
  outerGrad.addColorStop(0.84, `rgba(180, 38, 60, ${0.06 * p})`);
  outerGrad.addColorStop(1, 'rgba(120, 20, 20, 0)');
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const shockOffset = width * (0.28 + 0.06 * p);
  ctx.save();
  if (typeof ctx.filter === 'string') {
    ctx.filter = detailed ? `blur(${Math.max(4, width * 0.12).toFixed(1)}px)` : 'blur(3px)';
  }
  const warmGrad = ctx.createLinearGradient(0, -hh * 1.08, 0, hh * 1.15);
  warmGrad.addColorStop(0, 'rgba(255, 130, 35, 0)');
  warmGrad.addColorStop(0.1, `rgba(255, 145, 38, ${0.72 * p})`);
  warmGrad.addColorStop(0.5, `rgba(255, 118, 24, ${0.78 * p})`);
  warmGrad.addColorStop(0.88, `rgba(234, 88, 12, ${0.5 * p})`);
  warmGrad.addColorStop(1, 'rgba(194, 65, 12, 0)');
  ctx.strokeStyle = warmGrad;
  ctx.lineWidth = width * (0.58 + 0.14 * p);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hw * 0.15, -hh * 1.02);
  ctx.bezierCurveTo(hw + shockOffset * 2.1, -hh * 0.72, hw + shockOffset * 2.4, -hh * 0.15, hw + shockOffset * 2.15, hh * 0.96);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  if (typeof ctx.filter === 'string') {
    ctx.filter = detailed ? `blur(${Math.max(2, width * 0.055).toFixed(1)}px)` : 'blur(1.5px)';
  }
  const noseBoost = Math.max(0, (zones.nose.temp - 800) / 700);
  const coreGrad = ctx.createLinearGradient(0, -hh * 1.04, 0, hh * 1.02);
  coreGrad.addColorStop(0, 'rgba(255, 252, 232, 0)');
  coreGrad.addColorStop(0.08, `rgba(255, 250, 224, ${Math.min(1, (0.82 + noseBoost * 0.25) * p)})`);
  coreGrad.addColorStop(0.45, `rgba(255, 236, 185, ${0.86 * p})`);
  coreGrad.addColorStop(0.9, `rgba(255, 178, 86, ${0.52 * p})`);
  coreGrad.addColorStop(1, 'rgba(255, 120, 30, 0)');
  ctx.strokeStyle = coreGrad;
  ctx.lineWidth = width * (0.24 + 0.06 * p);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hw * 0.1, -hh * 0.99);
  ctx.bezierCurveTo(hw + shockOffset * 1.2, -hh * 0.72, hw + shockOffset * 1.4, -hh * 0.1, hw + shockOffset * 1.15, hh * 0.94);
  ctx.stroke();
  ctx.restore();

  const noseR = width * (1.25 + noseBoost * 0.65);
  const noseGrad = ctx.createRadialGradient(hw * 0.45, -hh * 0.9, width * 0.08, hw * 0.45, -hh * 0.85, noseR);
  noseGrad.addColorStop(0, `rgba(255, 255, 240, ${Math.min(0.95, 0.72 * p)})`);
  noseGrad.addColorStop(0.38, `rgba(255, 168, 60, ${0.46 * p})`);
  noseGrad.addColorStop(1, 'rgba(255, 90, 20, 0)');
  ctx.fillStyle = noseGrad;
  ctx.beginPath();
  ctx.arc(hw * 0.45, -hh * 0.85, noseR, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawRaptorPlume(ctx, width, spool, throttle, spooling, t, detailed) {
  const intensity = Math.max(0.15, spool * (0.55 + throttle * 0.75));
  const len = width * (2.6 + intensity * 3.8) * (0.94 + Math.sin(t * 70) * 0.06);
  const spread = width * (0.26 + 0.16 * intensity);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  if (spooling && spool < 0.48) {
    const teaAlpha = (1 - spool / 0.48) * 0.9;
    const teaGrad = ctx.createRadialGradient(0, width * 0.32, 0.2, 0, width * 0.5, spread * 3.2);
    teaGrad.addColorStop(0, `rgba(220, 255, 170, ${teaAlpha})`);
    teaGrad.addColorStop(0.5, `rgba(74, 222, 128, ${teaAlpha * 0.75})`);
    teaGrad.addColorStop(1, 'rgba(34, 197, 94, 0)');
    ctx.fillStyle = teaGrad;
    ctx.beginPath();
    ctx.arc(0, width * 0.48, spread * 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const plumeGrad = ctx.createLinearGradient(0, width * 0.2, 0, len);
  plumeGrad.addColorStop(0, `rgba(255, 255, 255, ${0.95 * intensity})`);
  plumeGrad.addColorStop(0.22, `rgba(186, 230, 253, ${0.82 * intensity})`);
  plumeGrad.addColorStop(0.62, `rgba(96, 165, 250, ${0.42 * intensity})`);
  plumeGrad.addColorStop(1, 'rgba(37, 99, 235, 0)');

  ctx.fillStyle = plumeGrad;
  ctx.beginPath();
  ctx.moveTo(-spread * 0.65, width * 0.26);
  ctx.quadraticCurveTo(-spread * 1.15, len * 0.5, 0, len);
  ctx.quadraticCurveTo(spread * 1.15, len * 0.5, spread * 0.65, width * 0.26);
  ctx.closePath();
  ctx.fill();

  const diamonds = detailed ? 4 : 3;
  ctx.fillStyle = `rgba(255, 252, 240, ${Math.min(0.95, 0.8 * intensity)})`;
  for (let d = 0; d < diamonds; d += 1) {
    const dy = width * 0.62 + (d + 0.4) * (len * 0.16);
    const dw = spread * (0.45 - d * 0.08);
    const dh = len * 0.052;
    ctx.beginPath();
    ctx.moveTo(0, dy - dh);
    ctx.lineTo(dw, dy);
    ctx.lineTo(0, dy + dh);
    ctx.lineTo(-dw, dy);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawRcsJet(ctx, x, y, dx, dy, width) {
  const grad = ctx.createLinearGradient(x, y, x + dx, y + dy);
  grad.addColorStop(0, 'rgba(241, 245, 249, 0.92)');
  grad.addColorStop(0.5, 'rgba(203, 213, 225, 0.48)');
  grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x, y - width * 0.22);
  ctx.lineTo(x + dx, y + dy - width);
  ctx.lineTo(x + dx, y + dy + width);
  ctx.lineTo(x, y + width * 0.22);
  ctx.closePath();
  ctx.fill();
}
