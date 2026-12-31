import type { Lab } from './lab-state';

const SIGN_KEY = 'art-lab-signature';

/** The signature pad */
export function startSign(lab: Lab) {
  const { $, accept } = lab;
  const pad = $<HTMLCanvasElement>('[data-sign]');
  let pen: number[] | null = null, penId = 0;
  function savedSign(): number[][] | null {
    try { const v = JSON.parse(localStorage.getItem(SIGN_KEY) ?? 'null'); return Array.isArray(v) && v.length ? v : null; } catch { return null; }
  }
  function drawSign() {
    const c = pad.getContext('2d')!;
    c.clearRect(0, 0, pad.width, pad.height);
    c.strokeStyle = getComputedStyle(pad).color;
    c.lineWidth = 4;
    c.lineCap = c.lineJoin = 'round';
    for (const s of [...lab.recipe.finish.sign, ...(pen ? [pen] : [])]) {
      c.beginPath();
      for (let i = 0; i < s.length; i += 2) c.lineTo(s[i] * pad.width, s[i + 1] * pad.width);
      c.stroke();
    }
  }
  const signAt = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect(), fix = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1e4) / 1e4;
    return [fix((e.clientX - r.left) / r.width), fix((e.clientY - r.top) / r.width)];
  };
  pad.addEventListener('pointerdown', (e) => { if (pen) return; pad.setPointerCapture(e.pointerId); penId = e.pointerId; pen = [...signAt(e), ...signAt(e)]; drawSign(); });
  pad.addEventListener('pointermove', (e) => { if (pen && e.pointerId === penId && pen.length < 600) { pen.push(...signAt(e)); drawSign(); } });
  const setSign = (sign: number[][]) => accept({ ...lab.recipe, finish: { ...lab.recipe.finish, sign } });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(type, (e) => {
    if (!pen || e.pointerId !== penId) return;
    const sign = [...lab.recipe.finish.sign, pen].slice(0, 60);
    pen = null;
    try { localStorage.setItem(SIGN_KEY, JSON.stringify(sign)); } catch { /* storage is off; the piece still keeps it */ }
    setSign(sign);
  });
  $('[data-only="signed"]').addEventListener('click', () => { setSign([]); $('[data-only="resign"]').focus(); });
  $('[data-only="resign"]').addEventListener('click', () => { setSign(savedSign() ?? []); $('[data-only="signed"]').focus(); });
  return { savedSign, drawSign };
}
