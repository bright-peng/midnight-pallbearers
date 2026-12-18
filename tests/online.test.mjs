import assert from 'node:assert/strict';
import { randomFillSync } from 'node:crypto';
import { runGameScripts } from './browser-scripts.mjs';

class FakeSocket {
  static sockets = [];
  constructor() { this.readyState = 0; this.handlers = new Map(); FakeSocket.sockets.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
  addEventListener(type, fn) { this.handlers.set(type, fn); }
  emit(type, event) { this.handlers.get(type)?.(event); }
  send(raw) {
    const message = JSON.parse(raw);
    if (message.type === 'join') {
      this.role = message.role;
      this.emit('message', { data: JSON.stringify({ type: 'joined', role: this.role }) });
      FakeSocket.presence();
    } else {
      for (const peer of FakeSocket.sockets) if (peer !== this && peer.readyState === 1 && peer.role && peer.role !== this.role) peer.emit('message', { data: raw });
    }
  }
  close(code = 1000) { this.readyState = 3; this.emit('close', { code }); FakeSocket.presence(); }
  static presence() {
    const active = FakeSocket.sockets.filter((socket) => socket.readyState === 1 && socket.role);
    const data = JSON.stringify({ type: 'presence', host: active.some((s) => s.role === 'host'), guest: active.some((s) => s.role === 'guest') });
    for (const socket of active) socket.emit('message', { data });
  }
}

function makeClient(storage = new Map(), search = '') {
  const elements = new Map(), listeners = new Map(), documentListeners = new Map();
  const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
  function element(id = '') {
    const classes = new Set(['levelModal', 'roomModal', 'resultModal', 'rotateOverlay', 'inviteBox', 'btnLeaveRoom'].includes(id) ? ['hidden'] : []);
    return {
      width: 320, height: 24, style: {}, textContent: '', innerHTML: '', value: '',
      classList: { add: (...names) => names.forEach((name) => classes.add(name)), remove: (...names) => names.forEach((name) => classes.delete(name)), contains: (name) => classes.has(name) },
      getContext: () => ctx, appendChild() {}, addEventListener() {}, blur() {}, getAttribute() { return null; }, setAttribute() {},
    };
  }
  const document = {
    body: element(), hidden: false, activeElement: null,
    getElementById(id) { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); },
    createElement: () => element(), querySelectorAll: () => [],
    addEventListener(type, fn) { if (!documentListeners.has(type)) documentListeners.set(type, []); documentListeners.get(type).push(fn); },
  };
  const window = {
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    crypto: { getRandomValues: randomFillSync },
    location: { href: 'https://bright-peng.github.io/midnight-pallbearers/fallbearers_the_abyss.html' + search },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
  };
  window.history = { replaceState: (_state, _title, url) => { window.location.href = url; } };
  const sandbox = {
    window, document, navigator: { maxTouchPoints: 0 }, URL, WebSocket: FakeSocket,
    sessionStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    localStorage: { getItem: () => null, setItem() {} }, requestAnimationFrame() {}, setTimeout() {}, clearTimeout() {}, setInterval() {}, console,
  };
  const probe = `window.__onlineTest = { connectRoom, online, onlineCanPlay, step: stepPhysics, update: updateOnline, loadLevel, input, reportContact, duet: () => duetGates, gateStep: stepDuetGates, contacts: () => particles.filter(p => p.kind === "contact").length, state: () => ({ p1, p2, coffin, corpse, gameState, curLvIdx, levelElapsed }) };\n`;
  runGameScripts(sandbox, probe);
  window.onload();
  const key = (code, down = true) => {
    for (const listener of listeners.get(down ? 'keydown' : 'keyup') ?? []) listener({ code, preventDefault() {} });
  };
  return { game: window.__onlineTest, document, documentListeners, key };
}

const hostStorage = new Map();
const host = makeClient(hostStorage), guest = makeClient();
const room = 'f'.repeat(32);
host.game.connectRoom('host', room);
guest.game.connectRoom('guest', room);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(host.game.onlineCanPlay(), true);
assert.equal(guest.game.onlineCanPlay(), true);

for (let i = 0; i < 7; i++) { host.game.update(1 / 60); guest.game.update(1 / 60); }
host.key('KeyD');
guest.key('KeyD');
guest.key('ArrowRight');
guest.key('KeyD', false);
assert.equal(host.game.input.p2Right, true, '松开同方向的一个键不应取消另一个键');
for (let i = 0; i < 90; i++) { host.game.step(1 / 60); host.game.update(1 / 60); guest.game.update(1 / 60); }
const a = host.game.state(), b = guest.game.state();
assert.ok(a.p1.x > 250 && a.p2.x > 380, '两台设备的输入都应驱动房主世界');
assert.ok(Math.abs(a.coffin.x - b.coffin.x) < 50 && Math.abs(a.p2.x - b.p2.x) < 50, '客人应收到共享状态');
guest.key('ArrowRight', false);
host.key('KeyD', false);
guest.key('KeyF');
assert.equal(host.game.state().p2.holding, false, '客人拾放操作应由房主执行');

host.key('KeyD');
guest.key('ArrowRight');
guest.document.getElementById('btnRoom').onclick();
assert.equal(host.game.onlineCanPlay(), false, '伙伴打开联机菜单时双方暂停');
assert.equal(host.game.input.p1Right || host.game.input.p2Right, false, '暂停后双方旧输入清空');
guest.document.getElementById('btnCloseRoom').onclick();
assert.equal(host.game.onlineCanPlay(), true);
assert.equal(host.game.input.p1Right || host.game.input.p2Right, false, '关闭菜单不应恢复旧输入');
guest.document.hidden = true;
for (const listener of guest.documentListeners.get('visibilitychange')) listener();
const pausedAt = host.game.state().levelElapsed;
for (let i = 0; i < 30; i++) host.game.step(1 / 60);
assert.equal(host.game.state().levelElapsed, pausedAt, '客人切后台时双方暂停');
guest.document.hidden = false;
for (const listener of guest.documentListeners.get('visibilitychange')) listener();
host.game.step(1 / 60);
assert.ok(host.game.state().levelElapsed > pausedAt);

guest.game.loadLevel(1);
for (let i = 0; i < 12; i++) { host.game.update(1 / 60); guest.game.update(1 / 60); }
assert.equal(host.game.state().curLvIdx, 1);
assert.equal(guest.game.state().curLvIdx, 1, '选关应同步到另一台设备');
host.game.online.lastPeerAt = Date.now() - 4000;
host.game.update(1 / 60);
assert.equal(host.game.onlineCanPlay(), false, '连接未关闭但同伴失联时也应暂停');
guest.game.update(1.1);
assert.equal(host.game.onlineCanPlay(), true, '同伴心跳恢复后应继续');
const beforeRefresh = host.game.state();
beforeRefresh.p1.x = 434;
beforeRefresh.p2.x = 566;
beforeRefresh.coffin.x = 500;
for (let i = 0; i < 90; i++) { host.game.update(1 / 60); guest.game.update(1 / 60); }
host.game.online.socket.close();
assert.equal(guest.game.onlineCanPlay(), false);
const reloadedHost = makeClient(hostStorage);
reloadedHost.game.connectRoom('host', room);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(reloadedHost.game.state().curLvIdx, 1, '房主刷新后应恢复原关卡');
assert.ok(Math.abs(reloadedHost.game.state().coffin.x - 500) < 1, '房主刷新后应恢复最近的物理状态');
guest.game.online.socket.close();
assert.equal(reloadedHost.game.onlineCanPlay(), false, '断线时房主应暂停');
console.log('双端输入、共享物理状态、后台暂停、选关、断线和房主恢复：通过');
reloadedHost.game.online.socket.close();
const slowHost = makeClient(undefined, '?mode=steady');
const slowGuest = makeClient(undefined, '?mode=steady');
slowHost.game.connectRoom('host', room);
const invite = new URL(slowHost.document.getElementById('roomLink').value);
assert.equal(invite.searchParams.get('mode'), 'steady');
slowGuest.game.connectRoom('guest', invite.searchParams.get('room'));
await new Promise(resolve => setImmediate(resolve));
assert.ok(slowHost.game.onlineCanPlay());
slowHost.key('KeyF');
slowGuest.game.online.socket.send(JSON.stringify({ type: 'action', action: 'act' }));
for (let i = 0; i < 10; i++) { slowHost.game.step(1 / 60); slowHost.game.update(1 / 60); slowGuest.game.update(1 / 60); }
assert.ok(slowHost.game.state().p1.holding && slowHost.game.state().p2.holding);
assert.ok(slowGuest.game.state().p1.holding && slowGuest.game.state().p2.holding);
for (const node of slowHost.game.state().corpse.nodes) { node.x -= 130; node.ox -= 130; }
function tickOnline(count) {
  for (let i = 0; i < count; i++) {
    slowHost.game.step(1 / 60);
    slowHost.game.update(1 / 60);
    slowGuest.game.update(1 / 60);
  }
}
tickOnline(120);
assert.ok(slowGuest.game.state().corpse.spilled);
slowGuest.key('KeyF');
tickOnline(30);
for (const client of [slowHost, slowGuest]) {
  const { p1, p2, corpse } = client.game.state();
  assert.ok(p1.holding && p2.holding && corpse.inCoffin && !corpse.spilled);
}
console.log('稳抬版联机邀请、双端握持与客人收回遗体：通过');

slowHost.game.loadLevel(25);
tickOnline(12);
assert.equal(slowGuest.game.state().curLvIdx, 25, '新河流关只由房主选关也能同步');
slowHost.game.reportContact(760, 466, 'splash', 0.8);
tickOnline(12);
assert.equal(slowGuest.game.contacts(), 1, '客端应显示一次水花，而不是每个收到的状态都重播');
tickOnline(24);
assert.equal(slowGuest.game.contacts(), 0, '水花结束后重复的状态不应重播');
console.log('追加关联机选关、客端水花单次触发：通过');

slowHost.game.loadLevel(28);
tickOnline(12);
assert.equal(slowGuest.game.state().curLvIdx, 28);
const gate = slowHost.game.duet()[0];
const bearers = slowHost.game.state();
Object.assign(bearers.p1, { x: gate.left, y: gate.y, grounded: true });
slowHost.game.gateStep(0.6);
assert.equal(gate.opened, false, 'one footplate is not enough');
Object.assign(bearers.p2, { x: gate.right, y: gate.y, grounded: true });
slowHost.game.gateStep(0.12);
assert.equal(gate.opened, false, 'both players must hold long enough');
slowHost.game.gateStep(0.18);
assert.equal(gate.opened, true);
tickOnline(12);
assert.equal(slowGuest.game.duet()[0].opened, true, 'host gate must open for guest too');
console.log('双踏板需要两人，开门状态在两端一致：通过');
