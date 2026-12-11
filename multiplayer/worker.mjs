const ID = /^[a-f0-9]{32}$/;
const MAX_MESSAGE = 65536;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return Response.json({ ok: true });
    const match = /^\/room\/([a-f0-9]{32})$/.exec(url.pathname);
    if (!match) return new Response('Not found', { status: 404 });
    const origin = request.headers.get('Origin');
    if (origin && origin !== 'https://bright-peng.github.io' && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return new Response('Origin not allowed', { status: 403 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
  },
};

export class Room {
  constructor(ctx) { this.ctx = ctx; }

  async fetch() {
    if (this.ctx.getWebSockets().filter((socket) => socket.readyState === 1).length >= 4) {
      return new Response('Room full', { status: 429 });
    }
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  peers(excluded = null) {
    return this.ctx.getWebSockets().filter((socket) => socket !== excluded && socket.readyState === 1 && socket.deserializeAttachment()?.role);
  }

  presence(excluded = null) {
    const peers = this.peers(excluded);
    const roles = peers.map((socket) => socket.deserializeAttachment().role);
    for (const socket of peers) socket.send(JSON.stringify({ type: 'presence', host: roles.includes('host'), guest: roles.includes('guest') }));
  }

  async join(socket, message) {
    if (!['host', 'guest'].includes(message.role) || !ID.test(message.token || '')) return socket.close(1008, 'Invalid join');
    const hostToken = await this.ctx.storage.get('hostToken');
    if (message.role === 'guest' && !hostToken) return socket.close(4004, 'Room not found');
    if (message.role === 'host' && hostToken && message.token !== hostToken) return socket.close(4003, 'Room already owned');
    const occupied = this.peers(socket).find((peer) => peer.deserializeAttachment().role === message.role);
    if (occupied && occupied.deserializeAttachment().token !== message.token) return socket.close(4001, 'Room full');
    if (occupied) occupied.close(4000, 'Reconnected');
    if (message.role === 'host' && !hostToken) await this.ctx.storage.put('hostToken', message.token);
    if (message.role === 'host') await this.ctx.storage.deleteAlarm();
    socket.serializeAttachment({ role: message.role, token: message.token });
    socket.send(JSON.stringify({ type: 'joined', role: message.role }));
    this.presence(occupied);
  }

  async webSocketMessage(socket, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return socket.close(1009, 'Message too large');
    let message;
    try { message = JSON.parse(raw); } catch (_) { return socket.close(1007, 'Invalid message'); }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return socket.close(1007, 'Invalid message');
    const role = socket.deserializeAttachment()?.role;
    if (!role) {
      if (message.type !== 'join') return socket.close(1008, 'Join required');
      return this.ctx.blockConcurrencyWhile(() => this.join(socket, message));
    }
    const permitted = role === 'host' ? ['state', 'sound', 'availability'] : ['input', 'action', 'command', 'availability'];
    if (!permitted.includes(message.type)) return;
    for (const peer of this.peers(socket)) if (peer.deserializeAttachment().role !== role) peer.send(raw);
  }

  async webSocketClose(socket) {
    const role = socket.deserializeAttachment()?.role;
    this.presence(socket);
    if (role === 'host') await this.ctx.storage.setAlarm(Date.now() + 15 * 60 * 1000);
  }

  async webSocketError(socket) { await this.webSocketClose(socket); }

  async alarm() {
    if (this.peers().some((socket) => socket.deserializeAttachment().role === 'host')) return;
    for (const socket of this.peers()) socket.close(4004, 'Room expired');
    await this.ctx.storage.deleteAll();
  }
}
