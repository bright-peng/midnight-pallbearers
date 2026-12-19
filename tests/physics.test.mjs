import assert from 'node:assert/strict';
import { runGameScripts } from './browser-scripts.mjs';

const canvasContext = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
const elements = new Map();
function element() {
  const classes = new Set();
  const handlers = new Map();
  const captured = new Set();
  return {
    width: 320, height: 24, style: {},
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
    getContext: () => canvasContext,
    appendChild() {},
    getAttribute() { return null; }, setAttribute() {},
    addEventListener(type, listener) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(listener);
    },
    emit(type, event) { for (const listener of handlers.get(type) ?? []) listener(event); },
    setPointerCapture: (id) => captured.add(id),
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture: (id) => captured.delete(id),
  };
}
const controls = new Map(['p1Left', 'p1Right', 'p1Jump', 'p1Act', 'p2Right'].map((ctrl) => {
  const button = element();
  button.getAttribute = () => ctrl;
  return [ctrl, button];
}));
const documentListeners = new Map();
const document = {
  getElementById(id) {
    if (!elements.has(id)) {
      elements.set(id, element());
      if (['levelModal', 'roomModal', 'resultModal'].includes(id)) elements.get(id).classList.add('hidden');
    }
    return elements.get(id);
  },
  createElement: element,
  querySelectorAll: (selector) => selector === '[data-ctrl]' ? [...controls.values()] : [],
  addEventListener(type, listener) {
    if (!documentListeners.has(type)) documentListeners.set(type, []);
    documentListeners.get(type).push(listener);
  },
  activeElement: null,
  hidden: false,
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
  window, document, navigator: { maxTouchPoints: 5 },
  localStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
  requestAnimationFrame() {}, setTimeout() {}, console,
};

const probe = `
      window.__physicsTest = {
        start: loadLevel,
        step: stepPhysics,
        frame: advanceFrame,
        act: handleBearerAction,
        score: (health,retries,spills) => {
          corpse.integrity=health;respawnsCount=retries;spillCount=spills;handleVictory();
        },
        classicAction, steadyRecovery, updateAlert, stepDuetGates,
        respawn: respawnAtCheckpoint,
        finish: () => spawnActorsAt(finishX + 5, finishY),
        legPose: bearerLegPose,
        stepLength: bearerStepLength,
        snapshot: onlineSnapshot,
        recoveryHint: updateRecoveryHint,
        input,
        levelCount: LEVEL_DEFS.length,
        course: () => ({ spans, rivers, archways, finishX, checkpoints, bridges, lifts, duetGates }),
        contact: () => contactEvent,
        reportContact,
        state: () => ({ gameState, p1, p2, coffin, corpse, pendingFail, levelElapsed, camScale, portraitBlocked, W, cam })
      };
`;
runGameScripts(sandbox, probe);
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

// Standing and crouching both alternate a lifted foot with a planted foot.
for (const crouch of [0, 1]) {
  const bearer = { x: 0, y: 0, grounded: true, facing: 1, vx: 100, crouch, walkPhase: Math.PI / 4 };
  const front = game.legPose(bearer, 0, false);
  const back = game.legPose(bearer, Math.PI, true);
  assert.ok(front.fy < 0 && Math.abs(back.fy) < 1e-9);
  bearer.walkPhase += Math.PI;
  const frontNext = game.legPose(bearer, 0, false);
  const backNext = game.legPose(bearer, Math.PI, true);
  assert.ok(Math.abs(frontNext.fy) < 1e-9 && backNext.fy < 0);
  assert.notEqual(front.fx, frontNext.fx);
  assert.notEqual(back.fx, backNext.fx);
}

// While a foot supports the body, it stays at the same world position in either direction.
for (const direction of [1, -1]) {
  for (const crouch of [0, 1]) {
    const bearer = { x: 0, y: 0, grounded: true, facing: direction, vx: direction * 100, crouch, walkPhase: direction > 0 ? 1.25 * Math.PI : 1.5 * Math.PI };
    const plantedAt = game.legPose(bearer, 0, false).fx;
    bearer.walkPhase += direction * 0.25 * Math.PI;
    bearer.x += direction * 0.25 * game.stepLength(bearer);
    assert.ok(Math.abs(game.legPose(bearer, 0, false).fx - plantedAt) < 1e-9);
  }
}

game.input.p1Right = game.input.p2Right = true;
for (let i = 0; i < 90; i++) game.step(1 / 60);
state = game.state();
assert.equal(state.gameState, 'playing');
assert.equal(state.pendingFail, null);
assert.equal(state.p1.holding && state.p2.holding && state.corpse.inCoffin, true);
assert.ok(state.coffin.x > 350 && state.coffin.x < 550);
game.input.p1Right = game.input.p2Right = false;
game.input.p1Left = game.input.p2Left = true;
for (let i = 0; i < 30; i++) game.step(1 / 60);
const phaseBeforeWalkingBack = game.state().p1.walkPhase;
for (let i = 0; i < 12; i++) game.step(1 / 60);
assert.ok(game.state().p1.walkPhase < phaseBeforeWalkingBack);
game.input.p1Left = game.input.p2Left = false;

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

const down = (name, pointerId) => controls.get(name).emit('pointerdown', {
  pointerId, pointerType: 'touch', button: 0, preventDefault() {},
});
const pointerEvent = (type, pointerId) => {
  for (const listener of listeners.get(type)) listener({ pointerId });
};
down('p1Right', 1);
down('p1Right', 2);
down('p2Right', 3);
assert.equal(game.input.p1Right && game.input.p2Right, true);
pointerEvent('pointerup', 1);
assert.equal(game.input.p1Right, true);
pointerEvent('pointercancel', 2);
assert.equal(game.input.p1Right, false);
assert.equal(game.input.p2Right, true);
for (const listener of listeners.get('keydown')) listener({ code: 'KeyD', repeat: false, preventDefault() {} });
assert.equal(game.input.p1Right, true);
for (const listener of listeners.get('blur')) listener();
assert.equal(game.input.p1Right, false);
assert.equal(game.input.p2Right, false);
assert.equal(controls.get('p2Right').classList.contains('active'), false);

const key = (code, down = true, props = {}) => {
  for (const listener of listeners.get(down ? 'keydown' : 'keyup') ?? []) listener({ code, preventDefault() {}, ...props });
};
game.start(0);
game.step(1 / 60);
const beforeNudge = game.state().p1.x;
key('KeyD');
key('KeyD', false);
game.step(1 / 60);
assert.ok(game.state().p1.x > beforeNudge, '一帧内按下并松开也能微调一次');
assert.equal(game.input.p1Right, false, '短按不能变成持续移动');
down('p2Right', 10);
pointerEvent('pointerup', 10);
const beforeTouchNudge = game.state().p2.x;
game.step(1 / 60);
assert.ok(game.state().p2.x > beforeTouchNudge, '点一下触控右键也能微调一次');
down('p1Right', 11);
pointerEvent('pointercancel', 11);
assert.equal(game.input.p1Right, false, '被系统取消的触控不能补做');
key('KeyD');
down('p1Right', 12);
game.step(1 / 60);
pointerEvent('pointerup', 12);
assert.equal(game.input.p1Right, true, '松开手指不应取消键盘');
down('p1Right', 13);
key('KeyD', false);
assert.equal(game.input.p1Right, true, '松开键盘不应取消还按着的手指');
pointerEvent('pointerup', 13);
assert.equal(game.input.p1Right, false);

key('Space');
key('Space', false);
down('p2Right', 14);
elements.get('btnRoom').onclick();
const timeAtRoom = game.state().levelElapsed;
for (let i = 0; i < 60; i++) game.step(1 / 60);
assert.equal(game.state().levelElapsed, timeAtRoom, '本地打开联机菜单也应暂停计时和物理');
assert.equal(game.input.p1JumpBuf, 0);
assert.equal(game.input.p2Right, false);
key('Escape');
game.step(1 / 60);
assert.ok(game.state().levelElapsed > timeAtRoom && game.state().p1.grounded, '关闭菜单不应补跳');
key('KeyD', true, { repeat: true });
assert.equal(game.input.p1Right, false, '暂停前还没松开的重复键不应恢复移动');
key('KeyD');
game.respawn();
assert.equal(game.input.p1Right, false, '回到引魂灯不应继承旧输入');


for (const type of ['gesturestart', 'gesturechange', 'contextmenu', 'dblclick']) {
  let prevented = false;
  for (const listener of documentListeners.get(type)) listener({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
}
let touchPrevented = false;
for (const listener of documentListeners.get('touchmove')) listener({ touches: [{}, {}], preventDefault() { touchPrevented = true; } });
assert.equal(touchPrevented, true);

down('p1Right', 4);
window.innerWidth = 390;
window.innerHeight = 844;
for (const listener of listeners.get('resize')) listener();
assert.equal(game.state().portraitBlocked, true);
assert.equal(game.input.p1Right, false);
assert.equal(elements.get('rotateOverlay').classList.contains('hidden'), false);
const portraitTime = game.state().levelElapsed;
game.step(1 / 60);
assert.equal(game.state().levelElapsed, portraitTime);
window.innerWidth = 844;
window.innerHeight = 390;
for (const listener of listeners.get('resize')) listener();
assert.equal(game.state().portraitBlocked, false);
assert.ok(game.state().camScale < 1 && game.state().W / game.state().camScale >= 1000);
game.step(1 / 60);
assert.ok(game.state().levelElapsed > portraitTime);
window.innerWidth = 568;
window.innerHeight = 320;
for (const listener of listeners.get('resize')) listener();
game.start(0);
state = game.state();
assert.ok(state.W / state.camScale - (state.coffin.x - state.cam.x) > 550);
assert.ok((state.p1.y - state.cam.y) * state.camScale < 160);
for (let i = 0; i < game.levelCount; i++) {
  game.start(i);
  assert.ok(JSON.stringify({ type: 'state', state: game.snapshot() }).length < 65536, `第 ${i + 1} 关的联机状态过大`);
}
console.log('游戏物理、站姿与蹲行脚步、通关重试、暂停、多指、失焦和横屏视野：通过');

const steadyWindow = { ...window, location: { href: 'https://game.test/?mode=steady' }, addEventListener() {} };
runGameScripts({
  ...sandbox, window: steadyWindow, document: { ...document, body: element() }, URL,
}, probe);
const linked = steadyWindow.__physicsTest;
const frames = count => { for (let i = 0; i < count; i++) linked.frame(1 / 60); };
// A simultaneous jump throws the chest beyond the old 82px limit before it falls back.
for (const delay of [0, 6]) {
  linked.start(0);
  frames(150);
  let peak = 0;
  for (let i = 0; i < 140; i++) {
    if (i === 0) linked.input.p1JumpBuf = 0.14;
    if (i === delay) linked.input.p2JumpBuf = 0.14;
    linked.step(1 / 60);
    const { corpse, coffin, pendingFail } = linked.state();
    peak = Math.max(peak, coffin.y - corpse.nodes[2].y);
    assert.equal(pendingFail, null, '遗体仍可回落时不应判负');
  }
  assert.ok(peak > 82 && linked.state().corpse.inCoffin);
  assert.equal(linked.state().gameState, 'playing');
}
linked.start(0);
linked.act(linked.state().p1);
linked.act(linked.state().p2);
linked.input.p1Right = linked.input.p2Right = true;
frames(60);
const startX = linked.state().p1.x;
frames(60);
assert.ok(Math.abs(linked.state().p1.x - startX - 147) < 4, '稳抬版平地速度应为原版 210 的七成');
assert.ok(Math.abs(linked.state().levelElapsed - 2) < 0.03);
const jumped = new Set();
for (let i = 0; i < 190; i++) {
  const { p1, p2 } = linked.state();
  for (const b of [p1, p2]) {
    if (b.x >= 600 && !jumped.has(b.id)) {
      linked.input[`p${b.id}JumpBuf`] = 0.14;
      jumped.add(b.id);
    }
    assert.ok(b.holding);
  }
  frames(1);
}
assert.ok(linked.state().p1.x > 760 && linked.state().p1.grounded && linked.state().p2.grounded);
assert.equal(linked.state().pendingFail, null);
linked.start(0);
linked.input.p1Right = linked.input.p2Left = true;
linked.input.p2Right = false;
frames(120);
assert.ok(Math.abs(linked.state().p1.x - 114) < 2);
assert.equal(linked.snapshot().strideMode,'opposite');
linked.input.p2Left = false;
frames(120);
assert.ok(Math.abs(linked.state().p1.x - 260) < 15 && linked.state().p2.holding);
linked.input.p1Right = false;
// Jump together and accelerate away from the airborne body, then go back for it.
linked.start(0);
frames(150);
linked.input.p1JumpBuf = linked.input.p2JumpBuf = 0.14;
for (let i = 0; i < 180; i++) {
  linked.input.p1Right = linked.input.p2Right = i >= 3 && i < 35;
  linked.step(1 / 60);
  assert.equal(linked.state().pendingFail, null);
}
const dropped = linked.state().corpse;
assert.ok(dropped.spilled && !dropped.inCoffin);
linked.recoveryHint();
const hint = elements.get('recoveryHint');
assert.match(hint.textContent, /一起把棺材移近/);
assert.equal(hint.hidden, false);

assert.equal(linked.snapshot().spillCount, 1);
const integrity = dropped.integrity;
assert.ok(integrity > 0 && integrity < 100);
linked.act(linked.state().p1);
assert.equal(dropped.inCoffin, false, '距离过远不能收回');
linked.input.p1Left = linked.input.p2Left = true;
frames(35);
linked.input.p1Left = linked.input.p2Left = false;
frames(20);
linked.recoveryHint();
assert.match(hint.textContent, /点「收回」/);
const flatAngle = linked.state().coffin.angle;
linked.state().coffin.angle = 1.2;
linked.recoveryHint();
assert.match(hint.textContent, /把棺材扶平/);
assert.equal(linked.steadyRecovery(), 'level');
linked.act(linked.state().p1);
assert.equal(dropped.inCoffin, false);
linked.state().coffin.angle = flatAngle;
linked.act(linked.state().p2);
frames(90);
assert.equal(hint.hidden, true);
assert.ok(linked.state().p1.holding && linked.state().p2.holding && linked.state().corpse.inCoffin);
assert.equal(linked.state().corpse.integrity, integrity);
assert.equal(linked.state().corpse.spilled, false);
assert.equal(linked.state().gameState, 'playing');
assert.equal(linked.snapshot().respawnsCount, 0);
linked.finish();
frames(2);
assert.equal(JSON.parse(saved.get('fb_steady_stars_v2'))['1'], 2);
assert.match(elements.get('resStarHint').textContent,/零掉出/);
assert.match(elements.get('resSpills').textContent,/1 次（棺外落地）/);
assert.equal(JSON.parse(saved.get('fb_abyss_stars_v2'))['1'], 3);
console.log('稳抬版速度、握持、错峰跳跃、反向制动、落地收回与独立星级：通过');


// Run both added courses start-to-exit with synchronized controls (no warp / forced win).
assert.equal(game.levelCount, 30);
for (const client of [game, linked]) {
  for (const idx of [24, 25]) {
    client.start(idx);
    const course = client.course();
    assert.equal(course.checkpoints.length, 2);
    if (idx === 24) {
      assert.equal(course.archways.length, 1);
      assert(course.spans[0].pts.filter((p, j, pts) => j > 0 && p.y !== pts[j - 1].y).length >= 30);
    } else {
      assert.equal(course.rivers.length, 3);
      assert(course.rivers.some(r => r.current > 0) && course.rivers.some(r => r.current < 0));
    }
    let sawSplash = false;
    const headroom = course.archways[0];
    for (let frame = 0; frame < 6000 && client.state().gameState === 'playing'; frame++) {
      const { p1, p2 } = client.state();
      client.input.p1Right = client.input.p2Right = true;
      client.input.p1Down = client.input.p2Down = !!headroom && p2.x > headroom.x - 240 && p1.x < headroom.x + 120;
      client.frame(1 / 60);
      if (client.contact()?.kind === 'splash') sawSplash = true;
    }
    assert.equal(client.state().gameState, 'won', JSON.stringify({ idx, x1: client.state().p1.x, x2: client.state().p2.x, pending: client.state().pendingFail, corpse: client.state().corpse.integrity, finish: course.finishX }));
    assert(course.checkpoints.every(c => c.lit), 'both checkpoints must light during a complete route');
    if (idx === 25) assert(sawSplash);
  }
}
console.log('新增 25/26 关：两种模式完整通关、引魂灯、顺逆流与真实溅水：通过');

// New mechanics remain optional for the earlier 26 routes.
game.start(25);
assert.equal(game.course().duetGates.length, 0);
assert.equal(game.course().lifts.filter(l => l.banks).length, 0);
for (const client of [game, linked]) {
  for (const idx of [26, 27, 28, 29]) {
    client.start(idx);
    const course = client.course();
    for (let frame = 0; frame < 12000 && client.state().gameState === 'playing'; frame++) {
      const { p1, p2 } = client.state();
      const arch = course.archways.find(a => p2.x > a.x - 240 && p1.x < a.x + 120);
      const gate = course.duetGates.find(g => !g.opened && p2.x > g.right - 70 && p1.x < g.x);
      const elevator = course.lifts.find(l => l.banks && l.ride < 1 && p1.x > l.x1 + 23 && p2.x < l.x2 + 25);
      const atPlates = gate && (p1.x + p2.x) / 2 >= (gate.left + gate.right) / 2 - 14;
      client.input.p1Right = client.input.p2Right = !atPlates && !elevator;
      client.input.p1Down = client.input.p2Down = !!arch || !!gate;
      client.frame(1 / 60);
    }
    const st = client.state();
    assert.equal(st.gameState, 'won', JSON.stringify({ idx, x: [st.p1.x,st.p2.x], health: st.corpse.integrity, failure: st.pendingFail, gates: course.duetGates, lift: course.lifts.map(l => l.ride) }));
    assert(course.checkpoints.every(c => c.lit));
    assert(course.duetGates.every(g => g.opened));
    assert(course.lifts.every(l => !l.banks || l.ride === 1));
  }
}
console.log('第 27–30 关：两种玩法完整通关，自动升降台、双踏板和引魂灯：通过');

game.start(0);
{
  const {p1, corpse, coffin} = game.state();
  corpse.inCoffin = false;
  const chest = corpse.nodes[2];
  Object.assign(chest, {x:p1.x, y:p1.y-38});
  assert.equal(game.classicAction(p1), '松手');
  game.act(p1);
  assert.equal(game.classicAction(p1), '抱起');
  game.act(p1);
  coffin.angle = 1.1;
  assert.match(game.classicAction(p1), /扶平/);
  coffin.angle = 0;
  assert.equal(game.classicAction(p1), '放回');
  game.act(p1);
  assert(corpse.inCoffin);
}
for (const client of [game, linked]) {
  for (const [health,retries,spills,stars] of [[85,0,0,3],[84,0,0,2],[60,2,0,2],[59,2,0,1],[90,3,0,1],[90,0,1,2]]) {
    client.start(0);
    client.score(health,retries,spills);
    assert.equal(elements.get('resStars').textContent,'⭐'.repeat(stars)+'☆'.repeat(3-stars));
    if (retries===3) assert.match(elements.get('resStarHint').textContent,/读档至多/);
    if (spills) assert.match(elements.get('resStarHint').textContent,/零掉出/);
  }
  const message = () => { client.updateAlert(); return elements.get('alertBanner').textContent; };
  client.start(28);
  const gate = client.course().duetGates[0];
  const {p1,p2} = client.state();
  Object.assign(p1, {x:gate.left,y:gate.y,grounded:true});
  Object.assign(p2, {x:gate.right,y:gate.y,grounded:true});
  client.stepDuetGates(0.2);
  assert.match(message(), /站稳/);
  p2.grounded = false;
  client.stepDuetGates(0.1);
  assert.match(message(), /右侧/);
  p2.grounded = true;
  client.stepDuetGates(0.1);
  assert(!gate.opened);
  client.stepDuetGates(0.2);
  assert.match(message(), /可以通过/);
  client.respawn();
  assert(gate.opened);
  client.start(27);
  const lift = client.course().lifts.find(l=>l.banks);
  Object.assign(client.state().p2,{x:lift.x1+30,y:lift.y,grounded:true});
  assert.match(message(), /等 P1/);
  lift.ride=0.5;
  client.state().p2.grounded=false;
  assert.match(message(), /运行中/);
  lift.ride=1;
  assert.match(message(), /已靠岸/);
  client.respawn();
  assert.equal(lift.ride,0);
}

// Stale open tabs in each mode must not remove another level's win or downgrade its best.
for (const [client, key] of [[game, 'fb_abyss_stars_v2'], [linked, 'fb_steady_stars_v2']]) {
  const disk = JSON.parse(saved.get(key));
  saved.set(key, JSON.stringify({...disk, 6: 3, 7: 2}));
  client.start(5);
  client.score(30, 3, 1);
  assert.equal(JSON.parse(saved.get(key))[6], 3, '重玩获得一星不能覆盖另一个标签页的三星');
  client.start(7);
  client.score(90, 0, 0);
  const after = JSON.parse(saved.get(key));
  assert.equal(after[7], 2, '新通关不能删除另一个标签页的历史关卡');
  assert.equal(after[8], 3);
}
// A second tab can overwrite the old summary in a simultaneous write. Independent
// receipts must reconstruct the wins in a freshly opened tab, even with a bad legacy value.
for (const [mode,key] of [['', 'fb_abyss_stars_v2'], ['?mode=steady','fb_steady_stars_v2']]) {
  saved.set(key, 'null');
  const freshWindow = {...window,location:{href:'https://game.test/'+mode},addEventListener(){}};
  runGameScripts({...sandbox, window:freshWindow, document:{...document,body:element()}, URL}, probe);
  freshWindow.__physicsTest.start(9);
  freshWindow.__physicsTest.score(95,0,0);
  const disk = JSON.parse(saved.get(key));
  assert.equal(disk[6], 3);
  assert.equal(disk[8], 3);
  assert.equal(disk[10], 3);
}
console.log('两个模式：旧标签页不能丢关卡、降星；兼容旧存档并能恢复各关最高星。');
