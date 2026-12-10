// The screenshot scenes behind ?shot=start|play|return|end. Each one plays the
// real rules forward from a fresh world with a deterministic autopilot (a BFS
// pathfinder over walkable tiles, plus the same combat choices a player has),
// so the frame is what a real game looks like and the same seed always gives
// the same frame.
import { MAP_H, MAP_W, T_CHASM, T_FLOOR, T_RUBBLE, T_WALL } from './config.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const DIRS8 = [
  { dx: 0, dy: -1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 },
  { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }, { dx: 1, dy: 1 },
];
const DIRS4 = DIRS8.slice(0, 4);

function cheb(ax, ay, bx, by) { return Math.max(Math.abs(ax - bx), Math.abs(ay - by)); }

/** Dijkstra from the player to the nearest tile satisfying `goal`, over tiles
 *  the player can walk (chasm only with a rope). Stepping next to a live foe
 *  costs extra, so the pilot routes around packs instead of through them.
 *  `blockUp`/`blockDown` keep the pathfinder off the stairs it is not aiming
 *  for — stepping on one would change region mid-path. Returns the first
 *  step, or null. */
function bfsStep(world, goal, blockUp, blockDown) {
  const { player, state } = world;
  const r = world.region();
  const key = (x, y) => y * MAP_W + x;
  const dist = new Map([[key(player.x, player.y), 0]]);
  const prev = new Map();
  const open = [{ x: player.x, y: player.y, cost: 0 }];
  const nearFoe = (x, y) => {
    for (const d of DIRS8) {
      const e = world.enemyAt(x + d.dx, y + d.dy);
      if (e) return true;
    }
    return false;
  };
  while (open.length > 0) {
    // Cheapest first (the map is tiny; a linear scan is fine).
    let bi = 0;
    for (let i = 1; i < open.length; i += 1) if (open[i].cost < open[bi].cost) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (dist.get(key(cur.x, cur.y)) < cur.cost) continue;
    if (goal(cur.x, cur.y, cur)) {
      let node = cur;
      let step = null;
      while (prev.has(key(node.x, node.y))) {
        step = { dx: node.x - prev.get(key(node.x, node.y)).x, dy: node.y - prev.get(key(node.x, node.y)).y };
        node = prev.get(key(node.x, node.y));
      }
      return step;
    }
    for (const d of DIRS8) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (blockUp && nx === r.up.x && ny === r.up.y) continue;
      if (blockDown && state.region < 8 && nx === r.down.x && ny === r.down.y) continue;
      const t = r.grid[key(nx, ny)];
      if (t === T_WALL || t === T_RUBBLE) continue;
      if (t === T_CHASM && !player.rope) continue;
      // A foe in the way is not a wall: routing through it means walking up
      // and fighting it (a bump attack), which is the point of the game. It
      // just costs more than walking around it.
      const foe = world.enemyAt(nx, ny);
      const stepCost = 1 + (nearFoe(nx, ny) ? 4 : 0) + (foe ? 10 : 0);
      const nc = cur.cost + stepCost;
      if (nc < (dist.get(key(nx, ny)) ?? Infinity)) {
        dist.set(key(nx, ny), nc);
        prev.set(key(nx, ny), cur);
        open.push({ x: nx, y: ny, cost: nc });
      }
    }
  }
  return null;
}

function adjacentEnemies(world) {
  const { player } = world;
  const found = [];
  for (const d of DIRS8) {
    const e = world.enemyAt(player.x + d.dx, player.y + d.dy);
    if (e) found.push({ e, d });
  }
  return found;
}

function adjacentEnemy(world) {
  const found = adjacentEnemies(world);
  if (found.length === 0) return null;
  let best = found[0];
  for (const f of found) if (f.e.hp < best.e.hp) best = f;
  return best;
}

/** One step away from the nearest foes, into the safest neighbouring tile. */
function retreatStep(world) {
  const { player } = world;
  let best = null;
  let bestScore = -Infinity;
  for (const d of DIRS8) {
    const nx = player.x + d.dx;
    const ny = player.y + d.dy;
    if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
    const t = world.region().grid[ny * MAP_W + nx];
    if (t === T_WALL || t === T_RUBBLE) continue;
    if (t === T_CHASM && !player.rope) continue;
    if (world.enemyAt(nx, ny)) continue;
    let minD = Infinity;
    for (const e of world.region().enemies) {
      if (e.hp <= 0) continue;
      minD = Math.min(minD, cheb(nx, ny, e.x, e.y));
    }
    if (minD > bestScore) { bestScore = minD; best = d; }
  }
  return best;
}

function nearestEnemy(world) {
  const { player } = world;
  let best = null;
  let bestD = Infinity;
  for (const e of world.region().enemies) {
    if (e.hp <= 0) continue;
    const d = cheb(e.x, e.y, player.x, player.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

/** A straight-line ranged target (snake or bandit) within 6 tiles. */
function rangedTarget(world) {
  const { player } = world;
  const r = world.region();
  for (const d of DIRS4) {
    for (let n = 1; n <= 6; n += 1) {
      const x = player.x + d.dx * n;
      const y = player.y + d.dy * n;
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) break;
      const t = r.grid[y * MAP_W + x];
      if (t === T_WALL || t === T_RUBBLE) break;
      const e = world.enemyAt(x, y);
      if (e && (e.ai === 'skirmish' || e.ai === 'thrower' || e.ai === 'beast')) return { d, e };
      if (e) break;
    }
  }
  return null;
}

/**
 * One pilot turn: fight what is adjacent, throw at ranged foes, snare a troll,
 * drink when hurt, otherwise walk the BFS path toward `goalFn`. `stairTarget`
 * is 'down' when the goal is the down-stair (block the up-stair), 'up' when
 * the goal is the up-stair, else null (block both). Returns false when the
 * run is over.
 */
function pilotTurn(world, goalFn, reckless, stairTarget) {
  const { player, state } = world;
  if (state.over) return false;
  if (!reckless && player.hp <= 12 && player.herbs > 0) {
    world.step({ herb: true });
    return !state.over;
  }
  const adj = adjacentEnemies(world);
  if (adj.length > 0) {
    // Surrounded and hurt: smoke and step back instead of trading blows.
    if (!reckless && adj.length >= 2 && player.hp <= 10 && player.smokes > 0) {
      world.step({ smoke: true });
      const back = retreatStep(world);
      if (back) world.step({ move: back });
      return !state.over;
    }
    if (!reckless && adj.length >= 2 && player.hp <= 8) {
      const back = retreatStep(world);
      if (back) {
        world.step({ move: back });
        return !state.over;
      }
    }
    let weakest = adj[0];
    for (const f of adj) if (f.e.hp < weakest.e.hp) weakest = f;
    world.step({ move: weakest.d });
    return !state.over;
  }
  if (!reckless) {
    const near = nearestEnemy(world);
    if (near && near.ai === 'slow' && cheb(near.x, near.y, player.x, player.y) <= 2 && player.snares > 0) {
      const d = { dx: Math.sign(near.x - player.x), dy: Math.sign(near.y - player.y) };
      // Only try the snare when the tile in front can actually hold one;
      // otherwise the pilot would retry a doomed placement forever.
      const fx = player.x + d.dx;
      const fy = player.y + d.dy;
      if (world.tileAt(fx, fy) === T_FLOOR && !world.enemyAt(fx, fy) && !world.trapAt(fx, fy)) {
        player.face = d;
        world.step({ snare: true });
        return !state.over;
      }
    }
    const shot = rangedTarget(world);
    if (shot && player.stones > 0) {
      world.step({ throw: shot.d });
      return !state.over;
    }
  }
  const step = bfsStep(world, goalFn, stairTarget !== 'up', stairTarget !== 'down');
  if (!step) {
    // No path: wait for the mountain to come to us.
    world.step({ wait: true });
    return !state.over;
  }
  world.step({ move: step });
  return !state.over;
}

function stairsGoal(world) {
  const r = world.region();
  const down = { x: r.down.x, y: r.down.y };
  return (x, y) => x === down.x && y === down.y;
}

function upStairsGoal(world) {
  const r = world.region();
  const up = { x: r.up.x, y: r.up.y };
  return (x, y) => x === up.x && y === up.y;
}

function itemGoal(world, kind) {
  return (x, y) => {
    const it = world.itemAt(x, y);
    return it !== null && it.kind === kind;
  };
}

function shrineGoal(world) {
  const r = world.region();
  if (!r.shrine) return () => false;
  return (x, y) => cheb(x, y, r.shrine.x, r.shrine.y) <= 1;
}

function beastGoal(world) {
  const beast = world.region().enemies.find((e) => e.kind === 'beast' && e.hp > 0);
  if (!beast) return () => false;
  return (x, y) => cheb(x, y, beast.x, beast.y) <= 1;
}

/** Walk the pilot toward a region index, using the stairs in that direction. */
function pilotToRegion(world, target, reckless) {
  let guard = 0;
  while (world.state.region !== target && guard < 3000) {
    const down = target > world.state.region;
    if (!pilotTurn(world, down ? stairsGoal(world) : upStairsGoal(world), reckless, down ? 'down' : 'up')) return false;
    guard += 1;
  }
  return world.state.region === target;
}

export function stageShot(name, world) {
  const { state } = world;
  if (name !== 'play' && name !== 'return' && name !== 'end') {
    return { screen: SCREEN_TITLE, best: '' };
  }

  if (name === 'play') {
    // First the clue-stone in Region 2 (so the clue panel reads true), then
    // on down the pass: about ninety turns in — and keep going until a foe
    // stands next to the player, so the frame shows a real encounter with
    // the tactics panel live.
    pilotToRegion(world, 1, false);
    let guard = 0;
    while (!state.clueFound && guard < 600) {
      if (!pilotTurn(world, itemGoal(world, 'clue'), false, null)) break;
      guard += 1;
    }
    guard = 0;
    while (guard < 90 && !state.over) {
      if (!pilotTurn(world, stairsGoal(world), false, 'down')) break;
      guard += 1;
    }
    guard = 0;
    while (guard < 120 && !state.over && !adjacentEnemy(world)) {
      if (!pilotTurn(world, stairsGoal(world), false, 'down')) break;
      guard += 1;
    }
    return { screen: state.over ? SCREEN_OVER : SCREEN_PLAY, best: '' };
  }

  if (name === 'return') {
    // Play the whole quest: the clue first, both pieces of gear (torch in
    // Region 3, rope in Region 4), reach the target region, finish the
    // objective, then walk one region back through the changed pass — and a
    // few steps further in, so the rubble and the things hunting the way
    // back are on screen.
    const { quest, targetRegion } = state;
    pilotToRegion(world, 1, false);
    let guard = 0;
    while (!state.clueFound && guard < 600) {
      if (!pilotTurn(world, itemGoal(world, 'clue'), false, null)) break;
      guard += 1;
    }
    pilotToRegion(world, 2, false);
    guard = 0;
    while (!world.player.torch && guard < 1500) {
      if (!pilotTurn(world, itemGoal(world, 'torch'), false, null)) break;
      guard += 1;
    }
    pilotToRegion(world, 3, false);
    guard = 0;
    while (!world.player.rope && guard < 1500) {
      if (!pilotTurn(world, itemGoal(world, 'rope'), false, null)) break;
      guard += 1;
    }
    pilotToRegion(world, targetRegion, false);
    guard = 0;
    if (quest.id === 'relic') {
      while (!state.objectiveDone && guard < 1500) {
        if (!pilotTurn(world, itemGoal(world, 'relic'), false, null)) break;
        guard += 1;
      }
    } else if (quest.id === 'curse') {
      while (!state.objectiveDone && guard < 1500) {
        if (state.region !== targetRegion) { pilotToRegion(world, targetRegion, false); break; }
        const r = world.region();
        if (r.shrine && cheb(world.player.x, world.player.y, r.shrine.x, r.shrine.y) <= 1) {
          world.step({ curse: true });
          break;
        }
        if (!pilotTurn(world, shrineGoal(world), false, null)) break;
        guard += 1;
      }
    } else {
      while (!state.objectiveDone && guard < 3000) {
        if (!pilotTurn(world, beastGoal(world), false, null)) break;
        guard += 1;
      }
    }
    // One region back, through the changed pass, then a few steps further
    // in so the rubble and the hunters are on screen.
    if (state.objectiveDone && !state.over) {
      pilotToRegion(world, targetRegion - 1, false);
      guard = 0;
      while (guard < 25 && !state.over) {
        const r = world.region();
        const foeVisible = r.enemies.some((e) => e.hp > 0 && r.visible[e.y * MAP_W + e.x] === 1);
        if (foeVisible) break;
        if (!pilotTurn(world, upStairsGoal(world), false, 'up')) break;
        guard += 1;
      }
    }
    return { screen: state.over ? SCREEN_OVER : SCREEN_PLAY, best: '' };
  }

  // end: a reckless run — chase everything, heal nothing — until the mountain wins.
  // Ranged foes are not chased (they kite forever): stand ground and let
  // their spit and knives do the work. When a region is empty of foes, walk
  // on — down, or back up from the summit. If nothing has happened for a
  // long while (a foe that cannot reach us, across a chasm), move on to a
  // new fight instead of waiting forever.
  let guard = 0;
  let lastHp = world.player.hp;
  let lastKills = state.kills;
  let stall = 0;
  while (!state.over && guard < 8000) {
    const foe = nearestEnemy(world);
    if (foe) {
      if ((foe.ai === 'skirmish' || foe.ai === 'thrower') && cheb(foe.x, foe.y, world.player.x, world.player.y) > 1) {
        world.step({ wait: true });
      } else {
        const goal = (x, y) => cheb(x, y, foe.x, foe.y) <= 1;
        if (!pilotTurn(world, goal, true, null)) break;
      }
    } else if (state.region < 8) {
      if (!pilotTurn(world, stairsGoal(world), true, 'down')) break;
    } else if (!pilotTurn(world, upStairsGoal(world), true, 'up')) {
      break;
    }
    if (world.player.hp === lastHp && state.kills === lastKills) stall += 1;
    else { stall = 0; lastHp = world.player.hp; lastKills = state.kills; }
    if (stall > 120) {
      stall = 0;
      lastHp = world.player.hp;
      lastKills = state.kills;
      if (state.region < 8) pilotToRegion(world, state.region + 1, true);
      else pilotToRegion(world, state.region - 1, true);
    }
    guard += 1;
  }
  return { screen: state.over ? SCREEN_OVER : SCREEN_PLAY, best: '' };
}
