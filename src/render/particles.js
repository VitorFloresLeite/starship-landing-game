// Pool fixo de partículas sem alocação por frame (plasma, faíscas, fumaça, poeira, RCS, RUD)

const MAX_PARTICLES = 460;

export function createParticlePool() {
  const items = new Array(MAX_PARTICLES);
  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    items[i] = {
      active: false,
      kind: 'spark', // 'spark' | 'smoke' | 'dust' | 'fire' | 'rcs' | 'debris' | 'plasma'
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 2,
      grow: 0,
      life: 0,
      maxLife: 1,
      alpha: 1,
      color: '#ff9a3c',
      rot: 0,
      vrot: 0,
      tailVx: 0,
      tailVy: 0,
    };
  }
  return { items, cursor: 0 };
}

export function clearParticles(pool) {
  for (let i = 0; i < pool.items.length; i += 1) {
    pool.items[i].active = false;
  }
  pool.cursor = 0;
}

export function spawnParticle(pool, opts) {
  const p = pool.items[pool.cursor];
  pool.cursor = (pool.cursor + 1) % pool.items.length;

  p.active = true;
  p.kind = opts.kind || 'spark';
  p.x = opts.x || 0;
  p.y = opts.y || 0;
  p.vx = opts.vx || 0;
  p.vy = opts.vy || 0;
  p.tailVx = opts.tailVx !== undefined ? opts.tailVx : p.vx;
  p.tailVy = opts.tailVy !== undefined ? opts.tailVy : p.vy;
  p.size = opts.size || 2;
  p.grow = opts.grow || 0;
  p.life = 0;
  p.maxLife = opts.maxLife || 1;
  p.alpha = opts.alpha ?? 1;
  p.color = opts.color || '#ffb347';
  p.rot = opts.rot || 0;
  p.vrot = opts.vrot || 0;
}

export function updateParticles(pool, dt, gravity = 0) {
  const list = pool.items;
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i];
    if (!p.active) continue;
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.size = Math.max(0.2, p.size + p.grow * dt);
    p.rot += p.vrot * dt;

    if (p.kind === 'debris') {
      p.vy -= gravity * dt * 0.9;
    } else if (p.kind === 'smoke' || p.kind === 'dust') {
      p.vx *= Math.pow(0.28, dt);
      p.vy *= Math.pow(0.32, dt);
      if (p.kind === 'smoke') p.vy += 4.5 * dt;
    } else if (p.kind === 'fire') {
      p.vy += 12 * dt;
      p.vx *= Math.pow(0.45, dt);
    }
  }
}

export function drawParticles(ctx, pool, mode = 'world', invScale = 1) {
  const list = pool.items;
  ctx.save();
  for (let pass = 0; pass < 2; pass += 1) {
    const additive = pass === 1;
    ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      if (!p.active) continue;
      const isAdd = p.kind === 'spark' || p.kind === 'fire' || p.kind === 'plasma';
      if (isAdd !== additive) continue;

      const t = p.life / p.maxLife;
      const a = p.alpha * (1 - t);
      if (a <= 0.01) continue;

      ctx.globalAlpha = a;
      if (p.kind === 'spark' || p.kind === 'plasma') {
        const maxLenScale = mode === 'screen' ? 0.024 : 0.011;
        const effLen = Math.min(p.life * 0.92, maxLenScale);
        const sx = p.tailVx * effLen;
        const sy = p.tailVy * effLen;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = mode === 'world' ? Math.max(0.8 * invScale, p.size) : p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - sx, p.y - sy);
        ctx.stroke();
      } else if (p.kind === 'debris') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.8, -p.size * 0.35, p.size * 1.6, p.size * 0.7);
        ctx.restore();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function spawnRudExplosion(pool, x, y) {
  for (let i = 0; i < 65; i += 1) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 20 + Math.random() * 145;
    spawnParticle(pool, {
      kind: i % 3 === 0 ? 'spark' : 'fire',
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd + 18,
      size: i % 3 === 0 ? 1.8 + Math.random() * 2.2 : 6 + Math.random() * 14,
      grow: i % 3 === 0 ? -1 : 18 + Math.random() * 22,
      maxLife: 0.55 + Math.random() * 1.35,
      alpha: i % 3 === 0 ? 0.95 : 0.85,
      color: i % 4 === 0 ? '#fff6d6' : i % 2 === 0 ? '#ff7a18' : '#dc2626',
    });
  }
  for (let i = 0; i < 36; i += 1) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 8 + Math.random() * 68;
    spawnParticle(pool, {
      kind: 'smoke',
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 14,
      vx: Math.cos(ang) * spd,
      vy: Math.abs(Math.sin(ang)) * spd * 0.6 + 8,
      size: 10 + Math.random() * 16,
      grow: 20 + Math.random() * 16,
      maxLife: 2.2 + Math.random() * 2.5,
      alpha: 0.55,
      color: i % 2 === 0 ? '#272c38' : '#181c24',
    });
  }
  for (let i = 0; i < 24; i += 1) {
    const ang = Math.random() * Math.PI;
    const spd = 18 + Math.random() * 92;
    spawnParticle(pool, {
      kind: 'debris',
      x,
      y: y + 4,
      vx: Math.cos(ang) * spd * (Math.random() < 0.5 ? 1 : -1),
      vy: Math.sin(ang) * spd + 20,
      size: 1.8 + Math.random() * 3.6,
      maxLife: 2.4 + Math.random() * 2.2,
      alpha: 0.95,
      color: i % 3 === 0 ? '#d8e0eb' : '#4b5563',
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 12,
    });
  }
}
