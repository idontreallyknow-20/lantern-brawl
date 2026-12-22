/*
  Lantern Brawl
  A small original arena brawler for the Math Desk break panel.

  Classic script: no imports, no build step, no network. Every sprite, prop,
  glyph and sound is authored in this file as data or code.

    window.LanternBrawl = { version, mount(containerEl, { onExit, muted }) }
    mount() returns { destroy(), pause(), resume() }

  The simulation (createSim) is pure and seeded: no DOM, no Math.random, no
  clocks. The same seed and the same inputs give the same round.
*/
(function (root) {
  'use strict';

  var VERSION = '1.0.0';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  var W = 480, H = 270;
  var TICK = 1 / 60;
  var R = 5;                 // actor collision half size
  var ROUND_TIME = 90;       // seconds: most snuffs when the candle burns down wins
  var OVERTIME = 20;         // seconds of sudden flicker after a tied clock
  var READY_TIME = 1.2;
  var RESPAWN_TIME = 1.6;
  var SPAWN_GUARD = 1.0;
  var GUST_FIRST = 18, GUST_GAP = 20, GUST_WARN = 1.5, GUST_LEN = 1.6, GUST_SPEED = 62;

  var ARENA = { x0: 8, y0: 24, x1: 472, y1: 264 };
  var CX = 240, CY = 144;

  // Props on the quilt. Point symmetric about the lantern so no corner is favoured.
  var PROPS = [
    { x: 232, y: 136, w: 16, h: 16, kind: 'lantern' },
    { x: 198, y: 62, w: 40, h: 14, kind: 'books' },
    { x: 242, y: 212, w: 40, h: 14, kind: 'books' },
    { x: 92, y: 124, w: 16, h: 28, kind: 'spool' },
    { x: 372, y: 136, w: 16, h: 28, kind: 'spool' },
    { x: 150, y: 100, w: 16, h: 16, kind: 'mug' },
    { x: 314, y: 172, w: 16, h: 16, kind: 'mug' },
    { x: 58, y: 66, w: 24, h: 14, kind: 'matches' },
    { x: 398, y: 208, w: 24, h: 14, kind: 'matches' },
    { x: 318, y: 72, w: 12, h: 12, kind: 'thimble' },
    { x: 150, y: 204, w: 12, h: 12, kind: 'thimble' }
  ];
  var WALLS = PROPS.concat([
    { x: -40, y: -40, w: 48, h: H + 80, kind: 'edge' },
    { x: ARENA.x1, y: -40, w: 48, h: H + 80, kind: 'edge' },
    { x: -40, y: -40, w: W + 80, h: 64, kind: 'edge' },
    { x: -40, y: ARENA.y1, w: W + 80, h: 48, kind: 'edge' }
  ]);
  var SPAWNS = [[24, 40], [456, 248], [456, 40], [24, 248]];

  var CHARS = [
    {
      id: 'tansy', name: 'TANSY', kind: 'ranged', role: 'LONG REACH',
      hp: 80, speed: 64, attackCd: 0.30, abilityCd: 6, range: 170, prefer: 115,
      stats: [1, 1, 3],
      attack: 'PIN DARTS', attackText: 'QUICK, LONG SHOTS',
      knack: 'PINCUSHION', knackText: 'A FAN OF FIVE PINS',
      line: 'A FIELD MOUSE WHO SEWS BY LAMPLIGHT AND NEVER MISSES A STITCH.'
    },
    {
      id: 'hob', name: 'HOB', kind: 'melee', role: 'UP CLOSE',
      hp: 140, speed: 68, attackCd: 0.50, abilityCd: 4, range: 30, prefer: 0,
      stats: [3, 2, 1],
      attack: 'KETTLE SWING', attackText: 'WIDE, HEAVY HITS',
      knack: 'HEARTH RUSH', knackText: 'CHARGE THROUGH A CROWD',
      line: 'A STOUT BADGER WHO GUARDS THE STOVE AND THE LAST BISCUIT.'
    },
    {
      id: 'flick', name: 'FLICK', kind: 'trick', role: 'SLIPPERY',
      hp: 90, speed: 72, attackCd: 0.42, abilityCd: 5, range: 150, prefer: 80,
      stats: [2, 3, 2],
      attack: 'EMBER TOSS', attackText: 'BOUNCES OFF A WALL ONCE',
      knack: 'MOTH VEIL', knackText: 'BLINK, LEAVE SLOWING DUST',
      line: 'A MOTH WHO CARRIES HER OWN LANTERN SO SHE NEVER HAS TO CIRCLE ONE.'
    }
  ];

  var DIFFS = [
    { id: 'easy', name: 'EASY', note: 'DOZY BOTS', botDmg: 0.6, botHp: 0.9, turn: 3.5, aimErr: 0.32, fireChance: 0.55, abilityChance: 0.25, think: 8, playerBias: 0.15, lead: 0 },
    { id: 'normal', name: 'NORMAL', note: 'WIDE AWAKE', botDmg: 0.85, botHp: 1, turn: 6.5, aimErr: 0.16, fireChance: 0.8, abilityChance: 0.5, think: 5, playerBias: 0.4, lead: 0.3 },
    { id: 'hard', name: 'HARD', note: 'NIGHT OWLS', botDmg: 1.0, botHp: 1.1, turn: 11, aimErr: 0.06, fireChance: 1, abilityChance: 0.85, think: 3, playerBias: 0.65, lead: 0.7 }
  ];

  // Scarf thread colours: the player always wears lamp amber.
  var THREADS = [
    { name: 'AMBER', c: '#f4c58a', d: '#c98a4a' },
    { name: 'ROSE', c: '#e2738a', d: '#a84a62' },
    { name: 'TEAL', c: '#62c2b4', d: '#337f7a' },
    { name: 'PLUM', c: '#a988dc', d: '#6e55a0' }
  ];

  // ---------------------------------------------------------------------------
  // Small maths helpers
  // ---------------------------------------------------------------------------
  function makeRng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function angDiff(a, b) {
    var d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function wallAt(x, y, r) {
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (x + r > w.x && x - r < w.x + w.w && y + r > w.y && y - r < w.y + w.h) return w;
    }
    return null;
  }

  // Segment against axis aligned box (slab method).
  function segHitsRect(x0, y0, x1, y1, w, pad) {
    var minX = w.x - pad, maxX = w.x + w.w + pad, minY = w.y - pad, maxY = w.y + w.h + pad;
    var dx = x1 - x0, dy = y1 - y0, t0 = 0, t1 = 1, p, q, k, r;
    for (k = 0; k < 4; k++) {
      if (k === 0) { p = -dx; q = x0 - minX; }
      else if (k === 1) { p = dx; q = maxX - x0; }
      else if (k === 2) { p = -dy; q = y0 - minY; }
      else { p = dy; q = maxY - y0; }
      if (p === 0) { if (q < 0) return false; }
      else {
        r = q / p;
        if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
        else { if (r < t0) return false; if (r < t1) t1 = r; }
      }
    }
    return true;
  }
  function lineOfSight(x0, y0, x1, y1) {
    for (var i = 0; i < PROPS.length; i++) if (segHitsRect(x0, y0, x1, y1, PROPS[i], 0)) return false;
    return true;
  }

  // Navigation grid shared by every bot (the map never changes).
  var CELL = 8, GW = Math.ceil(W / CELL), GH = Math.ceil(H / CELL);
  var BLOCKED = new Uint8Array(GW * GH);
  (function () {
    for (var gy = 0; gy < GH; gy++) for (var gx = 0; gx < GW; gx++) {
      var x = gx * CELL + CELL / 2, y = gy * CELL + CELL / 2;
      BLOCKED[gy * GW + gx] = wallAt(x, y, R + 1) ? 1 : 0;
    }
  })();
  var NB_X = [1, -1, 0, 0, 1, 1, -1, -1];
  var NB_Y = [0, 0, 1, -1, 1, -1, 1, -1];
  function cellOf(x, y) {
    var gx = clamp(Math.floor(x / CELL), 0, GW - 1), gy = clamp(Math.floor(y / CELL), 0, GH - 1);
    return gy * GW + gx;
  }

  // ---------------------------------------------------------------------------
  // Simulation
  // ---------------------------------------------------------------------------
  function createSim(opts) {
    opts = opts || {};
    var seed = (opts.seed >>> 0) || 1;
    var rng = makeRng(seed);
    var diff = DIFFS[clamp(opts.difficulty | 0, 0, 2)];
    var roundTime = opts.roundTime || ROUND_TIME;
    var playerChar = clamp(opts.playerChar | 0, 0, 2);
    var noPlayerAttack = !!opts.passivePlayer;
    var idleBots = !!opts.idleBots; // tests: bots stand still

    var botChars = opts.botChars || [(playerChar + 1) % 3, (playerChar + 2) % 3, Math.floor(rng() * 3)];

    var sim = {
      seed: seed, diff: diff, diffIndex: diff === DIFFS[0] ? 0 : diff === DIFFS[1] ? 1 : 2,
      roundTime: roundTime, tick: 0, time: 0, phase: 'ready', readyT: READY_TIME,
      overtimeT: 0, result: null,
      actors: [], projectiles: [], clouds: [],
      events: [], evCount: 0,
      gust: { state: 0, t: 0, next: GUST_FIRST, dx: 0, dy: 0, dir: 0 },
      step: null
    };

    var i;
    for (i = 0; i < 128; i++) sim.events.push({ type: '', x: 0, y: 0, a: 0, b: 0, c: 0, d: 0 });
    for (i = 0; i < 96; i++) sim.projectiles.push({ active: false, owner: 0, kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, dmg: 0, bounces: 0, basic: true });
    for (i = 0; i < 6; i++) sim.clouds.push({ active: false, owner: 0, x: 0, y: 0, r: 0, t: 0, tickT: 0 });

    function makeActor(id, charIndex, isPlayer) {
      var def = CHARS[charIndex];
      var hpMul = isPlayer ? 1 : diff.botHp;
      var sp = SPAWNS[id];
      var a = {
        id: id, charIndex: charIndex, def: def, isPlayer: isPlayer, thread: id,
        x: sp[0], y: sp[1], vx: 0, vy: 0, mvx: 0, mvy: 0,
        maxHp: Math.round(def.hp * hpMul), hp: 0, alive: true, respawnT: 0, invT: SPAWN_GUARD,
        aimX: id % 2 === 0 ? 1 : -1, aimY: 0, facing: id % 2 === 0 ? 1 : -1,
        fireCd: 0, abilityLeft: def.abilityCd * 0.5, dashT: 0, dashX: 0, dashY: 0, dashHit: 0,
        swingT: 0, swingX: 0, swingY: 0, slowT: 0, flashT: 0, moving: false,
        score: 0, deaths: 0, dmgDealt: 0, dmgTaken: 0, lastHitBy: -1,
        input: { mx: 0, my: 0, aimX: 0, aimY: 0, auto: true, fire: false, ability: false },
        bot: null
      };
      a.hp = a.maxHp;
      if (!isPlayer) {
        a.bot = {
          target: -1, retargetT: 0, thinkT: id, strafe: id % 2 ? 1 : -1, strafeT: 0,
          aimAng: a.aimX > 0 ? 0 : Math.PI, aimErr: 0, aimErrT: 0, fireRoll: 0,
          wanderT: 0, wanderX: 0, wanderY: 0, retreatT: 0,
          checkT: 30, lastX: a.x, lastY: a.y, intend: false, stuckCount: 0,
          field: new Int16Array(GW * GH), queue: new Int16Array(GW * GH), fieldCell: -1, fieldAge: 0
        };
      }
      return a;
    }

    sim.actors.push(makeActor(0, playerChar, true));
    for (i = 0; i < 3; i++) sim.actors.push(makeActor(i + 1, botChars[i], false));
    var actors = sim.actors;
    var player = actors[0];

    function emit(type, x, y, a, b, c, d) {
      if (sim.evCount >= sim.events.length) return;
      var e = sim.events[sim.evCount++];
      e.type = type; e.x = x; e.y = y; e.a = a || 0; e.b = b || 0; e.c = c || 0; e.d = d || 0;
    }

    function moveActor(a, dx, dy) {
      var i, w;
      if (dx !== 0) {
        a.x += dx;
        for (i = 0; i < WALLS.length; i++) {
          w = WALLS[i];
          if (a.x + R > w.x && a.x - R < w.x + w.w && a.y + R > w.y && a.y - R < w.y + w.h) {
            a.x = dx > 0 ? w.x - R - 0.001 : w.x + w.w + R + 0.001;
          }
        }
      }
      if (dy !== 0) {
        a.y += dy;
        for (i = 0; i < WALLS.length; i++) {
          w = WALLS[i];
          if (a.x + R > w.x && a.x - R < w.x + w.w && a.y + R > w.y && a.y - R < w.y + w.h) {
            a.y = dy > 0 ? w.y - R - 0.001 : w.y + w.h + R + 0.001;
          }
        }
      }
    }

    function nearestEnemy(a, needLos) {
      var best = null, bestD = 1e9;
      for (var i = 0; i < actors.length; i++) {
        var o = actors[i];
        if (o === a || !o.alive) continue;
        var dx = o.x - a.x, dy = o.y - a.y, d = dx * dx + dy * dy;
        if (needLos && !lineOfSight(a.x, a.y, o.x, o.y)) continue;
        if (d < bestD) { bestD = d; best = o; }
      }
      return best;
    }

    function spawnProjectile(a, kind, ax, ay, speed, life, dmg, bounces) {
      for (var i = 0; i < sim.projectiles.length; i++) {
        var p = sim.projectiles[i];
        if (p.active) continue;
        p.active = true; p.owner = a.id; p.kind = kind;
        p.x = a.x + ax * 6; p.y = a.y + ay * 6 - 2;
        p.vx = ax * speed; p.vy = ay * speed; p.life = life; p.dmg = dmg; p.bounces = bounces;
        p.basic = true;
        return p;
      }
      return null;
    }

    function damage(t, amount, src, kx, ky, basic) {
      if (!t.alive || t.invT > 0 || sim.phase === 'end') return;
      if (!src.isPlayer) amount *= diff.botDmg;
      amount = Math.max(1, Math.round(amount));
      t.hp -= amount; t.flashT = 0.12;
      t.vx += kx; t.vy += ky;
      t.dmgTaken += amount; t.lastHitBy = src.id;
      src.dmgDealt += amount;
      if (basic) src.abilityLeft = Math.max(0, src.abilityLeft - amount * 0.03);
      emit('hit', t.x, t.y, amount, t.id, src.id);
      if (t.hp <= 0) {
        t.hp = 0; t.alive = false; t.respawnT = RESPAWN_TIME; t.deaths++;
        t.dashT = 0; t.swingT = 0; t.vx = 0; t.vy = 0;
        if (src !== t) src.score++;
        emit('snuff', t.x, t.y, t.id, src.id);
        checkWin();
      }
    }

    function leaderInfo() {
      var top = -1, count = 0, who = null;
      for (var i = 0; i < actors.length; i++) {
        var s = actors[i].score;
        if (s > top) { top = s; count = 1; who = actors[i]; }
        else if (s === top) count++;
      }
      return count === 1 ? who : null;
    }

    function finish(winner, reason) {
      sim.phase = 'end';
      sim.result = {
        winnerId: winner.id, playerWon: winner.isPlayer, reason: reason, time: sim.time,
        snuffs: player.score, snuffed: player.deaths, damage: player.dmgDealt
      };
      emit('end', winner.x, winner.y, winner.id, winner.isPlayer ? 1 : 0);
    }

    // The candle decides the length of a round; snuffs only end it early in overtime.
    function checkWin() {
      if (sim.phase === 'end') return;
      if (sim.phase === 'overtime') {
        var lead = leaderInfo();
        if (lead) finish(lead, 'overtime');
      }
    }

    function respawn(a) {
      var best = 0, bestD = -1;
      for (var s = 0; s < SPAWNS.length; s++) {
        var md = 1e9;
        for (var i = 0; i < actors.length; i++) {
          var o = actors[i];
          if (o === a || !o.alive) continue;
          var dx = o.x - SPAWNS[s][0], dy = o.y - SPAWNS[s][1], d = dx * dx + dy * dy;
          if (d < md) md = d;
        }
        if (md > bestD) { bestD = md; best = s; }
      }
      a.x = SPAWNS[best][0]; a.y = SPAWNS[best][1];
      a.alive = true; a.hp = a.maxHp; a.invT = SPAWN_GUARD; a.vx = a.vy = 0; a.slowT = 0;
      a.fireCd = 0.2;
      emit('respawn', a.x, a.y, a.id);
    }

    // -- attacks -------------------------------------------------------------
    function doAttack(a) {
      var def = a.def;
      a.fireCd = def.attackCd;
      if (def.kind === 'ranged') {
        spawnProjectile(a, 0, a.aimX, a.aimY, 240, 0.72, 11, 0);
        emit('shoot', a.x, a.y, a.id, 0);
      } else if (def.kind === 'melee') {
        a.swingT = 0.08; a.swingX = a.aimX; a.swingY = a.aimY;
        emit('swing', a.x, a.y, a.id, a.aimX, a.aimY);
      } else {
        spawnProjectile(a, 1, a.aimX, a.aimY, 150, 1.2, 15, 1);
        emit('shoot', a.x, a.y, a.id, 1);
      }
    }

    function resolveSwing(a) {
      for (var i = 0; i < actors.length; i++) {
        var t = actors[i];
        if (t === a || !t.alive) continue;
        var dx = t.x - a.x, dy = t.y - a.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d > 24 + R) continue;
        if (d > 7 && (dx * a.swingX + dy * a.swingY) < 0.34 * d) continue;
        if (!lineOfSight(a.x, a.y, t.x, t.y)) continue;
        var nx = d > 0.01 ? dx / d : a.swingX, ny = d > 0.01 ? dy / d : a.swingY;
        damage(t, 28, a, nx * 170, ny * 170, true);
      }
    }

    function doAbility(a) {
      var def = a.def;
      a.abilityLeft = def.abilityCd;
      emit('ability', a.x, a.y, a.id, a.charIndex);
      if (def.kind === 'ranged') {
        var base = Math.atan2(a.aimY, a.aimX);
        for (var k = -2; k <= 2; k++) {
          var ang = base + k * 0.17;
          var fan = spawnProjectile(a, 0, Math.cos(ang), Math.sin(ang), 230, 0.62, 10, 0);
          if (fan) fan.basic = false; // the knack never refills itself
        }
      } else if (def.kind === 'melee') {
        a.dashT = 0.3; a.dashX = a.aimX; a.dashY = a.aimY; a.dashHit = 0;
      } else {
        // Moth veil: leave dust, blink along the move (or aim) direction.
        var c = null;
        for (var j = 0; j < sim.clouds.length; j++) if (!sim.clouds[j].active) { c = sim.clouds[j]; break; }
        if (c) { c.active = true; c.owner = a.id; c.x = a.x; c.y = a.y; c.r = 24; c.t = 2.2; c.tickT = 0.25; }
        var bx = a.input.mx, by = a.input.my;
        var bl = Math.sqrt(bx * bx + by * by);
        if (bl < 0.1) { bx = a.aimX; by = a.aimY; } else { bx /= bl; by /= bl; }
        var ox = a.x, oy = a.y, n;
        for (n = 0; n < 14; n++) {
          var nx2 = a.x + bx * 4, ny2 = a.y + by * 4;
          if (wallAt(nx2, ny2, R)) break;
          a.x = nx2; a.y = ny2;
        }
        a.invT = Math.max(a.invT, 0.25);
        emit('blink', ox, oy, a.x, a.y, a.id);
      }
    }

    // -- bots ----------------------------------------------------------------
    function buildField(b, target) {
      var f = b.field, q = b.queue, i, head = 0, tail = 0;
      for (i = 0; i < f.length; i++) f[i] = -1;
      f[target] = 0; q[tail++] = target;
      while (head < tail) {
        var c = q[head++], cx = c % GW, cy = (c - cx) / GW, cd = f[c];
        for (var k = 0; k < 8; k++) {
          var nx = cx + NB_X[k], ny = cy + NB_Y[k];
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
          var n = ny * GW + nx;
          if (f[n] !== -1 || BLOCKED[n]) continue;
          if (k >= 4 && (BLOCKED[cy * GW + nx] || BLOCKED[ny * GW + cx])) continue;
          f[n] = cd + 1; q[tail++] = n;
        }
      }
      b.fieldCell = target; b.fieldAge = 0;
    }

    // Writes a unit direction into tmp[0..1] following the flow field to the target.
    var tmp = [0, 0];
    function flowToward(a, t) {
      var b = a.bot, tc = cellOf(t.x, t.y);
      if (tc !== b.fieldCell || b.fieldAge > 30) buildField(b, tc);
      var c = cellOf(a.x, a.y), cx = c % GW, cy = (c - cx) / GW;
      var best = -1, bestV = b.field[c] >= 0 ? b.field[c] : 32767;
      for (var k = 0; k < 8; k++) {
        var nx = cx + NB_X[k], ny = cy + NB_Y[k];
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        var n = ny * GW + nx, v = b.field[n];
        if (v < 0) continue;
        if (k >= 4 && (BLOCKED[cy * GW + nx] || BLOCKED[ny * GW + cx])) continue;
        if (v < bestV) { bestV = v; best = n; }
      }
      var tx, ty;
      if (best < 0 || bestV === 0) { tx = t.x; ty = t.y; }
      else { tx = (best % GW) * CELL + CELL / 2; ty = Math.floor(best / GW) * CELL + CELL / 2; }
      var dx = tx - a.x, dy = ty - a.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.01) { tmp[0] = 0; tmp[1] = 0; } else { tmp[0] = dx / d; tmp[1] = dy / d; }
    }

    function botThink(a) {
      var b = a.bot, inp = a.input, def = a.def;
      inp.ability = false;
      b.fieldAge++;
      if (b.wanderT > 0) b.wanderT -= TICK;
      if (b.retreatT > 0) b.retreatT -= TICK;
      if (b.aimErrT > 0) b.aimErrT -= TICK;
      else { b.aimErr = (rng() * 2 - 1) * diff.aimErr; b.aimErrT = 0.5 + rng() * 0.4; }

      // Stuck check: if we meant to move and barely did, wander for a moment.
      if (--b.checkT <= 0) {
        var mdx = a.x - b.lastX, mdy = a.y - b.lastY;
        if (b.intend && a.dashT <= 0 && mdx * mdx + mdy * mdy < 9) {
          b.stuckCount++;
          var wa = rng() * Math.PI * 2;
          b.wanderX = Math.cos(wa); b.wanderY = Math.sin(wa); b.wanderT = 0.35 + rng() * 0.4;
          b.strafe = -b.strafe;
        }
        b.lastX = a.x; b.lastY = a.y; b.checkT = 30;
      }

      // Target choice.
      b.retargetT -= TICK;
      var t = b.target >= 0 ? actors[b.target] : null;
      if (!t || !t.alive || b.retargetT <= 0) {
        var best = null, bestS = 1e9;
        for (var i = 0; i < actors.length; i++) {
          var o = actors[i];
          if (o === a || !o.alive) continue;
          var dx = o.x - a.x, dy = o.y - a.y, s = Math.sqrt(dx * dx + dy * dy);
          if (o.isPlayer) s *= 1 - diff.playerBias * 0.5;
          if (!lineOfSight(a.x, a.y, o.x, o.y)) s *= 1.35;
          if (s < bestS) { bestS = s; best = o; }
        }
        t = best; b.target = best ? best.id : -1; b.retargetT = 0.6 + rng() * 0.5;
      }

      var thinkNow = --b.thinkT <= 0;
      if (thinkNow) { b.thinkT = diff.think; b.fireRoll = rng(); }

      if (!t) {
        inp.mx = b.wanderT > 0 ? b.wanderX : 0; inp.my = b.wanderT > 0 ? b.wanderY : 0;
        inp.fire = false; b.intend = inp.mx !== 0 || inp.my !== 0;
        return;
      }

      var dx2 = t.x - a.x, dy2 = t.y - a.y, dist = Math.sqrt(dx2 * dx2 + dy2 * dy2);
      if (dist < 0.01) { dx2 = a.id % 2 ? 0.01 : -0.01; dy2 = 0; dist = 0.01; } // never divide by zero
      var los = lineOfSight(a.x, a.y, t.x, t.y);

      // Aim: turn toward the target (with a little lead and error).
      var lead = diff.lead * (dist / 240);
      var want = Math.atan2(dy2 + t.mvy * lead, dx2 + t.mvx * lead) + b.aimErr;
      var da = angDiff(b.aimAng, want), maxTurn = diff.turn * TICK;
      b.aimAng += clamp(da, -maxTurn, maxTurn);
      var ax = Math.cos(b.aimAng), ay = Math.sin(b.aimAng);
      inp.aimX = a.x + ax * 40; inp.aimY = a.y + ay * 40; inp.auto = false;

      // Movement.
      var mx = 0, my = 0;
      if (thinkNow) {
        b.strafeT -= diff.think * TICK;
        if (b.strafeT <= 0) { b.strafe = rng() < 0.5 ? -1 : 1; b.strafeT = 0.7 + rng() * 0.9; }
        if (def.kind !== 'melee' && a.hp < a.maxHp * 0.3 && b.retreatT <= 0 && rng() < 0.08) b.retreatT = 1.0;
      }
      if (b.wanderT > 0) { mx = b.wanderX; my = b.wanderY; }
      else if (def.kind === 'melee') {
        if (!los || dist > 16) { flowToward(a, t); mx = tmp[0]; my = tmp[1]; }
        else { mx = -dy2 / dist * b.strafe * 0.5; my = dx2 / dist * b.strafe * 0.5; }
      } else if (b.retreatT > 0 && dist < 160) {
        mx = -dx2 / dist; my = -dy2 / dist;
        mx += -dy2 / dist * b.strafe * 0.6; my += dx2 / dist * b.strafe * 0.6;
      } else if (!los || dist > def.prefer + 35) {
        flowToward(a, t); mx = tmp[0]; my = tmp[1];
      } else if (dist < def.prefer - 35) {
        mx = -dx2 / dist + (-dy2 / dist) * b.strafe * 0.7; my = -dy2 / dist + (dx2 / dist) * b.strafe * 0.7;
      } else {
        mx = -dy2 / dist * b.strafe; my = dx2 / dist * b.strafe;
      }
      var ml = Math.sqrt(mx * mx + my * my);
      if (ml > 0.01) { mx /= ml; my /= ml; }
      inp.mx = mx; inp.my = my; b.intend = ml > 0.01;

      // Attack.
      var inRange = def.kind === 'melee' ? dist < 30 : dist < def.range * 0.92;
      var aimOk = Math.abs(angDiff(b.aimAng, Math.atan2(dy2, dx2))) < (def.kind === 'melee' ? 0.9 : 0.3);
      inp.fire = los && inRange && aimOk && b.fireRoll < diff.fireChance;

      // Knack.
      if (thinkNow && a.abilityLeft <= 0 && rng() < diff.abilityChance) {
        if (def.kind === 'ranged' && los && dist < 140) inp.ability = true;
        else if (def.kind === 'melee' && los && dist < 70 && dist > 18) inp.ability = true;
        else if (def.kind === 'trick' && los && (dist < 34 || (a.hp < a.maxHp * 0.4 && dist < 70))) {
          inp.mx = -dx2 / dist; inp.my = -dy2 / dist; inp.ability = true;
        }
      }
    }

    // -- one actor ------------------------------------------------------------
    function updateActor(a) {
      var inp = a.input, def = a.def;
      if (!a.alive) {
        a.respawnT -= TICK;
        if (a.respawnT <= 0) respawn(a);
        return;
      }
      if (a.fireCd > 0) a.fireCd -= TICK;
      if (a.abilityLeft > 0) a.abilityLeft -= TICK;
      if (a.invT > 0) a.invT -= TICK;
      if (a.flashT > 0) a.flashT -= TICK;
      if (a.slowT > 0) a.slowT -= TICK;

      // Aim direction.
      var ax, ay;
      if (inp.auto) {
        var e = nearestEnemy(a, true) || nearestEnemy(a, false);
        if (e) { ax = e.x - a.x; ay = e.y - a.y; }
        else if (inp.mx || inp.my) { ax = inp.mx; ay = inp.my; }
        else { ax = a.aimX; ay = a.aimY; }
      } else { ax = inp.aimX - a.x; ay = inp.aimY - a.y; }
      var al = Math.sqrt(ax * ax + ay * ay);
      if (al > 0.5) { a.aimX = ax / al; a.aimY = ay / al; }
      if (a.aimX > 0.15) a.facing = 1; else if (a.aimX < -0.15) a.facing = -1;

      // Movement.
      var mvx, mvy;
      if (a.dashT > 0) {
        a.dashT -= TICK;
        mvx = a.dashX * 230; mvy = a.dashY * 230;
        for (var i = 0; i < actors.length; i++) {
          var t = actors[i];
          if (t === a || !t.alive || (a.dashHit & (1 << t.id))) continue;
          var ddx = t.x - a.x, ddy = t.y - a.y;
          if (ddx * ddx + ddy * ddy < (2 * R + 5) * (2 * R + 5)) {
            a.dashHit |= 1 << t.id;
            damage(t, 22, a, a.dashX * 220, a.dashY * 220, false);
          }
        }
      } else {
        var ix = inp.mx, iy = inp.my, il = Math.sqrt(ix * ix + iy * iy);
        if (il > 1) { ix /= il; iy /= il; }
        var sp = def.speed * (a.slowT > 0 ? 0.55 : 1);
        mvx = ix * sp; mvy = iy * sp;
      }
      a.mvx = mvx; a.mvy = mvy;
      a.moving = mvx * mvx + mvy * mvy > 1;
      var gx = 0, gy = 0;
      if (sim.gust.state === 2) { gx = sim.gust.dx * GUST_SPEED; gy = sim.gust.dy * GUST_SPEED; }
      moveActor(a, (mvx + a.vx + gx) * TICK, (mvy + a.vy + gy) * TICK);
      a.vx *= 0.82; a.vy *= 0.82;
      if (Math.abs(a.vx) < 0.5) a.vx = 0;
      if (Math.abs(a.vy) < 0.5) a.vy = 0;

      // Melee swing lands a moment after it starts.
      if (a.swingT > 0) {
        a.swingT -= TICK;
        if (a.swingT <= 0) resolveSwing(a);
      }

      var canAct = !(a.isPlayer && noPlayerAttack);
      if (canAct && inp.fire && a.fireCd <= 0 && a.dashT <= 0) doAttack(a);
      if (canAct && inp.ability && a.abilityLeft <= 0 && a.dashT <= 0) doAbility(a);
    }

    function updateProjectiles() {
      for (var i = 0; i < sim.projectiles.length; i++) {
        var p = sim.projectiles[i];
        if (!p.active) continue;
        p.life -= TICK;
        if (p.life <= 0) { p.active = false; emit('fizzle', p.x, p.y, p.kind); continue; }
        p.x += p.vx * TICK;
        if (wallAt(p.x, p.y, 1)) {
          if (p.bounces > 0) { p.x -= p.vx * TICK; p.vx = -p.vx; p.bounces--; emit('bounce', p.x, p.y, p.kind); }
          else { p.active = false; emit('fizzle', p.x, p.y, p.kind); continue; }
        }
        p.y += p.vy * TICK;
        if (wallAt(p.x, p.y, 1)) {
          if (p.bounces > 0) { p.y -= p.vy * TICK; p.vy = -p.vy; p.bounces--; emit('bounce', p.x, p.y, p.kind); }
          else { p.active = false; emit('fizzle', p.x, p.y, p.kind); continue; }
        }
        for (var j = 0; j < actors.length; j++) {
          var t = actors[j];
          if (t.id === p.owner || !t.alive) continue;
          var dx = t.x - p.x, dy = t.y - p.y;
          if (dx * dx + dy * dy < (R + 3) * (R + 3)) {
            var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1;
            damage(t, p.dmg, actors[p.owner], p.vx / sp * 70, p.vy / sp * 70, p.basic);
            p.active = false;
            break;
          }
        }
      }
    }

    function updateClouds() {
      for (var i = 0; i < sim.clouds.length; i++) {
        var c = sim.clouds[i];
        if (!c.active) continue;
        c.t -= TICK;
        if (c.t <= 0) { c.active = false; continue; }
        c.tickT -= TICK;
        var tickNow = c.tickT <= 0;
        if (tickNow) c.tickT = 0.5;
        for (var j = 0; j < actors.length; j++) {
          var t = actors[j];
          if (t.id === c.owner || !t.alive) continue;
          var dx = t.x - c.x, dy = t.y - c.y;
          if (dx * dx + dy * dy < c.r * c.r) {
            t.slowT = 0.2;
            if (tickNow) damage(t, 5, actors[c.owner], 0, 0, false);
          }
        }
      }
    }

    function separate() {
      for (var i = 0; i < actors.length; i++) {
        var a = actors[i];
        if (!a.alive) continue;
        for (var j = i + 1; j < actors.length; j++) {
          var b = actors[j];
          if (!b.alive) continue;
          var dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, min = 2 * R;
          if (d2 < min * min) {
            var d = Math.sqrt(d2);
            if (d < 0.01) { dx = (a.id < b.id ? 1 : -1); dy = 0; d = 1; }
            var push = (min - d) * 0.5;
            moveActor(a, -dx / d * push, -dy / d * push);
            moveActor(b, dx / d * push, dy / d * push);
          }
        }
      }
    }

    function updateGust() {
      var g = sim.gust;
      if (g.state === 0 && sim.time >= g.next - GUST_WARN) {
        g.dir = Math.floor(rng() * 4);
        g.dx = g.dir === 0 ? 1 : g.dir === 1 ? -1 : 0;
        g.dy = g.dir === 2 ? 1 : g.dir === 3 ? -1 : 0;
        g.state = 1;
        emit('gustwarn', 0, 0, g.dir);
      } else if (g.state === 1 && sim.time >= g.next) {
        g.state = 2; g.t = GUST_LEN;
        emit('gust', 0, 0, g.dir);
      } else if (g.state === 2) {
        g.t -= TICK;
        if (g.t <= 0) { g.state = 0; g.next += GUST_GAP + Math.floor(rng() * 6); }
      }
    }

    sim.step = function (playerInput) {
      sim.evCount = 0;
      sim.tick++;
      if (sim.phase === 'end') return;
      if (playerInput) {
        var pi = player.input;
        pi.mx = playerInput.mx || 0; pi.my = playerInput.my || 0;
        pi.aimX = playerInput.aimX || 0; pi.aimY = playerInput.aimY || 0;
        pi.auto = playerInput.auto !== false;
        pi.fire = !!playerInput.fire; pi.ability = !!playerInput.ability;
      }
      if (sim.phase === 'ready') {
        sim.readyT -= TICK;
        if (sim.readyT <= 0) { sim.phase = 'play'; emit('go', CX, CY); }
        return;
      }
      sim.time += TICK;
      updateGust();
      var i;
      if (!idleBots) for (i = 1; i < actors.length; i++) if (actors[i].alive) botThink(actors[i]);
      for (i = 0; i < actors.length; i++) updateActor(actors[i]);
      updateProjectiles();
      updateClouds();
      separate();
      if (sim.phase === 'play' && sim.time >= sim.roundTime) {
        var lead = leaderInfo();
        if (lead) finish(lead, 'time');
        else { sim.phase = 'overtime'; sim.overtimeT = OVERTIME; emit('overtime', CX, CY); }
      } else if (sim.phase === 'overtime') {
        sim.overtimeT -= TICK;
        if (sim.overtimeT <= 0) {
          // Still tied: the tied leader who dealt the most damage takes it,
          // then the one snuffed least, then a seeded draw (no side gets the edge).
          var top = -1, pick = null, ties = 0;
          for (i = 0; i < actors.length; i++) if (actors[i].score > top) top = actors[i].score;
          for (i = 0; i < actors.length; i++) {
            var a = actors[i];
            if (a.score !== top) continue;
            if (!pick || a.dmgDealt > pick.dmgDealt || (a.dmgDealt === pick.dmgDealt && a.deaths < pick.deaths)) { pick = a; ties = 1; }
            else if (a.dmgDealt === pick.dmgDealt && a.deaths === pick.deaths) {
              ties++;
              if (rng() * ties < 1) pick = a; // reservoir pick among exact ties
            }
          }
          finish(pick, 'overtime');
        }
      }
    };

    sim.player = player;
    sim.stuckTotal = function () {
      var n = 0;
      for (var k = 1; k < actors.length; k++) n += actors[k].bot.stuckCount;
      return n;
    };
    return sim;
  }

  // Deterministic digest of a sim's state, used by tests.
  function digest(sim) {
    var h = 2166136261 >>> 0;
    function mix(v) { h ^= (Math.round(v * 1000) | 0); h = Math.imul(h, 16777619) >>> 0; }
    mix(sim.tick); mix(sim.time);
    for (var i = 0; i < sim.actors.length; i++) {
      var a = sim.actors[i];
      mix(a.x); mix(a.y); mix(a.hp); mix(a.score); mix(a.deaths); mix(a.dmgDealt);
    }
    return h >>> 0;
  }

  // ---------------------------------------------------------------------------
  // Everything below needs a browser.
  // ---------------------------------------------------------------------------

  // Colours of the night cabin.
  var C = {
    night: '#0b1022', navy: '#121a33', navy2: '#1a2445', navy3: '#25335c',
    lamp: '#f4c58a', lamp2: '#e8a35e', ember: '#ff9b4a', cream: '#f6e9cf',
    mute: '#9aa3c4', dim: '#5d6790', ink: '#1b1424', white: '#fff7e6',
    danger: '#ff8a6b', wood: '#2a1c18', wood2: '#352420', wood3: '#22161a'
  };

  // -- pixel font (5x7, authored here) -----------------------------------------
  var GLYPHS = {
    'A': '.###.|#...#|#...#|#####|#...#|#...#|#...#',
    'B': '####.|#...#|#...#|####.|#...#|#...#|####.',
    'C': '.###.|#...#|#....|#....|#....|#...#|.###.',
    'D': '####.|#...#|#...#|#...#|#...#|#...#|####.',
    'E': '#####|#....|#....|####.|#....|#....|#####',
    'F': '#####|#....|#....|####.|#....|#....|#....',
    'G': '.###.|#...#|#....|#.###|#...#|#...#|.####',
    'H': '#...#|#...#|#...#|#####|#...#|#...#|#...#',
    'I': '###|.#.|.#.|.#.|.#.|.#.|###',
    'J': '..###|...#.|...#.|...#.|#..#.|#..#.|.##..',
    'K': '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
    'L': '#....|#....|#....|#....|#....|#....|#####',
    'M': '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
    'N': '#...#|##..#|#.#.#|#..##|#...#|#...#|#...#',
    'O': '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
    'P': '####.|#...#|#...#|####.|#....|#....|#....',
    'Q': '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
    'R': '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
    'S': '.####|#....|#....|.###.|....#|....#|####.',
    'T': '#####|..#..|..#..|..#..|..#..|..#..|..#..',
    'U': '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
    'V': '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
    'W': '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.',
    'X': '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
    'Y': '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
    'Z': '#####|....#|...#.|..#..|.#...|#....|#####',
    '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.',
    '1': '.#.|##.|.#.|.#.|.#.|.#.|###',
    '2': '.###.|#...#|....#|...#.|..#..|.#...|#####',
    '3': '####.|....#|....#|.###.|....#|....#|####.',
    '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
    '5': '#####|#....|####.|....#|....#|#...#|.###.',
    '6': '..##.|.#...|#....|####.|#...#|#...#|.###.',
    '7': '#####|....#|...#.|..#..|.#...|.#...|.#...',
    '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
    '9': '.###.|#...#|#...#|.####|....#|...#.|.##..',
    '.': '.|.|.|.|.|.|#',
    ',': '..|..|..|..|..|.#|#.',
    ':': '.|#|.|.|.|#|.',
    '!': '#|#|#|#|#|.|#',
    '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
    '/': '....#|...#.|...#.|..#..|.#...|.#...|#....',
    '(': '.#|#.|#.|#.|#.|#.|.#',
    ')': '#.|.#|.#|.#|.#|.#|#.',
    "'": '#|#|.|.|.|.|.',
    '+': '.....|..#..|..#..|#####|..#..|..#..|.....',
    '%': '##..#|##..#|...#.|..#..|.#...|#..##|#..##',
    '<': '...#|..#.|.#..|#...|.#..|..#.|...#',
    '>': '#...|.#..|..#.|...#|..#.|.#..|#...',
    '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.'
  };
  var GW_ = new Array(128), GX_ = new Array(128);
  var glyphSheet = null; // white glyphs
  var tintCache = {};

  // The sheet is published only once it is complete, so a failed build is retried next mount.
  function buildFont() {
    if (glyphSheet) return;
    var x = 0, keys = Object.keys(GLYPHS), k, i;
    for (i = 0; i < 128; i++) { GW_[i] = -1; GX_[i] = 0; }
    var total = 0;
    for (k = 0; k < keys.length; k++) total += GLYPHS[keys[k]].split('|')[0].length + 1;
    var sheet = document.createElement('canvas');
    sheet.width = total; sheet.height = 7;
    var g = sheet.getContext('2d');
    g.fillStyle = '#fff';
    for (k = 0; k < keys.length; k++) {
      var rows = GLYPHS[keys[k]].split('|'), w = rows[0].length;
      for (var y = 0; y < 7; y++) for (var gx = 0; gx < w; gx++) if (rows[y].charAt(gx) === '#') g.fillRect(x + gx, y, 1, 1);
      var code = keys[k].charCodeAt(0);
      GW_[code] = w; GX_[code] = x;
      x += w + 1;
    }
    glyphSheet = sheet;
  }
  function tinted(color) {
    var c = tintCache[color];
    if (c) return c;
    c = document.createElement('canvas');
    c.width = glyphSheet.width; c.height = 7;
    var g = c.getContext('2d');
    g.drawImage(glyphSheet, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    tintCache[color] = c;
    return c;
  }
  function textWidth(str, scale) {
    var w = 0, s = scale || 1;
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code >= 97 && code <= 122) code -= 32;
      if (code === 32) { w += 3; continue; }
      var gw = code < 128 ? GW_[code] : -1;
      if (gw < 0) continue;
      w += gw + 1;
    }
    return Math.max(0, w - 1) * s;
  }
  // align: 0 left, 1 centre, 2 right
  function drawText(ctx, str, x, y, color, scale, align) {
    var s = scale || 1;
    if (align) x -= align === 1 ? Math.floor(textWidth(str, s) / 2) : textWidth(str, s);
    var sheet = tinted(color);
    x = Math.round(x); y = Math.round(y);
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code >= 97 && code <= 122) code -= 32;
      if (code === 32) { x += 3 * s; continue; }
      var gw = code < 128 ? GW_[code] : -1;
      if (gw < 0) continue;
      ctx.drawImage(sheet, GX_[code], 0, gw, 7, x, y, gw * s, 7 * s);
      x += (gw + 1) * s;
    }
  }

  // Stitched lettering: every lit pixel of the font becomes a cross stitch.
  // Nested cache (text, then thread, then scale) so a lookup builds no strings.
  var stitchCache = {};
  function stitchedText(str, scale, thread, shade, shine) {
    var byStr = stitchCache[str] || (stitchCache[str] = {});
    var byThread = byStr[thread] || (byStr[thread] = {});
    if (byThread[scale]) return byThread[scale];
    var w = textWidth(str, 1), c = document.createElement('canvas');
    c.width = w * scale + 2; c.height = 7 * scale + 2;
    var g = c.getContext('2d');
    var x = 0;
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code === 32) { x += 3; continue; }
      var gw = GW_[code];
      if (gw < 0) continue;
      var rows = GLYPHS[str.charAt(i)].split('|');
      var on = function (cx, cy) { return cy >= 0 && cy < 7 && cx >= 0 && cx < gw && rows[cy].charAt(cx) === '#'; };
      var yy, xx, pxx, pyy;
      // drop shadow of the thread on the fabric
      g.fillStyle = 'rgba(5,8,20,0.75)';
      for (yy = 0; yy < 7; yy++) for (xx = 0; xx < gw; xx++) if (on(xx, yy)) g.fillRect((x + xx) * scale + 1, yy * scale + 1, scale, scale);
      for (yy = 0; yy < 7; yy++) for (xx = 0; xx < gw; xx++) {
        if (!on(xx, yy)) continue;
        pxx = (x + xx) * scale; pyy = yy * scale;
        // raised satin stitch: thread fill, shaded underside, glint on top edges
        g.fillStyle = thread; g.fillRect(pxx, pyy, scale, scale);
        g.fillStyle = shade;
        if (!on(xx, yy + 1)) g.fillRect(pxx, pyy + scale - 1, scale, 1);
        if (!on(xx + 1, yy)) g.fillRect(pxx + scale - 1, pyy, 1, scale);
        if (scale >= 3 && !on(xx, yy - 1)) { g.fillStyle = shine; g.fillRect(pxx, pyy, scale - 1, 1); }
      }
      x += gw + 1;
    }
    byThread[scale] = c;
    return c;
  }

  // -- sprites (16x16, facing right) --------------------------------------------
  // Palette keys: k outline, e eye, h shine, s scarf, S scarf shade, the rest per brawler.
  var SPRITES = {
    tansy: {
      pal: { f: '#b3a596', F: '#857668', p: '#e9a9ae', c: '#f1e3c6', n: '#e07a8a', m: '#d6dceb', a: '#f4c58a' },
      frames: [[
        '...kk....kk.....',
        '..kppk..kppk....',
        '..kppk..kppk....',
        '..kkfkkkkfkk....',
        '.kffffffffffk...',
        '.kffffffffffk...',
        '.kfffffffekffk..',
        '.kfffffffeffffkk',
        '.kffffffffffffnk',
        '..kfffppffffffk.',
        '...kssssssssk...',
        '.pkSsssssssSk.a.',
        'p.kfccccccfkfkm.',
        '..kFccccccFk..m.',
        '...kfk..kfk.....',
        '...kk....kk.....'
      ], [
        '...kk....kk.....',
        '..kppk..kppk....',
        '..kppk..kppk....',
        '..kkfkkkkfkk....',
        '.kffffffffffk...',
        '.kffffffffffk...',
        '.kfffffffekffk..',
        '.kfffffffeffffkk',
        '.kffffffffffffnk',
        '..kfffppffffffk.',
        '...kssssssssk...',
        '.pkSsssssssSk.a.',
        'p.kfccccccfkfkm.',
        '..kFccccccFk..m.',
        '..kfk....kfk....',
        '..kk......kk....'
      ]]
    },
    hob: {
      pal: { g: '#8d919c', G: '#5e6271', w: '#ece6da', b: '#2b2632', n: '#140e1a', i: '#3b404c', I: '#727b8f', a: '#f4c58a' },
      frames: [[
        '................',
        '.kkk......kkk...',
        '.kGGk....kGGk...',
        '..kwbbwwbbwk....',
        '.kwwbbwwbbwwk...',
        'kwwwbbwwbbwwwk..',
        'kwwwbhwwhbwwwk..',
        'kwwwbbwwbbwwwk..',
        '.kwwwbwwbwwwk...',
        '..kwwwnnwwwk....',
        '..kSssssssSk.kk.',
        '.kgssssssssgkiik',
        '.kgggggggggkiaik',
        '.kGggggggggkiiik',
        '..kGGk..kGGkkkk.',
        '..kkk...kkk.....'
      ], [
        '................',
        '.kkk......kkk...',
        '.kGGk....kGGk...',
        '..kwbbwwbbwk....',
        '.kwwbbwwbbwwk...',
        'kwwwbbwwbbwwwk..',
        'kwwwbhwwhbwwwk..',
        'kwwwbbwwbbwwwk..',
        '.kwwwbwwbwwwk...',
        '..kwwwnnwwwk....',
        '..kSssssssSk.kk.',
        '.kgssssssssgkiik',
        '.kgggggggggkiaik',
        '.kGggggggggkiiik',
        '.kGGk....kGGkkk.',
        '.kkk......kkk...'
      ]]
    },
    flick: {
      pal: { f: '#ecdfc2', F: '#bda985', v: '#a58fc4', V: '#6f5b92', l: '#f4c58a', L: '#fff0c4', t: '#6b4a2e' },
      frames: [[
        '...k........k...',
        '....k......k....',
        '.....k....k.....',
        '.vv...kkkk...vv.',
        'vVVv.kffffk.vVVv',
        'vVsVvkhffhkvVsVv',
        'vVssVkeffekVssVv',
        'vVVVvkffffkvVVVv',
        '.vVVvkFffFkvVVv.',
        '..vvkFffffFkvv..',
        '.vVvkffffffkvVv.',
        'vVsvkFffffFkvsVv',
        '.vvv.kfFFfk.t...',
        '.....kkffkk.tlt.',
        '......k..k..tLt.',
        '......kk.kk..t..'
      ], [
        '...k........k...',
        '....k......k....',
        '.....k....k.....',
        '..v...kkkk...v..',
        '.VVv.kffffk.vVV.',
        '.VsVvkhffhkvVsV.',
        '.VssVkeffekVssV.',
        '.VVVvkffffkvVVV.',
        '..VVvkFffFkvVV..',
        '..vvkFffffFkvv..',
        '.vVvkffffffkvVv.',
        '.VsvkFffffFkvsV.',
        '.vvv.kfFFfk.t...',
        '.....kkffkk.tlt.',
        '.....k....k.tLt.',
        '.....kk...kk.t..'
      ]]
    }
  };
  var BASE_PAL = { k: '#1b1424', e: '#140e1a', h: '#fff7e6' };

  // sheet layout per brawler and thread: row 0 normal, row 1 white flash.
  // columns: frame0 right, frame1 right, frame0 left, frame1 left.
  var spriteCache = {};
  function spriteSheet(charId, threadIndex) {
    var key = charId + threadIndex;
    if (spriteCache[key]) return spriteCache[key];
    var spr = SPRITES[charId], th = THREADS[threadIndex];
    var c = document.createElement('canvas');
    c.width = 64; c.height = 32;
    var g = c.getContext('2d');
    for (var f = 0; f < 2; f++) {
      var rows = spr.frames[f];
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        var ch = rows[y].charAt(x);
        if (ch === '.' || ch === '') continue;
        var col = ch === 's' ? th.c : ch === 'S' ? th.d : (spr.pal[ch] || BASE_PAL[ch]);
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(f * 16 + x, y, 1, 1);
        g.fillRect(32 + f * 16 + (15 - x), y, 1, 1);
        g.fillStyle = ch === 'k' ? '#f4c58a' : '#fff7e6';
        g.fillRect(f * 16 + x, 16 + y, 1, 1);
        g.fillRect(32 + f * 16 + (15 - x), 16 + y, 1, 1);
      }
    }
    spriteCache[key] = c;
    return c;
  }

  // -- the quilt and the props -------------------------------------------------
  var artCache = null;
  function px(g, x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); }

  // Built into a local object and published only once complete, so a failed build
  // leaves no half-made cache for later mounts to trust.
  function buildArt() {
    if (artCache) return artCache;
    var art = {};
    // Floor: cabin boards around a patchwork quilt.
    var floor = document.createElement('canvas');
    floor.width = W; floor.height = H;
    var g = floor.getContext('2d');
    px(g, 0, 0, W, H, C.wood);
    var y, x, i;
    for (y = 0; y < H; y += 9) {
      px(g, 0, y, W, 1, C.wood3);
      var off = (y * 37) % 60;
      for (x = off; x < W; x += 60) px(g, x, y + 1, 1, 8, C.wood3);
      for (x = (off + 20) % 60; x < W; x += 60) px(g, x, y + 4, 3, 1, C.wood2);
    }
    // Quilt patches, 32 px squares from the arena origin.
    var fabrics = [
      ['#1d2a4d', '#243460', 'check'], ['#3a2742', '#4a3354', 'dots'], ['#22413f', '#2d5450', 'stripe'],
      ['#4a3122', '#5c3e2a', 'flower'], ['#26305a', '#33407a', 'dots'], ['#3d3624', '#504631', 'check']
    ];
    var pw = 32;
    for (var py = ARENA.y0, ry = 0; py < ARENA.y1; py += pw, ry++) {
      for (var pxx = ARENA.x0, rx = 0; pxx < ARENA.x1; pxx += pw, rx++) {
        var fab = fabrics[(rx * 2 + ry * 3 + ((rx * ry) % 2)) % fabrics.length];
        var w = Math.min(pw, ARENA.x1 - pxx), h = Math.min(pw, ARENA.y1 - py);
        px(g, pxx, py, w, h, fab[0]);
        g.fillStyle = fab[1];
        for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
          var on = false;
          if (fab[2] === 'check') on = ((xx >> 2) + (yy >> 2)) % 2 === 0;
          else if (fab[2] === 'dots') on = (xx % 6 === 2 && yy % 6 === 2) || (xx % 6 === 5 && yy % 6 === 5);
          else if (fab[2] === 'stripe') on = (xx + yy) % 7 === 0;
          else if (fab[2] === 'flower') {
            var fx = xx % 10, fy = yy % 10;
            on = (fx === 5 && (fy === 4 || fy === 6)) || (fy === 5 && (fx === 4 || fx === 6));
          }
          if (on) g.fillRect(pxx + xx, py + yy, 1, 1);
        }
        // running stitch along the seams
        g.fillStyle = 'rgba(244,197,138,0.28)';
        for (i = 2; i < w; i += 4) g.fillRect(pxx + i, py + 1, 2, 1);
        for (i = 2; i < h; i += 4) g.fillRect(pxx + 1, py + i, 1, 2);
        g.fillStyle = 'rgba(5,8,20,0.35)';
        g.fillRect(pxx, py, w, 1); g.fillRect(pxx, py, 1, h);
      }
    }
    // Binding around the quilt.
    g.fillStyle = '#7a4f2c';
    g.fillRect(ARENA.x0 - 3, ARENA.y0 - 3, ARENA.x1 - ARENA.x0 + 6, 3);
    g.fillRect(ARENA.x0 - 3, ARENA.y1, ARENA.x1 - ARENA.x0 + 6, 3);
    g.fillRect(ARENA.x0 - 3, ARENA.y0, 3, ARENA.y1 - ARENA.y0);
    g.fillRect(ARENA.x1, ARENA.y0, 3, ARENA.y1 - ARENA.y0);
    g.fillStyle = C.lamp;
    for (i = ARENA.x0; i < ARENA.x1; i += 4) { g.fillRect(i, ARENA.y0 - 2, 2, 1); g.fillRect(i, ARENA.y1 + 1, 2, 1); }
    for (i = ARENA.y0; i < ARENA.y1; i += 4) { g.fillRect(ARENA.x0 - 2, i, 1, 2); g.fillRect(ARENA.x1 + 1, i, 1, 2); }
    // Menus use the bare quilt; the arena copy gets prop shadows baked in.
    art.quilt = document.createElement('canvas');
    art.quilt.width = W; art.quilt.height = H;
    art.quilt.getContext('2d').drawImage(floor, 0, 0);
    g.fillStyle = 'rgba(4,6,16,0.45)';
    for (i = 0; i < PROPS.length; i++) {
      var p = PROPS[i];
      g.fillRect(p.x + 2, p.y + 2, p.w, p.h);
    }
    art.floor = floor;

    // Props: each drawn into its own canvas with room above for height.
    art.props = [];
    for (i = 0; i < PROPS.length; i++) art.props.push(buildProp(PROPS[i]));

    // Light: an ordered dither disc instead of a smooth gradient.
    art.lightBig = ditherDisc(78);
    art.lightSmall = ditherDisc(30);
    art.lightTiny = ditherDisc(14);
    art.glow = glowDisc(70, 'rgba(244,197,138,');
    art.glowSmall = glowDisc(26, 'rgba(244,197,138,');
    art.shadow = document.createElement('canvas');
    art.shadow.width = 12; art.shadow.height = 4;
    var sg = art.shadow.getContext('2d');
    sg.fillStyle = 'rgba(4,6,16,0.55)';
    sg.fillRect(2, 0, 8, 4); sg.fillRect(0, 1, 12, 2);
    artCache = art;
    return art;
  }

  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function ditherDisc(r) {
    var c = document.createElement('canvas'), s = r * 2;
    c.width = s; c.height = s;
    var g = c.getContext('2d');
    for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) {
      var dx = x - r + 0.5, dy = y - r + 0.5, d = Math.sqrt(dx * dx + dy * dy) / r;
      if (d >= 1) continue;
      var v = 1 - d * d;                       // soft falloff
      var lvl = v * 4;                         // four tones
      var base = Math.floor(lvl), frac = lvl - base;
      var t = BAYER[(y & 3) * 4 + (x & 3)] / 16;
      var a = (base + (frac > t ? 1 : 0)) / 4;
      if (a <= 0) continue;
      g.fillStyle = 'rgba(0,0,0,' + Math.min(1, a) + ')';
      g.fillRect(x, y, 1, 1);
    }
    return c;
  }
  function glowDisc(r, rgbaPrefix) {
    var c = document.createElement('canvas'), s = r * 2;
    c.width = s; c.height = s;
    var g = c.getContext('2d');
    for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) {
      var dx = x - r + 0.5, dy = y - r + 0.5, d = Math.sqrt(dx * dx + dy * dy) / r;
      if (d >= 1) continue;
      var v = (1 - d) * (1 - d);
      var t = BAYER[(y & 3) * 4 + (x & 3)] / 16;
      var a = Math.floor(v * 4 + t) / 4 * 0.35;
      if (a <= 0) continue;
      g.fillStyle = rgbaPrefix + a + ')';
      g.fillRect(x, y, 1, 1);
    }
    return c;
  }

  function buildProp(p) {
    var tall = { lantern: 14, books: 10, spool: 8, mug: 10, matches: 6, thimble: 8 }[p.kind] || 6;
    var c = document.createElement('canvas');
    c.width = p.w + 2; c.height = p.h + tall + 2;
    var g = c.getContext('2d'), w = p.w, h = p.h, top = 0, i;
    var k = C.ink;
    if (p.kind === 'books') {
      var cols = [['#8e3b46', '#b4545f'], ['#2f5d50', '#43806e'], ['#33406e', '#4a5a96']];
      for (i = 0; i < 3; i++) {
        var bx = 1 + i * 2 - (i === 1 ? 2 : 0), bw = w - 2 - (i === 2 ? 4 : 0), by = top + i * 6;
        px(g, bx, by, bw, 8, k);
        px(g, bx + 1, by + 1, bw - 2, 3, cols[i][1]);
        px(g, bx + 1, by + 4, bw - 2, 3, cols[i][0]);
        px(g, bx + bw - 4, by + 1, 2, 6, '#efe2c6');
        px(g, bx + 3, by + 5, 6, 1, C.lamp);
      }
      px(g, 1, top + 18, w - 2, h + tall - 18, k);
      px(g, 2, top + 18, w - 4, h + tall - 19, '#33406e');
      px(g, 2, top + 18, w - 4, 1, '#4a5a96');
      px(g, w - 6, top + 18, 3, h + tall - 19, '#efe2c6');
    } else if (p.kind === 'spool') {
      px(g, 0, 0, w, 5, k); px(g, 1, 1, w - 2, 3, '#c18d5a'); px(g, 1, 1, w - 2, 1, '#dcae7c');
      px(g, 2, 5, w - 4, h + tall - 10, k);
      px(g, 3, 5, w - 6, h + tall - 10, '#b9475d');
      for (i = 7; i < h + tall - 6; i += 2) px(g, 3, i, w - 6, 1, '#d8687c');
      px(g, 4, 6, 2, h + tall - 12, '#e98c9c');
      px(g, 0, h + tall - 5, w, 5, k); px(g, 1, h + tall - 4, w - 2, 3, '#9c6c40'); px(g, 1, h + tall - 4, w - 2, 1, '#c18d5a');
      px(g, w - 3, 8, 3, 1, '#d8687c'); px(g, w - 1, 9, 1, 6, '#d8687c');
    } else if (p.kind === 'mug') {
      px(g, 0, 0, w - 3, h + tall, k);
      px(g, 1, 1, w - 5, 4, '#e9e0cf');
      px(g, 2, 2, w - 7, 2, '#4b2f22');
      px(g, 1, 5, w - 5, h + tall - 6, '#2f4f8a');
      px(g, 2, 6, 2, h + tall - 9, '#4b6fb0');
      px(g, 1, h + tall - 2, w - 5, 1, '#e9e0cf');
      for (i = 7; i < h + tall - 3; i += 4) px(g, 6, i, 1, 1, '#e9e0cf');
      px(g, w - 4, 6, 4, 9, k); px(g, w - 3, 7, 2, 7, '#2f4f8a'); px(g, w - 3, 9, 1, 3, k);
    } else if (p.kind === 'matches') {
      px(g, 0, 0, w, h + tall, k);
      px(g, 1, 1, w - 2, h - 2, '#c94f36');
      px(g, 4, 3, w - 8, h - 6, '#f4c58a');
      px(g, 7, 5, w - 14, 2, '#c94f36');
      px(g, 1, h - 1, w - 2, tall, '#7d2f22');
      px(g, 1, h - 1, w - 2, 1, '#e26a4a');
      px(g, 2, h + 1, w - 4, 2, '#4a3a33');
    } else if (p.kind === 'thimble') {
      px(g, 1, 0, w - 2, h + tall, k);
      px(g, 0, 2, w, h + tall - 4, k);
      px(g, 2, 1, w - 4, h + tall - 2, '#aab3c6');
      px(g, 1, 3, w - 2, h + tall - 6, '#aab3c6');
      px(g, 2, 2, 2, h + tall - 5, '#dfe5f1');
      for (var yy = 3; yy < h + tall - 4; yy += 2) for (var xx = 4 + (yy % 4 === 1 ? 1 : 0); xx < w - 2; xx += 2) px(g, xx, yy, 1, 1, '#7a8399');
      px(g, 1, h + tall - 4, w - 2, 2, '#7a8399');
    } else if (p.kind === 'lantern') {
      // base
      px(g, 1, h + tall - 6, w - 2, 6, k);
      px(g, 2, h + tall - 5, w - 4, 4, '#a8742f');
      px(g, 2, h + tall - 5, w - 4, 1, '#e0a957');
      // glass
      px(g, 2, 5, w - 4, h + tall - 11, k);
      px(g, 3, 6, w - 6, h + tall - 12, '#ffe3a8');
      px(g, 4, 6, 1, h + tall - 12, '#fff7e6');
      // frame bars
      px(g, Math.floor(w / 2), 6, 1, h + tall - 12, '#a8742f');
      // cap and handle
      px(g, 1, 3, w - 2, 3, k); px(g, 2, 4, w - 4, 1, '#c98d3e');
      px(g, 5, 0, w - 10, 1, k); px(g, 4, 1, 1, 2, k); px(g, w - 5, 1, 1, 2, k);
    }
    return { canvas: c, x: p.x - 1, y: p.y - tall, sortY: p.y + p.h, kind: p.kind, p: p };
  }

  // -- motion tokens (mirrors motion.css; host values win when present) --------
  var MOTION = { instant: 90, quick: 160, base: 200, slow: 420, scene: 1600, ambient: 9000, exit: 0.75, rise: 8, riseLg: 16, stagger: 40 };
  function bezier(x1, y1, x2, y2) {
    function a(p1, p2) { return 1 - 3 * p2 + 3 * p1; }
    function b(p1, p2) { return 3 * p2 - 6 * p1; }
    function c(p1) { return 3 * p1; }
    function calc(t, p1, p2) { return ((a(p1, p2) * t + b(p1, p2)) * t + c(p1)) * t; }
    function slope(t, p1, p2) { return 3 * a(p1, p2) * t * t + 2 * b(p1, p2) * t + c(p1); }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var t = x;
      for (var i = 0; i < 6; i++) {
        var s = slope(t, x1, x2);
        if (s === 0) break;
        t -= (calc(t, x1, x2) - x) / s;
      }
      return calc(clamp(t, 0, 1), y1, y2);
    };
  }
  var E_OUT = bezier(0.22, 1, 0.36, 1);
  var E_IN = bezier(0.4, 0, 1, 1);
  var E_AMBIENT = bezier(0.45, 0, 0.55, 1);

  // -- sound: tiny WebAudio synth, nothing loaded ---------------------------------
  function makeAudio(muted) {
    var ac = null, master = null, noise = null;
    function ensure() {
      if (muted || ac) return !!ac;
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return false;
      try {
        ac = new AC();
        master = ac.createGain(); master.gain.value = 0.22; master.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
        var d = noise.getChannelData(0), s = 7;
        for (var i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
      } catch (e) { ac = null; }
      return !!ac;
    }
    function tone(type, f0, f1, dur, vol, delay) {
      var t = ac.currentTime + (delay || 0);
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.02);
    }
    function hiss(dur, vol, f0, f1, delay) {
      var t = ac.currentTime + (delay || 0);
      var s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = noise; f.type = 'bandpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(master);
      s.start(t); s.stop(t + dur + 0.02);
    }
    var last = {};
    return {
      unlock: function () { if (ensure() && ac.state === 'suspended') ac.resume(); },
      play: function (name, mine) {
        if (muted || !ac || ac.state !== 'running') return;
        var now = ac.currentTime;
        if (last[name] && now - last[name] < 0.04) return;
        last[name] = now;
        var v = mine ? 1 : 0.55;
        switch (name) {
          case 'pin': tone('square', 1320, 880, 0.06, 0.08 * v); break;
          case 'ember': tone('triangle', 520, 300, 0.12, 0.14 * v); break;
          case 'swing': hiss(0.14, 0.25 * v, 2400, 600); break;
          case 'hit': tone('sine', 220, 70, 0.12, 0.35 * v); hiss(0.05, 0.12 * v, 3000, 1500); break;
          case 'snuff': hiss(0.45, 0.35, 1800, 200); tone('triangle', 330, 110, 0.4, 0.15); break;
          case 'knack': tone('triangle', 440, 0, 0.09, 0.15 * v); tone('triangle', 660, 0, 0.12, 0.13 * v, 0.06); break;
          case 'blink': tone('sine', 900, 1800, 0.12, 0.12 * v); break;
          case 'gust': hiss(1.4, 0.18, 300, 900); break;
          case 'tick': tone('square', 660, 0, 0.03, 0.05); break;
          case 'select': tone('triangle', 520, 0, 0.07, 0.12); tone('triangle', 780, 0, 0.1, 0.12, 0.06); break;
          case 'go': tone('triangle', 392, 0, 0.1, 0.15); tone('triangle', 587, 0, 0.18, 0.15, 0.1); break;
          case 'win': [523, 659, 784, 1046].forEach(function (f, i) { tone('triangle', f, 0, 0.3, 0.16, i * 0.11); }); break;
          case 'lose': [440, 370, 311, 262].forEach(function (f, i) { tone('triangle', f, 0, 0.32, 0.14, i * 0.14); }); break;
        }
      },
      close: function () {
        if (!ac) return;
        try {
          var p = ac.close();
          if (p && typeof p.catch === 'function') p.catch(function () { /* already closed or never started */ });
        } catch (e) { /* already closed */ }
        ac = null;
      }
    };
  }

  // -- storage ----------------------------------------------------------------------
  var STORE_BEST = 'lanternbrawl.best', STORE_LAST = 'lanternbrawl.last';
  function readJSON(key) {
    try {
      var v = root.localStorage.getItem(key);
      var o = v ? JSON.parse(v) : null;
      return o && typeof o === 'object' && !Array.isArray(o) ? o : null; // ignore anything that is not a record
    } catch (e) { return null; }
  }
  function writeJSON(key, val) {
    try { root.localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage off */ }
  }

  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  // Menu labels, built once.
  var PICK_NAMES = CHARS.map(function (c, i) { return (i + 1) + ' ' + c.name; });
  var STAT_LABELS = ['HEALTH', 'SPEED', 'REACH'];
  var PAUSE_ITEMS = ['RESUME', 'START OVER', 'QUIT TO TITLE'];
  var RESULT_LABELS = ['YOUR SNUFFS', 'TIMES SNUFFED', 'DAMAGE DEALT', 'ROUND TIME'];
  var RESULT_ITEMS = ['REMATCH', 'NEW PICK', 'TITLE'];
  var RESULT_HINTS = ['ENTER OR R', 'C', 'ESC'];
  // Strings the HUD draws every frame, built once.
  var NUM_STR = [], TIME_STR = [], FLICKER_STR = [];
  (function () {
    for (var i = 0; i <= 200; i++) { NUM_STR.push(String(i)); TIME_STR.push(fmtTime(i)); FLICKER_STR.push('FLICKER ' + fmtTime(i)); }
  })();
  function numStr(n) { return n >= 0 && n <= 200 ? NUM_STR[n] : String(n); }
  function labelOf(a) { return THREADS[a.thread].name + ' ' + a.def.name; }
  var LABELS = {};
  function cachedLabel(a) { var k = a.thread * 3 + a.charIndex; return LABELS[k] || (LABELS[k] = labelOf(a)); }

  // ---------------------------------------------------------------------------
  // mount
  // ---------------------------------------------------------------------------
  function mount(container, options) {
    if (!container || !container.appendChild) throw new Error('LanternBrawl.mount needs a container element');
    options = options || {};
    var onExit = typeof options.onExit === 'function' ? options.onExit : null;
    var audio = makeAudio(!!options.muted);
    var fixedSeed = options.seed != null ? (options.seed >>> 0) : null;

    buildFont();
    var art = buildArt(); // shared read-only sprites and floor; nothing in it is drawn into per frame

    // host motion tokens win when the page has motion.css loaded
    var motion = {};
    for (var mk in MOTION) motion[mk] = MOTION[mk];
    try {
      var cs = root.getComputedStyle(container);
      ['instant', 'quick', 'base', 'slow', 'scene', 'ambient'].forEach(function (n) {
        var v = parseFloat(cs.getPropertyValue('--m-' + n));
        if (v > 0) motion[n] = v;
      });
      var ex = parseFloat(cs.getPropertyValue('--m-exit'));
      if (ex > 0) motion.exit = ex;
    } catch (e) { /* defaults */ }
    var reduceMotion = false;
    try { reduceMotion = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* no media queries */ }

    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;width:100%;height:100%;min-height:135px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:' + C.night + ';';
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', 'Lantern Brawl. Enter to play, Escape to leave.');
    canvas.style.cssText = 'display:block;image-rendering:crisp-edges;image-rendering:pixelated;outline:none;touch-action:none;';
    wrap.appendChild(canvas);
    container.appendChild(wrap);
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    // The lighting layer is redrawn every frame, so each mount owns its own.
    var darkCanvas = document.createElement('canvas');
    darkCanvas.width = W; darkCanvas.height = H;
    var dark = darkCanvas.getContext('2d');

    var last = readJSON(STORE_LAST) || {};
    var best = readJSON(STORE_BEST) || {};

    var G = {
      screen: 'title', clock: 0, screenAt: 0,
      sel: clamp(last.char | 0, 0, 2), diff: clamp(last.diff == null ? 1 : last.diff | 0, 0, 2),
      pickRow: 0, menu: 0,
      sim: null, acc: 0, hitstop: 0, shake: 0, shakeX: 0, shakeY: 0,
      finishT: -1, resultShown: false, newBest: false, roundSeed: 0, rounds: 0, exiting: '', exitAt: 0,
      banner: '', bannerT: 0, bannerSub: '', gustDir: -1, gustWarnT: 0,
      aimMode: 'auto', mouseX: CX, mouseY: CY, mouseIn: false, mouseDown: false,
      keys: {}, abilityQueued: false, paused: false, running: false, destroyed: false,
      lastFrame: 0, rafId: 0, fps: 0, frames: 0, fpsT: 0, maxFrameMs: 0
    };
    var pin = { mx: 0, my: 0, aimX: 0, aimY: 0, auto: true, fire: false, ability: false };
    var RESULT_TEXT = { sub: '', values: ['', '', '', ''], won: false, wChar: 0, wThread: 0 };

    // Hit areas registered while drawing (fixed pool, no allocation per frame).
    var hits = [], hitCount = 0;
    for (var hi = 0; hi < 24; hi++) hits.push({ x: 0, y: 0, w: 0, h: 0, act: '', arg: 0 });
    function addHit(x, y, w, h, act, arg) {
      if (hitCount >= hits.length) return;
      var o = hits[hitCount++];
      o.x = x; o.y = y; o.w = w; o.h = h; o.act = act; o.arg = arg || 0;
    }
    function hitAt(x, y) {
      for (var i = hitCount - 1; i >= 0; i--) {
        var o = hits[i];
        if (x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h) return o;
      }
      return null;
    }

    // -- particles -------------------------------------------------------------
    var parts = [];
    for (var pi2 = 0; pi2 < 420; pi2++) parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, col: '', size: 1, grav: 0, drag: 1 });
    var pIndex = 0;
    function spark(x, y, vx, vy, life, col, size, grav, drag) {
      var p = parts[pIndex];
      pIndex = (pIndex + 1) % parts.length;
      p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life;
      p.col = col; p.size = size || 1; p.grav = grav || 0; p.drag = drag == null ? 0.92 : drag;
    }
    function burst(x, y, n, speed, life, col, size, grav) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.6);
        spark(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.4), col, size, grav);
      }
    }
    var motes = [];
    for (var mi = 0; mi < 18; mi++) motes.push({ x: Math.random() * W, y: Math.random() * H, p: Math.random() });

    // -- screens -----------------------------------------------------------------
    function go(screen) {
      G.screen = screen; G.screenAt = G.clock; G.menu = 0;
      if (screen !== 'play') { G.paused = false; G.exiting = ''; }
      canvas.style.cursor = screen === 'play' ? 'none' : 'default';
    }
    function startRound() {
      G.roundSeed = fixedSeed != null ? (fixedSeed + G.rounds) >>> 0 : ((Date.now() ^ (G.rounds * 2654435761)) >>> 0);
      G.rounds++;
      G.sim = createSim({ seed: G.roundSeed, playerChar: G.sel, difficulty: G.diff });
      G.acc = 0; G.hitstop = 0; G.shake = 0; G.finishT = -1; G.resultShown = false; G.newBest = false;
      G.banner = ''; G.bannerT = 0; G.gustDir = -1; G.exiting = '';
      clearInput(); // a key held on the menu must not carry into the round
      for (var i = 0; i < parts.length; i++) parts[i].on = false;
      writeJSON(STORE_LAST, { char: G.sel, diff: G.diff });
      go('play');
      G.paused = false;
    }
    function exitGame() {
      if (onExit) { try { onExit(); } catch (e) { /* host error is not ours */ } }
      else go('title');
    }
    function pauseGame() {
      if (G.screen === 'play' && G.finishT < 0) { G.paused = true; G.screenAt = G.clock; G.menu = 0; canvas.style.cursor = 'default'; clearInput(); }
    }
    function unpause() {
      G.paused = false; G.exiting = 'pause'; G.exitAt = G.clock;
      G.acc = 0; canvas.style.cursor = 'none'; clearInput();
    }
    function clearInput() {
      for (var k in G.keys) G.keys[k] = false;
      G.mouseDown = false; G.abilityQueued = false;
    }

    function recordResult(res) {
      var key = CHARS[G.sel].id + '.' + DIFFS[G.diff].id;
      var r = best[key];
      if (!r || typeof r !== 'object') r = { plays: 0, wins: 0, bestSnuffs: 0 };
      r.plays = (r.plays | 0) + 1;
      var nb = false;
      if (res.playerWon) { r.wins = (r.wins | 0) + 1; if (r.wins === 1) nb = true; }
      if (res.snuffs > (r.bestSnuffs | 0)) { r.bestSnuffs = res.snuffs; nb = true; }
      best[key] = r;
      writeJSON(STORE_BEST, best);
      G.newBest = nb;
    }

    // -- input -----------------------------------------------------------------------
    var MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Space: 1 };
    function toLogical(e) {
      var r = canvas.getBoundingClientRect();
      G.mouseX = (e.clientX - r.left) * W / (r.width || 1);
      G.mouseY = (e.clientY - r.top) * H / (r.height || 1);
    }
    function menuMove(dx, dy) {
      if (G.screen === 'pick' && !G.paused) {
        if (dy) { G.pickRow = clamp(G.pickRow + dy, 0, 1); audio.play('tick'); }
        if (dx) {
          if (G.pickRow === 0) G.sel = (G.sel + dx + 3) % 3; else G.diff = clamp(G.diff + dx, 0, 2);
          audio.play('tick');
        }
      } else if (G.paused || G.screen === 'result') {
        if (dy || dx) { G.menu = (G.menu + (dy || dx) + 3) % 3; audio.play('tick'); }
      }
    }
    function activate(act, arg) {
      var fromResult = G.screen === 'play' && G.resultShown;
      doActivate(act, arg);
      // the results panel leaves (e-in, three quarters time) over whatever comes next
      if (fromResult && (act === 'rematch' || act === 'change' || act === 'title')) { G.exiting = 'result'; G.exitAt = G.clock; }
    }
    function doActivate(act, arg) {
      audio.play('select');
      switch (act) {
        case 'play': go('pick'); G.pickRow = 0; break;
        case 'leave': exitGame(); break;
        case 'char': G.sel = arg; G.pickRow = 0; break;
        case 'diff': G.diff = arg; G.pickRow = 1; break;
        case 'start': startRound(); break;
        case 'back': go('title'); break;
        case 'resume': unpause(); break;
        case 'restart': startRound(); break;
        case 'quit': G.paused = false; go('title'); break;
        case 'rematch': startRound(); break;
        case 'change': go('pick'); G.pickRow = 0; break;
        case 'title': go('title'); break;
      }
    }
    function menuConfirm() {
      if (G.screen === 'title') activate('play');
      else if (G.screen === 'pick') activate('start');
      else if (G.paused) activate(['resume', 'restart', 'quit'][G.menu]);
      else if (G.screen === 'play' && G.resultShown) activate(['rematch', 'change', 'title'][G.menu]);
    }

    function onKeyDown(e) {
      audio.unlock();
      var code = e.code;
      if (MOVE_KEYS[code] || code === 'Enter' || code === 'Escape') e.preventDefault();
      // auto-repeat can keep a key held but never arm it: after clearInput a key needs a fresh press
      if (e.repeat && !G.keys[code]) return;
      G.keys[code] = true;
      var playing = G.screen === 'play' && !G.paused && !G.resultShown;
      // a held key must never drive a menu: only fresh presses count outside a fight
      if (e.repeat && !playing) return;
      if (e.repeat && (code === 'Escape' || code === 'KeyP')) return;
      if (playing) {
        if (code === 'Escape' || code === 'KeyP') { if (G.finishT < 0) pauseGame(); return; }
        if (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') G.abilityQueued = true;
        if (code === 'Space') G.aimMode = 'auto';
        return;
      }
      if (code === 'Escape') {
        if (G.screen === 'title') exitGame();
        else if (G.paused) exitGame();
        else if (G.screen === 'pick') { audio.play('tick'); go('title'); }
        else if (G.resultShown) activate('title');
        return;
      }
      if (G.paused && code === 'KeyP') { unpause(); return; }
      if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') { menuConfirm(); return; }
      if (G.resultShown && code === 'KeyR') { activate('rematch'); return; }
      if (G.resultShown && code === 'KeyC') { activate('change'); return; }
      if (code === 'ArrowLeft' || code === 'KeyA') menuMove(-1, 0);
      else if (code === 'ArrowRight' || code === 'KeyD') menuMove(1, 0);
      else if (code === 'ArrowUp' || code === 'KeyW') menuMove(0, -1);
      else if (code === 'ArrowDown' || code === 'KeyS') menuMove(0, 1);
      else if (G.screen === 'pick' && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) { G.sel = code.charCodeAt(5) - 49; G.pickRow = 0; audio.play('tick'); }
    }
    function onKeyUp(e) { G.keys[e.code] = false; }
    function onMouseMove(e) {
      toLogical(e);
      G.mouseIn = true;
      if (Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0) > 2) G.aimMode = 'mouse';
      if (G.screen !== 'play' || G.paused || G.resultShown) {
        var h = hitAt(G.mouseX, G.mouseY);
        canvas.style.cursor = h ? 'pointer' : 'default';
        if (h) {
          if (h.act === 'char' && G.sel !== h.arg) { G.sel = h.arg; G.pickRow = 0; }
          if (h.act === 'diff' && G.diff !== h.arg) { G.diff = h.arg; G.pickRow = 1; }
          if (h.act === 'menu') G.menu = h.arg;
        }
      }
    }
    function onMouseDown(e) {
      audio.unlock();
      toLogical(e);
      if (document.activeElement !== canvas) canvas.focus({ preventScroll: true });
      var playing = G.screen === 'play' && !G.paused && !G.resultShown;
      if (playing) {
        e.preventDefault();
        G.aimMode = 'mouse';
        if (e.button === 2) G.abilityQueued = true; else if (e.button === 0) G.mouseDown = true;
        return;
      }
      if (e.button !== 0) return;
      var h = hitAt(G.mouseX, G.mouseY);
      if (!h) return;
      if (h.act === 'menu') {
        var acts = G.paused ? ['resume', 'restart', 'quit'] : ['rematch', 'change', 'title'];
        activate(acts[h.arg]);
      } else activate(h.act, h.arg);
    }
    function onMouseUp(e) { if (e.button === 0) G.mouseDown = false; }
    function onContext(e) { e.preventDefault(); }
    function onBlur() { pauseGame(); clearInput(); }
    function onVisibility() {
      if (document.hidden) { pauseGame(); clearInput(); }
    }
    function onMouseLeave() { G.mouseIn = false; }

    // -- sizing ------------------------------------------------------------------------
    var cssScale = 1; // CSS px per logical px, set by fit()
    function fit() {
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (!cw || !ch) return;
      var dpr = root.devicePixelRatio || 1;
      var s = Math.min(cw / W, ch / H);
      var dev = s * dpr;
      if (dev >= 2) dev = Math.floor(dev);
      var css = dev / dpr;
      cssScale = css > 0 ? css : 1;
      canvas.style.width = Math.round(W * css) + 'px';
      canvas.style.height = Math.round(H * css) + 'px';
    }
    var ro = null;
    if (root.ResizeObserver) { ro = new root.ResizeObserver(fit); ro.observe(wrap); }

    canvas.addEventListener('keydown', onKeyDown);
    canvas.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('contextmenu', onContext);
    canvas.addEventListener('blur', onBlur);
    root.addEventListener('mouseup', onMouseUp);
    root.addEventListener('resize', fit);
    document.addEventListener('visibilitychange', onVisibility);

    // -- events from the sim -----------------------------------------------------------
    function handleEvents(sim) {
      var pid = 0;
      for (var i = 0; i < sim.evCount; i++) {
        var e = sim.events[i];
        switch (e.type) {
          case 'shoot': {
            var sh = sim.actors[e.a];
            audio.play(e.b === 0 ? 'pin' : 'ember', e.a === pid);
            spark(sh.x + sh.aimX * 8, sh.y - 2 + sh.aimY * 8, sh.aimX * 30, sh.aimY * 30, 0.12, C.white, 1, 0, 0.8);
            break;
          }
          case 'swing': audio.play('swing', e.a === pid); break;
          case 'hit': {
            var t = sim.actors[e.b], mine = e.b === pid || e.c === pid;
            audio.play('hit', mine);
            burst(e.x, e.y - 3, 5, 60, 0.35, THREADS[t.thread].c, 1, 40);
            burst(e.x, e.y - 3, 3, 40, 0.3, C.white, 1, 20);
            if (mine) { G.shake = Math.max(G.shake, e.b === pid ? 3 : 2); }
            if (sim.actors[e.c].def.kind === 'melee') G.hitstop = Math.max(G.hitstop, 3);
            break;
          }
          case 'snuff': {
            var v = sim.actors[e.a];
            audio.play('snuff');
            burst(e.x, e.y - 4, 18, 90, 0.6, C.ember, 1, 30);
            burst(e.x, e.y - 4, 8, 50, 0.5, THREADS[v.thread].c, 2, 20);
            for (var s = 0; s < 10; s++) spark(e.x + (Math.random() * 6 - 3), e.y - 6, (Math.random() - 0.5) * 10, -18 - Math.random() * 16, 1.2 + Math.random() * 0.6, s % 2 ? '#6d7390' : '#4a4f68', 2, -4, 0.98);
            G.shake = Math.max(G.shake, 4);
            G.hitstop = Math.max(G.hitstop, 5);
            if (e.b === pid && e.a !== pid) { G.banner = 'SNUFFED ' + (THREADS[v.thread].name + ' ' + v.def.name); G.bannerT = 1.4; }
            else if (e.a === pid) { G.banner = 'YOUR LANTERN WENT OUT'; G.bannerT = 1.4; }
            break;
          }
          case 'ability': {
            var ab = sim.actors[e.a];
            audio.play('knack', e.a === pid);
            burst(ab.x, ab.y - 4, 10, 50, 0.4, C.lamp, 1, 0);
            break;
          }
          case 'blink': {
            audio.play('blink', e.c === pid);
            burst(e.x, e.y - 4, 14, 40, 0.6, '#c9b8e6', 1, -10);
            burst(e.a, e.b - 4, 8, 30, 0.4, C.lamp, 1, 0);
            break;
          }
          case 'bounce': burst(e.x, e.y, 4, 40, 0.25, C.ember, 1, 0); break;
          case 'fizzle': burst(e.x, e.y, 3, 25, 0.2, e.a === 1 ? C.ember : '#cfd6e6', 1, 0); break;
          case 'respawn': burst(e.x, e.y - 4, 12, 40, 0.5, C.lamp, 1, -20); break;
          case 'gustwarn': G.gustDir = e.a; G.gustWarnT = 1.5; G.banner = 'A DRAFT FROM THE WINDOW'; G.bannerT = 1.5; break;
          case 'gust': G.gustDir = e.a; audio.play('gust'); break;
          case 'go': audio.play('go'); G.banner = 'GO'; G.bannerT = 0.7; break;
          case 'overtime': G.banner = 'SUDDEN FLICKER: NEXT SNUFF WINS'; G.bannerT = 2; break;
          case 'end': {
            G.finishT = 0; G.hitstop = 10; G.shake = 5;
            var wnr = sim.actors[e.a];
            burst(wnr.x, wnr.y - 6, 40, 120, 1.0, C.lamp, 1, 30);
            burst(wnr.x, wnr.y - 6, 20, 70, 1.2, C.ember, 2, 20);
            recordResult(sim.result);
            rebuildBestLines();
            var rs = sim.result;
            RESULT_TEXT.sub = rs.playerWon
              ? (rs.reason === 'time' ? 'YOUR LANTERN BURNED BRIGHTEST' : 'YOU WON THE SUDDEN FLICKER')
              : labelOf(wnr) + ' KEPT THE LAST LIGHT';
            RESULT_TEXT.values[0] = String(rs.snuffs);
            RESULT_TEXT.values[1] = String(rs.snuffed);
            RESULT_TEXT.values[2] = String(rs.damage);
            RESULT_TEXT.values[3] = fmtTime(Math.floor(rs.time));
            RESULT_TEXT.won = rs.playerWon; RESULT_TEXT.wChar = wnr.charIndex; RESULT_TEXT.wThread = wnr.thread;
            audio.play(rs.playerWon ? 'win' : 'lose');
            break;
          }
        }
      }
    }

    function buildInput(sim) {
      var k = G.keys, a = sim.player;
      var mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      var my = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
      pin.mx = mx; pin.my = my;
      pin.auto = G.aimMode === 'auto';
      pin.aimX = G.mouseX; pin.aimY = G.mouseY;
      pin.fire = !!k.Space || G.mouseDown;
      pin.ability = G.abilityQueued;
      if (G.abilityQueued && a.abilityLeft <= 0) G.abilityQueued = false;
      else if (G.abilityQueued && a.abilityLeft > 0.25) G.abilityQueued = false;
      return pin;
    }

    // -- update ---------------------------------------------------------------------------
    function update(dt) {
      G.clock += dt;
      if (G.bannerT > 0) G.bannerT -= dt;
      if (G.gustWarnT > 0) G.gustWarnT -= dt;
      var sim = G.sim;
      if (G.screen === 'play' && sim && !G.paused) {
        if (G.finishT >= 0) {
          G.finishT += dt;
          if (!G.resultShown && G.finishT > 1.3) { G.resultShown = true; G.screenAt = G.clock; G.menu = 0; canvas.style.cursor = 'default'; }
        }
        G.acc += dt;
        var steps = 0;
        while (G.acc >= TICK && steps < 6) {
          G.acc -= TICK; steps++;
          if (G.hitstop > 0) { G.hitstop--; continue; }
          if (sim.phase === 'end') continue;
          sim.step(buildInput(sim));
          handleEvents(sim);
          sim.evCount = 0;
        }
        if (G.acc > TICK * 6) G.acc = 0;
        // footstep dust and the draft
        for (var i = 0; i < sim.actors.length; i++) {
          var a = sim.actors[i];
          if (a.alive && a.moving && Math.random() < dt * 8) spark(a.x - a.facing * 3, a.y + 4, -a.facing * 8, -4, 0.35, '#5d6790', 1, 0);
          if (a.alive && a.dashT > 0) spark(a.x, a.y, (Math.random() - 0.5) * 20, -20, 0.4, '#d9dce8', 2, -10);
        }
        if (sim.gust.state === 2 && Math.random() < dt * 40) {
          var gd = sim.gust;
          var sx = gd.dx > 0 ? ARENA.x0 : gd.dx < 0 ? ARENA.x1 : ARENA.x0 + Math.random() * (ARENA.x1 - ARENA.x0);
          var sy = gd.dy > 0 ? ARENA.y0 : gd.dy < 0 ? ARENA.y1 : ARENA.y0 + Math.random() * (ARENA.y1 - ARENA.y0);
          spark(sx, sy, gd.dx * 160, gd.dy * 160, 3, 'rgba(220,226,245,0.6)', 1, 0, 1);
        }
      }
      // particles
      for (var p = 0; p < parts.length; p++) {
        var q = parts[p];
        if (!q.on) continue;
        q.life -= dt;
        if (q.life <= 0) { q.on = false; continue; }
        q.vy += q.grav * dt;
        q.vx *= q.drag; q.vy *= q.drag;
        q.x += q.vx * dt; q.y += q.vy * dt;
      }
      if (G.shake > 0) {
        G.shake = Math.max(0, G.shake - dt * 18);
        var amp = reduceMotion ? 0 : Math.round(G.shake);
        G.shakeX = amp ? Math.round((Math.random() * 2 - 1) * amp) : 0;
        G.shakeY = amp ? Math.round((Math.random() * 2 - 1) * amp) : 0;
      } else { G.shakeX = 0; G.shakeY = 0; }
    }

    // -- drawing helpers -----------------------------------------------------------------
    function enter(dur, big) {
      // arrival progress for the current screen, motion tokens: e-out, rise
      var t = clamp((G.clock - G.screenAt) * 1000 / dur, 0, 1);
      var e = E_OUT(t);
      var rise = big ? motion.riseLg : motion.rise;
      var logical = Math.max(1, Math.round(rise / cssScale));
      // two reused slots: a screen may hold one panel entrance and one heading entrance at once
      var o = (ENTER_FLIP = !ENTER_FLIP) ? ENTER_A : ENTER_B;
      o.a = e; o.dy = reduceMotion ? 0 : Math.round((1 - e) * logical);
      return o;
    }
    var ENTER_A = { a: 1, dy: 0 }, ENTER_B = { a: 1, dy: 0 }, ENTER_FLIP = false;
    function panel(x, y, w, h, fill) {
      ctx.fillStyle = 'rgba(5,8,20,0.55)'; ctx.fillRect(x + 2, y + 3, w, h);
      ctx.fillStyle = fill || C.navy; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = C.navy3; ctx.fillRect(x, y, w, 1);
      // running stitch border
      ctx.fillStyle = 'rgba(244,197,138,0.55)';
      var i;
      for (i = x + 3; i < x + w - 3; i += 4) { ctx.fillRect(i, y + 2, 2, 1); ctx.fillRect(i, y + h - 3, 2, 1); }
      for (i = y + 3; i < y + h - 3; i += 4) { ctx.fillRect(x + 2, i, 1, 2); ctx.fillRect(x + w - 3, i, 1, 2); }
    }
    function keycap(label, x, y, active) {
      var w = textWidth(label, 1) + 6;
      ctx.fillStyle = C.ink; ctx.fillRect(x, y + 1, w, 10);
      ctx.fillStyle = active ? C.lamp : C.navy3; ctx.fillRect(x, y, w, 10);
      ctx.fillStyle = active ? '#fff0d0' : '#33447a'; ctx.fillRect(x, y, w, 1);
      drawText(ctx, label, x + 3, y + 2, active ? C.ink : C.cream, 1);
      return w;
    }
    function drawSprite(a, x, y, scale, frame, flash, faceLeft, thread) {
      var sheet = spriteSheet(CHARS[a].id, thread);
      var col = (faceLeft ? 2 : 0) + frame;
      ctx.drawImage(sheet, col * 16, flash ? 16 : 0, 16, 16, Math.round(x), Math.round(y), 16 * scale, 16 * scale);
    }

    // Y sorted draw list: props and actors.
    var drawList = [];
    for (var di = 0; di < 20; di++) drawList.push({ y: 0, kind: 0, ref: null });

    function drawWorld(sim, t) {
      ctx.drawImage(art.floor, 0, 0);
      // dust clouds from the moth veil
      if (sim) {
        for (var c = 0; c < sim.clouds.length; c++) {
          var cl = sim.clouds[c];
          if (!cl.active) continue;
          var al = Math.min(1, cl.t / 0.5);
          ctx.globalAlpha = 0.5 * al;
          ctx.drawImage(art.lightSmall, 0, 0, 60, 60, cl.x - cl.r, cl.y - cl.r, cl.r * 2, cl.r * 2);
          ctx.globalAlpha = 1;
          for (var m = 0; m < 6; m++) {
            var ang = t * 1.5 + m * 1.05 + c;
            ctx.fillStyle = m % 2 ? '#c9b8e6' : '#8d7bb0';
            ctx.fillRect(Math.round(cl.x + Math.cos(ang) * (cl.r - 6)), Math.round(cl.y + Math.sin(ang) * (cl.r - 8)), 2, 2);
          }
        }
      }
      // build the sort list
      var n = 0, i;
      for (i = 0; i < art.props.length; i++) { var d = drawList[n++]; d.y = art.props[i].sortY; d.kind = 0; d.ref = art.props[i]; }
      if (sim) for (i = 0; i < sim.actors.length; i++) { var d2 = drawList[n++]; d2.y = sim.actors[i].y + R; d2.kind = 1; d2.ref = sim.actors[i]; }
      for (i = 1; i < n; i++) {
        var cur = drawList[i], j = i - 1;
        var cy = cur.y, ck = cur.kind, cr = cur.ref;
        while (j >= 0 && drawList[j].y > cy) {
          drawList[j + 1].y = drawList[j].y; drawList[j + 1].kind = drawList[j].kind; drawList[j + 1].ref = drawList[j].ref; j--;
        }
        drawList[j + 1].y = cy; drawList[j + 1].kind = ck; drawList[j + 1].ref = cr;
      }
      for (i = 0; i < n; i++) {
        var e = drawList[i];
        if (e.kind === 0) {
          ctx.drawImage(e.ref.canvas, e.ref.x, e.ref.y);
          if (e.ref.kind === 'lantern') drawFlame(e.ref.p.x + 8, e.ref.p.y - 4, t, 1);
        } else drawActor(sim, e.ref, t);
      }
      if (sim) drawProjectiles(sim);
    }

    function drawFlame(x, y, t, s) {
      var f = Math.sin(t * 13) + Math.sin(t * 7.3);
      var hgt = 4 + (f > 0.6 ? 1 : 0);
      ctx.fillStyle = C.ember; ctx.fillRect(x - 1, y - hgt + 2, 3 * s, hgt);
      ctx.fillStyle = C.lamp; ctx.fillRect(x, y - hgt + 1, 1 * s, hgt);
      ctx.fillStyle = C.white; ctx.fillRect(x, y, 1, 2);
    }

    function drawActor(sim, a, t) {
      if (!a.alive) {
        // a snuffed lantern waits to be relit
        var k = Math.ceil(a.respawnT * 2);
        ctx.fillStyle = '#3b3f55'; ctx.fillRect(Math.round(a.x) - 2, Math.round(a.y) - 2, 4, 5);
        if (k % 2 === 0) { ctx.fillStyle = '#6d7390'; ctx.fillRect(Math.round(a.x), Math.round(a.y) - 5, 1, 2); }
        return;
      }
      var x = Math.round(a.x), y = Math.round(a.y);
      ctx.drawImage(art.shadow, x - 6, y + 3);
      if (a.isPlayer) {
        // amber ring at the player's feet
        ctx.fillStyle = C.lamp;
        ctx.fillRect(x - 5, y + 6, 10, 1); ctx.fillRect(x - 7, y + 5, 2, 1); ctx.fillRect(x + 5, y + 5, 2, 1);
        ctx.fillRect(x - 5, y + 2, 1, 1); ctx.fillRect(x + 4, y + 2, 1, 1);
      }
      var frame = a.moving ? (Math.floor(t * 8 + a.id) % 2) : 0;
      var bob = !a.moving && Math.floor(t * 2 + a.id * 0.5) % 2 === 0 ? 1 : 0;
      var blinkOut = a.invT > 0 && Math.floor(t * 20) % 2 === 0;
      if (!blinkOut) drawSprite(a.charIndex, x - 8, y - 11 + bob, 1, frame, a.flashT > 0, a.facing < 0, a.thread);
      // knack ready glint
      if (a.isPlayer && a.abilityLeft <= 0 && Math.floor(t * 3) % 3 === 0) {
        ctx.fillStyle = C.white; ctx.fillRect(x + 6, y - 13, 1, 3); ctx.fillRect(x + 5, y - 12, 3, 1);
      }
      // melee swing arc
      if (a.def.kind === 'melee' && a.fireCd > a.def.attackCd - 0.18) {
        var base = Math.atan2(a.swingY || a.aimY, a.swingX || a.aimX);
        var prog = 1 - (a.fireCd - (a.def.attackCd - 0.18)) / 0.18;
        ctx.fillStyle = prog < 0.5 ? C.white : C.lamp;
        for (var s = -3; s <= 3; s++) {
          var ang = base + s * 0.36 * Math.min(1, prog * 1.6);
          ctx.fillRect(Math.round(a.x + Math.cos(ang) * 17) - 1, Math.round(a.y - 2 + Math.sin(ang) * 15) - 1, 2, 2);
        }
      }
      // health
      var bw = a.isPlayer ? 16 : 14, bx = x - bw / 2, by = y - 17;
      ctx.fillStyle = C.ink; ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
      ctx.fillStyle = '#3a2430'; ctx.fillRect(bx, by, bw, 2);
      var hpw = Math.max(0, Math.round(bw * a.hp / a.maxHp));
      ctx.fillStyle = a.hp < a.maxHp * 0.3 ? C.danger : THREADS[a.thread].c;
      ctx.fillRect(bx, by, hpw, 2);
    }

    function drawProjectiles(sim) {
      for (var i = 0; i < sim.projectiles.length; i++) {
        var p = sim.projectiles[i];
        if (!p.active) continue;
        var x = Math.round(p.x), y = Math.round(p.y);
        if (p.kind === 0) {
          var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1, ux = p.vx / sp, uy = p.vy / sp;
          ctx.fillStyle = '#d6dceb';
          ctx.fillRect(x, y, 1, 1); ctx.fillRect(Math.round(x - ux * 2), Math.round(y - uy * 2), 1, 1); ctx.fillRect(Math.round(x - ux * 4), Math.round(y - uy * 4), 1, 1);
          ctx.fillStyle = THREADS[sim.actors[p.owner].thread].c; ctx.fillRect(x, y, 1, 1);
        } else {
          ctx.fillStyle = C.ember; ctx.fillRect(x - 1, y - 1, 3, 3);
          ctx.fillStyle = C.lamp; ctx.fillRect(x, y - 1, 1, 2);
        }
      }
    }

    function drawParticles() {
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (!p.on) continue;
        ctx.globalAlpha = p.life < 0.2 ? p.life / 0.2 : 1;
        ctx.fillStyle = p.col;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.globalAlpha = 1;
    }

    var darkFills = {};
    function darkFill(d) {
      var k = Math.round(d * 100);
      return darkFills[k] || (darkFills[k] = 'rgba(6,9,26,' + (k / 100) + ')');
    }
    function drawLighting(sim, t, darkness, lightY) {
      var ly = lightY || CY - 4;
      dark.globalCompositeOperation = 'source-over';
      dark.clearRect(0, 0, W, H);
      dark.fillStyle = darkFill(darkness);
      dark.fillRect(0, 0, W, H);
      dark.globalCompositeOperation = 'destination-out';
      var fl = Math.sin(t * 9) * 2 + Math.sin(t * 5.1) * 2;
      var lr = 78 + Math.round(fl);
      dark.drawImage(art.lightBig, CX - lr, ly - lr, lr * 2, lr * 2);
      if (sim) {
        for (var i = 0; i < sim.actors.length; i++) {
          var a = sim.actors[i];
          if (!a.alive) continue;
          var r = a.isPlayer ? 36 : 30;
          if (sim.phase === 'end' && sim.result && sim.result.winnerId === a.id) r = 30 + Math.min(70, (G.finishT || 0) * 90);
          dark.drawImage(art.lightSmall, a.x - r, a.y - 4 - r, r * 2, r * 2);
        }
        for (var j = 0; j < sim.projectiles.length; j++) {
          var p = sim.projectiles[j];
          if (p.active && p.kind === 1) dark.drawImage(art.lightTiny, p.x - 14, p.y - 14);
        }
      }
      dark.globalCompositeOperation = 'source-over';
      ctx.drawImage(darkCanvas, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(art.glow, CX - 70, ly - 70);
      if (sim) {
        for (var k = 0; k < sim.actors.length; k++) {
          var b = sim.actors[k];
          if (b.alive && b.charIndex === 2) ctx.drawImage(art.glowSmall, b.x + b.facing * 4 - 26, b.y - 26);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    var MOTE_FILLS = [];
    for (var mf = 0; mf <= 10; mf++) MOTE_FILLS.push('rgba(244,197,138,' + (0.15 + mf * 0.025).toFixed(3) + ')');
    function drawMotes(t) {
      if (reduceMotion) return; // reduced motion drops slow loops
      for (var i = 0; i < motes.length; i++) {
        var m = motes[i];
        var cyc = ((t * 1000 / motion.ambient) + m.p) % 1;
        var e = E_AMBIENT(cyc < 0.5 ? cyc * 2 : 2 - cyc * 2);
        var x = Math.round((m.x + t * 3) % W), y = Math.round(m.y - e * 10);
        ctx.fillStyle = MOTE_FILLS[Math.round(e * 10)];
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // -- screens ------------------------------------------------------------------------
    var CONTROLS = [
      ['MOVE', 'WASD OR ARROWS'],
      ['AIM', 'MOUSE. KEYS ONLY? IT AIMS FOR YOU'],
      ['ATTACK', 'CLICK OR SPACE (HOLD)'],
      ['KNACK', 'E, SHIFT OR RIGHT CLICK'],
      ['PAUSE', 'ESC OR P']
    ];

    function drawTitle(t) {
      ctx.drawImage(art.quilt, 0, 0);
      // the three brawlers squaring up in the lamplight
      for (var i = 0; i < 3; i++) {
        var x = CX - 16 + (i - 1) * 64, y = 88;
        var bob = reduceMotion ? 0 : Math.floor(t * 2 + i * 0.7) % 2;
        ctx.drawImage(art.shadow, 0, 0, 12, 4, x + 4, y + 28, 24, 6);
        drawSprite(i, x, y + bob, 2, 0, false, i === 2, i + 1);
      }
      drawLighting(null, t, 0.62, 108);
      drawMotes(t);
      var en = enter(motion.slow, true);
      ctx.globalAlpha = en.a;
      var title = stitchedText('LANTERN BRAWL', 3, C.lamp, '#b37a3e', C.white);
      ctx.drawImage(title, Math.round(CX - title.width / 2), 30 + en.dy);
      drawText(ctx, 'A QUICK SCUFFLE ON THE QUILT, THEN BACK TO WORK', CX, 60 + en.dy, C.mute, 1, 1);
      ctx.globalAlpha = 1;

      var en2 = enter(motion.base, false);
      ctx.globalAlpha = en2.a;
      var px0 = 96, py0 = 160 + en2.dy;
      panel(px0, py0, 288, 70);
      for (var r = 0; r < CONTROLS.length; r++) {
        drawText(ctx, CONTROLS[r][0], px0 + 12, py0 + 8 + r * 12, C.lamp, 1);
        drawText(ctx, CONTROLS[r][1], px0 + 64, py0 + 8 + r * 12, C.cream, 1);
      }
      var by = 238 + en2.dy;
      var pulse = Math.floor(t * 1000 / (motion.slow * 2)) % 2 === 0;
      var w1 = keycap('ENTER', 150, by, pulse);
      drawText(ctx, 'PLAY', 150 + w1 + 5, by + 2, C.cream, 1);
      addHit(146, by - 3, w1 + 36, 16, 'play');
      var w2 = keycap('ESC', 262, by, false);
      drawText(ctx, onExit ? 'BACK TO STUDYING' : 'LEAVE', 262 + w2 + 5, by + 2, C.mute, 1);
      addHit(258, by - 3, w2 + 90, 16, 'leave');
      ctx.globalAlpha = 1;
    }

    // Best-record lines are built when a record changes, not every frame.
    var bestLines = [], bestLinesP = [];
    function rebuildBestLines() {
      for (var ci = 0; ci < 3; ci++) for (var d = 0; d < 3; d++) {
        var r = best[CHARS[ci].id + '.' + DIFFS[d].id], s;
        if (!r || !r.plays) s = 'NO ROUNDS YET AT THIS LEVEL';
        else {
          s = (r.wins | 0) + (r.wins === 1 ? ' WIN' : ' WINS') + ' FROM ' + r.plays;
          if (r.bestSnuffs) s += '. MOST SNUFFS IN A ROUND: ' + r.bestSnuffs;
        }
        bestLines[ci * 3 + d] = s;
        bestLinesP[ci * 3 + d] = 'BEST: ' + s;
      }
    }
    rebuildBestLines();
    function bestLine(ci, d) { return bestLines[ci * 3 + d]; }

    function drawPick(t) {
      ctx.drawImage(art.quilt, 0, 0);
      drawLighting(null, t, 0.72);
      drawMotes(t);
      var head = stitchedText('PICK A BRAWLER', 2, C.lamp, '#b37a3e', C.white);
      var en = enter(motion.base, true);
      ctx.globalAlpha = en.a;
      ctx.drawImage(head, Math.round(CX - head.width / 2), 12 + en.dy);
      for (var i = 0; i < 3; i++) {
        // gentle stagger, first six items only (we have three)
        var local = clamp((G.clock - G.screenAt) * 1000 - i * motion.stagger, 0, motion.base) / motion.base;
        var e = E_OUT(local);
        var dy = reduceMotion ? 0 : Math.round((1 - e) * 4);
        var sel = G.sel === i;
        var x = 18 + i * 150, y = 36 + dy + (sel && !reduceMotion ? -2 : 0), w = 144, h = 156;
        ctx.globalAlpha = en.a * e;
        panel(x, y, w, h, sel ? C.navy2 : C.navy);
        if (sel) {
          ctx.fillStyle = C.lamp;
          ctx.fillRect(x - 1, y - 1, w + 2, 1); ctx.fillRect(x - 1, y + h, w + 2, 1);
          ctx.fillRect(x - 1, y, 1, h); ctx.fillRect(x + w, y, 1, h);
        }
        addHit(x, y, w, h, 'char', i);
        var def = CHARS[i];
        // portrait on a little pool of lamplight
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(art.glow, x + 72 - 40, y + 4, 80, 60);
        ctx.globalCompositeOperation = 'source-over';
        var frame = sel ? Math.floor(t * 4) % 2 : 0;
        ctx.drawImage(art.shadow, 0, 0, 12, 4, x + 52, y + 50, 40, 8);
        drawSprite(i, x + 40, y + 2 + (sel ? 0 : 1), 4, frame, false, false, sel ? 0 : i + 1);
        drawText(ctx, PICK_NAMES[i], x + 8, y + 64, sel ? C.lamp : C.cream, 1);
        drawText(ctx, def.role, x + w - 8, y + 64, C.mute, 1, 2);
        for (var s = 0; s < 3; s++) {
          drawText(ctx, STAT_LABELS[s], x + 8, y + 78 + s * 10, C.mute, 1);
          for (var pp = 0; pp < 3; pp++) {
            ctx.fillStyle = pp < def.stats[s] ? (sel ? C.lamp : C.cream) : C.navy3;
            ctx.fillRect(x + 56 + pp * 9, y + 79 + s * 10, 7, 5);
          }
        }
        drawText(ctx, def.attack, x + 8, y + 112, C.cream, 1);
        drawText(ctx, def.attackText, x + 8, y + 121, C.mute, 1);
        drawText(ctx, def.knack, x + 8, y + 135, C.lamp, 1);
        drawText(ctx, def.knackText, x + 8, y + 144, C.mute, 1);
      }
      ctx.globalAlpha = en.a;
      // difficulty
      var dy0 = 202 + en.dy;
      drawText(ctx, 'BOTS', 24, dy0 + 3, G.pickRow === 1 ? C.lamp : C.mute, 1);
      for (var d = 0; d < 3; d++) {
        var dx = 66 + d * 72, on = G.diff === d;
        var lw = textWidth(DIFFS[d].name, 1) + 12;
        ctx.fillStyle = on ? C.lamp : C.navy2; ctx.fillRect(dx, dy0, lw, 13);
        if (G.pickRow === 1 && on) { ctx.fillStyle = C.white; ctx.fillRect(dx, dy0 + 13, lw, 1); }
        drawText(ctx, DIFFS[d].name, dx + 6, dy0 + 3, on ? C.ink : C.cream, 1);
        addHit(dx, dy0, lw, 13, 'diff', d);
      }
      drawText(ctx, DIFFS[G.diff].note, 290, dy0 + 3, C.cream, 1);
      drawText(ctx, bestLinesP[G.sel * 3 + G.diff], 24, dy0 + 22, C.mute, 1);
      var fy = 250 + en.dy;
      var x0 = 24;
      x0 += keycap('ARROWS', x0, fy, false) + 4; drawText(ctx, 'PICK', x0, fy + 2, C.mute, 1); x0 += 30;
      var sw = keycap('ENTER', x0, fy, true); addHit(x0 - 2, fy - 2, sw + 40, 14, 'start'); x0 += sw + 4;
      drawText(ctx, 'START', x0, fy + 2, C.cream, 1); x0 += 38;
      var bw2 = keycap('ESC', x0, fy, false); addHit(x0 - 2, fy - 2, bw2 + 34, 14, 'back'); x0 += bw2 + 4;
      drawText(ctx, 'BACK', x0, fy + 2, C.mute, 1);
      ctx.globalAlpha = 1;
    }

    function lanternIcon(x, y, col) {
      ctx.fillStyle = C.ink; ctx.fillRect(x + 1, y, 3, 1);
      ctx.fillStyle = col; ctx.fillRect(x, y + 1, 5, 6);
      ctx.fillStyle = C.white; ctx.fillRect(x + 2, y + 3, 1, 2);
    }

    function drawHud(sim, t) {
      ctx.fillStyle = C.night; ctx.fillRect(0, 0, W, 20);
      ctx.fillStyle = 'rgba(244,197,138,0.4)';
      for (var i = 2; i < W; i += 4) ctx.fillRect(i, 19, 2, 1);
      var p = sim.player;
      drawSprite(p.charIndex, 2, 2, 1, 0, false, false, 0);
      drawText(ctx, p.def.name, 20, 3, C.lamp, 1);
      // snuff count beside a little lantern
      lanternIcon(20, 11, C.lamp);
      drawText(ctx, numStr(p.score), 27, 11, C.white, 1);
      // knack meter
      var kx = 62, ready = p.abilityLeft <= 0;
      var frac = ready ? 1 : 1 - p.abilityLeft / p.def.abilityCd;
      drawText(ctx, 'KNACK', kx, 3, ready ? C.lamp : C.mute, 1);
      ctx.fillStyle = C.navy3; ctx.fillRect(kx, 12, 36, 4);
      ctx.fillStyle = ready ? (Math.floor(t * 4) % 2 ? C.white : C.lamp) : C.lamp2;
      ctx.fillRect(kx, 12, Math.round(36 * frac), 4);
      if (ready) drawText(ctx, 'E', kx + 40, 10, C.lamp, 1);
      // clock: a candle burning down
      var left = sim.phase === 'overtime' ? sim.overtimeT : sim.roundTime - sim.time;
      var low = left <= 10;
      var sec = clamp(Math.ceil(left), 0, 200);
      var label = sim.phase === 'overtime' ? FLICKER_STR[sec] : TIME_STR[sec];
      drawText(ctx, label, CX, 3, low ? C.danger : C.cream, 1, 1);
      var cw = 60, cfrac = sim.phase === 'overtime' ? left / OVERTIME : clamp(left / sim.roundTime, 0, 1);
      ctx.fillStyle = C.navy3; ctx.fillRect(CX - cw / 2, 13, cw, 2);
      ctx.fillStyle = low ? C.danger : C.cream; ctx.fillRect(CX - cw / 2, 13, Math.round(cw * cfrac), 2);
      var fx = CX - cw / 2 + Math.round(cw * cfrac);
      ctx.fillStyle = C.ember; ctx.fillRect(fx, 11, 1, 2);
      ctx.fillStyle = C.lamp; ctx.fillRect(fx, 10, 1, 1);
      // rivals
      var rx = W - 6;
      for (var r = sim.actors.length - 1; r >= 1; r--) {
        var a = sim.actors[r];
        var nm = cachedLabel(a);
        var tw = textWidth(nm, 1);
        var bx = rx - tw;
        drawText(ctx, nm, bx, 3, THREADS[a.thread].c, 1);
        lanternIcon(bx, 11, THREADS[a.thread].c);
        drawText(ctx, numStr(a.score), bx + 7, 11, C.cream, 1);
        rx = bx - 10;
      }
    }

    function drawGustArrow(sim, t) {
      var g = sim.gust;
      if (g.state === 0) return;
      var dir = g.dir;
      var blink = g.state === 1 ? Math.floor(t * 6) % 2 === 0 : true;
      if (!blink) return;
      // chevrons along the side the draft comes from
      ctx.fillStyle = g.state === 1 ? C.lamp : 'rgba(220,226,245,0.8)';
      for (var k = 0; k < 5; k++) {
        var x, y;
        if (dir === 0 || dir === 1) { x = dir === 0 ? ARENA.x0 + 6 : ARENA.x1 - 6; y = ARENA.y0 + 30 + k * 46; }
        else { y = dir === 2 ? ARENA.y0 + 6 : ARENA.y1 - 6; x = ARENA.x0 + 40 + k * 96; }
        for (var s = 0; s < 4; s++) {
          if (dir === 0) { ctx.fillRect(x + s, y - 3 + s, 1, 1); ctx.fillRect(x + s, y + 3 - s, 1, 1); }
          if (dir === 1) { ctx.fillRect(x - s, y - 3 + s, 1, 1); ctx.fillRect(x - s, y + 3 - s, 1, 1); }
          if (dir === 2) { ctx.fillRect(x - 3 + s, y + s, 1, 1); ctx.fillRect(x + 3 - s, y + s, 1, 1); }
          if (dir === 3) { ctx.fillRect(x - 3 + s, y - s, 1, 1); ctx.fillRect(x + 3 - s, y - s, 1, 1); }
        }
      }
    }

    function drawReticle(sim, t) {
      var p = sim.player;
      if (!p.alive) return;
      if (G.aimMode === 'mouse' && G.mouseIn) {
        var mx = Math.round(G.mouseX), my = Math.round(G.mouseY);
        ctx.fillStyle = C.ink;
        ctx.fillRect(mx - 4, my, 3, 1); ctx.fillRect(mx + 2, my, 3, 1); ctx.fillRect(mx, my - 4, 1, 3); ctx.fillRect(mx, my + 2, 1, 3);
        ctx.fillStyle = C.lamp;
        ctx.fillRect(mx - 3, my - 1, 2, 1); ctx.fillRect(mx + 2, my - 1, 2, 1); ctx.fillRect(mx - 1, my - 3, 1, 2); ctx.fillRect(mx - 1, my + 2, 1, 2);
      }
      // three dots in the aim direction
      ctx.fillStyle = C.lamp;
      for (var i = 1; i <= 3; i++) {
        ctx.globalAlpha = 1 - i * 0.22;
        ctx.fillRect(Math.round(p.x + p.aimX * (8 + i * 5)), Math.round(p.y - 2 + p.aimY * (8 + i * 5)), 1, 1);
      }
      ctx.globalAlpha = 1;
    }

    function drawBanner(t) {
      if (G.bannerT <= 0 || !G.banner) return;
      var a = clamp(G.bannerT / 0.25, 0, 1);
      ctx.globalAlpha = a;
      var w = textWidth(G.banner, 1) + 16;
      ctx.fillStyle = 'rgba(11,16,34,0.85)'; ctx.fillRect(CX - w / 2, 30, w, 13);
      drawText(ctx, G.banner, CX, 33, G.banner === 'GO' ? C.lamp : C.cream, 1, 1);
      ctx.globalAlpha = 1;
    }

    function drawPlay(t) {
      var sim = G.sim;
      ctx.save();
      ctx.translate(G.shakeX, G.shakeY);
      drawWorld(sim, t);
      var left = sim.roundTime - sim.time;
      var darkness = 0.5 + (sim.phase === 'overtime' ? 0.18 : left < 15 ? (15 - left) / 15 * 0.15 : 0);
      drawLighting(sim, t, darkness);
      drawParticles();
      drawGustArrow(sim, t);
      if (!G.paused && !G.resultShown) drawReticle(sim, t);
      ctx.restore();
      drawHud(sim, t);
      if (sim.phase === 'ready') {
        var big = stitchedText('READY', 3, C.lamp, '#b37a3e', C.white);
        ctx.drawImage(big, Math.round(CX - big.width / 2), 120);
        drawText(ctx, 'SNUFF RIVAL LANTERNS. MOST SNUFFS WHEN THE CANDLE BURNS DOWN WINS', CX, 148, C.cream, 1, 1);
      }
      drawBanner(t);
      if (G.paused) drawPause(t);
      else if (G.exiting === 'pause') { var lv = leaving(); if (lv) drawPause(t, lv); hitCount = 0; }
      else if (G.resultShown) drawResult(t);
      else if (G.finishT >= 0) {
        var res = sim.result;
        var txt = stitchedText(res.playerWon ? 'LIGHTS OUT' : 'SNUFFED', 3, C.lamp, '#b37a3e', C.white);
        var en = clamp(G.finishT / 0.3, 0, 1);
        ctx.globalAlpha = E_OUT(en);
        ctx.drawImage(txt, Math.round(CX - txt.width / 2), 110 + (reduceMotion ? 0 : Math.round((1 - E_OUT(en)) * 4)));
        ctx.globalAlpha = 1;
      }
    }

    function menuItem(label, x, y, w, idx, on) {
      ctx.fillStyle = on ? C.lamp : C.navy2; ctx.fillRect(x, y, w, 14);
      if (on) { ctx.fillStyle = '#fff0d0'; ctx.fillRect(x, y, w, 1); }
      drawText(ctx, label, x + w / 2, y + 4, on ? C.ink : C.cream, 1, 1);
      addHit(x, y, w, 14, 'menu', idx);
    }

    var LEAVE = { a: 1, dy: 0 };
    function leaving() {
      // exits use e-in and three quarters of the entrance time
      var dur = motion.slow * motion.exit;
      var p = clamp((G.clock - G.exitAt) * 1000 / dur, 0, 1);
      if (p >= 1) { G.exiting = ''; return null; }
      var e = E_IN(p);
      LEAVE.a = 1 - e;
      LEAVE.dy = reduceMotion ? 0 : Math.round(e * 2);
      return LEAVE;
    }
    function drawPause(t, out) {
      var en = out || enter(motion.slow, true);
      ctx.fillStyle = darkFill(0.6 * en.a); ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = en.a;
      var x = CX - 80, y = 72 + en.dy;
      panel(x, y, 160, 120);
      var head = stitchedText('PAUSED', 2, C.lamp, '#b37a3e', C.white);
      ctx.drawImage(head, Math.round(CX - head.width / 2), y + 10);
      for (var i = 0; i < 3; i++) menuItem(PAUSE_ITEMS[i], x + 20, y + 36 + i * 20, 120, i, G.menu === i);
      drawText(ctx, 'ESC AGAIN TO LEAVE', CX, y + 102, C.mute, 1, 1);
      ctx.globalAlpha = 1;
    }

    // Drawn from the RESULT_TEXT snapshot so the panel can leave over the next screen.
    function drawResult(t, out) {
      var RT = RESULT_TEXT, won = RT.won;
      var en = out || enter(motion.slow, true);
      ctx.fillStyle = darkFill(0.55 * en.a); ctx.fillRect(0, 20, W, H - 20);
      ctx.globalAlpha = en.a;
      var x = CX - 130, y = 42 + en.dy, w = 260, h = 196;
      panel(x, y, w, h);
      var head = stitchedText(won ? 'YOU WIN' : 'YOU LOSE', 3, won ? C.lamp : '#c9cfe6', won ? '#b37a3e' : '#5d6790', C.white);
      ctx.drawImage(head, Math.round(CX - head.width / 2), y + 12);
      drawText(ctx, RT.sub, CX, y + 40, C.cream, 1, 1);
      // winner portrait
      drawSprite(RT.wChar, CX - 16, y + 50, 2, Math.floor(t * 3) % 2, false, false, RT.wThread);
      for (var i = 0; i < 4; i++) {
        drawText(ctx, RESULT_LABELS[i], x + 40, y + 88 + i * 11, C.mute, 1);
        drawText(ctx, RESULT_TEXT.values[i], x + w - 40, y + 88 + i * 11, C.cream, 1, 2);
      }
      if (G.newBest) {
        var blink = Math.floor(t * 2) % 2 === 0;
        drawText(ctx, 'NEW BEST', CX, y + 134, blink ? C.lamp : C.lamp2, 1, 1);
      } else drawText(ctx, bestLine(G.sel, G.diff), CX, y + 134, C.dim, 1, 1);
      for (var k = 0; k < 3; k++) menuItem(RESULT_ITEMS[k], x + 12 + k * 80, y + 150, 76, k, G.menu === k);
      // key hints under each button
      for (var hk = 0; hk < 3; hk++) drawText(ctx, RESULT_HINTS[hk], x + 12 + hk * 80 + 38, y + 170, C.dim, 1, 1);
      ctx.globalAlpha = 1;
    }

    function render() {
      hitCount = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      var t = G.clock;
      if (G.screen === 'title') drawTitle(t);
      else if (G.screen === 'pick') drawPick(t);
      else if (G.screen === 'play') drawPlay(t);
      if (G.exiting === 'result') {
        var hc = hitCount, lv = leaving();
        if (lv) { drawResult(t, lv); ctx.globalAlpha = 1; }
        hitCount = hc; // a leaving panel takes no clicks
      }
    }

    // -- loop -----------------------------------------------------------------------
    function frame(now) {
      G.rafId = 0;
      if (G.destroyed || !G.running) return;
      G.rafId = root.requestAnimationFrame(frame);
      var dt = G.lastFrame ? (now - G.lastFrame) / 1000 : TICK;
      G.lastFrame = now;
      if (dt > 0.1) dt = 0.1;
      if (dt < 0) dt = 0;
      var t0 = root.performance ? root.performance.now() : 0;
      update(dt);
      render();
      if (root.performance) {
        var ms = root.performance.now() - t0;
        if (ms > G.maxFrameMs) G.maxFrameMs = ms;
        COSTS[costIndex] = ms; costIndex = (costIndex + 1) % COSTS.length;
        if (costCount < COSTS.length) costCount++;
      }
      G.frames++; G.fpsT += dt;
      if (G.fpsT >= 1) { G.fps = G.frames / G.fpsT; G.frames = 0; G.fpsT = 0; }
    }
    var COSTS = new Float32Array(600), costIndex = 0, costCount = 0;
    function start() {
      if (G.running || G.destroyed) return;
      G.running = true; G.lastFrame = 0;
      G.rafId = root.requestAnimationFrame(frame);
    }
    function stop() {
      G.running = false;
      if (G.rafId) { root.cancelAnimationFrame(G.rafId); G.rafId = 0; }
    }

    fit();
    start();
    try { canvas.focus({ preventScroll: true }); } catch (e) { /* focus refused */ }

    var api = {
      destroy: function () {
        if (G.destroyed) return;
        stop();
        G.destroyed = true;
        canvas.removeEventListener('keydown', onKeyDown);
        canvas.removeEventListener('keyup', onKeyUp);
        canvas.removeEventListener('mousemove', onMouseMove);
        canvas.removeEventListener('mousedown', onMouseDown);
        canvas.removeEventListener('mouseleave', onMouseLeave);
        canvas.removeEventListener('contextmenu', onContext);
        canvas.removeEventListener('blur', onBlur);
        root.removeEventListener('mouseup', onMouseUp);
        root.removeEventListener('resize', fit);
        document.removeEventListener('visibilitychange', onVisibility);
        if (ro) { ro.disconnect(); ro = null; }
        audio.close();
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        G.sim = null;
      },
      // Host hid the panel: stop drawing. A round in progress opens its pause menu,
      // so resuming never drops the player straight back into a fight.
      pause: function () { if (G.destroyed) return; pauseGame(); clearInput(); stop(); },
      resume: function () { if (!G.destroyed) { start(); try { canvas.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }
    };
    // Test hooks (read only views plus a fast forward). Not part of the host contract.
    Object.defineProperty(api, '_debug', {
      enumerable: false,
      value: {
        state: function () {
          var s = G.sim;
          return {
            screen: G.screen, paused: G.paused, resultShown: G.resultShown, running: G.running,
            aimMode: G.aimMode, fps: G.fps, fireHeld: pin.fire, keysHeld: Object.keys(G.keys).filter(function (k) { return G.keys[k]; }), maxFrameMs: G.maxFrameMs, sel: G.sel, diff: G.diff,
            phase: s ? s.phase : null, time: s ? s.time : 0, result: s ? s.result : null,
            player: s ? { x: s.player.x, y: s.player.y, hp: s.player.hp, flash: s.player.flashT > 0, score: s.player.score, alive: s.player.alive, abilityLeft: s.player.abilityLeft, dmgDealt: s.player.dmgDealt } : null,
            scores: s ? s.actors.map(function (a) { return a.score; }) : null,
            near: s ? s.actors.slice(1).reduce(function (m, a) { return a.alive ? Math.min(m, Math.hypot(a.x - s.player.x, a.y - s.player.y)) : m; }, 1e9) : 1e9,
            nearest: s ? s.actors.slice(1).filter(function (a) { return a.alive; }).map(function (a) { return { dx: a.x - s.player.x, dy: a.y - s.player.y, d: Math.hypot(a.x - s.player.x, a.y - s.player.y) }; }).sort(function (a, b) { return a.d - b.d; })[0] || null : null
          };
        },
        // Update plus render cost per frame (ms) since the last reset.
        perfReset: function () { costIndex = 0; costCount = 0; },
        perf: function () {
          var a = Array.prototype.slice.call(COSTS, 0, costCount).sort(function (x, y) { return x - y; });
          return { frames: a.length, median: a[a.length >> 1] || 0, p95: a[Math.floor(a.length * 0.95)] || 0, worst: a[a.length - 1] || 0 };
        },
        // Steps the simulation with the current held input, without drawing.
        fastForward: function (seconds) {
          var s = G.sim, n = Math.round(seconds / TICK);
          for (var i = 0; i < n && s && s.phase !== 'end'; i++) { s.step(buildInput(s)); handleEvents(s); s.evCount = 0; }
          G.hitstop = 0;
        }
      }
    });
    return api;
  }

  var LanternBrawl = {
    version: VERSION,
    mount: mount,
    // pure pieces for tests and tools
    _sim: { createSim: createSim, digest: digest, CHARS: CHARS, DIFFS: DIFFS, PROPS: PROPS, WALLS: WALLS, ARENA: ARENA, SPRITES: SPRITES, GLYPHS: GLYPHS, TICK: TICK, ROUND_TIME: ROUND_TIME, OVERTIME: OVERTIME, R: R, lineOfSight: lineOfSight, wallAt: wallAt }
  };
  if (typeof window !== 'undefined') window.LanternBrawl = LanternBrawl;
  if (typeof module === 'object' && module && module.exports) module.exports = LanternBrawl;
})(typeof window !== 'undefined' ? window : globalThis);
