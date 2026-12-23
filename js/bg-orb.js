(() => {
  const orb = document.getElementById('bg-orb');
  if (!orb) return;

  // Build 60 radial tick marks inside the SVG (every 5th tick is longer & uses --accent2)
  const ticksGroup = orb.querySelector('#orb-ticks');
  if (ticksGroup) {
    const ns = 'http://www.w3.org/2000/svg';
    const frag = document.createDocumentFragment();
    const cx = 200, cy = 200;

    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      const angle = (i * 6 * Math.PI) / 180;
      const r1 = major ? 156 : 163;
      const r2 = 171;

      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', (cx + Math.cos(angle) * r1).toFixed(2));
      line.setAttribute('y1', (cy + Math.sin(angle) * r1).toFixed(2));
      line.setAttribute('x2', (cx + Math.cos(angle) * r2).toFixed(2));
      line.setAttribute('y2', (cy + Math.sin(angle) * r2).toFixed(2));
      line.setAttribute('stroke', major ? 'var(--accent2)' : 'var(--accent)');
      line.setAttribute('stroke-width', major ? '2' : '1');
      line.setAttribute('stroke-opacity', major ? '0.9' : '0.45');
      line.setAttribute('stroke-linecap', 'round');
      frag.appendChild(line);
    }
    ticksGroup.appendChild(frag);
  }

  // Public helper for Moonbyte chat integration
  const VALID_STATES = new Set(['idle', 'listening', 'thinking', 'speaking']);
  const buttons = document.querySelectorAll('.demo-controls button[data-orb-state]');

  function setOrbState(state) {
    const next = VALID_STATES.has(state) ? state : 'idle';
    orb.setAttribute('data-state', next);
    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.orbState === next));
    });
  }

  window.setOrbState = setOrbState;

  // Demo buttons
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => setOrbState(btn.dataset.orbState));
  });
})();