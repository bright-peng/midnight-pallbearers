import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../fallbearers_the_abyss.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
const marker = '      window.onload = function () {';
assert.ok(script?.includes(marker), '找不到游戏初始化代码');

const canvasContext = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
const elements = new Map();
function element() {
  const classes = new Set();
  return {
    width: 320, height: 24, style: {},
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
    getContext: () => canvasContext,
    appendChild() {},
  };
}
const document = {
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  },
  createElement: element,
  querySelectorAll: () => [],
  activeElement: null,
};
const listeners = new Map();
const window = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  addEventListener(type, listener) {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(listener);
  },
};
const saved = new Map();
const sandbox = {
  window, document, navigator: { maxTouchPoints: 0 },
  localStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
  requestAnimationFrame() {}, setTimeout() {}, console,
};

const probe = `
      window.__physicsTest = {
        start: loadLevel,
        step: stepPhysics,
        act: handleBearerAction,
        respawn: respawnAtCheckpoint,
        finish: () => spawnActorsAt(finishX + 5, finishY),
        input,
        state: () => ({ gameState, p1, p2, coffin, corpse, pendingFail, levelElapsed })
      };
`;
vm.runInNewContext(script.replace(marker, probe + marker), sandbox);
window.onload();

const game = window.__physicsTest;
game.start(0);
for (let i = 0; i < 120; i++) game.step(1 / 60);
let state = game.state();
assert.equal(state.gameState, 'playing');
assert.equal(state.pendingFail, null);
assert.equal(state.p1.holding && state.p2.holding && state.corpse.inCoffin, true);
assert.ok(Number.isFinite(state.coffin.x) && Math.abs(state.coffin.x - 180) < 10);
assert.ok(Number.isFinite(state.coffin.angle) && Math.abs(state.coffin.angle) < 0.3);

game.input.p1Right = game.input.p2Right = true;
for (let i = 0; i < 90; i++) game.step(1 / 60);
state = game.state();
assert.equal(state.gameState, 'playing');
assert.equal(state.pendingFail, null);
assert.equal(state.p1.holding && state.p2.holding && state.corpse.inCoffin, true);
assert.ok(state.coffin.x > 350 && state.coffin.x < 550);
game.input.p1Right = game.input.p2Right = false;

game.start(0);
state = game.state();
game.act(state.p1);
assert.equal(state.p1.holding, false);
state.corpse.inCoffin = false;
state.corpse.nodes[2].x = state.p1.x;
state.corpse.nodes[2].y = state.p1.y - 38;
game.act(state.p1);
assert.equal(state.corpse.carriedBy, state.p1);
game.act(state.p1);
assert.equal(state.corpse.inCoffin, true);
assert.equal(state.corpse.carriedBy, null);
game.act(state.p1);
assert.equal(state.p1.holding, true);

game.start(0);
const menu = elements.get('levelModal');
menu.classList.remove('hidden');
const pausedAt = game.state().levelElapsed;
for (const listener of listeners.get('keydown')) listener({ code: 'KeyF', repeat: false, preventDefault() {} });
for (let i = 0; i < 60; i++) game.step(1 / 60);
assert.equal(game.state().levelElapsed, pausedAt);
assert.equal(game.state().p1.holding, true);
for (const listener of listeners.get('keydown')) listener({ code: 'Escape', repeat: false, preventDefault() {} });
game.step(1 / 60);
assert.ok(game.state().levelElapsed > pausedAt);

game.start(0);
game.finish();
game.step(1 / 60);
assert.equal(game.state().gameState, 'won');
assert.equal(JSON.parse(saved.get('fb_abyss_stars_v2'))['1'], 3);

game.start(0);
game.state().p1.y = 10000;
for (let i = 0; i < 100; i++) game.step(1 / 60);
assert.equal(game.state().gameState, 'lost');
game.respawn();
assert.equal(game.state().gameState, 'playing');
assert.equal(game.state().p1.holding && game.state().p2.holding, true);
console.log('棺材物理、双人移动、遗体拾放、暂停、通关存星及失败重试：通过');
