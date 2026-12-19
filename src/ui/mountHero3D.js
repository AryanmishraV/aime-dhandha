// Plain-DOM 3D hero (CSS 3D transforms, no libraries). Returns a cleanup function.
// Kept free of React so it can be tested in a browser harness and cannot affect app state.

const FACE_TRANSFORMS = [
  (d) => `rotateY(0deg) translateZ(${d}px)`,
  (d) => `rotateY(90deg) translateZ(${d}px)`,
  (d) => `rotateY(180deg) translateZ(${d}px)`,
  (d) => `rotateY(-90deg) translateZ(${d}px)`,
];

export function mountHero3D(root, facts, { size = 150 } = {}) {
  const half = size / 2;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.textContent = '';

  const stage = document.createElement('div');
  stage.className = 'h3d-stage';
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', 'Rotating cube showing the key MSME payment rules. Drag to rotate.');
  const cube = document.createElement('div');
  cube.className = 'h3d-cube';
  cube.style.width = cube.style.height = `${size}px`;
  facts.faces.slice(0, 4).forEach((f, i) => {
    const face = document.createElement('div');
    face.className = 'h3d-face';
    face.style.transform = FACE_TRANSFORMS[i](half);
    const big = document.createElement('b');
    big.textContent = f.big;
    const small = document.createElement('span');
    small.textContent = f.small;
    face.append(big, small);
    cube.appendChild(face);
  });
  const shadow = document.createElement('div');
  shadow.className = 'h3d-shadow';
  stage.append(shadow, cube);
  root.appendChild(stage);

  let ry = -25, rx = -12, drag = false, lx = 0, ly = 0, visible = true, raf = 0;
  const apply = () => { cube.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`; };
  const down = (e) => { drag = true; lx = e.clientX; ly = e.clientY; stage.setPointerCapture?.(e.pointerId); };
  const move = (e) => {
    if (!drag) return;
    ry += (e.clientX - lx) * 0.6;
    rx = Math.max(-40, Math.min(25, rx - (e.clientY - ly) * 0.3));
    lx = e.clientX; ly = e.clientY; apply();
  };
  const up = () => { drag = false; };
  stage.addEventListener('pointerdown', down);
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => { visible = es[0].isIntersecting; }) : null;
  io?.observe(stage);

  const tick = () => {
    if (visible && !drag && !reduce) { ry += 0.35; apply(); }
    raf = requestAnimationFrame(tick);
  };
  apply();
  if (!reduce) raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    io?.disconnect();
    stage.removeEventListener('pointerdown', down);
    stage.removeEventListener('pointermove', move);
    stage.removeEventListener('pointerup', up);
    stage.removeEventListener('pointercancel', up);
    root.textContent = '';
  };
}
