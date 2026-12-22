"""Headless browser checks for Lantern Brawl.

Run from the project root:  python tests/e2e.py
Uses the installed Microsoft Edge through Playwright (channel="msedge"), headless only.
Opens index.html from file://, plays with synthetic keyboard and mouse input,
saves screenshots under shots/, and checks for leaks across 20 mounts.
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)

PROBE = r"""
(() => {
  const P = window.__probe = { listeners: 0, raf: new Set(), timers: new Set(), ro: 0 };
  const reg = new WeakMap();
  const add = EventTarget.prototype.addEventListener;
  const rem = EventTarget.prototype.removeEventListener;
  const key = (t, o) => t + '|' + (typeof o === 'boolean' ? o : !!(o && o.capture));
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (fn) {
      let m = reg.get(this); if (!m) { m = new Map(); reg.set(this, m); }
      const k = key(type, opts); let s = m.get(k); if (!s) { s = new Set(); m.set(k, s); }
      if (!s.has(fn)) { s.add(fn); P.listeners++; }
    }
    return add.call(this, type, fn, opts);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opts) {
    const m = reg.get(this), s = m && m.get(key(type, opts));
    if (s && s.delete(fn)) P.listeners--;
    return rem.call(this, type, fn, opts);
  };
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = function (cb) {
    let id = 0;
    id = raf((ts) => { P.raf.delete(id); cb(ts); });
    P.raf.add(id);
    return id;
  };
  window.cancelAnimationFrame = function (id) { P.raf.delete(id); return caf(id); };
  const st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window);
  const si = window.setInterval.bind(window), ci = window.clearInterval.bind(window);
  window.setTimeout = function (fn, ms, ...a) { let id = 0; id = st(() => { P.timers.delete(id); fn(...a); }, ms); P.timers.add(id); return id; };
  window.clearTimeout = function (id) { P.timers.delete(id); return ct(id); };
  window.setInterval = function (fn, ms, ...a) { const id = si(fn, ms, ...a); P.timers.add(id); return id; };
  window.clearInterval = function (id) { P.timers.delete(id); return ci(id); };
  if (window.ResizeObserver) {
    const RO = window.ResizeObserver;
    window.ResizeObserver = class extends RO {
      constructor(cb) { super(cb); this.__on = false; }
      observe(t) { if (!this.__on) { this.__on = true; P.ro++; } return super.observe(t); }
      disconnect() { if (this.__on) { this.__on = false; P.ro--; } return super.disconnect(); }
    };
  }
  window.__snap = () => ({ listeners: P.listeners, raf: P.raf.size, timers: P.timers.size, ro: P.ro,
    canvases: document.querySelectorAll('#game canvas').length, nodes: document.querySelectorAll('#game *').length });
})();
"""

results = {"checks": [], "errors": [], "shots": []}


def check(name, ok, detail=""):
    results["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + (("  " + str(detail)) if detail else ""))


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        ctx = browser.new_context(viewport={"width": 960, "height": 540}, device_scale_factor=1)
        ctx.add_init_script(PROBE)
        page = ctx.new_page()
        page.on("console", lambda m: results["errors"].append("console: " + m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: results["errors"].append("pageerror: " + str(e)))

        url = (ROOT / "index.html").as_uri() + "?seed=4242&muted=1"
        page.goto(url)
        page.wait_for_timeout(900)

        def state():
            return page.evaluate("window.__game._debug.state()")

        def shot(name):
            path = SHOTS / (name + ".png")
            page.screenshot(path=str(path))
            results["shots"].append(str(path))

        # letterbox and crisp scaling
        box = page.evaluate("""() => { const c = document.querySelector('#game canvas'); const r = c.getBoundingClientRect();
            return { w: r.width, h: r.height, bw: c.width, bh: c.height, ir: getComputedStyle(c).imageRendering,
                     focused: document.activeElement === c }; }""")
        check("canvas is 480x270 logical, scaled 2x at 960x540", box["bw"] == 480 and box["bh"] == 270 and box["w"] == 960 and box["h"] == 540, box)
        check("pixel art scaling is crisp", box["ir"] in ("pixelated", "crisp-edges"), box["ir"])
        check("canvas takes focus on mount", box["focused"])
        page.set_viewport_size({"width": 1000, "height": 700})
        page.wait_for_timeout(200)
        box2 = page.evaluate("() => { const r = document.querySelector('#game canvas').getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, left: r.left }; }")
        check("letterboxes at 16:9 in a taller window", abs(box2["w"] / box2["h"] - 16 / 9) < 0.01 and box2["top"] > 0, box2)
        page.set_viewport_size({"width": 960, "height": 540})
        page.wait_for_timeout(200)

        shot("01-title")
        check("starts on the title screen", state()["screen"] == "title")
        page.keyboard.press("Enter")
        page.wait_for_timeout(700)
        check("Enter opens the brawler pick", state()["screen"] == "pick")
        shot("02-pick")

        # One fight per brawler, with real held keys and the mouse.
        names = ["tansy", "hob", "flick"]
        for i, nm in enumerate(names):
            page.keyboard.press("Digit" + str(i + 1))
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
            s = state()
            check(f"{nm}: round starts in the ready count", s["screen"] == "play" and s["phase"] == "ready" and s["sel"] == i, s["phase"])
            page.wait_for_timeout(1300)
            x0 = state()["player"]["x"]
            page.keyboard.down("KeyD")
            page.keyboard.down("Space")  # keyboard attack: auto aim
            page.wait_for_timeout(900)
            page.keyboard.up("KeyD")
            s = state()
            check(f"{nm}: D moves the player right", s["player"]["x"] > x0 + 20, f"{x0:.1f} -> {s['player']['x']:.1f}")
            check(f"{nm}: Space switches to auto aim", s["aimMode"] == "auto")
            page.keyboard.down("KeyS")
            page.wait_for_timeout(700)
            page.keyboard.up("KeyS")
            page.wait_for_function("() => { const p = window.__game._debug.state().player; return p.alive && p.abilityLeft <= 0; }", timeout=8000)
            page.keyboard.press("KeyE")
            page.wait_for_timeout(120)
            s2 = state()
            cds = [6, 4, 5]
            check(f"{nm}: E fires the knack once it is ready", s2["player"]["abilityLeft"] > cds[i] - 0.6, round(s2["player"]["abilityLeft"], 2))
            page.keyboard.up("Space")
            # mouse aim and click attacks
            page.mouse.move(300, 300)
            page.mouse.move(700, 250, steps=6)
            page.mouse.down()
            page.wait_for_timeout(1600)
            s3 = state()
            check(f"{nm}: moving the mouse switches to mouse aim", s3["aimMode"] == "mouse")
            page.wait_for_timeout(1200)
            page.mouse.up()
            s4 = state()
            check(f"{nm}: the fight is live (time passes)", s4["time"] > 3, f"t={s4['time']:.1f}")
            # steer toward the nearest rival with real WASD presses while holding Space,
            # and frame the shot while the player is up and close to a rival
            page.keyboard.down("Space")
            held = set()
            want_range = [90, 18, 60][i]
            framed = False
            for _ in range(120):
                g = state()
                n = g["nearest"]
                keys = set()
                if g["player"]["alive"] and n:
                    sgn = 1 if n["d"] > want_range else -1
                    if sgn * n["dx"] > 8: keys.add("KeyD")
                    if sgn * n["dx"] < -8: keys.add("KeyA")
                    if sgn * n["dy"] > 8: keys.add("KeyS")
                    if sgn * n["dy"] < -8: keys.add("KeyW")
                for k in held - keys: page.keyboard.up(k)
                for k in keys - held: page.keyboard.down(k)
                held = keys
                if i == 1 and n and n["d"] < 70 and g["player"]["abilityLeft"] <= 0:
                    page.keyboard.press("KeyE")  # Hearth Rush closes the gap
                p_ok = g["player"]["alive"] and not g["player"]["flash"] and 40 < g["player"]["x"] < 440 and 50 < g["player"]["y"] < 240
                if p_ok and g["near"] < want_range + 30 and g["player"]["dmgDealt"] > 0 and not framed:
                    shot(f"03-fight-{nm}")
                    framed = True
                    break
                page.wait_for_timeout(100)
            for k in held: page.keyboard.up(k)
            if not framed:
                shot(f"03-fight-{nm}")
            page.keyboard.up("Space")
            s5 = state()
            check(f"{nm}: player dealt damage during the scripted fight", s5["player"]["dmgDealt"] > 0,
                  {"dmg": s5["player"]["dmgDealt"], "alive": s5["player"]["alive"], "near": round(s5["near"]), "t": round(s5["time"], 1), "scores": s5["scores"], "framed": framed})
            if i == 0:
                page.keyboard.press("Escape")
                page.wait_for_timeout(600)
                check("Esc in a round opens the pause menu", state()["paused"])
                shot("04-pause")
                t_paused = state()["time"]
                page.wait_for_timeout(500)
                check("the simulation holds still while paused", abs(state()["time"] - t_paused) < 1e-9)
                page.keyboard.press("Enter")  # resume
                page.wait_for_timeout(400)
                check("Enter on Resume returns to the fight", not state()["paused"])
            # back to the pick screen for the next brawler
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            page.keyboard.press("ArrowDown")
            page.keyboard.press("ArrowDown")
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
            page.keyboard.press("Enter")
            page.wait_for_timeout(500)

        # frame pacing during a live fight (headless Edge, so this is indicative only)
        page.keyboard.press("Digit3")
        page.keyboard.press("Enter")
        page.wait_for_timeout(1500)
        page.keyboard.down("Space")
        samples = page.evaluate("""async () => {
            window.__game._debug.perfReset();
            const gaps = []; let last = performance.now();
            await new Promise((res) => { let n = 0; const f = (t) => { gaps.push(t - last); last = t; if (++n < 300) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
            gaps.shift(); gaps.sort((a, b) => a - b);
            const s = window.__game._debug.state();
            const cost = window.__game._debug.perf();
            return { frames: gaps.length, median_ms: gaps[gaps.length >> 1], p95_ms: gaps[Math.floor(gaps.length * 0.95)], worst_ms: gaps[gaps.length - 1], fps: s.fps,
                     cost_frames: cost.frames, cost_median_ms: cost.median, cost_p95_ms: cost.p95, cost_worst_ms: cost.worst, session_worst_ms: s.maxFrameMs };
        }""")
        page.keyboard.up("Space")
        results["perf"] = samples
        print("perf", samples)
        check("update plus render in a live fight stays well inside a 16.7 ms frame (p95 under 4 ms, worst under 10 ms)",
              samples["cost_p95_ms"] < 4 and samples["cost_worst_ms"] < 10,
              {k: samples[k] for k in ("cost_frames", "cost_median_ms", "cost_p95_ms", "cost_worst_ms", "session_worst_ms")})
        check("frame pacing near 60 fps in a live fight (median gap under 18 ms)", samples["median_ms"] < 18, samples["median_ms"])
        page.keyboard.press("Escape")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)

        # Pause on hidden tab and on lost focus.
        page.keyboard.press("Digit1")
        page.keyboard.press("Enter")
        page.wait_for_timeout(1800)
        page.evaluate("""() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
                                document.dispatchEvent(new Event('visibilitychange')); }""")
        page.wait_for_timeout(100)
        check("a hidden tab pauses the round", state()["paused"])
        page.evaluate("() => { delete document.hidden; }")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        check("resumes from the pause menu", not state()["paused"])
        page.evaluate("document.querySelector('#game canvas').blur()")
        page.wait_for_timeout(100)
        check("losing focus pauses the round", state()["paused"])
        page.click("#game canvas", position={"x": 480, "y": 400})
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        # quit to title, then pick for the results runs
        page.keyboard.press("Escape")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        check("Quit to title works", state()["screen"] == "title")

        # Win: Tansy on easy, holding Space (auto aim) and strafing, fast forwarded.
        def play_to_result(char_digit, diff_steps_left, keys, tries, want_win):
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
            page.keyboard.press("Digit" + char_digit)
            page.keyboard.press("ArrowDown")
            for _ in range(2):
                page.keyboard.press("ArrowLeft")
            for _ in range(diff_steps_left):
                page.keyboard.press("ArrowRight")
            page.keyboard.press("ArrowUp")
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
            got = None
            for attempt in range(tries):
                for k in keys:
                    page.keyboard.down(k)
                page.evaluate("window.__game._debug.fastForward(125)")
                for k in keys:
                    page.keyboard.up(k)
                page.wait_for_timeout(2200)
                s = state()
                got = s
                if s["result"] and s["result"]["playerWon"] == want_win:
                    return s, attempt + 1
                page.keyboard.press("Enter")  # rematch
                page.wait_for_timeout(300)
            return got, tries

        s, attempts = play_to_result("1", 0, ["Space"], 6, True)
        check("a round reaches a clear result", s["result"] is not None and s["resultShown"], s["result"])
        check("win screen reached (Tansy, easy, held Space with auto aim)", s["result"] and s["result"]["playerWon"], f"attempts={attempts}")
        results["win"] = {"result": s["result"], "attempts": attempts}
        shot("05-win")
        rep = page.evaluate("""() => {
            const c = document.querySelector('#game canvas');
            const fire = (code) => c.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, repeat: true, bubbles: true, cancelable: true }));
            fire('Space'); fire('Enter'); fire('ArrowRight'); fire('KeyR');
            const s = window.__game._debug.state();
            return { shown: s.resultShown, screen: s.screen, phase: s.phase };
        }""")
        check("held-key repeats do not skip the results screen", rep["shown"] and rep["phase"] == "end", rep)
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)
        s = state()
        check("Enter on the results starts an instant rematch", s["screen"] == "play" and s["phase"] == "ready" and not s["resultShown"])
        page.evaluate("window.__game._debug.fastForward(125)")
        page.wait_for_timeout(2200)
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("Esc on the results returns to the title", state()["screen"] == "title")

        s, attempts = play_to_result("2", 2, [], 4, False)
        check("lose screen reached (Hob, hard, no input)", s["result"] and not s["result"]["playerWon"], f"attempts={attempts}")
        results["lose"] = {"result": s["result"], "attempts": attempts}
        shot("06-lose")

        best = page.evaluate("() => ({ best: localStorage.getItem('lanternbrawl.best'), last: localStorage.getItem('lanternbrawl.last'), keys: Object.keys(localStorage) })")
        check("best results saved under lanternbrawl.", best["best"] and all(k.startswith("lanternbrawl.") for k in best["keys"]), best)

        # onExit: Esc on the title hands control back to the host page.
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        page.keyboard.press("Escape")
        page.wait_for_timeout(700)
        left = page.evaluate("document.getElementById('left').classList.contains('on') && !window.__game")
        check("Esc on the title calls onExit (host page destroys the game)", left)
        shot("07-exit-host")
        snap_after_exit = page.evaluate("window.__snap()")
        check("after onExit and destroy: no canvas, no pending frames, no timers", snap_after_exit["canvases"] == 0 and snap_after_exit["raf"] == 0 and snap_after_exit["timers"] == 0 and snap_after_exit["ro"] == 0, snap_after_exit)
        page.click("#again")
        page.wait_for_timeout(500)
        check("Play again mounts a fresh game", page.evaluate("!!window.__game && window.__game._debug.state().screen === 'title'"))

        # 20 mounts and destroys.
        leak = page.evaluate("""async () => {
            const frames = (n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
            const el = document.getElementById('game');
            window.__game.destroy(); window.__game = null;
            await frames(3);
            const base = window.__snap();
            const during = [], after = [];
            for (let i = 0; i < 20; i++) {
              const g = window.LanternBrawl.mount(el, { muted: true, onExit() {} });
              await frames(4);
              during.push(window.__snap());
              g.pause(); await frames(2); const paused = window.__snap();
              g.resume(); await frames(2);
              g.destroy();
              await frames(3);
              const s = window.__snap(); s.pausedRaf = paused.raf; after.push(s);
            }
            return { base, during, after };
        }""")
        base, after, during = leak["base"], leak["after"], leak["during"]
        same = all(a["listeners"] == base["listeners"] and a["raf"] == base["raf"] and a["timers"] == base["timers"] and a["ro"] == base["ro"] and a["nodes"] == base["nodes"] for a in after)
        check("20 mount and destroy cycles: listeners, frames, timers, observers and nodes return to baseline", same,
              {"base": base, "first_after": after[0], "last_after": after[-1]})
        check("while mounted the game holds exactly one pending animation frame", all(d["raf"] == base["raf"] + 1 for d in during), [d["raf"] for d in during][:5])
        check("pause() stops the animation loop", all(a["pausedRaf"] == base["raf"] for a in after))
        check("listeners while mounted do not grow across mounts", len(set(d["listeners"] for d in during)) == 1, [d["listeners"] for d in during][:5])
        results["leak"] = {"base": base, "during_first": during[0], "during_last": during[-1], "after_last": after[-1]}

        # Corrupt storage must not break a round's results.
        corrupt = page.evaluate("""() => {
            localStorage.setItem('lanternbrawl.best', '5'); localStorage.setItem('lanternbrawl.last', '"x"');
            const host = document.createElement('div');
            host.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:270px';
            document.body.appendChild(host);
            const g = window.LanternBrawl.mount(host, { muted: true, seed: 3 });
            const c = host.querySelector('canvas');
            const tap = (code) => { c.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true })); c.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); };
            tap('Enter'); tap('Enter');
            g._debug.fastForward(125);
            const s = g._debug.state();
            const stored = JSON.parse(localStorage.getItem('lanternbrawl.best'));
            g.destroy(); host.remove();
            return { ended: s.phase === 'end', storedIsRecord: !!stored && typeof stored === 'object' };
        }""")
        check("corrupt lanternbrawl. storage is ignored and replaced with a clean record", corrupt["ended"] and corrupt["storedIsRecord"], corrupt)

        # A host that passes no onExit: leaving from pause falls back to the title and menus still work.
        noexit = page.evaluate("""async () => {
            const frames = (n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
            const host = document.createElement('div');
            host.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:270px';
            document.body.appendChild(host);
            const g = window.LanternBrawl.mount(host, { muted: true });
            const c = host.querySelector('canvas');
            const key = (code) => c.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true }));
            const up = (code) => c.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
            const tap = async (code) => { key(code); up(code); await frames(2); };
            await tap('Enter'); await tap('Enter'); await frames(5);
            await tap('Escape'); const paused = g._debug.state().paused;
            await tap('Escape'); const s1 = g._debug.state();
            await tap('Enter'); const sel0 = g._debug.state().sel;
            await tap('ArrowRight'); const s2 = g._debug.state();
            g.destroy(); host.remove();
            return { paused, afterEsc: { screen: s1.screen, paused: s1.paused }, pickScreen: s2.screen, selMoved: s2.sel !== sel0 };
        }""")
        check("without onExit, Esc from pause returns to a working title and pick", noexit["paused"] and noexit["afterEsc"]["screen"] == "title" and not noexit["afterEsc"]["paused"] and noexit["pickScreen"] == "pick" and noexit["selMoved"], noexit)

        check("no console errors or page errors", not results["errors"], results["errors"])
        browser.close()

    out = ROOT / "shots" / "e2e-results.json"
    out.write_text(json.dumps(results, indent=2))
    failed = [c for c in results["checks"] if not c["ok"]]
    print(f"\n{len(results['checks']) - len(failed)} of {len(results['checks'])} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
