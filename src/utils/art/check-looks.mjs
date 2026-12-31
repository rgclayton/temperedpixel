/**
 * Checks that saved recipes still draw exactly the same art.
 *   npm run check:art           compare with check-looks.json
 *   npm run check:art -- save   accept the current look
 * Needs `npm run dev` running and Chrome installed (set CHROME if it's somewhere unusual).
 * Another computer or Chrome version can round pixels differently, so save there before changing anything.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SITE = process.env.SITE ?? 'http://localhost:4321';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FILE = new URL('./check-looks.json', import.meta.url);

/** Runs in the page: draws every reference piece and returns a hash of each. */
async function drawAll() {
  const from = (name) => import(/* @vite-ignore */ `/src/utils/art/${name}.ts`);
  const [{ createPainter }, { makeMarks }, { firstRecipe, parseRecipe, paletteFor }, { plan }, { rng }] = await Promise.all(['paint', 'marks', 'recipe', 'plan', 'rng'].map(from));
  const pic = Object.assign(document.createElement('canvas'), { width: 600, height: 400 }), g = pic.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 600, 400);
  for (const [at, color] of [[0, '#123a7a'], [0.6, '#f08a4b'], [1, '#111']]) sky.addColorStop(at, color);
  g.fillStyle = sky; g.fillRect(0, 0, 600, 400);
  g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 180, 90, 0, 7); g.fill();
  const bitmap = await createImageBitmap(pic), out = {};

  async function draw(name, look, layout, set, edge, photo) {
    const base = firstRecipe(rng(look + layout));
    const raw = { ...base, look, layout, mood: 'midnight', density: 0.6, scale: 0.5, chaos: 0.4, symmetry: 8, seeds: { layout: 'aa', color: 'bb', shapes: 'cc' } };
    for (const [k, v] of Object.entries(set)) raw[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...base[k], ...v } : v;
    const recipe = parseRecipe(JSON.stringify(raw));
    recipe.palette = paletteFor('midnight', 'palette', null, 'bb');
    const piece = plan(recipe), { w, h } = piece.art, px = edge / Math.max(w, h);
    const canvas = Object.assign(document.createElement('canvas'), { width: w * px, height: h * px }), ctx = canvas.getContext('2d');
    const placed = { ...recipe.layers[0], use: photo, strength: 0.8, tone: photo === 'shape' ? 'duo' : 'original' };
    const painter = createPainter(ctx, piece, await makeMarks(piece.art, async () => true), px, photo
      ? { guide: { bitmap, spot: [0.5, 0.5], amount: 0.5, tint: 0.5, look: placed }, shown: [{ bitmap, look: placed, strokes: [] }] }
      : { guide: null, shown: [] });
    painter.draw(0, painter.total);
    painter.finish();
    const hash = await crypto.subtle.digest('SHA-1', ctx.getImageData(0, 0, canvas.width, canvas.height).data);
    out[[look, layout, name]] = [...new Uint8Array(hash)].slice(0, 8).join('.');
  }

  const feel = { hand: 1.4, misprint: 0.8, angle: 120 }, focus = { at: [0.35, 0.4], amount: 0.8 };
  const warps = [{ kind: 'right', size: 0.5, pts: Array(16).fill(0.5) }, { kind: 'push', size: 0.3, pts: [0.3, 0.3, 0.5, 0.4] }, { kind: 'drip', size: 0.15, pts: [0.6, 0.6, 0.6, 0.85] }];
  const features = {
    plain: [{}], hand: [{ feel: { hand: 0.7 } }], hand2: [{ feel }], focus: [{ focus }], depth: [{ depth: 0.9 }], melt: [{ melt: 0.7 }], warp: [{ warps }],
    all: [{ feel, focus, depth: 0.7, melt: 0.5, warps }], finish: [{ finish: { border: 'line', borderSize: 0.5 } }],
    photo: [{}, 'page'], inside: [{}, 'shape'], photoall: [{ feel, depth: 0.7, melt: 0.5, warps }, 'page'],
  };
  for (const look of ['beads', 'lines', 'cut']) for (const layout of ['hero', 'group', 'kaleidoscope']) {
    // Recipes from before backgrounds had their own settings
    for (const backdrop of ['flow', 'contour', 'none']) await draw(backdrop, look, layout, { backdrop, backdropStrength: undefined, ground: undefined, tinyToo: undefined, gradient: 0.8, texture: 0.3 }, 900);
    for (const [name, [set, photo]] of Object.entries(features)) await draw(name, look, layout, { backdrop: 'flow', ...set }, 600, photo);
  }
  return out;
}

// Graphics chips round colors a little differently each time, so draw without one
const profile = mkdtempSync(join(tmpdir(), 'check-looks-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const closed = new Promise((done) => chrome.once('close', done));

async function run() {
  const address = await new Promise((done, fail) => {
    let text = '';
    chrome.once('error', fail);
    chrome.once('exit', () => fail(new Error('Chrome closed before it was ready.')));
    chrome.stderr.on('data', (data) => { const found = (text += data).match(/ws:\/\/([^/\s]+)\//); if (found) done(found[1]); });
  });
  const tab = await (await fetch(`http://${address}/json/new?${encodeURIComponent(`${SITE}/studio/art-lab`)}`, { method: 'PUT' })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error("Couldn't connect to Chrome.")); });
  let id = 0;
  const evaluate = (expression) => new Promise((done, fail) => {
    const mine = ++id;
    const read = ({ data }) => {
      const { id: from, result, error } = JSON.parse(data);
      if (from !== mine) return;
      socket.removeEventListener('message', read);
      const wrong = error?.message ?? result.exceptionDetails?.exception?.description;
      if (wrong) fail(new Error(wrong)); else done(result.result.value);
    };
    socket.addEventListener('message', read);
    socket.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  for (let i = 0; !(await evaluate(`location.origin === ${JSON.stringify(new URL(SITE).origin)} && document.readyState === 'complete'`)); i++) {
    if (i > 50) throw new Error(`${SITE} didn't open. Is \`npm run dev\` running?`);
    await new Promise((done) => setTimeout(done, 200));
  }
  const now = await evaluate(`(${drawAll})()`), count = Object.keys(now).length;
  if (process.argv[2] === 'save') { writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`); console.log(`Saved ${count} pieces.`); return; }
  const before = JSON.parse(readFileSync(FILE, 'utf8')), changed = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((k) => before[k] !== now[k]);
  console.log(changed.length ? `${changed.length} of ${count} pieces changed:\n  ${changed.join('\n  ')}` : `All ${count} pieces look the same.`);
  if (changed.length) process.exitCode = 1;
}

try { await run(); } catch (e) { console.error(e.message); process.exitCode = 1; } finally {
  chrome.kill();
  await closed;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
