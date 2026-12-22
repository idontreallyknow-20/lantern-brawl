'use strict';
// Rough balance check: a scripted stand-in player (auto aim, keeps its brawler's range,
// strafes, uses the knack) plays 20 seeded rounds per brawler and difficulty.
// It is not a person: its auto aim is perfect, its dodging is poor.
// Run: node tools/balance.js
const path = require('node:path');
const S = require(path.join(__dirname, '..', 'lantern-brawl.js'))._sim;

function standIn(sim, t) {
  const p = sim.player;
  let best = null, bd = 1e9;
  for (const a of sim.actors) if (a !== p && a.alive) { const d = Math.hypot(a.x - p.x, a.y - p.y); if (d < bd) { bd = d; best = a; } }
  if (!best || !p.alive) return { auto: true };
  const dx = (best.x - p.x) / bd, dy = (best.y - p.y) / bd;
  const los = S.lineOfSight(p.x, p.y, best.x, best.y);
  const pref = p.def.prefer, side = Math.floor(t / 70) % 2 ? 1 : -1;
  let mx, my;
  if (p.def.kind === 'melee' || !los || bd > pref + 30) { mx = dx; my = dy; }
  else if (bd < pref - 30) { mx = -dx; my = -dy; }
  else { mx = -dy * side; my = dx * side; }
  const inRange = p.def.kind === 'melee' ? bd < 30 : bd < p.def.range;
  const knack = los && (p.def.kind === 'melee' ? bd < 70 : p.def.kind === 'trick' ? bd < 35 : bd < 140);
  return { mx, my, auto: true, fire: los && inRange, ability: knack };
}

for (let c = 0; c < 3; c++) {
  const row = [];
  for (let d = 0; d < 3; d++) {
    let wins = 0, snuffs = 0, secs = 0;
    for (let s = 0; s < 20; s++) {
      const sim = S.createSim({ seed: 500 + s, playerChar: c, difficulty: d });
      let t = 0;
      while (sim.phase !== 'end') sim.step(standIn(sim, t++));
      wins += sim.result.playerWon ? 1 : 0; snuffs += sim.result.snuffs; secs += sim.result.time;
    }
    row.push(`${S.DIFFS[d].name.toLowerCase()} ${wins}/20 won, ${(snuffs / 20).toFixed(1)} snuffs, ${(secs / 20).toFixed(0)} s`);
  }
  console.log(S.CHARS[c].name.padEnd(6), row.join(' | '));
}
