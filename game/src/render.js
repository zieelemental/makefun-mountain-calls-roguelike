// Drawing only: the world's state and the current screen in, pixels out. The
// 96x36 ASCII grid is painted cell by cell on a 1280x720 canvas: map on the
// left, a quest/gear panel on the right, a message log along the bottom.
import {
  COLS, FONT, ITEMS, LOG_LINES, LOG_Y, MAP_H, MAP_W, MAP_X, MAP_Y, PALETTE,
  REGIONS, ROWS, SIDE_W, SIDE_X, TILE_GLYPH, T_CHASM, T_FLOOR, T_GRASS,
  T_RUBBLE, T_WALL, T_WATER, VISION_TORCH,
} from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_HELP = 'help';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const cw = canvas.width / COLS;
  const ch = canvas.height / ROWS;

  function cell(x, y, glyph, color, bold) {
    context.font = `${bold ? 'bold ' : ''}15px ${FONT}`;
    context.fillStyle = color;
    context.textAlign = 'left';
    context.textBaseline = 'top';
    context.fillText(glyph, x * cw + 2, y * ch + 2);
  }

  function text(value, x, y, color, bold, align) {
    context.font = `${bold ? 'bold ' : ''}15px ${FONT}`;
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.textBaseline = 'top';
    context.fillText(value, x * cw + 2, y * ch + 2);
  }

  function fillRectCells(x, y, w, h, color) {
    context.fillStyle = color;
    context.fillRect(x * cw, y * ch, w * cw, h * ch);
  }

  function hline(y, x0, x1, color) {
    context.fillStyle = color;
    context.fillRect(x0 * cw, y * ch + ch / 2 - 0.5, (x1 - x0) * cw, 1);
  }

  function wrap(value, width) {
    const words = value.split(' ');
    const lines = [''];
    for (const word of words) {
      if ((lines[lines.length - 1] + ' ' + word).trim().length > width) lines.push(word);
      else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + word).trim();
    }
    return lines;
  }

  function panelTitle(x, y, title) {
    text(title, x, y, PALETTE.accent, true);
    hline(y + 1, x, x + SIDE_W, PALETTE.border);
    return y + 2;
  }

  function drawMap(world) {
    const { state, player } = world;
    const r = world.region();
    for (let y = 0; y < MAP_H; y += 1) {
      for (let x = 0; x < MAP_W; x += 1) {
        const i = y * MAP_W + x;
        const seen = r.seen[i] === 1;
        const vis = r.visible[i] === 1;
        const t = r.grid[i];
        // Unexplored walls show as the faintest outline, so the dungeon's
        // shape reads at a glance even where the player has never been.
        if (!seen) {
          if (t === T_WALL) cell(MAP_X + x, MAP_Y + y, '#', '#1c212c');
          continue;
        }
        let glyph = TILE_GLYPH[t];
        let color = PALETTE.floorSeen;
        if (t === T_WALL) color = vis ? PALETTE.wall : PALETTE.wallSeen;
        else if (t === T_FLOOR) color = vis ? PALETTE.floor : PALETTE.floorSeen;
        else if (t === T_GRASS) color = vis ? PALETTE.grass : PALETTE.grassSeen;
        else if (t === T_WATER) color = vis ? PALETTE.water : PALETTE.waterSeen;
        else if (t === T_CHASM) color = vis ? PALETTE.chasm : PALETTE.chasmSeen;
        else if (t === T_RUBBLE) color = vis ? PALETTE.rubble : PALETTE.dim;
        cell(MAP_X + x, MAP_Y + y, glyph, color);
      }
    }
    // Stairs, shrine, traps, items, enemies, player — only where visible.
    const drawIfVisible = (x, y, glyph, color, bold) => {
      if (r.visible[y * MAP_W + x] === 1) cell(MAP_X + x, MAP_Y + y, glyph, color, bold);
    };
    drawIfVisible(r.up.x, r.up.y, '<', PALETTE.stairs, true);
    if (state.region < 8) drawIfVisible(r.down.x, r.down.y, '>', PALETTE.stairs, true);
    if (r.shrine) drawIfVisible(r.shrine.x, r.shrine.y, 'A', PALETTE.cyan, true);
    for (const t of r.traps) drawIfVisible(t.x, t.y, '^', '#f97316', true);
    for (const it of r.items) {
      const def = ITEMS[it.kind];
      drawIfVisible(it.x, it.y, def.glyph, def.color, true);
    }
    for (const e of r.enemies) {
      if (e.hp > 0) drawIfVisible(e.x, e.y, e.glyph, e.color, true);
    }
    cell(MAP_X + player.x, MAP_Y + player.y, '@', PALETTE.player, true);
  }

  function drawSidebar(world) {
    const { state, player } = world;
    const r = world.region();
    let y = 1;
    y = panelTitle(SIDE_X, y, 'THE PASS');
    text(`Seed ${state.seed}`, SIDE_X, y, PALETTE.text); y += 1;
    text(`Region ${state.region + 1}/9: ${r.def.name}`, SIDE_X, y, PALETTE.text); y += 1;
    // Minimap: nine regions in a row, current bracketed, changed ones marked.
    let mini = '';
    for (let i = 0; i < 9; i += 1) {
      const visited = state.visited.has(i);
      const mark = state.changed && i < 8 && visited ? 'x' : String(i + 1);
      mini += i === state.region ? `[${mark}]` : ` ${mark} `;
    }
    text(mini, SIDE_X, y, PALETTE.muted); y += 1;
    text(state.changed ? 'The pass has CHANGED behind you.' : 'The way back is still open.', SIDE_X, y, state.changed ? PALETTE.danger : PALETTE.dim); y += 2;

    y = panelTitle(SIDE_X, y, 'QUEST');
    for (const line of wrap(`${state.quest.name}: ${state.quest.goal}`, SIDE_W)) {
      text(line, SIDE_X, y, state.objectiveDone ? PALETTE.good : PALETTE.text); y += 1;
    }
    text(state.objectiveDone ? 'DONE — return to the trailhead!' : 'Not yet done.', SIDE_X, y, state.objectiveDone ? PALETTE.good : PALETTE.muted); y += 2;

    y = panelTitle(SIDE_X, y, 'CLUE');
    const clueLines = state.clueFound
      ? wrap(state.clueText.replace('CLUE: ', ''), SIDE_W)
      : ['Not found yet. Seek the', 'carved clue-stone (?)', 'in Region 2.'];
    for (const line of clueLines) { text(line, SIDE_X, y, PALETTE.cyan); y += 1; }
    y += 1;

    y = panelTitle(SIDE_X, y, 'GEAR & SUPPLIES');
    const hpBar = Math.round((player.hp / player.maxHp) * 16);
    text(`HP [${'#'.repeat(hpBar)}${'-'.repeat(16 - hpBar)}] ${player.hp}/${player.maxHp}`, SIDE_X, y, player.hp <= 6 ? PALETTE.danger : PALETTE.text); y += 1;
    text(`Torch ${player.torch ? `YES (light ${VISION_TORCH})` : 'no'}   Rope ${player.rope ? 'YES' : 'no'}`, SIDE_X, y, PALETTE.text); y += 1;
    text(`Herbs ${player.herbs} (h)  Stones ${player.stones} (t)`, SIDE_X, y, PALETTE.text); y += 1;
    text(`Snares ${player.snares} (x)  Smoke ${player.smokes} (f)`, SIDE_X, y, PALETTE.text); y += 1;
    text(`Turns ${state.turns}   Kills ${state.kills}`, SIDE_X, y, PALETTE.muted); y += 2;

    y = panelTitle(SIDE_X, y, 'TACTICS');
    const hints = tacticalHint(world);
    for (const line of hints) { text(line, SIDE_X, y, PALETTE.muted); y += 1; }
  }

  // A live tactical read-out: what the nearest foes are doing and what the
  // player could do about it. This is the first-place measure, on screen.
  function tacticalHint(world) {
    const { player } = world;
    const r = world.region();
    const near = r.enemies
      .filter((e) => e.hp > 0 && r.visible[e.y * MAP_W + e.x] === 1)
      .sort((a, b) => Math.abs(a.x - player.x) + Math.abs(a.y - player.y) - (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)));
    if (near.length === 0) return ['No foe in sight.', 'Move: arrows / WASD', 'Wait: .   Help: ?'];
    const e = near[0];
    const d = Math.max(Math.abs(e.x - player.x), Math.abs(e.y - player.y));
    const lines = [`Nearest: ${e.name} (${d} away)`];
    if (e.ai === 'skirmish') lines.push('It spits from range — corner', 'it, or throw a stone (t).');
    else if (e.ai === 'thrower') lines.push('It throws knives, backs off', 'when cornered. Trap it (x).');
    else if (e.ai === 'slow') lines.push('Slow but crushing. Kite it,', 'or snare it in a corridor.');
    else if (e.ai === 'drift') lines.push('It drains on touch. Torch', 'light keeps it at bay.');
    else if (e.ai === 'beast') lines.push('THE BEAST. Smoke (f), snare', '(x), stones (t) — or run.');
    else lines.push('It hunts in a pack. Hold a', 'choke point, fight one at', 'a time. Water slows it.');
    if (near.length > 1) lines.push(`+ ${near.length - 1} more in sight.`);
    return lines;
  }

  function drawLog(world) {
    const { state } = world;
    hline(LOG_Y - 1, 0, COLS, PALETTE.border);
    const lines = state.log.slice(-LOG_LINES);
    for (let i = 0; i < lines.length; i += 1) {
      // The log lives under the map only; the sidebar owns the right side.
      const max = MAP_X + MAP_W - 2;
      const line = lines[i].length > max ? `${lines[i].slice(0, max - 3)}...` : lines[i];
      text(line, 1, LOG_Y + i, i === lines.length - 1 ? PALETTE.text : PALETTE.muted);
    }
  }

  function drawHeader(world) {
    const { state } = world;
    const r = world.region();
    fillRectCells(0, 0, COLS, 1, PALETTE.panel);
    text('WHEN THE MOUNTAIN CALLS', 1, 0, PALETTE.accent, true);
    const right = `Region ${state.region + 1}/9 ${r.def.name}  |  Seed ${state.seed}  |  ? for help`;
    text(right, COLS - 1, 0, PALETTE.muted, false, 'right');
  }

  function drawPanel(title, lines, prompt, titleColor) {
    const width = 64;
    const height = 4 + lines.length + 2;
    const x = Math.floor((COLS - width) / 2);
    const y = Math.floor((ROWS - height) / 2);
    fillRectCells(x, y, width, height, PALETTE.panel);
    context.strokeStyle = PALETTE.border;
    context.strokeRect(x * cw, y * ch, width * cw, height * ch);
    text(title, COLS / 2, y + 1, titleColor || PALETTE.text, true, 'center');
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], COLS / 2, y + 3 + i, PALETTE.muted, false, 'center');
    }
    text(prompt, COLS / 2, y + height - 2, PALETTE.accent, false, 'center');
  }

  function drawTitle(world) {
    const { state } = world;
    fillRectCells(0, 0, COLS, ROWS, PALETTE.bg);
    const art = [
      '                 /\\',
      '                /  \\      /\\',
      '               /    \\    /  \\   /\\',
      '              /      \\  /    \\ /  \\',
      '             /  /\\    \\/      \\/   \\',
      '            /  /  \\    /\\     /\\    \\',
      '           /__/    \\__/  \\___/  \\____\\',
    ];
    for (let i = 0; i < art.length; i += 1) {
      text(art[i], COLS / 2, 3 + i, PALETTE.wall, false, 'center');
    }
    text('WHEN THE MOUNTAIN CALLS', COLS / 2, 11, PALETTE.accent, true, 'center');
    text('an ASCII roguelike  ·  nine regions  ·  one @  ·  one quest', COLS / 2, 13, PALETTE.text, false, 'center');
    text(`This seed's quest: ${state.quest.name} — ${state.quest.goal}`, COLS / 2, 15, PALETTE.cyan, false, 'center');
    text(`Target: ${state.quest.target} in Region ${state.targetRegion + 1}, ${REGIONS[state.targetRegion].name}.`, COLS / 2, 16, PALETTE.muted, false, 'center');
    text('Find the carved clue-stone (?) in Region 2. It tells the truth.', COLS / 2, 17, PALETTE.muted, false, 'center');
    text('Move: arrows / WASD (diagonals: y u b n)   Wait: .', COLS / 2, 20, PALETTE.text, false, 'center');
    text('Throw stone: t + direction   Snare: x   Herb: h   Smoke: f   Curse: c', COLS / 2, 21, PALETTE.text, false, 'center');
    text('Every step is a turn. Death ends the run. The pass changes behind you.', COLS / 2, 22, PALETTE.muted, false, 'center');
    text('Press SPACE to begin   ·   R for a new seed   ·   ? for help', COLS / 2, 25, PALETTE.accent, false, 'center');
    text(`Seed ${state.seed}  ·  All art drawn in code — original work, no asset pack.`, COLS / 2, 34, PALETTE.dim, false, 'center');
  }

  function drawHelp(world) {
    drawPlay(world);
    context.fillStyle = 'rgba(16, 19, 26, 0.82)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const lines = [
      'Move ......... arrows / WASD, diagonals y u b n',
      'Wait a turn .. . (let foes come to you)',
      'Attack ....... walk into a foe (bump to hit)',
      'Throw stone .. t, then a direction (range 6, 2 dmg)',
      'Set snare .... x (in front of you; 4 dmg, holds 2 turns)',
      'Drink herb ... h (+8 HP)',
      'Smoke bomb ... f (blinds nearby foes for 3 turns)',
      'Break curse ... c (standing by the shrine A)',
      'Stairs ....... > down, < up; < in Region 1 is the way home',
      'New seed ..... R (title screen only)',
      '',
      'Tactics: wolves hunt in packs — hold a choke point.',
      'Snakes spit from range — corner them or stone them.',
      'Bandits throw knives and back off — trap them.',
      'Trolls are slow — kite them. Water slows everything.',
      'Dark regions need a torch. Chasms need a rope.',
    ];
    drawPanel('HOW TO PLAY', lines, 'Press ? or Esc to return', PALETTE.accent);
  }

  function drawOver(world) {
    drawPlay(world);
    context.fillStyle = 'rgba(16, 19, 26, 0.82)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const { state, player } = world;
    const lines = [
      `Slain by ${state.cause || 'the mountain'} in Region ${state.region + 1}, ${world.region().def.name}.`,
      `Quest: ${state.quest.name} — ${state.objectiveDone ? 'objective done, died on the way home' : 'unfinished'}.`,
      `Turns ${state.turns}   ·   Kills ${state.kills}   ·   Regions reached ${state.visited.size}/9`,
      `Clue ${state.clueFound ? 'found' : 'never found'}   ·   Gear: torch ${player.torch ? 'yes' : 'no'}, rope ${player.rope ? 'yes' : 'no'}`,
      '',
      'Death ends the run. The mountain keeps what it takes.',
    ];
    drawPanel('YOU DIED', lines, 'Press SPACE for a new run (new seed)', PALETTE.danger);
  }

  function drawWin(world) {
    drawPlay(world);
    context.fillStyle = 'rgba(16, 19, 26, 0.82)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const { state, player } = world;
    const lines = [
      `${state.quest.name} — complete. The mountain releases you.`,
      `Turns ${state.turns}   ·   Kills ${state.kills}   ·   Regions reached ${state.visited.size}/9`,
      `Items used ${state.itemsUsed}   ·   Clue ${state.clueFound ? 'found' : 'never found'}`,
      `Final HP ${player.hp}/${player.maxHp}   ·   Seed ${state.seed}`,
      '',
      'You came down out of the pass alive. The song is yours.',
    ];
    drawPanel('THE MOUNTAIN RELEASES YOU', lines, 'Press SPACE to climb again (new seed)', PALETTE.good);
  }

  function drawPlay(world) {
    fillRectCells(0, 0, COLS, ROWS, PALETTE.bg);
    drawHeader(world);
    drawMap(world);
    // Sidebar divider.
    context.fillStyle = PALETTE.border;
    context.fillRect((SIDE_X - 1) * cw, MAP_Y * ch, 1, MAP_H * ch);
    drawSidebar(world);
    drawLog(world);
  }

  /** Paint one frame: the field, then the HUD or a panel for the screen. */
  function draw(world, screen) {
    if (screen === SCREEN_TITLE) { drawTitle(world); return; }
    if (screen === SCREEN_HELP) { drawHelp(world); return; }
    if (screen === SCREEN_OVER) { drawOver(world); return; }
    if (screen === SCREEN_WIN) { drawWin(world); return; }
    drawPlay(world);
  }

  return { draw };
}
