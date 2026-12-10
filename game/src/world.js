// The game's rules and state, with no drawing and no browser in it: nine seeded
// regions, the quest and its true clue, gear-gated terrain, five enemy minds,
// traps, thrown stones, smoke, and the pass that changes once the quest is done.
// step() advances one keyboard turn and returns what happened as bit flags.
import {
  ENEMIES, ITEMS, MAP_H, MAP_W, PLAYER_ATK, PLAYER_ATK_JITTER, PLAYER_MAX_HP,
  QUESTS, REGIONS, TILE_GLYPH, T_CHASM, T_FLOOR, T_GRASS, T_RUBBLE, T_WALL,
  T_WATER, VISION_DARK, VISION_LIT, VISION_TORCH,
} from './config.js';

export const EVENT_NONE = 0;
export const EVENT_HIT = 1;      // the player was hurt
export const EVENT_KILL = 2;     // the player killed something
export const EVENT_PICKUP = 4;
export const EVENT_QUEST = 8;    // the quest objective is done
export const EVENT_DEAD = 16;
export const EVENT_WIN = 32;
export const EVENT_REGION = 64;  // the player changed region
export const EVENT_CLUE = 128;

const DIRS = [
  { dx: 0, dy: -1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 },
  { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }, { dx: 1, dy: 1 },
];

function idx(x, y) { return y * MAP_W + x; }
function inBounds(x, y) { return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H; }
function cheb(ax, ay, bx, by) { return Math.max(Math.abs(ax - bx), Math.abs(ay - by)); }
function manhattan(ax, ay, bx, by) { return Math.abs(ax - bx) + Math.abs(ay - by); }

// Bresenham line of sight: true when no wall or rubble stands between two tiles.
function los(grid, x0, y0, x1, y1) {
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  for (let guard = 0; guard < 200; guard += 1) {
    if (x === x1 && y === y1) return true;
    if (!(x === x0 && y === y0)) {
      const t = grid[idx(x, y)];
      if (t === T_WALL || t === T_RUBBLE) return false;
    }
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return false;
}

export function createWorld(random) {
  const seed = Math.floor(random() * 4294967296);
  // Re-seed from the drawn seed so the world is a pure function of it.
  let a = seed | 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const rint = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

  const quest = QUESTS[Math.floor(rng() * QUESTS.length)];
  const targetRegion = 7 + Math.floor(rng() * 2); // region 8 or 9 (0-based 7/8)
  const needGear = quest.id === 'curse' ? 'rope' : 'torch';
  const gearRegion = needGear === 'rope' ? 3 : 2; // rope in region 4, torch in region 3
  const clueText = `CLUE: "${quest.target} waits in Region ${targetRegion + 1}, ${REGIONS[targetRegion].name}. ` +
    `Bring ${quest.clueGear} — ${quest.clueGearWhy}."`;

  const state = {
    seed,
    quest,
    targetRegion,
    needGear,
    gearRegion,
    clueText,
    clueFound: false,
    objectiveDone: false,
    changed: false,
    over: false,
    won: false,
    cause: '',
    turns: 0,
    kills: 0,
    itemsUsed: 0,
    region: 0,
    visited: new Set([0]),
    regions: [],
    log: [],
  };

  const player = {
    x: 0, y: 0, hp: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP,
    torch: false, rope: false, herbs: 2, stones: 6, snares: 2, smokes: 1,
    face: { dx: 0, dy: 1 }, slowed: false,
  };
  state.player = player;

  function log(msg) {
    state.log.push(msg);
    if (state.log.length > 40) state.log.shift();
  }

  // ---- region generation -------------------------------------------------
  function carveRoom(grid, x, y, w, h) {
    for (let yy = y; yy < y + h; yy += 1) {
      for (let xx = x; xx < x + w; xx += 1) {
        if (inBounds(xx, yy)) grid[idx(xx, yy)] = T_FLOOR;
      }
    }
  }

  function carveCorridor(grid, x0, y0, x1, y1) {
    let x = x0;
    let y = y0;
    while (x !== x1) {
      if (inBounds(x, y) && (grid[idx(x, y)] === T_WALL || grid[idx(x, y)] === T_RUBBLE)) grid[idx(x, y)] = T_FLOOR;
      x += x1 > x ? 1 : -1;
    }
    while (y !== y1) {
      if (inBounds(x, y) && (grid[idx(x, y)] === T_WALL || grid[idx(x, y)] === T_RUBBLE)) grid[idx(x, y)] = T_FLOOR;
      y += y1 > y ? 1 : -1;
    }
    if (inBounds(x, y) && (grid[idx(x, y)] === T_WALL || grid[idx(x, y)] === T_RUBBLE)) grid[idx(x, y)] = T_FLOOR;
  }

  // Flood fill from (sx, sy) over every tile that can ever be walked
  // (walls and rubble block; water, grass and chasm count as walkable — a
  // rope crosses a chasm). Returns the set of reached tile indexes.
  function flood(grid, sx, sy) {
    const reached = new Set([idx(sx, sy)]);
    const queue = [{ x: sx, y: sy }];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const d of DIRS) {
        const nx = cur.x + d.dx;
        const ny = cur.y + d.dy;
        if (!inBounds(nx, ny)) continue;
        const k = idx(nx, ny);
        if (reached.has(k)) continue;
        const t = grid[k];
        if (t === T_WALL || t === T_RUBBLE) continue;
        reached.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
    return reached;
  }

  // A rubble tile dropped on a one-wide corridor can cut a region in two, so
  // after any rubble is placed, clear rubble until every walkable tile is
  // reachable from the stairs again. (Carving the detour first, then clearing
  // what still blocks it.)
  function repairConnectivity(grid, sx, sy) {
    for (let guard = 0; guard < 60; guard += 1) {
      const reached = flood(grid, sx, sy);
      let missing = false;
      // Rubble is impassable by design and never "reached" — only count
      // tiles that should be walkable. (Counting rubble here made the
      // repair clear every rubble tile in the region.)
      for (let i = 0; i < grid.length; i += 1) {
        if (grid[i] !== T_WALL && grid[i] !== T_RUBBLE && !reached.has(i)) { missing = true; break; }
      }
      if (!missing) return;
      let fixed = false;
      for (let i = 0; i < grid.length && !fixed; i += 1) {
        if (grid[i] !== T_RUBBLE) continue;
        const x = i % MAP_W;
        const y = Math.floor(i / MAP_W);
        for (const d of DIRS) {
          const nx = x + d.dx;
          const ny = y + d.dy;
          if (inBounds(nx, ny) && reached.has(idx(nx, ny))) {
            grid[i] = T_FLOOR;
            fixed = true;
            break;
          }
        }
      }
      if (!fixed) {
        // Nothing to clear: carve a fresh cut to the first stranded tile.
        for (let i = 0; i < grid.length; i += 1) {
          if (grid[i] !== T_WALL && !reached.has(i)) {
            carveCorridor(grid, sx, sy, i % MAP_W, Math.floor(i / MAP_W));
            break;
          }
        }
      }
    }
  }

  function randomFloorTile(grid) {
    for (let guard = 0; guard < 400; guard += 1) {
      const x = rint(1, MAP_W - 2);
      const y = rint(1, MAP_H - 2);
      if (grid[idx(x, y)] === T_FLOOR) return { x, y };
    }
    return { x: 2, y: 2 };
  }

  function genRegion(i) {
    const def = REGIONS[i];
    const grid = new Uint8Array(MAP_W * MAP_H); // all wall
    const rooms = [];
    const roomCount = rint(5, 8);
    for (let r = 0; r < roomCount; r += 1) {
      const w = rint(5, 11);
      const h = rint(4, 7);
      const x = rint(1, MAP_W - w - 2);
      const y = rint(1, MAP_H - h - 2);
      carveRoom(grid, x, y, w, h);
      rooms.push({ x, y, w, h, cx: x + Math.floor(w / 2), cy: y + Math.floor(h / 2) });
    }
    for (let r = 1; r < rooms.length; r += 1) {
      carveCorridor(grid, rooms[r - 1].cx, rooms[r - 1].cy, rooms[r].cx, rooms[r].cy);
    }
    // Theme dressing.
    if (def.theme === 'forest') {
      for (let n = 0; n < 60; n += 1) {
        const p = randomFloorTile(grid);
        grid[idx(p.x, p.y)] = T_GRASS;
      }
    }
    if (def.water) {
      for (let n = 0; n < 26; n += 1) {
        const p = randomFloorTile(grid);
        grid[idx(p.x, p.y)] = T_WATER;
        if (rng() < 0.6) {
          const q = { x: p.x + (rng() < 0.5 ? 1 : -1), y: p.y };
          if (inBounds(q.x, q.y) && grid[idx(q.x, q.y)] === T_FLOOR) grid[idx(q.x, q.y)] = T_WATER;
        }
      }
    }
    if (def.chasm) {
      // A jagged crack across the middle: only a rope lets you step over it.
      let x = rint(8, MAP_W - 10);
      for (let y = 1; y < MAP_H - 1; y += 1) {
        if (grid[idx(x, y)] === T_FLOOR) grid[idx(x, y)] = T_CHASM;
        x += pick([-1, 0, 0, 1]);
        x = Math.max(2, Math.min(MAP_W - 3, x));
      }
    }
    if (def.theme === 'scree' || def.theme === 'quarry') {
      for (let n = 0; n < 14; n += 1) {
        const p = randomFloorTile(grid);
        grid[idx(p.x, p.y)] = T_RUBBLE;
      }
    }

    const region = {
      index: i, def, grid, rooms,
      up: null, down: null, items: [], enemies: [], traps: [],
      seen: new Uint8Array(MAP_W * MAP_H),
      visible: new Uint8Array(MAP_W * MAP_H),
    };
    // Stairs: up-stair in the first room, down-stair in the last room.
    const upRoom = rooms[0];
    const downRoom = rooms[rooms.length - 1];
    region.up = { x: upRoom.cx, y: upRoom.cy };
    region.down = { x: downRoom.cx, y: downRoom.cy };
    repairConnectivity(grid, region.up.x, region.up.y);
    return region;
  }

  function placeItem(region, kind, x, y) {
    region.items.push({ kind, x, y });
  }

  function spawnEnemy(region, kind, x, y) {
    const def = ENEMIES[kind];
    region.enemies.push({
      kind, glyph: def.glyph, color: def.color, name: def.name,
      hp: def.hp, maxHp: def.hp, dmg: def.dmg, ai: def.ai,
      x, y, cooldown: 0, slowTurn: false, blind: 0, snared: 0, moved: false,
    });
  }

  function enemyKindsFor(i) {
    if (i === 0) return ['wolf', 'wolf'];
    if (i === 1) return ['wolf', 'wolf', 'snake'];
    if (i === 2) return ['wolf', 'snake', 'bandit'];
    if (i === 3) return ['snake', 'bandit', 'wolf'];
    if (i === 4) return ['wisp', 'wisp', 'snake', 'bandit'];
    if (i === 5) return ['bandit', 'troll', 'snake'];
    if (i === 6) return ['wolf', 'troll', 'wisp'];
    if (i === 7) return ['bandit', 'troll', 'snake', 'wisp'];
    return ['troll', 'bandit', 'snake', 'wolf'];
  }

  for (let i = 0; i < 9; i += 1) {
    const region = genRegion(i);
    // Enemies, kept clear of the stairs.
    for (const kind of enemyKindsFor(i)) {
      const p = randomFloorTile(region.grid);
      if (cheb(p.x, p.y, region.up.x, region.up.y) < 3 || cheb(p.x, p.y, region.down.x, region.down.y) < 3) continue;
      spawnEnemy(region, kind, p.x, p.y);
    }
    // Consumables scattered through the pass.
    const drops = ['herb', 'stone', 'stone', 'snare', 'smoke', 'herb'];
    for (const kind of drops) {
      if (rng() < 0.75) {
        const p = randomFloorTile(region.grid);
        placeItem(region, kind, p.x, p.y);
      }
    }
    state.regions.push(region);
  }

  // The clue-stone waits in region 2; a torch in region 3 and a rope in
  // region 4 are always there to find (the dark and the chasms demand them);
  // the target (relic / shrine / beast) in the target region.
  {
    const r2 = state.regions[1];
    const p = randomFloorTile(r2.grid);
    placeItem(r2, 'clue', p.x, p.y);
    const r3 = state.regions[2];
    const g = randomFloorTile(r3.grid);
    placeItem(r3, 'torch', g.x, g.y);
    const r4 = state.regions[3];
    const h = randomFloorTile(r4.grid);
    placeItem(r4, 'rope', h.x, h.y);
    const rt = state.regions[targetRegion];
    if (quest.id === 'relic') {
      const t = randomFloorTile(rt.grid);
      placeItem(rt, 'relic', t.x, t.y);
    } else if (quest.id === 'curse') {
      const t = randomFloorTile(rt.grid);
      rt.shrine = { x: t.x, y: t.y };
    } else {
      const t = randomFloorTile(rt.grid);
      spawnEnemy(rt, 'beast', t.x, t.y);
    }
  }

  // Player starts on region 1's up-stair (the trailhead).
  player.x = state.regions[0].up.x;
  player.y = state.regions[0].up.y;

  // ---- helpers -----------------------------------------------------------
  function region() { return state.regions[state.region]; }

  function tileAt(x, y) {
    if (!inBounds(x, y)) return T_WALL;
    return region().grid[idx(x, y)];
  }

  function enemyAt(x, y) {
    return region().enemies.find((e) => e.x === x && e.y === y && e.hp > 0) ?? null;
  }

  function itemAt(x, y) {
    return region().items.find((it) => it.x === x && it.y === y) ?? null;
  }

  function trapAt(x, y) {
    return region().traps.find((t) => t.x === x && t.y === y) ?? null;
  }

  function visionRadius() {
    const dark = region().def.dark;
    if (player.torch) return VISION_TORCH;
    if (dark) return VISION_DARK;
    return VISION_LIT;
  }

  function computeVision() {
    const r = region();
    const radius = visionRadius();
    r.visible.fill(0);
    for (let y = 0; y < MAP_H; y += 1) {
      for (let x = 0; x < MAP_W; x += 1) {
        if (cheb(x, y, player.x, player.y) > radius) continue;
        if (los(r.grid, player.x, player.y, x, y)) {
          r.visible[idx(x, y)] = 1;
          r.seen[idx(x, y)] = 1;
        }
      }
    }
  }

  function walkable(x, y, forEnemy) {
    if (!inBounds(x, y)) return false;
    const t = tileAt(x, y);
    if (t === T_WALL || t === T_RUBBLE) return false;
    if (t === T_CHASM && (!forEnemy && !player.rope)) return false;
    if (t === T_CHASM && forEnemy) return false;
    if (enemyAt(x, y)) return false;
    if (!forEnemy && x === player.x && y === player.y) return false;
    return true;
  }

  function hurtPlayer(dmg, source) {
    player.hp -= dmg;
    log(`The ${source} hits you for ${dmg}. (${player.hp}/${player.maxHp} HP)`);
    if (player.hp <= 0) {
      player.hp = 0;
      state.over = true;
      state.cause = source;
      log(`You die to ${source}. The mountain keeps you.`);
      return EVENT_HIT | EVENT_DEAD;
    }
    return EVENT_HIT;
  }

  function damageEnemy(e, dmg) {
    e.hp -= dmg;
    if (e.hp <= 0) {
      e.hp = 0;
      state.kills += 1;
      log(`You kill the ${e.name}.`);
      if (e.kind === 'beast' && quest.id === 'beast' && !state.objectiveDone) {
        completeObjective();
        return EVENT_KILL | EVENT_QUEST;
      }
      return EVENT_KILL;
    }
    log(`You hit the ${e.name} for ${dmg}. (${e.hp}/${e.maxHp})`);
    return EVENT_NONE;
  }

  function completeObjective() {
    state.objectiveDone = true;
    log(quest.doneLine);
    changeThePass();
  }

  // The pass changes behind you: rockfalls block old corridors, a new cut
  // opens, and hungry things migrate into the regions you already crossed.
  function changeThePass() {
    state.changed = true;
    for (let i = 0; i < 8; i += 1) {
      const r = state.regions[i];
      // Rockfall: first cut a detour around the old way, then drop rubble
      // ON the old corridor itself, so the way back is visibly blocked and
      // the map stays connected through the new cut.
      const midX = Math.floor((r.up.x + r.down.x) / 2);
      const midY = Math.floor((r.up.y + r.down.y) / 2);
      const detours = [
        { x: midX, y: midY + 6 }, { x: midX, y: midY - 6 },
        { x: midX + 6, y: midY }, { x: midX - 6, y: midY },
      ];
      const way = detours.find((p) => p.x >= 2 && p.x < MAP_W - 2 && p.y >= 2 && p.y < MAP_H - 2) ?? { x: midX, y: midY };
      carveCorridor(r.grid, r.up.x, r.up.y, way.x, way.y);
      carveCorridor(r.grid, way.x, way.y, r.down.x, r.down.y);
      // The old corridor runs along y=up.y, then down x=down.x: block it.
      const oldWay = [
        { x: Math.floor((r.up.x * 2 + r.down.x) / 3), y: r.up.y },
        { x: Math.floor((r.up.x + r.down.x * 2) / 3), y: r.up.y },
        { x: r.down.x, y: Math.floor((r.up.y + r.down.y) / 2) },
      ];
      for (const p of oldWay) {
        if (inBounds(p.x, p.y) && r.grid[idx(p.x, p.y)] === T_FLOOR) r.grid[idx(p.x, p.y)] = T_RUBBLE;
      }
      repairConnectivity(r.grid, r.up.x, r.up.y);
      // Migrants: something new hunts the way back.
      const kinds = ['wolf', 'snake', 'bandit'];
      const p = randomFloorTile(r.grid);
      spawnEnemy(r, pick(kinds), p.x, p.y);
      // One region's water rises / a shortcut opens.
      if (i === 3) {
        for (let n = 0; n < 10; n += 1) {
          const p2 = randomFloorTile(r.grid);
          r.grid[idx(p2.x, p2.y)] = T_WATER;
        }
      }
    }
    log('ROCKFALL! The old corridors are blocked — find a new way back.');
  }

  function pickup() {
    const it = itemAt(player.x, player.y);
    if (!it) return EVENT_NONE;
    region().items = region().items.filter((i) => i !== it);
    let events = EVENT_PICKUP;
    switch (it.kind) {
      case 'torch': player.torch = true; log('You take the TORCH. Its light pushes the dark back.'); break;
      case 'rope': player.rope = true; log('You take the CLIMBING ROPE. Chasms can be crossed now.'); break;
      case 'herb': player.herbs += 1; log('You pocket a mountain herb. (h to drink)'); break;
      case 'stone': player.stones += 2; log('You gather throwing stones. (t to throw)'); break;
      case 'snare': player.snares += 1; log('You take a snare trap. (x to set)'); break;
      case 'smoke': player.smokes += 1; log('You take a smoke bomb. (b to throw)'); break;
      case 'clue':
        state.clueFound = true;
        log(state.clueText);
        events |= EVENT_CLUE;
        break;
      case 'relic':
        log('You lift the SUNKEN RELIC. It is warm as a coal.');
        completeObjective();
        events |= EVENT_QUEST;
        break;
      default: break;
    }
    return events;
  }

  function useStairs() {
    const r = region();
    if (player.x === r.down.x && player.y === r.down.y && state.region < 8) {
      state.region += 1;
      state.visited.add(state.region);
      const next = region();
      player.x = next.up.x;
      player.y = next.up.y;
      log(`Region ${state.region + 1}: ${next.def.name}.`);
      computeVision();
      return EVENT_REGION;
    }
    if (player.x === r.up.x && player.y === r.up.y && state.region > 0) {
      state.region -= 1;
      state.visited.add(state.region);
      const prev = region();
      player.x = prev.down.x;
      player.y = prev.down.y;
      log(`Back to Region ${state.region + 1}: ${prev.def.name}.`);
      if (state.changed) log('The pass has changed: rubble blocks the old way.');
      computeVision();
      return EVENT_REGION;
    }
    if (player.x === r.up.x && player.y === r.up.y && state.region === 0) {
      if (state.objectiveDone) {
        state.over = true;
        state.won = true;
        log('You step out of the pass, alive, quest done. The mountain releases you.');
        return EVENT_WIN;
      }
      log('The trailhead. The mountain still calls — the quest is unfinished.');
      return EVENT_NONE;
    }
    return EVENT_NONE;
  }

  // ---- enemy minds ---------------------------------------------------------
  // Greedy step that shortens the distance, preferring dry floor.
  function greedyStepToward(e, tx, ty) {
    let best = null;
    let bestScore = Infinity;
    for (const d of DIRS) {
      const nx = e.x + d.dx;
      const ny = e.y + d.dy;
      if (!walkable(nx, ny, true)) continue;
      if (nx === player.x && ny === player.y) continue;
      let score = manhattan(nx, ny, tx, ty);
      if (tileAt(nx, ny) === T_WATER) score += 2;
      if (score < bestScore) { bestScore = score; best = d; }
    }
    if (best) { e.x += best.dx; e.y += best.dy; return true; }
    return false;
  }

  // A real path to the player: greedy steps stall at wall corners, so hunters
  // walk a BFS path to a tile next to the player instead. Deterministic: the
  // neighbour order is fixed.
  function bfsEnemyStep(e, tx, ty) {
    const key = (x, y) => y * MAP_W + x;
    const prev = new Map();
    const seen = new Set([key(e.x, e.y)]);
    const queue = [{ x: e.x, y: e.y }];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cheb(cur.x, cur.y, tx, ty) <= 1 && !(cur.x === e.x && cur.y === e.y)) {
        let node = cur;
        let step = null;
        while (prev.has(key(node.x, node.y))) {
          step = { dx: node.x - prev.get(key(node.x, node.y)).x, dy: node.y - prev.get(key(node.x, node.y)).y };
          node = prev.get(key(node.x, node.y));
        }
        return step;
      }
      for (const d of DIRS) {
        const nx = cur.x + d.dx;
        const ny = cur.y + d.dy;
        if (!inBounds(nx, ny) || seen.has(key(nx, ny))) continue;
        const t = tileAt(nx, ny);
        if (t === T_WALL || t === T_RUBBLE || t === T_CHASM) continue;
        if (enemyAt(nx, ny)) continue;
        if (nx === player.x && ny === player.y) continue;
        seen.add(key(nx, ny));
        prev.set(key(nx, ny), cur);
        queue.push({ x: nx, y: ny });
      }
    }
    return null;
  }

  function stepToward(e, tx, ty) {
    const step = bfsEnemyStep(e, tx, ty);
    if (step) { e.x += step.dx; e.y += step.dy; return true; }
    return greedyStepToward(e, tx, ty);
  }

  function stepAway(e, tx, ty) {
    let best = null;
    let bestScore = -Infinity;
    for (const d of DIRS) {
      const nx = e.x + d.dx;
      const ny = e.y + d.dy;
      if (!walkable(nx, ny, true)) continue;
      if (nx === player.x && ny === player.y) continue;
      const score = manhattan(nx, ny, tx, ty);
      if (score > bestScore) { bestScore = score; best = d; }
    }
    if (best) { e.x += best.dx; e.y += best.dy; return true; }
    return false;
  }

  function enemyAct(e) {
    if (e.hp <= 0) return EVENT_NONE;
    if (e.snared > 0) { e.snared -= 1; return EVENT_NONE; }
    if (e.blind > 0) {
      e.blind -= 1;
      // Blinded things wander.
      const d = pick(DIRS);
      if (walkable(e.x + d.dx, e.y + d.dy, true) && !(e.x + d.dx === player.x && e.y + d.dy === player.y)) {
        e.x += d.dx; e.y += d.dy;
      }
      return EVENT_NONE;
    }
    const dist = cheb(e.x, e.y, player.x, player.y);
    const waterSlow = tileAt(e.x, e.y) === T_WATER;
    if (waterSlow && e.slowTurn) { e.slowTurn = false; return EVENT_NONE; }
    if (waterSlow) e.slowTurn = true;

    switch (e.ai) {
      case 'chase': {
        if (dist <= 1) return hurtPlayer(e.dmg, e.name);
        // Closing in costs the turn: the player gets a beat to react, which
        // is what makes kiting and choke points work.
        stepToward(e, player.x, player.y);
        return EVENT_NONE;
      }
      case 'skirmish': {
        if (e.cooldown > 0) e.cooldown -= 1;
        if (dist <= 1) return hurtPlayer(e.dmg, e.name); // cornered, it bites
        if (dist <= 5 && dist >= 2 && los(region().grid, e.x, e.y, player.x, player.y) && e.cooldown === 0) {
          e.cooldown = ENEMIES.snake.cooldown;
          log(`The spitting snake spits venom at you!`);
          return hurtPlayer(e.dmg, 'snake venom');
        }
        if (dist < 3) stepAway(e, player.x, player.y);
        else stepToward(e, player.x, player.y); // close in until it has a shot
        return EVENT_NONE;
      }
      case 'thrower': {
        if (e.cooldown > 0) e.cooldown -= 1;
        if (dist <= 1) {
          // Cornered: it backs off instead of brawling.
          if (rng() < 0.6) { stepAway(e, player.x, player.y); return EVENT_NONE; }
          return hurtPlayer(e.dmg, e.name);
        }
        if (dist <= 4 && los(region().grid, e.x, e.y, player.x, player.y) && e.cooldown === 0) {
          e.cooldown = ENEMIES.bandit.cooldown;
          log(`The pass bandit hurls a knife!`);
          return hurtPlayer(e.dmg, 'a thrown knife');
        }
        if (dist > 1) stepToward(e, player.x, player.y); // close in for a throw
        return EVENT_NONE;
      }
      case 'slow': {
        // Stone trolls move every other turn — kite them.
        e.moved = !e.moved;
        if (!e.moved) return EVENT_NONE;
        if (dist <= 1) return hurtPlayer(e.dmg, e.name);
        stepToward(e, player.x, player.y);
        return EVENT_NONE;
      }
      case 'drift': {
        if (player.torch && dist <= 2) { stepAway(e, player.x, player.y); return EVENT_NONE; }
        if (dist <= 1) return hurtPlayer(e.dmg, e.name);
        const d = pick(DIRS);
        if (walkable(e.x + d.dx, e.y + d.dy, true) && !(e.x + d.dx === player.x && e.y + d.dy === player.y)) {
          e.x += d.dx; e.y += d.dy;
        }
        return EVENT_NONE;
      }
      case 'beast': {
        if (dist <= 1) return hurtPlayer(e.dmg, e.name);
        stepToward(e, player.x, player.y);
        return EVENT_NONE;
      }
      default: return EVENT_NONE;
    }
  }

  function enemiesAct() {
    let events = EVENT_NONE;
    for (const e of region().enemies) {
      if (state.over) break;
      events |= enemyAct(e);
      // Snares trigger when something steps on one.
      const t = trapAt(e.x, e.y);
      if (t && e.hp > 0) {
        region().traps = region().traps.filter((x) => x !== t);
        e.hp -= 4;
        e.snared = 2;
        log(`A snare snaps shut on the ${e.name}! (-4, held fast)`);
        if (e.hp <= 0) {
          e.hp = 0;
          state.kills += 1;
          events |= EVENT_KILL;
          log(`The snare kills the ${e.name}.`);
          if (e.kind === 'beast' && quest.id === 'beast' && !state.objectiveDone) {
            completeObjective();
            events |= EVENT_QUEST;
          }
        }
      }
    }
    return events;
  }

  // ---- the turn ------------------------------------------------------------
  function throwStone(dx, dy) {
    if (player.stones <= 0) { log('No stones left.'); return EVENT_NONE; }
    player.stones -= 1;
    state.itemsUsed += 1;
    let x = player.x;
    let y = player.y;
    for (let stepN = 0; stepN < 6; stepN += 1) {
      x += dx; y += dy;
      if (!inBounds(x, y)) { log('The stone sails into the dark.'); return EVENT_NONE; }
      const t = tileAt(x, y);
      if (t === T_WALL || t === T_RUBBLE) { log('The stone clatters off the rock.'); return EVENT_NONE; }
      const e = enemyAt(x, y);
      if (e) {
        log(`Your stone strikes the ${e.name}!`);
        return damageEnemy(e, 2);
      }
    }
    log('The stone sails into the dark.');
    return EVENT_NONE;
  }

  function setSnare() {
    if (player.snares <= 0) { log('No snares left.'); return EVENT_NONE; }
    const x = player.x + player.face.dx;
    const y = player.y + player.face.dy;
    if (!inBounds(x, y) || tileAt(x, y) !== T_FLOOR || enemyAt(x, y) || trapAt(x, y)) {
      log('No room for a snare there.');
      return EVENT_NONE;
    }
    player.snares -= 1;
    state.itemsUsed += 1;
    region().traps.push({ x, y });
    log('You set a snare. Something will regret this corridor.');
    return EVENT_NONE;
  }

  function drinkHerb() {
    if (player.herbs <= 0) { log('No herbs left.'); return EVENT_NONE; }
    if (player.hp >= player.maxHp) { log('You are already hale.'); return EVENT_NONE; }
    player.herbs -= 1;
    state.itemsUsed += 1;
    player.hp = Math.min(player.maxHp, player.hp + 8);
    log(`You chew a mountain herb. (+8 HP, now ${player.hp}/${player.maxHp})`);
    return EVENT_NONE;
  }

  function throwSmoke() {
    if (player.smokes <= 0) { log('No smoke bombs left.'); return EVENT_NONE; }
    player.smokes -= 1;
    state.itemsUsed += 1;
    let caught = 0;
    for (const e of region().enemies) {
      if (e.hp > 0 && cheb(e.x, e.y, player.x, player.y) <= 3) { e.blind = 3; caught += 1; }
    }
    log(caught > 0 ? `Smoke blooms! ${caught} foe(s) blinded — run or strike.` : 'Smoke blooms, but nothing is near.');
    return EVENT_NONE;
  }

  function breakCurse() {
    const r = region();
    if (quest.id !== 'curse' || state.objectiveDone) return EVENT_NONE;
    if (!r.shrine || cheb(player.x, player.y, r.shrine.x, r.shrine.y) > 1) {
      log('Nothing here answers that. (Stand by the old shrine and press c.)');
      return EVENT_NONE;
    }
    completeObjective();
    return EVENT_QUEST;
  }

  /**
   * One keyboard turn. `action` is { move: {dx,dy} } | { wait: true } |
   * { throw: {dx,dy} } | { snare: true } | { herb: true } | { smoke: true } |
   * { curse: true }. Returns EVENT_* flags.
   */
  function step(action) {
    if (state.over) return EVENT_NONE;
    state.turns += 1;
    let events = EVENT_NONE;

    if (action.wait) {
      log('You wait, listening to the mountain.');
    } else if (action.throw) {
      events |= throwStone(action.throw.dx, action.throw.dy);
    } else if (action.snare) {
      events |= setSnare();
    } else if (action.herb) {
      events |= drinkHerb();
    } else if (action.smoke) {
      events |= throwSmoke();
    } else if (action.curse) {
      events |= breakCurse();
    } else if (action.move) {
      const { dx, dy } = action.move;
      player.face = { dx, dy };
      const nx = player.x + dx;
      const ny = player.y + dy;
      const foe = inBounds(nx, ny) ? enemyAt(nx, ny) : null;
      if (foe) {
        const dmg = PLAYER_ATK + Math.floor(rng() * (PLAYER_ATK_JITTER + 1));
        events |= damageEnemy(foe, dmg);
      } else if (walkable(nx, ny, false)) {
        player.x = nx;
        player.y = ny;
        if (tileAt(nx, ny) === T_WATER) log('Cold water tugs at your boots. (Water slows everything.)');
        events |= pickup();
        events |= useStairs();
      } else if (tileAt(nx, ny) === T_CHASM) {
        log('A chasm yawns before you. (A climbing rope would let you cross.)');
      } else {
        log('Rock. The mountain does not move.');
      }
    }

    if (!state.over) events |= enemiesAct();
    computeVision();
    return events;
  }

  function reset() {
    // A fresh world from the same seed is a fresh createWorld; reset is only
    // used by the shot stager on a brand-new world, so it is a no-op here.
  }

  log(`Seed ${seed}. Quest: ${quest.name} — ${quest.goal}.`);
  log('Find the carved clue-stone (?) in Region 2. It tells the truth.');
  computeVision();

  return { state, player, step, computeVision, region, tileAt, enemyAt, itemAt, trapAt, visionRadius, reset, log };
}

export { TILE_GLYPH };
