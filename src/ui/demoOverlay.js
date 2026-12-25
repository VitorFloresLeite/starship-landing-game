// Painel didático do Modo Demonstração (Autopiloto Interativo)

export function createDemoOverlay(callbacks = {}) {
  const panel = document.getElementById('demo-panel');
  const elBadge = document.getElementById('demo-badge');
  const elTitle = document.getElementById('demo-title');
  const elDoing = document.getElementById('demo-doing');
  const elWhy = document.getElementById('demo-why');
  const btnSpeed = document.getElementById('demo-speed-btn');
  const btnVectors = document.getElementById('demo-vectors-btn');
  const btnTakeover = document.getElementById('demo-takeover-btn');
  const stageButtons = panel ? Array.from(panel.querySelectorAll('[data-demo-stage]')) : [];

  let lastRenderMs = 0;

  if (btnSpeed) {
    btnSpeed.addEventListener('click', () => {
      if (callbacks.onToggleSpeed) callbacks.onToggleSpeed();
    });
  }
  if (btnVectors) {
    btnVectors.addEventListener('click', () => {
      if (callbacks.onToggleVectors) callbacks.onToggleVectors();
    });
  }
  if (btnTakeover) {
    btnTakeover.addEventListener('click', () => {
      if (callbacks.onTakeover) callbacks.onTakeover();
    });
  }
  for (const btn of stageButtons) {
    btn.addEventListener('click', () => {
      const stage = btn.getAttribute('data-demo-stage');
      if (stage && callbacks.onJumpStage) callbacks.onJumpStage(stage);
    });
  }

  function show(visible) {
    if (panel) panel.hidden = !visible;
    document.body.classList.toggle('is-demo-mode', Boolean(visible));
  }

  function syncControls({ speed, showVectors }) {
    if (btnSpeed) {
      btnSpeed.textContent = `${speed}×`;
      btnSpeed.setAttribute('aria-pressed', String(speed > 1));
    }
    if (btnVectors) {
      btnVectors.setAttribute('aria-pressed', String(Boolean(showVectors)));
    }
  }

  function update(narration, nowMs, force = false) {
    if (!panel || panel.hidden || !narration) return;
    if (!force && nowMs - lastRenderMs < 85) return;
    lastRenderMs = nowMs;

    if (elBadge) elBadge.textContent = `ETAPA ${narration.stepNum}/${narration.totalSteps} · AUTOPILOTO`;
    if (elTitle) elTitle.textContent = narration.title;
    if (elDoing) elDoing.textContent = narration.doing;
    if (elWhy) elWhy.textContent = narration.why;

    for (const btn of stageButtons) {
      const isActive = btn.getAttribute('data-demo-stage') === narration.stageKey;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  return {
    show,
    syncControls,
    update,
  };
}
