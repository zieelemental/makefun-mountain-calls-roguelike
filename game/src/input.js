// Keyboard input for a turn-based game: one keypress is one turn, so presses
// are queued as actions and taken once by the loop — a press between two
// frames is never lost and never counted twice.
export const ACTION_CONFIRM = 1;
export const ACTION_HELP = 2;
export const ACTION_NEW_SEED = 4;

// Direction keys: arrows, WASD, and diagonals y u b n. Single-key actions
// use keys that are NOT movement keys: . wait, t throw, x snare, h herb,
// f smoke, c break curse, ? help, r new seed.
const MOVES = {
  ArrowUp: { dx: 0, dy: -1 }, KeyW: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 }, KeyS: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 }, KeyA: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 }, KeyD: { dx: 1, dy: 0 },
  KeyY: { dx: -1, dy: -1 }, KeyU: { dx: 1, dy: -1 },
  KeyB: { dx: -1, dy: 1 }, KeyN: { dx: 1, dy: 1 },
};
const CONFIRM = new Set(['Space', 'Enter']);
const SINGLE_KEYS = new Set(['Period', 'KeyT', 'KeyX', 'KeyH', 'KeyF', 'KeyC']);

export function createInput(target) {
  let actions = 0;
  let moves = [];
  let pendingThrow = false;
  let pendingKey = null;

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (MOVES[event.code]) {
      if (pendingThrow) pendingKey = MOVES[event.code];
      else moves.push(MOVES[event.code]);
      event.preventDefault();
      return;
    }
    if (CONFIRM.has(event.code)) { actions |= ACTION_CONFIRM; event.preventDefault(); return; }
    if (event.code === 'Slash' || event.code === 'Escape') { actions |= ACTION_HELP; event.preventDefault(); return; }
    if (event.code === 'KeyR') { actions |= ACTION_NEW_SEED; event.preventDefault(); return; }
    if (SINGLE_KEYS.has(event.code)) {
      pendingKey = event.code;
      event.preventDefault();
    }
  });
  target.addEventListener('pointerdown', () => {
    actions |= ACTION_CONFIRM;
  });

  return {
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The queued move keys since the last call, in order. */
    takeMoves() {
      const taken = moves;
      moves = [];
      return taken;
    },
    /** A pending single-key action (Period/T/X/H/F/C) or throw direction. */
    takePendingKey() {
      const taken = pendingKey;
      pendingKey = null;
      return taken;
    },
    armThrow() { pendingThrow = true; },
    disarmThrow() { pendingThrow = false; },
    isThrowArmed() { return pendingThrow; },
  };
}
