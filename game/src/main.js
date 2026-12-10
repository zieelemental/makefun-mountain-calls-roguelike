// Boot and the one loop: a turn-based game, so the loop is idle until a key
// arrives — each queued keypress is one turn of the world, then the renderer
// paints what is there. Screens: title, play, help, game over, victory.
//
// ?seed=N fixes the world. ?shot=start|play|return|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { createRandom } from './random.js';
import { createWorld } from './world.js';
import { ACTION_CONFIRM, ACTION_HELP, ACTION_NEW_SEED, createInput } from './input.js';
import { createRenderer, SCREEN_HELP, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
let seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
let world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let prevScreen = SCREEN_PLAY;
  let throwArmed = false;

  function announce(message) {
    status.textContent = message;
  }

  function newRun(newSeed) {
    seed = newSeed;
    world = createWorld(createRandom(seed));
    screen = SCREEN_TITLE;
    throwArmed = false;
    input.disarmThrow();
    announce(`When the Mountain Calls. Quest: ${world.state.quest.name}. Press Space to begin.`);
  }

  function startGame() {
    screen = SCREEN_PLAY;
    announce(`Playing. ${world.state.quest.name}. Find the clue-stone in Region 2.`);
  }

  function afterTurn(events) {
    if (world.state.over) {
      screen = world.state.won ? SCREEN_WIN : SCREEN_OVER;
      announce(world.state.won
        ? `Victory! ${world.state.quest.name} complete in ${world.state.turns} turns.`
        : `You died to ${world.state.cause} on turn ${world.state.turns}.`);
    }
  }

  function handleKey(key) {
    // Throw-aiming: after t, the next direction key is the throw's direction.
    if (throwArmed) {
      if (key && typeof key === 'object') {
        world.step({ throw: key });
        afterTurn();
        throwArmed = false;
        input.disarmThrow();
        renderer.draw(world, screen);
      }
      return;
    }
    if (key === 'Period') {
      world.step({ wait: true });
      afterTurn();
    } else if (key === 'KeyT') {
      if (world.player.stones > 0) {
        throwArmed = true;
        input.armThrow();
        world.log('Throw where? Press a direction key.');
      } else {
        world.log('No stones left.');
      }
    } else if (key === 'KeyX') {
      world.step({ snare: true });
      afterTurn();
    } else if (key === 'KeyH') {
      world.step({ herb: true });
      afterTurn();
    } else if (key === 'KeyF') {
      world.step({ smoke: true });
      afterTurn();
    } else if (key === 'KeyC') {
      world.step({ curse: true });
      afterTurn();
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    const actions = input.takeActions();
    if (actions & ACTION_HELP) {
      if (screen === SCREEN_HELP) screen = prevScreen;
      else if (screen === SCREEN_PLAY || screen === SCREEN_TITLE) { prevScreen = screen; screen = SCREEN_HELP; }
    }
    if (actions & ACTION_NEW_SEED && (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_WIN)) {
      newRun(Math.floor(Math.random() * 4294967296));
    }
    if (actions & ACTION_CONFIRM) {
      if (screen === SCREEN_TITLE) startGame();
      else if (screen === SCREEN_OVER || screen === SCREEN_WIN) {
        newRun(Math.floor(Math.random() * 4294967296));
        startGame();
      }
    }
    if (screen === SCREEN_PLAY) {
      for (const move of input.takeMoves()) {
        if (screen !== SCREEN_PLAY) break;
        if (throwArmed) {
          handleKey(move);
          break;
        }
        world.step({ move });
        afterTurn();
        if (world.state.over) break;
      }
      const key = input.takePendingKey();
      if (key) handleKey(key);
    }
    renderer.draw(world, screen);
  }

  announce('When the Mountain Calls. Press Space to begin.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
