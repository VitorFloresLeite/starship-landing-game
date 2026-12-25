// Fundo cinematográfico da reentrada (NÃO desenha nave nem partículas: ambos são únicos no renderer principal)
export function createHomeScene() {
  const stars = [];
  for (let i = 0; i < 110; i += 1) {
    stars.push({
      x: Math.random(),
      y: Math.random() * 0.78,
      r: 0.6 + Math.random() * 1.4,
      a: 0.25 + Math.random() * 0.65,
      tw: Math.random() * Math.PI * 2,
    });
  }
  return {
    time: 0,
    stars,
  };
}

export function getHomeShipLayout(width, height) {
  const isPortrait = width < height;
  const menuWidth = isPortrait ? Math.min(width * 0.56, 224) : Math.min(Math.max(width * 0.28, 250), 370);
  const availW = width - menuWidth * (isPortrait ? 0.5 : 0.72);
  const cx = isPortrait ? width * 0.72 : menuWidth + availW * 0.46;
  const cy = isPortrait ? height * 0.44 : height * 0.46;
  const shipHeight = isPortrait
    ? Math.max(240, Math.min(height * 0.52, width * 0.88))
    : Math.max(330, Math.min(height * 0.76, width * 0.42));
  const theta = (30 * Math.PI) / 180; // idêntico a INITIAL_THETA da simulação
  return { cx, cy, shipHeight, theta };
}

export function updateHomeScene(scene, dt) {
  scene.time += dt;
}

export function renderHomeBackdrop(ctx, scene, width, height, options = {}) {
  const reducedMotion = Boolean(options.reducedMotion);
  const transitionT = options.transitionT ?? 0;
  const fade = Math.max(0, 1 - transitionT);
  const t = scene.time;
  const { cx, cy, shipHeight, theta } = options.shipLayout || getHomeShipLayout(width, height);

  if (fade <= 0.005) return;

  ctx.save();
  ctx.globalAlpha = fade;

  // 1) Fundo espacial crepuscular
  const bg = ctx.createLinearGradient(0, 0, width * 0.6, height);
  bg.addColorStop(0, '#020409');
  bg.addColorStop(0.55, '#070f1e');
  bg.addColorStop(1, '#122645');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 2) Estrelas sutis
  for (let i = 0; i < scene.stars.length; i += 1) {
    const s = scene.stars[i];
    const tw = reducedMotion ? 1 : 0.72 + Math.sin(t * 2.1 + s.tw) * 0.28;
    ctx.globalAlpha = s.a * tw * fade;
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = fade;

  // 3) Curvatura da Terra deslizando suavemente para baixo durante o zoom-out
  const earthRadius = Math.max(width, height) * 1.65;
  const earthX = width * 0.68;
  const earthY = height * 0.90 + earthRadius + transitionT * height * 0.42;

  const atmoGlow = ctx.createRadialGradient(
    earthX,
    earthY,
    earthRadius * 0.96,
    earthX,
    earthY,
    earthRadius * 1.13
  );
  atmoGlow.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
  atmoGlow.addColorStop(0.28, 'rgba(37, 99, 235, 0.36)');
  atmoGlow.addColorStop(0.65, 'rgba(14, 165, 233, 0.08)');
  atmoGlow.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = atmoGlow;
  ctx.beginPath();
  ctx.arc(earthX, earthY, earthRadius * 1.13, 0, Math.PI * 2);
  ctx.fill();

  const earthFill = ctx.createRadialGradient(
    earthX - earthRadius * 0.12,
    earthY - earthRadius * 0.96,
    earthRadius * 0.08,
    earthX,
    earthY,
    earthRadius
  );
  earthFill.addColorStop(0, '#0f2f5c');
  earthFill.addColorStop(0.55, '#081b36');
  earthFill.addColorStop(1, '#02060f');
  ctx.fillStyle = earthFill;
  ctx.beginPath();
  ctx.arc(earthX, earthY, earthRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.62)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(earthX, earthY, earthRadius, Math.PI * 1.15, Math.PI * 1.9);
  ctx.stroke();

  // 4) Iluminação ambiente de plasma + cauda esfumada acompanhando a nave
  const ambientPlasma = ctx.createRadialGradient(
    cx + shipHeight * 0.12,
    cy,
    shipHeight * 0.06,
    cx,
    cy,
    Math.max(width, height) * 0.78
  );
  ambientPlasma.addColorStop(0, 'rgba(255, 130, 32, 0.24)');
  ambientPlasma.addColorStop(0.45, 'rgba(234, 88, 12, 0.09)');
  ambientPlasma.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = ambientPlasma;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(theta - 0.16);
  ctx.globalCompositeOperation = 'lighter';
  ctx.scale(1.65, 0.68);
  const wakeR = shipHeight * 0.68;
  const wakeGrad = ctx.createRadialGradient(-wakeR * 0.34, 0, wakeR * 0.04, -wakeR * 0.36, 0, wakeR);
  wakeGrad.addColorStop(0, 'rgba(255, 165, 65, 0.28)');
  wakeGrad.addColorStop(0.32, 'rgba(234, 88, 12, 0.15)');
  wakeGrad.addColorStop(0.68, 'rgba(185, 28, 28, 0.05)');
  wakeGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = wakeGrad;
  ctx.beginPath();
  ctx.arc(-wakeR * 0.36, 0, wakeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}
