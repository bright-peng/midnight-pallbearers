import assert from 'node:assert/strict';
import worker, { Room } from '../multiplayer/worker.mjs';

class Socket {
  constructor() { this.readyState = 1; this.attachment = { role: null }; this.messages = []; }
  serializeAttachment(data) { this.attachment = data; }
  deserializeAttachment() { return this.attachment; }
  send(data) { this.messages.push(JSON.parse(data)); }
  close(code) { this.readyState = 3; this.closeCode = code; }
}
const data = new Map();
const sockets = [];
const storage = {
  get: async (key) => data.get(key),
  put: async (key, value) => data.set(key, value),
  deleteAll: async () => data.clear(),
  deleteAlarm: async () => {},
  setAlarm: async (at) => { storage.alarm = at; },
};
const ctx = { storage, getWebSockets: () => sockets, blockConcurrencyWhile: async (fn) => fn() };
const room = new Room(ctx);
const connect = () => { const socket = new Socket(); sockets.push(socket); return socket; };
const send = (socket, message) => room.webSocketMessage(socket, JSON.stringify(message));
const hostToken = 'a'.repeat(32), guestToken = 'b'.repeat(32);

const early = connect();
await send(early, { type: 'join', role: 'guest', token: guestToken });
assert.equal(early.closeCode, 4004);
const host = connect();
await send(host, { type: 'join', role: 'host', token: hostToken });
const guest = connect();
await send(guest, { type: 'join', role: 'guest', token: guestToken });
assert.deepEqual(host.messages.at(-1), { type: 'presence', host: true, guest: true });
assert.deepEqual(guest.messages.at(-1), { type: 'presence', host: true, guest: true });

const extra = connect();
await send(extra, { type: 'join', role: 'guest', token: 'c'.repeat(32) });
assert.equal(extra.closeCode, 4001, '一个房间只能有一位客人');
await send(guest, { type: 'input', keys: { right: true } });
assert.equal(host.messages.at(-1).type, 'input');
const guestMessageCount = guest.messages.length;
await send(guest, { type: 'state', state: {} });
assert.equal(guest.messages.length, guestMessageCount, '客人不能伪造主机状态');
await send(host, { type: 'state', state: { level: 1 } });
assert.equal(guest.messages.at(-1).state.level, 1);

const replacement = connect();
await send(replacement, { type: 'join', role: 'host', token: hostToken });
assert.equal(host.closeCode, 4000, '房主重连应替换旧连接');
assert.deepEqual(guest.messages.at(-1), { type: 'presence', host: true, guest: true });
replacement.close(1000);
await room.webSocketClose(replacement);
assert.equal(guest.messages.at(-1).host, false);
assert.ok(storage.alarm > Date.now());
await room.alarm();
assert.equal(guest.closeCode, 4004);
assert.equal(data.size, 0);

const noRoom = await worker.fetch(new Request('https://room.example/invalid'), {});
assert.equal(noRoom.status, 404);
const forbidden = await worker.fetch(new Request(`https://room.example/room/${'d'.repeat(32)}`, { headers: { Origin: 'https://example.com', Upgrade: 'websocket' } }), {});
assert.equal(forbidden.status, 403);
console.log('房间创建、加入、转发、满员、重连与清理：通过');
