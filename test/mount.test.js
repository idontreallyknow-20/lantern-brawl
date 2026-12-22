'use strict';
// The mount contract with a tiny fake DOM: listeners, frames, observers, pause and onExit.
// The real browser checks live in tests/e2e.py; this keeps the cheap ones in node --test.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// ---- fake DOM -----------------------------------------------------------------
const live = new Set(); // "target|type|fn" style records of listeners still attached
let nextId = 1;
function eventTarget(obj) {
  const map = new Map();
  obj.__id = nextId++;
  obj.addEventListener = (type, fn) => {
    if (!map.has(type)) map.set(type, new Set());
    if (!map.get(type).has(fn)) { map.get(type).add(fn); live.add(obj.__id + '|' + type + '|' + fnId(fn)); }
  };
  obj.removeEventListener = (type, fn) => {
    const s = map.get(type);
    if (s && s.delete(fn)) live.delete(obj.__id + '|' + type + '|' + fnId(fn));
  };
  obj.dispatch = (type, ev) => { for (const fn of [...(map.get(type) || [])]) fn(Object.assign({ preventDefault() {}, type }, ev)); };
  return obj;
}
const fnIds = new WeakMap();
function fnId(fn) { if (!fnIds.has(fn)) fnIds.set(fn, nextId++); return fnIds.get(fn); }

const noop = () => {};
function fakeCtx() {
  return new Proxy({}, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => { t[k] = v; return true; } });
}
// Hooks for the cache and per-instance tests.
const created = []; // every canvas made through document.createElement
let getContextCalls = 0, failGetContextAt = 0;
function el(tag) {
  const e = eventTarget({
    tagName: tag, style: {}, children: [], parentNode: null, width: 0, height: 0,
    clientWidth: 960, clientHeight: 540, tabIndex: 0,
    setAttribute: noop,
    appendChild(c) { c.parentNode = e; e.children.push(c); return c; },
    removeChild(c) { e.children.splice(e.children.indexOf(c), 1); c.parentNode = null; return c; },
    focus() { globalThis.document.activeElement = e; },
    getContext() {
      getContextCalls++;
      if (failGetContextAt && getContextCalls === failGetContextAt) throw new Error('simulated canvas failure');
      return fakeCtx();
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540 }; }
  });
  if (tag === 'canvas') created.push(e);
  return e;
}

// A fake WebAudio context that records whether it was closed.
function audioParam() { return { value: 0, setValueAtTime: noop, exponentialRampToValueAtTime: noop }; }
function audioNode() { return { gain: audioParam(), frequency: audioParam(), Q: audioParam(), type: '', buffer: null, connect: noop, start: noop, stop: noop }; }
class FakeAudioContext {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; this.closed = false; FakeAudioContext.made.push(this); }
  createGain() { return audioNode(); }
  createOscillator() { return audioNode(); }
  createBiquadFilter() { return audioNode(); }
  createBufferSource() { return audioNode(); }
  createBuffer(ch, n) { return { getChannelData: () => new Float32Array(n) }; }
  resume() { return Promise.resolve(); }
  close() { this.closed = true; return FakeAudioContext.rejectClose ? Promise.reject(new Error('close failed')) : Promise.resolve(); }
}
FakeAudioContext.made = [];
FakeAudioContext.rejectClose = false;

const frames = new Map();
let rafNext = 1;
let observers = 0;
const store = new Map();
function installDom() {
  globalThis.document = eventTarget({ hidden: false, activeElement: null, createElement: el });
  eventTarget(globalThis);
  globalThis.requestAnimationFrame = (cb) => { const id = rafNext++; frames.set(id, cb); return id; };
  globalThis.cancelAnimationFrame = (id) => { frames.delete(id); };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.devicePixelRatio = 1;
  globalThis.AudioContext = FakeAudioContext;
  globalThis.ResizeObserver = class { constructor() { this.on = false; } observe() { if (!this.on) { this.on = true; observers++; } } disconnect() { if (this.on) { this.on = false; observers--; } } };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
  });
}
let clock = 0;
function runFrames(n) {
  for (let i = 0; i < n; i++) {
    clock += 1000 / 60;
    const batch = [...frames.entries()];
    frames.clear();
    for (const [, cb] of batch) cb(clock);
  }
}

installDom();
const LB = require(path.join(__dirname, '..', 'lantern-brawl.js'));
const key = (canvas, code, extra) => { canvas.dispatch('keydown', Object.assign({ code, repeat: false }, extra)); canvas.dispatch('keyup', { code }); };

test('mount builds one canvas, one frame loop and its listeners; destroy removes them all', () => {
  const host = el('div');
  const before = live.size;
  const g = LB.mount(host, { muted: true });
  const wrap = host.children[0];
  const canvas = wrap.children[0];
  assert.equal(canvas.tagName, 'canvas');
  assert.equal(canvas.width, 480);
  assert.equal(canvas.height, 270);
  assert.ok(live.size > before, 'listeners attached');
  assert.equal(frames.size, 1, 'one pending animation frame');
  assert.equal(observers, 1);
  runFrames(10);
  assert.equal(frames.size, 1, 'still exactly one after running');
  g.destroy();
  assert.equal(live.size, before, 'every listener removed');
  assert.equal(frames.size, 0, 'no pending frame');
  assert.equal(observers, 0, 'resize observer disconnected');
  assert.equal(host.children.length, 0, 'DOM removed');
  g.destroy(); // a second destroy is harmless
});

test('twenty mount and destroy cycles leave nothing behind', () => {
  const host = el('div');
  const before = live.size;
  for (let i = 0; i < 20; i++) {
    const g = LB.mount(host, { muted: true });
    runFrames(3);
    g.destroy();
  }
  assert.equal(live.size, before);
  assert.equal(frames.size, 0);
  assert.equal(observers, 0);
  assert.equal(host.children.length, 0);
});

test('pause() stops the loop and resume() restarts it', () => {
  const host = el('div');
  const g = LB.mount(host, { muted: true });
  g.pause();
  assert.equal(frames.size, 0);
  g.resume();
  assert.equal(frames.size, 1);
  g.resume();
  assert.equal(frames.size, 1, 'resume twice does not double the loop');
  g.destroy();
});

test('Esc on the title calls onExit; Esc in a round pauses, Esc again calls onExit', () => {
  const host = el('div');
  let exits = 0;
  const g = LB.mount(host, { muted: true, onExit: () => exits++ });
  const canvas = host.children[0].children[0];
  key(canvas, 'Escape');
  assert.equal(exits, 1);
  key(canvas, 'Enter'); runFrames(2);
  key(canvas, 'Enter'); runFrames(100);
  assert.equal(g._debug.state().screen, 'play');
  key(canvas, 'Escape');
  assert.equal(g._debug.state().paused, true);
  key(canvas, 'Escape');
  assert.equal(exits, 2);
  g.destroy();
});

test('a hidden tab and a lost focus both pause a round', () => {
  const host = el('div');
  const g = LB.mount(host, { muted: true });
  const canvas = host.children[0].children[0];
  key(canvas, 'Enter'); key(canvas, 'Enter'); runFrames(100);
  globalThis.document.hidden = true;
  globalThis.document.dispatch('visibilitychange', {});
  assert.equal(g._debug.state().paused, true);
  globalThis.document.hidden = false;
  key(canvas, 'Enter'); // resume
  assert.equal(g._debug.state().paused, false);
  canvas.dispatch('blur', {});
  assert.equal(g._debug.state().paused, true);
  g.destroy();
});

test('auto-repeat never arms a key that a screen change cleared', () => {
  const host = el('div');
  const g = LB.mount(host, { muted: true });
  const canvas = host.children[0].children[0];
  key(canvas, 'Enter');
  canvas.dispatch('keydown', { code: 'Space', repeat: false }); // confirms the pick and starts the round
  assert.equal(g._debug.state().screen, 'play');
  canvas.dispatch('keydown', { code: 'Space', repeat: true }); // still held
  canvas.dispatch('keydown', { code: 'KeyD', repeat: true }); // held from before, never freshly pressed
  runFrames(120);
  const s = g._debug.state();
  assert.equal(s.fireHeld, false, 'held Space is not firing');
  assert.deepEqual(s.keysHeld, [], 'no key armed by auto-repeat');
  // a fresh press works as normal
  canvas.dispatch('keyup', { code: 'Space' });
  canvas.dispatch('keydown', { code: 'Space', repeat: false });
  runFrames(2);
  assert.equal(g._debug.state().fireHeld, true);
  g.destroy();
});

test('results are stored under lanternbrawl. keys', () => {
  store.clear();
  const host = el('div');
  const g = LB.mount(host, { muted: true, seed: 5 });
  const canvas = host.children[0].children[0];
  key(canvas, 'Enter'); key(canvas, 'Enter');
  g._debug.fastForward(125);
  assert.equal(g._debug.state().phase, 'end');
  const keys = [...store.keys()];
  assert.ok(keys.length >= 2);
  for (const k of keys) assert.ok(k.startsWith('lanternbrawl.'), k);
  const best = JSON.parse(store.get('lanternbrawl.best'));
  const rec = Object.values(best)[0];
  assert.equal(rec.plays, 1);
  g.destroy();
});

const canvasOf = (host) => host.children[0].children[0];

test('two live mounts each own their lighting canvas and tear down independently', () => {
  const before = live.size;
  const h1 = el('div'), h2 = el('div');
  created.length = 0;
  const g1 = LB.mount(h1, { muted: true });
  const c1 = created.slice();
  created.length = 0;
  const g2 = LB.mount(h2, { muted: true });
  const c2 = created.slice();
  try {
    // with the shared caches already built, each mount makes its game canvas and its own lighting canvas
    assert.equal(c1.length, 2);
    assert.equal(c2.length, 2);
    assert.ok(c1.every((c) => !c2.includes(c)), 'no canvas shared between mounts');
    runFrames(5);
    assert.equal(frames.size, 2);
    g1.destroy();
    assert.equal(frames.size, 1, 'the second loop keeps running');
    runFrames(5);
    assert.equal(frames.size, 1);
    assert.equal(h2.children.length, 1);
  } finally {
    g1.destroy();
    g2.destroy();
  }
  assert.equal(frames.size, 0);
  assert.equal(observers, 0);
  assert.equal(live.size, before);
});

test('a cache build that fails partway is not trusted: the next mount rebuilds it all', () => {
  const MOD = require.resolve(path.join(__dirname, '..', 'lantern-brawl.js'));
  const fresh = () => { delete require.cache[MOD]; return require(MOD); };
  // reference: canvases a first mount makes on a clean module
  const clean = fresh();
  created.length = 0;
  const g0 = clean.mount(el('div'), { muted: true });
  const fullCount = created.length;
  g0.destroy();
  // getContext call 1 is the font sheet; 3 and 9 land inside the art build
  for (const failAt of [1, 3, 9]) {
    const mod = fresh();
    const before = live.size;
    getContextCalls = 0; failGetContextAt = failAt;
    const host = el('div');
    assert.throws(() => mod.mount(host, { muted: true }), /simulated canvas failure/);
    failGetContextAt = 0;
    assert.equal(host.children.length, 0, 'nothing attached by the failed mount');
    assert.equal(live.size, before);
    assert.equal(frames.size, 0);
    assert.equal(observers, 0);
    created.length = 0;
    const g = mod.mount(host, { muted: true });
    try {
      // the font sheet (getContext call 1) is complete when a later art step fails, so only it may be reused;
      // everything the failed art build started must be made again
      const expected = failAt === 1 ? fullCount : fullCount - 1;
      assert.equal(created.length, expected, `failure at getContext ${failAt}: the unfinished cache was rebuilt`);
      const c = canvasOf(host);
      key(c, 'Enter'); key(c, 'Enter');
      assert.doesNotThrow(() => runFrames(100), 'title, pick and arena all draw');
      assert.equal(g._debug.state().screen, 'play');
    } finally {
      g.destroy();
    }
  }
});

test('an onExit that throws does not break the game', () => {
  const host = el('div');
  const g = LB.mount(host, { muted: true, onExit: () => { throw new Error('host broke'); } });
  const c = canvasOf(host);
  assert.doesNotThrow(() => key(c, 'Escape'));
  assert.equal(g._debug.state().screen, 'title');
  key(c, 'Enter');
  assert.equal(g._debug.state().screen, 'pick', 'menus still answer');
  runFrames(3);
  assert.equal(frames.size, 1);
  g.destroy();
});

test('mount with a missing or bad container throws a clear error and leaks nothing', () => {
  const before = live.size;
  for (const bad of [undefined, null, {}, 'game', 42]) {
    assert.throws(() => LB.mount(bad, { muted: true }), /LanternBrawl\.mount needs a container element/);
  }
  const refusing = el('div');
  refusing.appendChild = () => { throw new Error('host refused the child'); };
  assert.throws(() => LB.mount(refusing, { muted: true }), /host refused the child/);
  assert.equal(live.size, before, 'no listeners');
  assert.equal(frames.size, 0, 'no frame loop');
  assert.equal(observers, 0, 'no resize observer');
});

test('destroy() called from inside onExit cleans up fully, from the title and from pause', () => {
  for (const from of ['title', 'pause']) {
    const before = live.size;
    const host = el('div');
    let g = null;
    g = LB.mount(host, { muted: true, onExit: () => g.destroy() });
    const c = canvasOf(host);
    if (from === 'pause') {
      key(c, 'Enter'); key(c, 'Enter'); runFrames(100);
      key(c, 'Escape');
      assert.equal(g._debug.state().paused, true);
    }
    assert.doesNotThrow(() => key(c, 'Escape'));
    assert.equal(host.children.length, 0, from + ': DOM removed');
    assert.equal(frames.size, 0, from + ': no frame loop');
    assert.equal(observers, 0);
    assert.equal(live.size, before, from + ': no listeners');
    runFrames(2);
    assert.equal(frames.size, 0);
  }
});

test('pause() and resume() after destroy() are harmless no-ops', () => {
  const host = el('div');
  const g = LB.mount(host, { muted: true });
  g.destroy();
  assert.doesNotThrow(() => { g.pause(); g.resume(); g.pause(); g.destroy(); });
  assert.equal(frames.size, 0);
  assert.equal(host.children.length, 0);
});

test('the audio context is closed on destroy, a failed close is caught, and muted never opens one', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    for (const reject of [false, true]) {
      FakeAudioContext.rejectClose = reject;
      FakeAudioContext.made.length = 0;
      const host = el('div');
      const g = LB.mount(host, {}); // sound on
      key(canvasOf(host), 'Enter'); // the first key press opens audio
      assert.equal(FakeAudioContext.made.length, 1);
      g.destroy();
      assert.equal(FakeAudioContext.made[0].closed, true, 'closed on destroy');
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    }
    assert.equal(unhandled.length, 0, 'a rejected close() is caught');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    FakeAudioContext.rejectClose = false;
  }
  FakeAudioContext.made.length = 0;
  const host = el('div');
  const g = LB.mount(host, { muted: true });
  key(canvasOf(host), 'Enter');
  key(canvasOf(host), 'Enter');
  runFrames(5);
  assert.equal(FakeAudioContext.made.length, 0, 'muted never opens audio');
  g.destroy();
});
