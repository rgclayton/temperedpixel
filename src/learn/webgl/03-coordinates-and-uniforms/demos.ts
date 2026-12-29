import { createStage, loopWhileVisible, prefersReducedMotion } from '../../lib/gl';
import { trackPointer } from '../../lib/pointer';
import spacesFrag from './spaces.frag?raw';
import liveFrag from './live.frag?raw';

const f2 = (x: number, y: number, digits = 2) => `(${x.toFixed(digits)}, ${y.toFixed(digits)})`;

/** "Three ways to say where you are": the same pointer in uv, pixels and centred space. */
export function mountSpaces(root: HTMLElement): () => void {
  const canvas = root.querySelector('canvas')!;
  const stage = createStage(canvas);
  if (!stage) {
    root.querySelector('.log')!.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  stage.setFragment(spacesFrag);
  const ac = new AbortController();
  const pointer = trackPointer(canvas, ac.signal);
  pointer.x = 0.7;
  pointer.y = 0.3;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-space]')];
  const rows = [...root.querySelectorAll<HTMLElement>('[data-row]')];
  const cells = rows.map((r) => r.querySelector('td:last-child')!);
  let space = 0;

  const select = (n: number) => {
    space = n;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.space) === n)));
    rows.forEach((r) => r.toggleAttribute('data-active', Number(r.dataset.row) === n));
  };
  buttons.forEach((b) => b.addEventListener('click', () => select(Number(b.dataset.space)), { signal: ac.signal }));
  select(0);

  const stop = loopWhileVisible(canvas, () => {
    const [w, h] = stage.size();
    // The same maths as the shader, so the numbers match what you see
    const px = pointer.x * w;
    const py = (1 - pointer.y) * h;
    cells[0].textContent = f2(pointer.x, 1 - pointer.y);
    cells[1].textContent = f2(px, py, 0);
    cells[2].textContent = f2((px - w / 2) / h, (py - h / 2) / h);
    stage.draw({ uResolution: [w, h], uMouse: [px, py], uSpace: space });
  });

  return () => {
    ac.abort();
    stop();
    stage.destroy();
  };
}

/** "Uniforms": live values sent from JavaScript every frame. */
export function mountLive(root: HTMLElement): () => void {
  const canvas = root.querySelector('canvas')!;
  const stage = createStage(canvas);
  if (!stage) {
    root.querySelector('.log')!.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  stage.setFragment(liveFrag);
  const ac = new AbortController();
  const pointer = trackPointer(canvas, ac.signal);
  const out = Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-uniform]')].map((el) => [el.dataset.uniform!, el]));
  const pauseBtn = root.querySelector<HTMLButtonElement>('[data-action="pause"]')!;
  let paused = prefersReducedMotion();
  let time = 0;
  let last = 0;
  const syncPause = () => (pauseBtn.textContent = paused ? 'Play time' : 'Pause time');
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    syncPause();
  }, { signal: ac.signal });
  syncPause();

  const stop = loopWhileVisible(canvas, (t) => {
    const dt = Math.min(last ? t - last : 0, 0.1);
    last = t;
    if (!paused) time += dt;
    const [w, h] = stage.size();
    const mouse: [number, number] = [pointer.x * w, (1 - pointer.y) * h];
    out.uTime.textContent = time.toFixed(2);
    out.uMouse.textContent = f2(mouse[0], mouse[1], 0);
    out.uResolution.textContent = f2(w, h, 0);
    stage.draw({ uResolution: [w, h], uMouse: mouse, uTime: time });
  });

  return () => {
    ac.abort();
    stop();
    stage.destroy();
  };
}
