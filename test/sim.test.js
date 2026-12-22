'use strict';
// Simulation tests. Run from the project root with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const LB = require(path.join(__dirname, '..', 'lantern-brawl.js'));
const S = LB._sim;

const READY_TICKS = 80; // a little over the 1.2 s ready count
const IDLE = { mx: 0, my: 0, auto: true, fire: false, ability: false };

function steps(sim, n, input) {
  for (let i = 0; i < n; i++) sim.step(input || IDLE);
}
function ready(opts) {
  const sim = S.createSim(Object.assign({ seed: 1, playerChar: 0, difficulty: 1 }, opts));
  steps(sim, READY_TICKS);
  assert.equal(sim.phase, 'play');
  return sim;
}
function place(a, x, y) { a.x = x; a.y = y; a.vx = 0; a.vy = 0; a.invT = 0; }
function parkBots(sim) {
  // corners, far from the action
  place(sim.actors[1], 440, 250); place(sim.actors[2], 440, 40); place(sim.actors[3], 30, 250);
}
function insideWall(a) { return !!S.wallAt(a.x, a.y, S.R - 0.01); }

test('api shape: version and mount exist', () => {
  assert.equal(typeof LB.version, 'string');
  assert.equal(typeof LB.mount, 'function');
});

test('sprites are 16 by 16 and glyphs are 7 rows of even width', () => {
  for (const [id, spr] of Object.entries(S.SPRITES)) {
    for (const f of spr.frames) {
      assert.equal(f.length, 16, id + ' rows');
      for (const row of f) assert.equal(row.length, 16, id + ' row: ' + row);
    }
  }
  for (const [ch, g] of Object.entries(S.GLYPHS)) {
    const rows = g.split('|');
    assert.equal(rows.length, 7, 'glyph ' + ch);
    for (const r of rows) assert.equal(r.length, rows[0].length, 'glyph width ' + ch);
  }
});

test('movement: input moves the player at its speed', () => {
  const sim = ready({ idleBots: true });
  const p = sim.player;
  place(p, 30, 110);
  steps(sim, 60, { mx: 1, my: 0, auto: true });
  // one second at TANSY speed 64, less the start of the step
  assert.ok(Math.abs(p.x - (30 + 64)) < 2, 'moved to ' + p.x);
  assert.ok(Math.abs(p.y - 110) < 0.01);
});

test('movement: walls stop the player and it slides along them', () => {
  const sim = ready({ idleBots: true });
  const p = sim.player;
  const spool = S.PROPS.find((q) => q.kind === 'spool');
  place(p, spool.x - 20, spool.y + spool.h / 2);
  steps(sim, 90, { mx: 1, my: 0, auto: true });
  assert.ok(p.x <= spool.x - S.R + 0.01, 'stopped at the spool, x=' + p.x);
  assert.ok(!insideWall(p));
  // pushing diagonally slides down the face of the spool
  const y0 = p.y;
  steps(sim, 30, { mx: 1, my: 1, auto: true });
  assert.ok(p.y > y0 + 5, 'slid along the wall');
  assert.ok(!insideWall(p));
});

test('movement: the arena edge holds', () => {
  const sim = ready({ idleBots: true });
  const p = sim.player;
  steps(sim, 300, { mx: -1, my: -1, auto: true });
  assert.ok(p.x >= S.ARENA.x0 + S.R - 0.01 && p.y >= S.ARENA.y0 + S.R - 0.01, `at ${p.x},${p.y}`);
});

test('movement: nobody ends a tick inside a wall over a whole chaotic round', () => {
  for (const seed of [3, 4, 5]) {
    const sim = S.createSim({ seed, playerChar: seed % 3, difficulty: 2 });
    let t = 0;
    while (sim.phase !== 'end' && t < 60 * 130) {
      const k = Math.floor(t / 20);
      sim.step({ mx: Math.sin(k * 1.7), my: Math.cos(k * 2.3), auto: true, fire: true, ability: t % 50 === 0 });
      for (const a of sim.actors) if (a.alive) assert.ok(!insideWall(a), `seed ${seed} actor ${a.id} in a wall at ${a.x},${a.y}`);
      t++;
    }
  }
});

test('line of sight is blocked by props', () => {
  const lantern = S.PROPS[0];
  assert.equal(S.lineOfSight(lantern.x - 30, lantern.y + 8, lantern.x + lantern.w + 30, lantern.y + 8), false);
  assert.equal(S.lineOfSight(30, 30, 30, 200), true);
});

test('damage: a pin dart hurts, knocks back and charges the knack', () => {
  const sim = ready({ idleBots: true, playerChar: 0 });
  const p = sim.player, t = sim.actors[1];
  parkBots(sim);
  place(p, 140, 160); place(t, 200, 160);
  p.abilityLeft = 3;
  const hp0 = t.hp, x0 = t.x;
  steps(sim, 1, { mx: 0, my: 0, auto: false, aimX: 200, aimY: 160, fire: true });
  steps(sim, 30, { mx: 0, my: 0, auto: false, aimX: 200, aimY: 160 });
  assert.equal(t.hp, hp0 - 11);
  assert.ok(t.x > x0, 'knocked back');
  assert.ok(p.abilityLeft < 3 - 30 / 60, 'knack charged faster than the clock alone');
  assert.equal(p.dmgDealt, 11);
});

test('knockout: a snuff scores, the lantern goes out, and it relights later at full health', () => {
  const sim = ready({ idleBots: true, playerChar: 1 });
  const p = sim.player, t = sim.actors[1];
  parkBots(sim);
  place(p, 150, 170); place(t, 166, 170);
  t.hp = 10;
  let snuffs = 0;
  for (let i = 0; i < 30 && t.alive; i++) {
    sim.step({ mx: 0, my: 0, auto: false, aimX: 170, aimY: 170, fire: true });
    for (let e = 0; e < sim.evCount; e++) if (sim.events[e].type === 'snuff') snuffs++;
  }
  assert.equal(t.alive, false);
  assert.equal(snuffs, 1);
  assert.equal(p.score, 1);
  assert.equal(t.deaths, 1);
  steps(sim, Math.ceil(1.6 * 60) + 2);
  assert.equal(t.alive, true);
  assert.equal(t.hp, t.maxHp);
  assert.ok(t.invT > 0, 'spawn guard is up');
});

test('spawn guard: a fresh lantern cannot be hurt', () => {
  const sim = ready({ idleBots: true });
  const p = sim.player, t = sim.actors[1];
  parkBots(sim);
  place(p, 140, 160); place(t, 180, 160);
  t.invT = 1;
  const hp0 = t.hp;
  steps(sim, 1, { auto: false, aimX: 180, aimY: 160, fire: true });
  steps(sim, 20, { auto: false, aimX: 180, aimY: 160 });
  assert.equal(t.hp, hp0);
});

test('knack cooldown: Pincushion fires five pins, then waits its full cooldown', () => {
  const sim = ready({ idleBots: true, playerChar: 0 });
  const p = sim.player;
  parkBots(sim);
  place(p, 140, 160);
  p.abilityLeft = 0;
  const live = () => sim.projectiles.filter((q) => q.active).length;
  sim.step({ auto: false, aimX: 300, aimY: 160, ability: true });
  assert.equal(live(), 5);
  assert.ok(Math.abs(p.abilityLeft - 6) < 0.05);
  steps(sim, 60);
  sim.step({ auto: false, aimX: 300, aimY: 160, ability: true });
  assert.equal(live(), 0, 'no second fan while cooling down');
  steps(sim, 6 * 60);
  sim.step({ auto: false, aimX: 300, aimY: 160, ability: true });
  assert.equal(live(), 5, 'ready again after the cooldown');
});

test('knack hits do not refill the knack (only basic attacks charge it)', () => {
  const sim = ready({ idleBots: true, playerChar: 0 });
  const p = sim.player, t = sim.actors[1];
  parkBots(sim);
  place(p, 140, 160); place(t, 175, 160);
  p.abilityLeft = 0;
  sim.step({ auto: false, aimX: 175, aimY: 160, ability: true });
  steps(sim, 30, { auto: false, aimX: 175, aimY: 160 });
  assert.ok(t.hp < t.maxHp, 'the fan landed');
  assert.ok(Math.abs(p.abilityLeft - (6 - 30 / 60)) < 0.05, 'cooldown only ticked down with time: ' + p.abilityLeft);
});

test('basic attack cooldown limits the fire rate', () => {
  const sim = ready({ idleBots: true, playerChar: 0 });
  parkBots(sim);
  place(sim.player, 140, 160);
  let shots = 0;
  for (let i = 0; i < 60; i++) {
    sim.step({ auto: false, aimX: 300, aimY: 100, fire: true });
    for (let e = 0; e < sim.evCount; e++) if (sim.events[e].type === 'shoot') shots++;
  }
  // 0.30 s between pins: four shots in one second
  assert.equal(shots, 4);
});

test('Hearth Rush dashes forward and hits each rival once', () => {
  const sim = ready({ idleBots: true, playerChar: 1 });
  const p = sim.player, t = sim.actors[1];
  parkBots(sim);
  place(p, 130, 180); place(t, 175, 180);
  p.abilityLeft = 0;
  const hp0 = t.hp;
  sim.step({ auto: false, aimX: 400, aimY: 180, ability: true });
  steps(sim, 25, { auto: false, aimX: 400, aimY: 180 });
  assert.ok(p.x > 175, 'dashed past, x=' + p.x);
  assert.equal(hp0 - t.hp, Math.round(22 * 1), 'one hit of 22');
});

test('Moth Veil blinks without entering walls and leaves slowing dust', () => {
  const sim = ready({ idleBots: true, playerChar: 2 });
  const p = sim.player, t = sim.actors[1];
  parkBots(sim);
  const spool = S.PROPS.find((q) => q.kind === 'spool');
  place(p, spool.x - 30, spool.y + spool.h / 2);
  p.abilityLeft = 0;
  sim.step({ mx: 1, my: 0, auto: false, aimX: 400, aimY: p.y, ability: true });
  assert.ok(!insideWall(p), 'blink stopped short of the spool');
  assert.ok(p.x > spool.x - 30 + 10, 'blinked forward');
  const cloud = sim.clouds.find((c) => c.active);
  assert.ok(cloud, 'dust left behind');
  place(t, cloud.x, cloud.y);
  sim.step(IDLE);
  assert.ok(t.slowT > 0, 'rival in the dust is slowed');
});

test('Ember Toss bounces off a wall once', () => {
  const sim = ready({ idleBots: true, playerChar: 2 });
  const p = sim.player;
  parkBots(sim);
  place(p, 40, 200);
  let bounces = 0;
  sim.step({ auto: false, aimX: 0, aimY: 200, fire: true });
  for (let i = 0; i < 90; i++) {
    sim.step(IDLE);
    for (let e = 0; e < sim.evCount; e++) if (sim.events[e].type === 'bounce') bounces++;
  }
  assert.equal(bounces, 1);
});

test('the draft pushes everyone the same way', () => {
  const sim = ready({ idleBots: true });
  for (const a of sim.actors) place(a, 120 + a.id * 60, 240);
  const before = sim.actors.map((a) => [a.x, a.y]);
  while (sim.gust.state !== 2) sim.step(IDLE);
  steps(sim, 30);
  const d = sim.gust;
  sim.actors.forEach((a, i) => {
    const moved = (a.x - before[i][0]) * d.dx + (a.y - before[i][1]) * d.dy;
    assert.ok(moved > 10 || insideWallEdge(a), `actor ${a.id} pushed ${moved}`);
  });
  function insideWallEdge(a) { return !!S.wallAt(a.x + d.dx * 1, a.y + d.dy * 1, S.R); }
});

test('bots keep moving and never stay stuck in one spot', () => {
  for (const diff of [0, 1, 2]) {
    for (const seed of [11, 12, 13]) {
      const sim = S.createSim({ seed, playerChar: seed % 3, difficulty: diff });
      const track = sim.actors.map(() => ({ x: 0, y: 0, still: 0, worst: 0 }));
      sim.actors.forEach((a, i) => { track[i].x = a.x; track[i].y = a.y; });
      let t = 0;
      while (sim.phase !== 'end' && t < 60 * 130) {
        // the player wanders so bots have someone to chase
        const k = Math.floor(t / 45);
        sim.step({ mx: Math.sin(k * 1.3), my: Math.cos(k * 0.7), auto: true, fire: true });
        t++;
        if (t % 30 !== 0) continue;
        for (let i = 1; i < sim.actors.length; i++) {
          const a = sim.actors[i], tr = track[i];
          const d = Math.hypot(a.x - tr.x, a.y - tr.y);
          if (!a.alive || d > 12) { tr.still = 0; tr.x = a.x; tr.y = a.y; }
          else { tr.still += 0.5; tr.worst = Math.max(tr.worst, tr.still); }
        }
      }
      for (let i = 1; i < sim.actors.length; i++) {
        assert.ok(track[i].worst <= 4, `diff ${diff} seed ${seed} bot ${i} stayed within 12 px for ${track[i].worst} s`);
      }
      const dealt = sim.actors.slice(1).reduce((s, a) => s + a.dmgDealt, 0);
      assert.ok(dealt > 100, 'bots actually fight: ' + dealt);
    }
  }
});

test('a full seeded round runs headlessly to a clear result inside 90 to 110 seconds', () => {
  for (let diff = 0; diff < 3; diff++) {
    for (let c = 0; c < 3; c++) {
      const sim = S.createSim({ seed: 100 + diff * 3 + c, playerChar: c, difficulty: diff });
      let n = 0;
      while (sim.phase !== 'end' && n < 60 * 200) {
        sim.step({ mx: Math.sin(n / 50), my: Math.cos(n / 70), auto: true, fire: true, ability: n % 40 === 0 });
        n++;
      }
      assert.equal(sim.phase, 'end');
      const r = sim.result;
      assert.ok(r, 'has a result');
      assert.ok(r.time >= 90 - 1e-6 && r.time <= 110 + 1e-6, 'time ' + r.time);
      assert.equal(r.playerWon, r.winnerId === 0);
      const top = Math.max(...sim.actors.map((a) => a.score));
      assert.equal(sim.actors[r.winnerId].score, top, 'winner has the most snuffs');
      assert.ok(['time', 'overtime'].includes(r.reason));
    }
  }
});

test('a tied clock goes to sudden flicker and still ends with a winner', () => {
  const sim = S.createSim({ seed: 9, roundTime: 2, idleBots: true, passivePlayer: true });
  let n = 0;
  let sawOvertime = false;
  while (sim.phase !== 'end' && n < 60 * 40) { sim.step(IDLE); if (sim.phase === 'overtime') sawOvertime = true; n++; }
  assert.ok(sawOvertime);
  assert.equal(sim.phase, 'end');
  assert.equal(sim.result.reason, 'overtime');
  assert.ok(sim.result.time <= 2 + 20 + 0.05);
});

test('an exact tie after sudden flicker is a seeded draw, not a gift to the player', () => {
  const winners = new Set();
  for (let seed = 1; seed <= 24; seed++) {
    const sim = S.createSim({ seed, roundTime: 1, idleBots: true, passivePlayer: true });
    while (sim.phase !== 'end') sim.step(IDLE);
    winners.add(sim.result.winnerId);
    const again = S.createSim({ seed, roundTime: 1, idleBots: true, passivePlayer: true });
    while (again.phase !== 'end') again.step(IDLE);
    assert.equal(again.result.winnerId, sim.result.winnerId, 'same seed, same draw');
  }
  assert.ok(winners.size >= 3, 'draws spread across brawlers: ' + [...winners]);
});

test('determinism: the same seed and inputs give the same round', () => {
  function run(seed) {
    const sim = S.createSim({ seed, playerChar: 2, difficulty: 2 });
    const marks = [];
    let n = 0;
    while (sim.phase !== 'end' && n < 60 * 200) {
      sim.step({ mx: Math.sin(n / 33), my: Math.cos(n / 41), auto: true, fire: n % 3 === 0, ability: n % 77 === 0 });
      if (n % 600 === 0) marks.push(S.digest(sim));
      n++;
    }
    return { marks, digest: S.digest(sim), result: sim.result };
  }
  const a = run(777), b = run(777), c = run(778);
  assert.deepEqual(a.marks, b.marks);
  assert.equal(a.digest, b.digest);
  assert.deepEqual(a.result, b.result);
  assert.notEqual(a.digest, c.digest, 'a different seed plays differently');
});
