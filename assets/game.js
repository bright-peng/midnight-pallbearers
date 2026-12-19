(function () {
  'use strict';

  /***********************************************************************
   * MIDNIGHT PALLBEARERS (午夜抬棺)
   * Zero-dependency pure Canvas 2D + Deterministic 60Hz Physics + Web Audio
   ***********************************************************************/

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const mmCanvas = document.getElementById('minimapCanvas');
  const mmCtx = mmCanvas.getContext('2d');

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const hypot = (x, y) => Math.sqrt(x * x + y * y);

  // Deterministic PRNG (Mulberry32) so each generated level is identical every play
  function makeRNG(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // =====================================================================
  // 1. CINEMATIC SUSPENSE & THRILLER PROCEDURAL WEB AUDIO ENGINE
  // =====================================================================
  const audio = createMidnightSoundEngine({ clamp, lerp });

  ['pointerdown', 'touchstart', 'keydown'].forEach((ev) => {
    window.addEventListener(ev, () => audio.init(), { passive: true });
  });

  // =====================================================================
  // 2. PROCEDURAL DARK VICTORIAN TEXTURES, BIOMES & LEVEL DEFINITIONS
  // =====================================================================
  const Tex = {};

  function makePattern(size, drawFn) {
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d');
    drawFn(octx, size);
    return ctx.createPattern(off, 'repeat');
  }

  function buildTextures() {
    Tex.oak = makePattern(64, (c, s) => {
      c.fillStyle = '#454545';
      c.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 3) {
        c.fillStyle = y % 6 === 0 ? 'rgba(5, 5, 5, 0.42)' : 'rgba(190, 190, 190, 0.12)';
        c.fillRect(0, y, s, 1.5);
      }
      c.strokeStyle = 'rgba(8, 8, 8, 0.48)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(0, 20); c.bezierCurveTo(22, 16, 42, 26, s, 20);
      c.moveTo(0, 48); c.bezierCurveTo(18, 54, 46, 42, s, 48);
      c.stroke();
    });

    Tex.velvet = makePattern(32, (c, s) => {
      c.fillStyle = '#292929';
      c.fillRect(0, 0, s, s);
      c.fillStyle = 'rgba(180, 180, 180, 0.13)';
      for (let i = 0; i < 24; i++) c.fillRect((i * 13) % s, (i * 7) % s, 3, 2);
    });

    Tex.cobble = makePattern(64, (c, s) => {
      c.fillStyle = '#1b1d24';
      c.fillRect(0, 0, s, s);
      c.strokeStyle = '#0e1015';
      c.lineWidth = 2;
      for (let row = 0; row < 4; row++) {
        const off = (row % 2) * 16;
        for (let col = -1; col < 3; col++) {
          c.fillStyle = (row + col) % 2 === 0 ? '#232630' : '#1e212a';
          c.fillRect(col * 32 + off + 1, row * 16 + 1, 30, 14);
          c.strokeRect(col * 32 + off, row * 16, 32, 16);
        }
      }
    });

    Tex.mud = makePattern(64, (c, s) => {
      c.fillStyle = '#241b12';
      c.fillRect(0, 0, s, s);
      for (let i = 0; i < 40; i++) {
        c.fillStyle = i % 2 === 0 ? 'rgba(62, 46, 28, 0.35)' : 'rgba(14, 10, 6, 0.45)';
        c.beginPath();
        c.ellipse((i * 19) % s, (i * 29) % s, 7, 3, 0.2, 0, Math.PI * 2);
        c.fill();
      }
    });

    Tex.rock = makePattern(64, (c, s) => {
      c.fillStyle = '#1d2027';
      c.fillRect(0, 0, s, s);
      c.fillStyle = '#292d37';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(36, 18); c.lineTo(14, 48); c.closePath(); c.fill();
      c.fillStyle = '#13151b';
      c.beginPath(); c.moveTo(36, 18); c.lineTo(64, 4); c.lineTo(54, 60); c.closePath(); c.fill();
    });

    Tex.storm = makePattern(64, (c, s) => {
      c.fillStyle = '#141720';
      c.fillRect(0, 0, s, s);
      c.strokeStyle = 'rgba(72, 84, 108, 0.22)';
      c.lineWidth = 1.5;
      for (let i = 0; i < s; i += 16) {
        c.beginPath(); c.moveTo(0, i); c.lineTo(s, i + 6); c.stroke();
      }
    });
  }

  const { BIOMES, DIFF_TIERS, LEVEL_DEFS } = MidnightLevels;

  // =====================================================================
  // 3. GLOBAL GAME STATE & INPUTS
  // =====================================================================
  let W = 1280, H = 720, dpr = 1, camScale = 1;
  let portraitBlocked = false;
  let curLvIdx = 0;
  let gameState = 'menu'; // 'menu' | 'playing' | 'won' | 'lost'
  let timeTotal = 0;
  let levelElapsed = 0;
  let spawnGrace = 1.4;
  let slowMoTimer = 0;
  let shakeAmp = 0;
  let flashAlpha = 0;
  let windForce = 0;
  let windGustTimer = 0;
  let boulderTimer = 2.0;
  let creakCd = 0;
  let pendingFail = null; // { timer, reason, title, sub }
  let respawnsCount = 0;
  let spillCount = 0;

  const steady = window.location ? new URL(window.location.href).searchParams.get('mode') === 'steady' : false;
  const pace = steady ? 0.7 : 1;
  const starsKey = steady ? 'fb_steady_stars_v2' : 'fb_abyss_stars_v2';
  if (steady) {
    document.body.classList.add('steady');
    document.title = '午夜抬棺 · 稳抬版';
  }
  // Keep the legacy summary for existing saves. Each new win also has a
  // mode + level + tier receipt: two tabs cannot erase each other's best
  // even if both read the same summary and finish at exactly the same time.
  const savedStars = {};
  const starReceipt = (id, tier) => starsKey + ':win:' + id + ':' + tier;
  function refreshStars() {
    try {
      const raw = localStorage.getItem(starsKey);
      let legacy = null;
      try { legacy = JSON.parse(raw); } catch (_) { /* receipts are still usable */ }
      for (const { id } of LEVEL_DEFS) {
        const prev = legacy?.[id];
        let best = Math.max(savedStars[id] || 0, Number.isInteger(prev) && prev >= 1 && prev <= 3 ? prev : 0);
        for (let tier = 3; tier > best; tier--) {
          if (localStorage.getItem(starReceipt(id, tier)) === '1') { best = tier; break; }
        }
        if (best) savedStars[id] = best;
      }
    } catch (_) { /* storage unavailable: keep session progress */ }
  }
  function recordStars(id, tier) {
    refreshStars();
    const best = savedStars[id] = Math.max(savedStars[id] || 0, tier);
    try { localStorage.setItem(starReceipt(id, best), '1'); } catch (_) {}
    try { localStorage.setItem(starsKey, JSON.stringify(savedStars)); } catch (_) {}
  }
  refreshStars();

  // World geometry & entities
  let spans = [];        // Array of terrain spans: [{ pts: [{x, y, surf}] }]
  let rivers = [], duetGates = [];
  let contactEvent = null, contactSeq = 0, remoteContact = -1, contactCd = 0;
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let gaps = [];         // Array of abyss gaps: [{ x1, x2 }]
  let crumbles = [];     // Crumbling ledges
  let seesaws = [];      // Abyss seesaw planks
  let bridges = [];      // Swaying rope bridges
  let lifts = [];        // Vertical counterweight lifts
  let manholes = [];     // Open sewer manholes on road
  let archways = [];     // Low iron-spike stone archways
  let mourners = [];     // Background Victorian spectators
  let checkpoints = [];  // Lantern checkpoints
  let activeCp = null;   // { x, y, idx }
  let finishX = 11000;
  let finishY = 460;
  let minWorldY = 0;
  let maxWorldY = 900;

  // Dynamic objects
  let p1 = null;
  let p2 = null;
  let coffin = null;
  let corpse = null;
  let boulders = [];
  let particles = [];
  let bloodStains = [];
  let weather = [];
  let cam = { x: 0, y: 260 };

  let stairWait = 0;
  let strideMode = '', strideTime = 0;
  const input = {
    p1Left: false, p1Right: false, p1Up: false, p1Down: false, p1JumpBuf: 0,
    p2Left: false, p2Right: false, p2Up: false, p2Down: false, p2JumpBuf: 0
  };
  const online = {
    role: null, room: '', token: '', socket: null, connected: false, peer: false, peerReady: false,
    localReady: false, retry: null, retryCount: 0, epoch: 0, receivedEpoch: -1, target: null,
    sendTimer: 0, inputTimer: 0, heartbeatTimer: 0, saveTimer: 0, lastPeerAt: 0, soundDepth: 0, closing: false, audioState: null,
  };
  const activePointers = new Map();
  const directionKeys = new Map();
  const directionTaps = new Set();
  const directions = ['Left', 'Right', 'Up', 'Down'];
  const localKeys = {
    KeyA: 'p1Left', KeyD: 'p1Right', KeyW: 'p1Up', KeyS: 'p1Down', Space: 'p1Jump', KeyE: 'p1Jump', KeyF: 'p1Act',
    ArrowLeft: 'p2Left', ArrowRight: 'p2Right', ArrowUp: 'p2Up', ArrowDown: 'p2Down', Enter: 'p2Jump', ShiftRight: 'p2Jump', KeyL: 'p2Jump', KeyK: 'p2Act',
  };

  function gameSurfaceOpen() {
    return !document.hidden && !portraitBlocked &&
      document.getElementById('levelModal').classList.contains('hidden') &&
      document.getElementById('roomModal').classList.contains('hidden');
  }

  function canControl() {
    return gameState === 'playing' && gameSurfaceOpen() && (!online.role || onlineCanPlay());
  }

  const directionHeld = ctrl => [...directionKeys.values()].includes(ctrl) ||
    [...activePointers.values()].some(item => item.ctrl === ctrl);

  function refreshDirection(ctrl, press = false, cancel = false) {
    const held = directionHeld(ctrl);
    if (cancel && !held) directionTaps.delete(ctrl);
    // A full tap between two fixed ticks still participates in one local physics tick.
    if (press && !input[ctrl] && !online.role) directionTaps.add(ctrl);
    const next = held || directionTaps.has(ctrl);
    if (input[ctrl] === next) return;
    input[ctrl] = next;
    if (online.role === 'guest') sendOnlineInput();
  }

  function consumeDirectionTaps() {
    for (const ctrl of directionTaps) input[ctrl] = directionHeld(ctrl);
    directionTaps.clear();
  }

  function releasePointer(pointerId, cancel = false) {
    const held = activePointers.get(pointerId);
    if (!held) return;
    activePointers.delete(pointerId);
    if (![...activePointers.values()].some(item => item.ctrl === held.ctrl)) held.btn.classList.remove('active');
    if (directions.includes(held.ctrl.slice(2))) refreshDirection(held.ctrl, false, cancel);
  }

  function clearInputs() {
    strideMode = ''; strideTime = 0; stairWait = 0;
    directionKeys.clear();
    directionTaps.clear();
    for (const key of Object.keys(input)) input[key] = key.endsWith('JumpBuf') ? 0 : false;
    const pointers = [...activePointers];
    activePointers.clear();
    for (const [id, held] of pointers) {
      held.btn.classList.remove('active');
      try { if (held.btn.hasPointerCapture(id)) held.btn.releasePointerCapture(id); } catch (_) {}
    }
    if (online.role === 'guest') sendOnlineInput();
  }

  const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  let showTouch = isTouchDevice;

  function syncTouchVisibility() {
    document.getElementById('touchControls').style.display = showTouch ? 'flex' : 'none';
    document.getElementById('desktopHint').style.display = showTouch ? 'none' : 'flex';
  }

  function cameraAnchorY() {
    return isTouchDevice && H < 500 ? (H < 360 ? 0.40 : 0.45) : 0.54;
  }

  // =====================================================================
  // 4. TOASTS & PARTICLES
  // =====================================================================
  function showToast(text, cls = 'gore-toast') {
    const box = document.getElementById('toastBox');
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    box.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 2100);
  }

  function spawnDust(x, y, count = 7, color = '#9a9386') {
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * Math.random();
      const spd = 25 + Math.random() * 85;
      particles.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y - 2,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 15,
        r: 2.5 + Math.random() * 4,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        color,
        kind: 'dust'
      });
    }
  }

  function riverAt(x, y) {
    return rivers.find((r) => x >= r.x1 && x <= r.x2 && y >= r.y);
  }

  function showContact(hit) {
    const wet = hit.kind === 'splash';
    spawnDust(hit.x, hit.y, 5 + Math.round(hit.power * 12), wet ? '#9cd4d0' : '#d5b48f');
    particles.push({ x: hit.x, y: hit.y, vx: 0, vy: 0, r: 4, life: 0.28, maxLife: 0.28, kind: 'contact', color: wet ? '#bce5e0' : '#f2dbac' });
    if (!motionQuery?.matches) shakeAmp = Math.max(shakeAmp, (wet ? 2 : 6) * hit.power);
  }

  function reportContact(x, y, kind, power) {
    if (contactCd > 0) return;
    contactCd = 0.15;
    contactEvent = { id: ++contactSeq, x, y, kind, power: clamp(power, 0.18, 1) };
    showContact(contactEvent);
    if (kind === 'splash') audio.playSplash(contactEvent.power);
    else audio.playThud(contactEvent.power);
  }

  function spawnBloodBurst(x, y, count = 22) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 240;
      const isBone = i % 6 === 0;
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90,
        r: isBone ? 3.5 + Math.random() * 3 : 2 + Math.random() * 4.5,
        life: isBone ? 1.4 : 0.75 + Math.random() * 0.5,
        maxLife: isBone ? 1.4 : 1.25,
        color: isBone ? '#e7dec8' : (i % 2 === 0 ? '#991b1b' : '#dc2626'),
        kind: isBone ? 'bone' : 'blood',
        rot: Math.random() * 6.28,
        vrot: (Math.random() - 0.5) * 14
      });
    }
  }

  function addBloodStain(x, y) {
    if (bloodStains.length > 90) bloodStains.shift();
    bloodStains.push({ x, y, w: 12 + Math.random() * 18 });
  }

  // =====================================================================
  // 5. MASSIVE LEVEL GENERATOR (10.8km - 18.5km WITH 9+ SET PIECES)
  // =====================================================================
  function buildMassiveLevel(lv) {
    const rng = makeRNG(lv.id * 97331 + 1337);
    spans = [];
    gaps = [];
    rivers = []; duetGates = []; contactEvent = null; remoteContact = -1; contactCd = 0;
    crumbles = [];
    seesaws = [];
    bridges = [];
    lifts = [];
    manholes = [];
    archways = [];
    mourners = [];
    checkpoints = [];
    boulders = [];
    particles = [];
    bloodStains = [];

    const baseSurf = lv.biome === 'mud' ? 'mud' : (lv.biome === 'mountain' ? 'rock' : 'stone');
    let cx = -240;
    let cy = 460;
    let curSpan = { pts: [{ x: cx, y: cy, surf: baseSurf }] };

    function addSeg(nx, ny, surf = baseSurf) {
      ny = clamp(ny, 80, 840);
      cx = nx;
      cy = ny;
      curSpan.pts.push({ x: cx, y: cy, surf });
    }

    function endSpanAndGap(gapW, dy = 0) {
      spans.push(curSpan);
      const gx1 = cx;
      const gx2 = cx + gapW;
      gaps.push({ x1: gx1, x2: gx2 });
      cx = gx2;
      cy = clamp(cy + dy, 90, 820);
      curSpan = { pts: [{ x: cx, y: cy, surf: baseSurf }] };
    }

    function addMournerCluster(baseX, baseY, count) {
      let lastType = -1;
      for (let i = 0; i < count; i++) {
        const variant = Math.floor(rng() * 4);
        const type = variant === lastType ? (variant + 1) % 4 : variant;
        lastType = type;
        mourners.push({
          x: baseX + i * 44 + (rng() - 0.5) * 12,
          y: baseY,
          type,
          height: 108 + rng() * 20,
          facing: rng() < 0.5 ? 1 : -1
        });
      }
    }

    // Starting funeral courtyard
    addSeg(620, cy, baseSurf);
    addMournerCluster(250, cy, 3);
    mourners[0].type = 0; mourners[1].type = 1; mourners[2].type = 2;
    mourners.push({ x: 382, y: cy, type: 3, height: 116, facing: 1 });

    let nextCpX = lv.boss ? 2850 : 2350;
    let cpCount = 0;
    if (lv.id === 1) checkpoints.push({ x: 390, y: cy, lit: false, idx: ++cpCount });
    let lastType = '';

    if (lv.route) {
      for (const [kind, n, rise, current] of lv.route) {
        if (kind === 'stairs') {
          for (let i = 0; i < n; i++) {
            addSeg(cx + 40, cy);
            addSeg(cx + 5, cy + rise);
          }
          addSeg(cx + 126, cy);
        } else if (kind === 'checkpoint') {
          addSeg(cx + 280, cy);
          checkpoints.push({ x: cx - 140, y: cy, lit: false, idx: ++cpCount });
        } else if (kind === 'arch') {
          addSeg(cx + 350, cy);
          archways.push({ x: cx - 175, y: cy, halfW: 58, clearance: 94, hasCrow: false });
        } else if (kind === 'ford') {
          const bankY = cy, entry = 110;
          rivers.push({ x1: cx + 18, x2: cx + n + 2 * entry - 18, y: bankY + 7, depth: rise, current });
          addSeg(cx + entry, bankY + rise, 'river');
          addSeg(cx + n, bankY + rise, 'river');
          addSeg(cx + entry, bankY, 'river');
          addSeg(cx + 175, bankY);
        } else if (kind === 'bridge') {
          const from = cx, shore = cy;
          endSpanAndGap(n);
          bridges.push({ x1: from - 7, y1: shore, x2: cx + 7, y2: cy, sag: 13, sway: 0, swayVel: 0 });
          addSeg(cx + 190, cy);
        } else if (kind === 'elevator') {
          const from = cx, shore = cy;
          endSpanAndGap(n, rise);
          const baseY = (shore + cy) / 2, amp = Math.abs(rise) / 2;
          lifts.push({ x1: from - 5, x2: cx + 5, baseY, amp,
            y: shore, prevY: shore, banks: [shore, cy], ride: 0 });
          addSeg(cx + 270, cy);
        } else if (kind === 'duet') {
          duetGates.push({ left: cx + 112, right: cx + 243, x: cx + 400, y: cy, charge: 0, opened: false, light: 0 });
          addSeg(cx + 550, cy);
        } else if (kind === 'flat') addSeg(cx + n, cy);
      }
    }

    while (!lv.route && cx < lv.len) {
      // Place Lantern Checkpoint every ~2,300–2,750px (or ~2,850–3,350px in Regional Boss Finales)
      if (cx >= nextCpX && cx < lv.len - 950) {
        addSeg(cx + 300, cy, baseSurf);
        checkpoints.push({ x: cx - 150, y: cy, lit: false, idx: ++cpCount });
        if (lv.biome === 'town' || lv.biome === 'storm') addMournerCluster(cx - 210, cy, 2);
        nextCpX = cx + (lv.boss ? 2850 : 2300) + rng() * 500;
        continue;
      }

      let type = lv.pool[Math.floor(rng() * lv.pool.length)];
      if (type === lastType) type = lv.pool[(lv.pool.indexOf(type) + 1) % lv.pool.length];
      lastType = type;

      if (type === 'gauntlet') {
        const variant = Math.floor(rng() * 3);
        if (variant === 0) {
          addSeg(cx + 270, cy, baseSurf);
          manholes.push({ x: cx - 135, y: cy, halfW: Math.min(31, 25 + lv.diff * 1.1) });
          addSeg(cx + 260, cy, baseSurf);
          archways.push({ x: cx - 130, y: cy, halfW: 56, clearance: Math.max(75, 86 - lv.diff * 1.8), hasCrow: true });
          const cCount = 3;
          const totalW = cCount * 205 + 25;
          const gx1 = cx, sy0 = cy;
          endSpanAndGap(totalW, 0);
          for (let i = 0; i < cCount; i++) {
            const lx1 = gx1 + 18 + i * 205;
            crumbles.push({ x1: lx1, x2: lx1 + 166, y: sy0, baseY: sy0, state: 'idle', timer: 0, dy: 0, vy: 0 });
          }
          addSeg(cx + 200, cy, baseSurf);
        } else if (variant === 1) {
          const chuteSurf = lv.biome === 'mud' || lv.biome === 'storm' ? 'mud' : baseSurf;
          addSeg(cx + 290, Math.min(840, cy + 75), chuteSurf);
          addSeg(cx + 80, cy, chuteSurf);
          const swW = 290;
          const gx1 = cx, gy1 = cy;
          endSpanAndGap(swW, 0);
          seesaws.push({ cx: gx1 + swW / 2, cy: gy1 + 4, halfLen: swW / 2 + 8, angle: 0, angVel: 0 });
          addSeg(cx + 150, cy, baseSurf);
          for (let i = 0; i < 2; i++) {
            endSpanAndGap(Math.min(156, 118 + lv.diff * 5 + rng() * 18), (rng() - 0.5) * 36);
            addSeg(cx + 122 + rng() * 24, cy, baseSurf);
          }
          endSpanAndGap(Math.min(152, 115 + lv.diff * 5), 0);
          addSeg(cx + 200, cy, baseSurf);
        } else {
          const dir = cy > 220 ? -1 : 1;
          for (let i = 0; i < 5; i++) {
            addSeg(cx + 42, cy, baseSurf);
            addSeg(cx + 16, cy + dir * 22, baseSurf);
          }
          addSeg(cx + 120, cy, baseSurf);
          const lDir = cy > 240 ? -1 : 1;
          const dY = lDir * (145 + rng() * 55);
          const gx1 = cx, gy1 = cy;
          endSpanAndGap(250, dY);
          const midY = (gy1 + cy) / 2;
          lifts.push({ x1: gx1 + 22, x2: cx - 22, baseY: midY, amp: Math.abs(dY) / 2 + 14, phase: rng() * Math.PI * 2, speed: 1.32, y: midY, prevY: midY });
          addSeg(cx + 250, cy, baseSurf);
          archways.push({ x: cx - 125, y: cy, halfW: 54, clearance: Math.max(75, 86 - lv.diff * 1.8), hasCrow: true });
          addSeg(cx + 230, cy, baseSurf);
          manholes.push({ x: cx - 115, y: cy, halfW: Math.min(31, 25 + lv.diff * 1.1) });
          addSeg(cx + 180, cy, baseSurf);
        }

      } else if (type === 'manhole') {
        const count = lv.boss ? (rng() < 0.55 ? 3 : 2) : (rng() < (0.25 + lv.diff * 0.1) ? 2 : 1);
        for (let i = 0; i < count; i++) {
          addSeg(cx + (lv.boss ? 280 : 320), cy, baseSurf);
          manholes.push({ x: cx - (lv.boss ? 140 : 160), y: cy, halfW: Math.min(31, 24.5 + lv.diff * 1.15) });
          if (i === 0 && rng() < 0.65) addMournerCluster(cx - 240, cy, 2);
        }
        addSeg(cx + 140, cy, baseSurf);

      } else if (type === 'arch') {
        const count = lv.boss ? 2 : (rng() < (0.2 + lv.diff * 0.08) ? 2 : 1);
        for (let i = 0; i < count; i++) {
          addSeg(cx + 320, cy, baseSurf);
          archways.push({
            x: cx - 160,
            y: cy,
            halfW: 54,
            clearance: Math.max(75, 86 - lv.diff * 1.7 + Math.floor(rng() * 3)),
            hasCrow: rng() < 0.7
          });
          if (rng() < 0.7) addMournerCluster(cx - 65, cy, 2 + Math.floor(rng() * 2));
        }
        addSeg(cx + 150, cy, baseSurf);

      } else if (type === 'gap') {
        const maxGap = lv.biome === 'mud' ? 142 : 168;
        const gapW = Math.min(maxGap, 92 + lv.diff * 10 + rng() * 42);
        const dy = (rng() - 0.5) * (30 + lv.diff * 5);
        endSpanAndGap(gapW, dy);
        addSeg(cx + 210, cy, baseSurf);

      } else if (type === 'stairs') {
        const dir = cy > 260 ? -1 : 1;
        const steps = 4 + Math.floor(rng() * 4);
        for (let i = 0; i < steps; i++) {
          addSeg(cx + 46, cy, baseSurf);
          addSeg(cx + 16, cy + dir * 21, baseSurf);
        }
        addSeg(cx + 160, cy, baseSurf);

      } else if (type === 'climb') {
        const climbH = 100 + rng() * 90;
        const run = 240 + rng() * 110;
        addSeg(cx + run, cy - climbH, baseSurf);
        addSeg(cx + 170, cy, baseSurf);

      } else if (type === 'descent') {
        const dropH = 95 + rng() * 85;
        const run = 250 + rng() * 110;
        addSeg(cx + run, cy + dropH, baseSurf);
        addSeg(cx + 180, cy, baseSurf);

      } else if (type === 'pillars') {
        const pCount = 2 + Math.floor(rng() * 2);
        for (let i = 0; i < pCount; i++) {
          const gW = Math.min(155, 108 + lv.diff * 6 + rng() * 26);
          endSpanAndGap(gW, (rng() - 0.5) * 34);
          addSeg(cx + 128 + rng() * 34, cy, baseSurf);
        }
        endSpanAndGap(Math.min(150, 108 + lv.diff * 5), 0);
        addSeg(cx + 190, cy, baseSurf);

      } else if (type === 'crumble') {
        const cCount = 2 + (rng() < 0.45 ? 1 : 0);
        const totalW = cCount * 208 + 24;
        const gx1 = cx, sy0 = cy;
        endSpanAndGap(totalW, 0);
        for (let i = 0; i < cCount; i++) {
          const lx1 = gx1 + 16 + i * 208;
          crumbles.push({ x1: lx1, x2: lx1 + 172, y: sy0, baseY: sy0, state: 'idle', timer: 0, dy: 0, vy: 0 });
        }
        addSeg(cx + 200, cy, baseSurf);

      } else if (type === 'seesaw') {
        const swW = 290 + rng() * 40;
        const gx1 = cx, gy1 = cy;
        endSpanAndGap(swW, 0);
        seesaws.push({ cx: gx1 + swW / 2, cy: gy1 + 4, halfLen: swW / 2 + 8, angle: 0, angVel: 0 });
        addSeg(cx + 190, cy, baseSurf);

      } else if (type === 'bridge') {
        const bW = 340 + rng() * 120;
        const gx1 = cx, gy1 = cy;
        const dy = (rng() - 0.5) * 40;
        endSpanAndGap(bW, dy);
        bridges.push({ x1: gx1 - 6, y1: gy1, x2: cx + 6, y2: cy, sag: 18 + rng() * 14, sway: 0, swayVel: 0 });
        addSeg(cx + 190, cy, baseSurf);

      } else if (type === 'lift') {
        const lDir = cy > 260 ? -1 : 1;
        const dY = lDir * (135 + rng() * 65);
        const gx1 = cx, gy1 = cy;
        endSpanAndGap(255, dY);
        const midY = (gy1 + cy) / 2;
        lifts.push({
          x1: gx1 + 20, x2: cx - 20,
          baseY: midY,
          amp: Math.abs(dY) / 2 + 14,
          phase: rng() * Math.PI * 2,
          speed: 1.05 + lv.diff * 0.08,
          y: midY,
          prevY: midY
        });
        addSeg(cx + 210, cy, baseSurf);

      } else if (type === 'mud') {
        const run = 340 + rng() * 140;
        const drop = 55 + rng() * 55;
        addSeg(cx + run, cy + drop, 'mud');
        addSeg(cx + 90, cy, 'mud');
        endSpanAndGap(Math.min(140, 112 + lv.diff * 5 + rng() * 24), 10);
        addSeg(cx + 230, cy, baseSurf);
      }
    }

    // Final Mausoleum Sanctuary
    addSeg(cx + 520, cy, baseSurf);
    finishX = cx - 230;
    finishY = cy;
    addMournerCluster(finishX - 140, finishY, 3);
    spans.push(curSpan);

    // Compute elevation bounds for minimap
    minWorldY = 9999;
    maxWorldY = -9999;
    for (const sp of spans) {
      for (const p of sp.pts) {
        if (p.y < minWorldY) minWorldY = p.y;
        if (p.y > maxWorldY) maxWorldY = p.y;
      }
    }
    minWorldY -= 40;
    maxWorldY += 40;
  }

  // =====================================================================
  // 6. TERRAIN & DYNAMIC PLATFORM SAMPLING
  // =====================================================================
  function sampleGround(x, footY, ignoreHazards = false) {
    let best = null;
    const consider = (y, slope, surf, liftDy = 0, meta = null) => {
      // Only stand on surfaces at or below (footY - 34) so jumping from underneath works
      if (y < footY - 38) return;
      if (!best || y < best.y) {
        best = { y, slope, surf, liftDy, meta };
      }
    };

    // 1. Static spans
    for (let i = 0; i < spans.length; i++) {
      const pts = spans[i].pts;
      if (x < pts[0].x || x > pts[pts.length - 1].x) continue;
      for (let j = 0; j < pts.length - 1; j++) {
        const a = pts[j], b = pts[j + 1];
        if (x >= a.x && x <= b.x) {
          const t = (b.x === a.x) ? 0 : (x - a.x) / (b.x - a.x);
          const gy = a.y + (b.y - a.y) * t;
          const slope = (b.y - a.y) / Math.max(1, b.x - a.x);
          // Check if x is inside an open manhole cutout
          if (!ignoreHazards) {
            let inHole = false;
            for (let m = 0; m < manholes.length; m++) {
              const mh = manholes[m];
              if (Math.abs(x - mh.x) < mh.halfW - 4 && Math.abs(gy - mh.y) < 16) {
                inHole = true;
                break;
              }
            }
            if (inHole) break;
          }
          consider(gy, slope, b.surf);
          break;
        }
      }
    }

    // 2. Crumbling ledges
    for (let i = 0; i < crumbles.length; i++) {
      const c = crumbles[i];
      if (c.state === 'fallen') continue;
      if (x >= c.x1 && x <= c.x2) {
        consider(c.y + c.dy, 0, 'rock', 0, { type: 'crumble', ref: c });
      }
    }

    // 3. Seesaws
    for (let i = 0; i < seesaws.length; i++) {
      const s = seesaws[i];
      const dx = x - s.cx;
      const halfX = Math.cos(s.angle) * s.halfLen;
      if (Math.abs(dx) <= halfX) {
        const slope = Math.tan(s.angle);
        const sy = s.cy + dx * slope;
        consider(sy, slope, 'wood', 0, { type: 'seesaw', ref: s, dx });
      }
    }

    // 4. Rope bridges
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      if (x >= b.x1 && x <= b.x2) {
        const u = (x - b.x1) / (b.x2 - b.x1);
        const sagAmt = (b.sag + b.sway) * 4 * u * (1 - u);
        const by = lerp(b.y1, b.y2, u) + sagAmt;
        const dSagDx = (b.sag + b.sway) * 4 * (1 - 2 * u) / (b.x2 - b.x1);
        const slope = (b.y2 - b.y1) / (b.x2 - b.x1) + dSagDx;
        consider(by, slope, 'wood', 0, { type: 'bridge', ref: b });
      }
    }

    // 5. Counterweight lifts
    for (let i = 0; i < lifts.length; i++) {
      const l = lifts[i];
      if (x >= l.x1 && x <= l.x2) {
        consider(l.y, 0, 'wood', l.y - l.prevY, { type: 'lift', ref: l });
      }
    }

    return best;
  }

  // =====================================================================
  // 7. ACTORS: BEARERS, COFFIN & RESILIENT VERLET CORPSE
  // =====================================================================
  const COFFIN_LEN = 148;
  const COFFIN_HALF = COFFIN_LEN / 2;

  function createBearer(id, x, y) {
    return {
      id,
      x, y,
      vx: 0, vy: 0,
      facing: 1,
      grounded: true,
      coyote: 0,
      jumpLock: 0,
      surf: 'stone',
      walkPhase: 0,
      crouch: 0,      // 0 = standing, 1 = deep single-knee kneel
      armLift: 0,     // -0.4 .. +0.6 fine palm height adjust
      holding: true,  // Holding coffin grip point?
      carryCorpse: false,
      gripStrain: 0,  // 0..1 visual & slip warning
      inManhole: false,
      manholeX: 0,
      bonkCd: 0
    };
  }

  function createCorpseInCoffin(cx, cy, ang) {
    const cos = Math.cos(ang), sin = Math.sin(ang);
    // 8 realistic anatomical nodes laid horizontally inside the open coffin
    const offsets = [
      { name: 'head',   lx: -46, ly: -15, r: 9.5 },
      { name: 'neck',   lx: -32, ly: -13, r: 6.5 },
      { name: 'chest',  lx: -14, ly: -12, r: 9.5 },
      { name: 'pelvis', lx: 10,  ly: -11, r: 9.0 },
      { name: 'lHand',  lx: -8,  ly: -18, r: 5.0 },
      { name: 'rHand',  lx: 4,   ly: -17, r: 5.0 },
      { name: 'knee',   lx: 32,  ly: -11, r: 6.5 },
      { name: 'foot',   lx: 52,  ly: -11, r: 6.0 }
    ];
    const nodes = offsets.map((o) => {
      const wx = cx + o.lx * cos - o.ly * sin;
      const wy = cy + o.lx * sin + o.ly * cos;
      return { name: o.name, x: wx, y: wy, ox: wx, oy: wy, r: o.r };
    });

    const links = [
      { a: 0, b: 1, len: 14, label: '头颅断裂！', broken: false, strain: 0 },
      { a: 1, b: 2, len: 18, label: '胸骨折断！', broken: false, strain: 0 },
      { a: 2, b: 3, len: 24, label: '腰椎斩断！', broken: false, strain: 0 },
      { a: 2, b: 4, len: 13, label: '左臂扯断！', broken: false, strain: 0 },
      { a: 2, b: 5, len: 19, label: '右臂扯断！', broken: false, strain: 0 },
      { a: 3, b: 6, len: 22, label: '大腿撕裂！', broken: false, strain: 0 },
      { a: 6, b: 7, len: 20, label: '小腿飞脱！', broken: false, strain: 0 }
    ];

    return {
      nodes,
      links,
      integrity: 100,
      brokenCount: 0,
      inCoffin: true,
      spilled: false,
      carriedBy: null, // null | p1 | p2
      bruiseCd: 0
    };
  }

  function spawnActorsAt(sx, sy) {
    const g1 = sampleGround(sx - 66, sy - 60, true) || { y: sy };
    const g2 = sampleGround(sx + 66, sy - 60, true) || { y: sy };
    p1 = createBearer(1, sx - 66, g1.y);
    p2 = createBearer(2, sx + 66, g2.y);

    const coffY = Math.min(g1.y, g2.y) - 66;
    coffin = {
      x: sx,
      y: coffY,
      vx: 0,
      vy: 0,
      angle: 0,
      angVel: 0
    };

    corpse = createCorpseInCoffin(coffin.x, coffin.y, 0);
    spawnGrace = 1.4;
    pendingFail = null;
    slowMoTimer = 0;

    // Reset crumbling ledges so respawned run is fresh
    for (const c of crumbles) {
      c.state = 'idle'; c.timer = 0; c.dy = 0; c.vy = 0;
    }
    for (const s of seesaws) {
      s.angle = 0; s.angVel = 0;
    }
    boulders = [];
    cam.x = coffin.x - (W / camScale) * 0.36;
    cam.y = (coffin.y + Math.min(p1.y, p2.y)) * 0.5 - (H / camScale) * cameraAnchorY();
  }

  function initWeather(biome) {
    weather = [];
    const count = biome.weather === 'storm' ? 110 : (biome.weather === 'rain' ? 75 : 42);
    for (let i = 0; i < count; i++) {
      weather.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: biome.weather === 'fog' ? -18 - Math.random() * 20 : -90 - Math.random() * 80,
        vy: biome.weather === 'fog' ? (Math.random() - 0.5) * 6 : (biome.weather === 'ash' ? 28 + Math.random() * 30 : 380 + Math.random() * 220),
        size: biome.weather === 'fog' ? 35 + Math.random() * 55 : 1.5 + Math.random() * 2.5,
        alpha: biome.weather === 'fog' ? 0.04 + Math.random() * 0.05 : 0.28 + Math.random() * 0.35
      });
    }
  }

  function loadLevel(idx, fromHost = false) {
    if (online.role === 'guest' && !fromHost) { sendOnline({ type: 'command', command: 'level', level: idx }); return; }
    if (online.role === 'host') online.epoch++;
    // The initial guest snapshot can arrive just after the room becomes ready.
    if (!fromHost || online.receivedEpoch >= 0) clearInputs();
    curLvIdx = clamp(idx, 0, LEVEL_DEFS.length - 1);
    const lv = LEVEL_DEFS[curLvIdx];
    const biome = BIOMES[lv.biome];
    buildMassiveLevel(lv);
    activeCp = { x: 180, y: 460, idx: 0 };
    levelElapsed = 0;
    respawnsCount = 0;
    spillCount = 0;
    windForce = 0;
    windGustTimer = 3.0;
    boulderTimer = 2.6;

    spawnActorsAt(activeCp.x, activeCp.y);
    initWeather(biome);
    gameState = 'playing';

    const tier = DIFF_TIERS[lv.diff] || DIFF_TIERS[3];
    document.getElementById('hudLvNum').textContent = `第${lv.id}关`;
    document.getElementById('hudLvName').textContent = lv.boss ? `👑 ${lv.name}` : lv.name;
    document.getElementById('hudBiome').innerHTML = `${biome.name} · <span style="color:${tier.color};">${'💀'.repeat(lv.diff)} ${tier.label}${lv.boss ? ' · 地域终极' : ''}</span>`;
    document.getElementById('startModal').classList.add('hidden');
    document.getElementById('levelModal').classList.add('hidden');
    document.getElementById('resultModal').classList.add('hidden');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    updateOnlineAvailability();
    updateHud();
    if (steady) updateRecoveryHint();
    renderMinimap();
    showToast(`🕯️ 第${lv.id}关：${lv.boss ? '👑 ' : ''}${lv.name}`, 'cp-toast');
  }

  function respawnAtCheckpoint(fromHost = false) {
    if (online.role === 'guest' && !fromHost) { sendOnline({ type: 'command', command: 'respawn' }); return; }
    if (online.role === 'host') online.epoch++;
    if (!activeCp) { loadLevel(curLvIdx); return; }
    clearInputs();
    respawnsCount++;
    spawnActorsAt(activeCp.x, activeCp.y);
    for (const g of duetGates) { if (!g.opened) { g.charge = 0; g.light = 0; } }
    for (const l of lifts) {
      if (l.banks && activeCp.x < l.x1) { l.ride = 0; l.y = l.prevY = l.banks[0]; }
    }
    gameState = 'playing';
    if (steady) updateRecoveryHint();
    document.getElementById('resultModal').classList.add('hidden');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    showToast(activeCp.idx > 0 ? `🏮 已回到第 ${activeCp.idx} 座引魂灯` : '🏮 已回到起点', 'cp-toast');
  }

  // =====================================================================
  // 8. MANUAL ACTION: RELEASE COFFIN / PICK UP CORPSE / PLACE BACK
  // =====================================================================
  function getPalmTarget(b) {
    // Bearer holds coffin overhead/shoulder with palm upward; crouching lowers by 36px!
    const standH = 66 - b.crouch * 35 + b.armLift * 14;
    const fwdX = b.id === 1 ? 8 : -8;
    return { x: b.x + fwdX, y: b.y - standH };
  }

  function getCoffinGripWorld(which, inset = 10, ly = 8) {
    const lx = which === 1 ? -COFFIN_HALF + inset : COFFIN_HALF - inset;
    const c = Math.cos(coffin.angle), s = Math.sin(coffin.angle);
    return { x: coffin.x + lx * c - ly * s, y: coffin.y + lx * s + ly * c };
  }

  function withinPickupRange(b) {
    const chest = corpse.nodes[2];
    return hypot(b.x - chest.x, (b.y - 38) - chest.y) < 88;
  }

  function reseatCorpse(b) {
    // Reset only the pose. Injury, integrity and the spill count survive pickup.
    corpse.nodes = createCorpseInCoffin(coffin.x, coffin.y, coffin.angle).nodes;
    if (steady) {
      for (const n of corpse.nodes) {
        n.ox -= coffin.vx * FIXED_DT;
        n.oy -= coffin.vy * FIXED_DT;
      }
    }
    corpse.inCoffin = true;
    corpse.spilled = false;
    audio.playPickup();
    showToast(`⚰️ P${b.id} 已放回遗体${spillCount ? ` · 本关掉出 ${spillCount} 次` : ''}`, 'cp-toast');
  }

  function steadyRecovery() {
    if (!steady || gameState !== 'playing' || pendingFail || !corpse?.spilled || corpse.inCoffin ||
        corpse.brokenCount || corpse.integrity <= 0) return null;
    if (!withinPickupRange(p1) && !withinPickupRange(p2)) return 'closer';
    return Math.abs(coffin.angle) >= 1.1 ? 'level' : 'ready';
  }

  function classicAction(b) {
    if (gameState !== 'playing' || pendingFail || !b || b.inManhole) return '';
    if (b.holding) return '松手';
    if (b.carryCorpse) {
      if (hypot(b.x - coffin.x, b.y - 45 - coffin.y) >= 125) return '放下·需靠近';
      return Math.abs(coffin.angle) < 1.1 ? '放回' : '放下·需扶平';
    }
    if (!corpse.inCoffin && !corpse.carriedBy && !corpse.brokenCount && withinPickupRange(b)) return '抱起';
    const grip = getCoffinGripWorld(b.id);
    return hypot(b.x - grip.x, b.y - 46 - grip.y) < 92 ? '重新抬起' : '移近';
  }

  function handleBearerAction(b) {
    if (gameState !== 'playing' || !b || b.inManhole || pendingFail) return;
    if (steady) {
      const recovery = steadyRecovery();
      if (recovery === 'closer') showToast('请把棺材移近遗体再收回', 'cp-toast');
      else if (recovery === 'level') showToast('请先放平棺材再收回遗体', 'cp-toast');
      else if (recovery === 'ready') reseatCorpse(b);
      return;
    }

    const action = classicAction(b);
    if (action === '松手') {
      b.holding = false;
      b.gripStrain = 0;
      audio.playSlipDrop();
      showToast(`✋ P${b.id} 松开了棺材`, 'cp-toast');
      return;
    }

    // 2. If currently carrying corpse -> place back in coffin if near, else drop gently
    if (b.carryCorpse) {
      if (action === '放回') {
        b.carryCorpse = false;
        corpse.carriedBy = null;
        reseatCorpse(b);
      } else {
        b.carryCorpse = false;
        corpse.carriedBy = null;
        audio.playThud(0.4);
        showToast(`⬇️ P${b.id} 放下了遗体`, 'cp-toast');
      }
      return;
    }

    if (action === '抱起') {
      b.carryCorpse = true;
      corpse.carriedBy = b;
      audio.playPickup();
      showToast(`P${b.id} 已抱起遗体，靠近棺中并扶平`, 'cp-toast');
      return;
    }

    if (action === '重新抬起') {
      b.holding = true;
      b.gripStrain = 0;
      audio.playPickup();
      showToast(`✊ P${b.id} 重新抬起了棺材`, 'cp-toast');
    } else {
      showToast(`⚠️ P${b.id} 离棺材或遗体太远！`, 'gore-toast');
    }
  }

  // =====================================================================
  // 9. CORE 60HZ DETERMINISTIC PHYSICS STEP
  // =====================================================================
  function triggerFail(reason, title, sub) {
    if (pendingFail || gameState !== 'playing') return;
    pendingFail = { timer: 1.5, reason, title, sub };
    slowMoTimer = 0.75;
    shakeAmp = Math.max(shakeAmp, 14);
    showToast(`💀 ${title}`, 'gore-toast');
  }

  function breakCorpseLink(linkIdx, worldX, worldY) {
    const lk = corpse.links[linkIdx];
    if (!lk || lk.broken) return;
    lk.broken = true;
    corpse.brokenCount++;
    corpse.integrity = Math.max(0, corpse.integrity - 35);
    audio.playBoneSnap();
    spawnBloodBurst(worldX, worldY, 24);
    slowMoTimer = 0.5;
    shakeAmp = Math.max(shakeAmp, 14);
    showToast(`🩸 ${lk.label}`, 'gore-toast');
    if (corpse.brokenCount >= 2 || linkIdx === 0 || linkIdx === 2) {
      audio.playHorrorSting();
      triggerFail('dismembered', '遗体四分五裂！', `剧烈冲击导致逝者${lk.label}，护送失败。`);
    }
  }

  function shatterCorpseCompletely(title, sub) {
    if (!corpse) return;
    for (let i = 0; i < corpse.links.length; i++) {
      if (!corpse.links[i].broken) {
        corpse.links[i].broken = true;
        corpse.brokenCount++;
      }
    }
    corpse.integrity = 0;
    const c = corpse.nodes[2];
    spawnBloodBurst(c.x, c.y, 44);
    audio.playBoneSnap();
    audio.playHorrorSting();
    triggerFail('dismembered', title, sub);
  }

  function stepDuetGates(dt) {
    for (const gate of duetGates) {
      if (gate.opened) continue;
      const on = (p, x) => p.grounded && Math.abs(p.y - gate.y) < 10 && Math.abs(p.x - x) < 34;
      gate.light = Number(on(p1, gate.left) || on(p2, gate.left)) + 2 * Number(on(p1, gate.right) || on(p2, gate.right));
      gate.charge = gate.light === 3 ? gate.charge + dt : 0;
      if (gate.charge >= 0.28) {
        gate.opened = true;
        audio.playCheckpointBell();
        showToast('双灯亮起 · 闸门已开', 'cp-toast');
      }
    }
  }

  function clampAtDuetGate(actor, previousX, halfWidth) {
    for (const gate of duetGates) {
      if (gate.opened || Math.abs(actor.y - gate.y) > 245) continue;
      const limit = gate.x - halfWidth;
      if (previousX <= limit + 0.01 && actor.x > limit) {
        const speed = actor.vx;
        actor.x = limit;
        actor.vx = actor === coffin ? -Math.max(0, speed) * 0.2 : 0;
        if (speed > 35) reportContact(gate.x, Math.min(actor.y, gate.y - 22), 'stone', speed / 430);
      }
    }
  }

  function updateBearer(b, left, right, up, down, jumpBufKey, dt, lv) {
    if (b.bonkCd > 0) b.bonkCd -= dt;

    // If fell into open sewer manhole, plunge rapidly down
    if (b.inManhole) {
      b.x = lerp(b.x, b.manholeX, Math.min(1, dt * 14));
      b.vy += 1200 * dt;
      b.y += b.vy * dt;
      return;
    }

    // Crouch / Kneel (S or Down) & Lift (W or Up)
    const targetCrouch = down ? 1 : 0;
    b.crouch = lerp(b.crouch, targetCrouch, Math.min(1, dt * 13));
    const targetLift = up ? 0.65 : (down ? -0.25 : 0);
    b.armLift = lerp(b.armLift, targetLift, Math.min(1, dt * 10));

    // Horizontal movement speed (slower when crouching or carrying corpse)
    const dir = steady
      ? (Number(input.p1Right) - Number(input.p1Left) + Number(input.p2Right) - Number(input.p2Left)) / 2
      : (right ? 1 : 0) - (left ? 1 : 0);
    if (dir !== 0) b.facing = Math.sign(dir);

    const maxSpeed = (b.crouch > 0.35 ? 112 : (b.carryCorpse ? 155 : 210));
    const isMud = b.grounded && b.surf === 'mud';
    const river = riverAt(b.x, b.y);
    const accel = b.grounded ? (isMud ? 460 : 1450) : 720;
    const targetVx = dir * maxSpeed + (b.grounded ? 0 : windForce * 65);

    if (dir !== 0) {
      b.vx += clamp(targetVx - b.vx, -accel * dt, accel * dt);
    } else {
      const friction = b.grounded ? (isMud ? 180 : 1280) : 140;
      if (Math.abs(b.vx) <= friction * dt) b.vx = 0;
      else b.vx -= Math.sign(b.vx) * friction * dt;
      if (isMud) b.vx += windForce * 28 * dt;
    }

    // A current changes ground speed only while the legs are in the shallows.
    if (river) {
      const lean = b.crouch > 0.4 ? 0.68 : 1;
      const target = b.grounded ? dir * maxSpeed * 0.74 + river.current * lean : b.vx * 0.7 + river.current * 0.38;
      b.vx = lerp(b.vx, target, Math.min(1, dt * (b.grounded ? 11 : 5)));
    }

    // Wind push when airborne or strong storm
    if (Math.abs(windForce) > 0.35) {
      b.vx += windForce * (b.grounded ? 38 : 95) * dt;
    }

    // Coyote time & jump lock
    if (b.jumpLock > 0) b.jumpLock -= dt;
    if (b.grounded) b.coyote = 0.13;
    else b.coyote = Math.max(0, b.coyote - dt);

    if (input[jumpBufKey] > 0) {
      input[jumpBufKey] = Math.max(0, input[jumpBufKey] - dt);
      if (b.coyote > 0 && b.jumpLock <= 0) {
        const jumpVel = b.crouch > 0.4 ? -415 : -515;
        b.vy = jumpVel;
        b.grounded = false;
        b.coyote = 0;
        b.jumpLock = 0.22;
        input[jumpBufKey] = 0;
        audio.playJump();
        spawnDust(b.x, b.y, 9, isMud ? '#4a3723' : '#9c9588');
      }
    }

    // Gravity
    b.vy += 1260 * dt;
    b.vy = Math.min(b.vy, 980);

    // Integrate position
    const prevY = b.y, prevX = b.x;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    clampAtDuetGate(b, prevX, 13);
    const entered = !river && riverAt(b.x, b.y);
    if (entered) reportContact(b.x, entered.y, 'splash', 0.35);

    // Keep within left boundary
    if (b.x < -120) { b.x = -120; b.vx = Math.max(0, b.vx); }

    // Check open sewer manholes FIRST while near road level
    for (let m = 0; m < manholes.length; m++) {
      const mh = manholes[m];
      if (Math.abs(b.x - mh.x) < mh.halfW - 5 && b.y >= mh.y - 6 && prevY <= mh.y + 18 && b.vy >= -40) {
        b.inManhole = true;
        b.manholeX = mh.x;
        b.grounded = false;
        b.vy = Math.max(b.vy, 160);
        if (b.holding && !steady) {
          b.holding = false;
          audio.playSlipDrop();
        }
        if (b.carryCorpse) {
          b.carryCorpse = false;
          corpse.carriedBy = null;
        }
        audio.playManholeFall();
        triggerFail('manhole', `P${b.id} 坠入未盖井盖！`, '维多利亚暗渠深不见底，遇到敞开的井盖务必纵身跃过！');
        return;
      }
    }

    // Ground collision & smooth slope following
    const g = sampleGround(b.x, prevY, false);
    if (g && b.jumpLock <= 0 && b.vy >= 0 && b.y >= g.y - 4 && prevY <= g.y + 24) {
      const wasAir = !b.grounded, landingV = b.vy;
      b.y = g.y + g.liftDy;
      b.vy = 0;
      b.grounded = true;
      b.surf = g.surf;

      // Slope assistance (prevents getting stuck on steep climbs!)
      if (Math.abs(g.slope) > 0.05 && dir !== 0) {
        const slopeBoost = clamp(1 / Math.sqrt(1 + g.slope * g.slope), 0.72, 1.0);
        b.x += b.vx * (1 - slopeBoost) * 0.15 * dt;
      }
      // Mud slope gravity slide
      if (g.surf === 'mud' && Math.abs(g.slope) > 0.08) {
        b.vx += g.slope * 260 * dt;
      }

      if (wasAir) {
        const water = riverAt(b.x, b.y);
        if (water) reportContact(b.x, water.y, 'splash', landingV / 450);
        else if (landingV > 245) reportContact(b.x, b.y, 'stone', landingV / 680);
        else {
          audio.playLand();
          spawnDust(b.x, b.y, 7, g.surf === 'mud' ? '#4a3723' : '#9c9588');
        }
      }

      // Trigger interactive ground platforms
      if (g.meta) {
        if (g.meta.type === 'crumble' && g.meta.ref.state === 'idle') {
          g.meta.ref.state = 'shaking';
          g.meta.ref.timer = 0;
        } else if (g.meta.type === 'seesaw') {
          g.meta.ref.angVel += (g.meta.dx / g.meta.ref.halfLen) * 1.9 * dt;
        } else if (g.meta.type === 'bridge') {
          g.meta.ref.swayVel += 26 * dt;
        }
      }
    } else {
      // Stick softly to mild downhill slopes when walking
      if (b.grounded && b.jumpLock <= 0 && g && g.y >= b.y && g.y <= b.y + 18) {
        b.y = g.y + g.liftDy;
        b.vy = 0;
        b.surf = g.surf;
      } else {
        b.grounded = false;
      }
    }

    // Low Iron-Spike Archway head clearance check!
    const bearerHeadH = 92 - b.crouch * 36;
    for (let a = 0; a < archways.length; a++) {
      const ar = archways[a];
      if (Math.abs(b.x - ar.x) < ar.halfW - 6) {
        const ceilY = ar.y - ar.clearance;
        if (b.y - bearerHeadH < ceilY && b.y > ar.y - 130) {
          // Bonk! Push back horizontally if entering from side, or force duck
          if (b.bonkCd <= 0) {
            b.bonkCd = 0.45;
            audio.playArchBonk();
            reportContact(clamp(coffin.x, ar.x - ar.halfW, ar.x + ar.halfW), ceilY, 'stone', 0.68);
            showToast(`⚠️ 拱门铁刺太低！P${b.id} 请按住 ${b.id === 1 ? 'S' : '↓'} 蹲下通过！`, 'gore-toast');
          }
          if (b.x < ar.x) {
            b.x = Math.min(b.x, ar.x - ar.halfW + 6);
            b.vx = Math.min(b.vx, -60);
          } else {
            b.x = Math.max(b.x, ar.x + ar.halfW - 6);
            b.vx = Math.max(b.vx, 60);
          }
        }
      }
    }

    // Advance with distance so each planted foot stays in place and lands on a footstep.
    if (b.grounded && Math.abs(b.vx) > 12) {
      const previousPhase = b.walkPhase;
      b.walkPhase += b.vx * Math.PI / bearerStepLength(b) * dt;
      const previousStep = b.vx > 0 ? Math.floor(previousPhase / Math.PI) : Math.ceil(previousPhase / Math.PI);
      const currentStep = b.vx > 0 ? Math.floor(b.walkPhase / Math.PI) : Math.ceil(b.walkPhase / Math.PI);
      if (previousStep !== currentStep) {
        audio.playStep(b.surf);
      }
    }

    // Abyss death check
    if (b.y > maxWorldY + 260) {
      audio.playAbyssFall();
      triggerFail('abyss', `P${b.id} 坠入万丈深渊！`, '脚下断路深不见底，请与同伴看准时机纵身跃过！');
    }
  }

  // Unequal terrain, crouching and collisions can still separate the two grips.
  // Stop the faster bearer at arm's reach without pulling a partner through a wall.
  function constrainStride() {
    const span = COFFIN_LEN - 20 + 16; // grip spacing plus both palm offsets
    const gap = p2.x - p1.x;
    const excess = gap - clamp(gap, span - 20, span + 20);
    if (!excess) return;
    if (Math.abs(p1.vx) > Math.abs(p2.vx)) {
      p1.x += excess;
      p1.vx = p2.vx;
    } else {
      p2.x -= excess;
      p2.vx = p1.vx;
    }
  }

  function updateCoffin(dt) {
    // Independent Dual-Player Mechanics:
    // Bearers apply forces ONLY to their respective grip end if holding === true.
    // If one bearer walks too far away while the other doesn't move, strain reaches 1.0 -> SLIP DROP!
    const g1 = getCoffinGripWorld(1);
    const g2 = getCoffinGripWorld(2);
    const t1 = getPalmTarget(p1);
    const t2 = getPalmTarget(p2);

    // Gravity on coffin
    coffin.vy += 980 * dt;

    // Wind push
    coffin.vx += windForce * 62 * dt;

    // Apply grip springs independently
    const applyGrip = (b, grip, target, leverSign) => {
      if (!b.holding) {
        b.gripStrain = Math.max(0, b.gripStrain - dt * 4);
        return;
      }
      const dx = target.x - grip.x;
      const dy = target.y - grip.y;
      const dist = hypot(dx, dy);

      // Check over-stretch -> SLIP DROP (completely eliminates fake "hand-holding" follow!)
      const maxStretch = 56;
      if (dist > 22) {
        b.gripStrain = clamp((dist - 22) / (maxStretch - 22), 0, 1);
      } else {
        b.gripStrain = Math.max(0, b.gripStrain - dt * 5);
      }

      if (!steady && dist > maxStretch && spawnGrace <= 0) {
        b.holding = false;
        b.gripStrain = 0;
        audio.playSlipDrop();
        shakeAmp = Math.max(shakeAmp, 6);
        showToast(`💥 拉扯过猛！P${b.id} 脱手了，棺材坠落！`, 'gore-toast');
        return;
      }

      // Spring + Damping force at grip end
      const k = 155;
      const damp = 14;
      const rx = grip.x - coffin.x;
      const ry = grip.y - coffin.y;
      const gripVx = coffin.vx - coffin.angVel * ry;
      const gripVy = coffin.vy + coffin.angVel * rx;

      const fx = dx * k + (b.vx - gripVx) * damp;
      const fy = dy * k + (b.vy - gripVy) * damp;

      coffin.vx += fx * dt * 0.42;
      coffin.vy += fy * dt * 0.42;
      // Torque = r x F
      const torque = (rx * fy - ry * fx) * 0.00017;
      coffin.angVel += torque * dt;

      // Subtle physical weight feedback on bearer (NOT pulling the other bearer along!)
      if (b.grounded && Math.abs(dx) > 12) {
        b.vx -= clamp(dx * 1.4, -45, 45) * dt;
      }
    };

    applyGrip(p1, g1, t1, -1);
    applyGrip(p2, g2, t2, 1);

    // Air & angular damping
    coffin.vx *= Math.pow(0.86, dt * 60 * 0.12);
    coffin.vy *= Math.pow(0.92, dt * 60 * 0.12);
    coffin.angVel *= Math.pow(0.86, dt * 60 * 0.18);

    const previousWater = riverAt(coffin.x, coffin.y + 14);
    if (previousWater) {
      coffin.vx = lerp(coffin.vx, previousWater.current * 0.7, Math.min(1, dt * 3));
      coffin.vy *= Math.pow(0.72, dt * 60);
    }
    const prevCoffinX = coffin.x;
    coffin.x += coffin.vx * dt;
    coffin.y += coffin.vy * dt;
    coffin.angle += coffin.angVel * dt;
    clampAtDuetGate(coffin, prevCoffinX, COFFIN_HALF);
    const coffinEntry = !previousWater && riverAt(coffin.x, coffin.y + 14);
    if (coffinEntry) reportContact(coffin.x, coffinEntry.y, 'splash', 0.7);

    // Ground collision for both bottom corners of the coffin (lets 1-hand drop slam onto ground!)
    const corners = [
      { lx: -COFFIN_HALF, ly: 14 },
      { lx: COFFIN_HALF, ly: 14 },
      { lx: 0, ly: 14 }
    ];
    const cos = Math.cos(coffin.angle), sin = Math.sin(coffin.angle);
    for (let i = 0; i < corners.length; i++) {
      const cr = corners[i];
      const wx = coffin.x + cr.lx * cos - cr.ly * sin;
      const wy = coffin.y + cr.lx * sin + cr.ly * cos;
      const cg = sampleGround(wx, wy - 20, true);
      if (cg && wy > cg.y) {
        const pen = wy - cg.y;
        const impactV = coffin.vy + coffin.angVel * (wx - coffin.x);
        if (impactV > 130) {
          const water = riverAt(wx, wy);
          reportContact(wx, water?.y ?? cg.y, water ? 'splash' : 'stone', impactV / 420);
        }
        coffin.y -= pen * 0.72;
        if (coffin.vy > 0) coffin.vy *= -0.18;
        coffin.vx *= 0.82;
        const lever = (wx - coffin.x);
        coffin.angVel -= lever * pen * 0.0014;
        coffin.angVel *= 0.78;
      }
    }

    // Low Iron-Spike Archway collision on coffin top!
    for (let a = 0; a < archways.length; a++) {
      const ar = archways[a];
      if (Math.abs(coffin.x - ar.x) < ar.halfW + COFFIN_HALF * 0.6) {
        const ceilY = ar.y - ar.clearance;
        const coffinTopY = coffin.y - 18;
        if (coffinTopY < ceilY && coffin.y > ar.y - 140) {
          const pushDown = ceilY - coffinTopY;
          coffin.y += pushDown * 0.65;
          coffin.vy = Math.max(coffin.vy, 60);
          coffin.vx *= 0.45;
          if (creakCd <= 0) {
            creakCd = 0.45;
            audio.playArchBonk();
            shakeAmp = Math.max(shakeAmp, 5);
          }
        }
      }
    }

    // Wood creaking sound on sharp tilt
    if (creakCd > 0) creakCd -= dt;
    const strained = !steady && Math.max(p1.gripStrain, p2.gripStrain) > 0.6;
    if ((strained || Math.abs(coffin.angle) > 0.34) && creakCd <= 0) {
      creakCd = 0.7;
      audio.playCreak();
    }

    // Coffin abyss check
    if (coffin.y > maxWorldY + 260) {
      audio.playAbyssFall();
      triggerFail('coffin_abyss', '棺材坠入无底深渊！', steady ? '请看准断崖边缘，配合起跳。' : '双人脱手导致木棺滑入深谷，请重新整队出发！');
    }
  }

  function updateCorpse(dt) {
    if (corpse.bruiseCd > 0) corpse.bruiseCd -= dt;

    // If carried in a bearer's arms, drape neatly over their arms
    if (corpse.carriedBy) {
      const b = corpse.carriedBy;
      const baseX = b.x + b.facing * 14;
      const baseY = b.y - (52 - b.crouch * 22);
      const pose = [
        { dx: -26, dy: -6 }, { dx: -16, dy: -4 }, { dx: -4, dy: -2 }, { dx: 10, dy: 0 },
        { dx: -2, dy: 8 }, { dx: 8, dy: 7 }, { dx: 20, dy: 8 }, { dx: 28, dy: 16 }
      ];
      for (let i = 0; i < corpse.nodes.length; i++) {
        const n = corpse.nodes[i];
        const tx = baseX + pose[i].dx * b.facing;
        const ty = baseY + pose[i].dy;
        n.x = lerp(n.x, tx, Math.min(1, dt * 18));
        n.y = lerp(n.y, ty, Math.min(1, dt * 18));
        n.ox = n.x; n.oy = n.y;
      }
      corpse.inCoffin = false;
      return;
    }

    const grav = 1040 * dt * dt;
    const cos = Math.cos(coffin.angle), sin = Math.sin(coffin.angle);

    // 1. Verlet integration
    for (let i = 0; i < corpse.nodes.length; i++) {
      const n = corpse.nodes[i];
      const vx = (n.x - n.ox) * 0.985;
      const vy = (n.y - n.oy) * 0.985;
      n.ox = n.x;
      n.oy = n.y;
      n.x += vx + windForce * 42 * dt * dt;
      n.y += vy + grav;
    }

    // 2. Iterative constraint solver + Coffin U-bed & Archway & Ground collisions
    let torsoOnGround = false;
    const bedHalfW = COFFIN_HALF - 10;
    const rimTopY = -14;
    const insideBed = (x, y) => Math.abs(x) < bedHalfW + 8 && y > rimTopY - 6 && y < 16;
    const iters = 5;
    for (let it = 0; it < iters; it++) {
      // Anatomical links
      for (let i = 0; i < corpse.links.length; i++) {
        const lk = corpse.links[i];
        if (lk.broken) continue;
        const a = corpse.nodes[lk.a];
        const b = corpse.nodes[lk.b];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = hypot(dx, dy) || 0.001;
        const diff = (d - lk.len) / d;

        // Check extreme stretch dismemberment ONLY after spawn grace & heavy trauma
        if (it === 0 && spawnGrace <= 0) {
          const stretch = Math.abs(d - lk.len);
          if (stretch > 22 && (!corpse.inCoffin || corpse.integrity < 45)) {
            lk.strain++;
            if (lk.strain >= 3) {
              breakCorpseLink(i, (a.x + b.x) / 2, (a.y + b.y) / 2);
              continue;
            }
          } else {
            lk.strain = Math.max(0, lk.strain - 1);
          }
        }

        const corr = diff * 0.5;
        a.x += dx * corr; a.y += dy * corr;
        b.x -= dx * corr; b.y -= dy * corr;
      }

      // Coffin shallow open-top U-bed collision (allows authentic "颠勺~翻面!" bouncing & spilling!)
      for (let i = 0; i < corpse.nodes.length; i++) {
        const n = corpse.nodes[i];
        const relX = n.x - coffin.x;
        const relY = n.y - coffin.y;
        // Transform into coffin local space
        let lx = relX * cos + relY * sin;
        let ly = -relX * sin + relY * cos;

        const floorY = 6 - n.r;

        if (insideBed(lx, ly)) {
          // Inside/resting on coffin floor
          if (ly > floorY) {
            ly = floorY;
            // Gentle velvet friction along bed (not glued, so tilting slides the corpse!)
            const vxWorld = n.x - n.ox;
            const vyWorld = n.y - n.oy;
            const coffVxDt = coffin.vx * dt;
            const coffVyDt = coffin.vy * dt;
            n.ox = lerp(n.ox, n.x - coffVxDt, 0.14);
            n.oy = lerp(n.oy, n.y - coffVyDt, 0.25);
          }
          // Shallow head/foot walls only contain below rimTopY
          if (ly > rimTopY) {
            if (lx < -bedHalfW + n.r) lx = -bedHalfW + n.r;
            if (lx > bedHalfW - n.r) lx = bedHalfW - n.r;
          }
          // Back to world space
          n.x = coffin.x + lx * cos - ly * sin;
          n.y = coffin.y + lx * sin + ly * cos;
        }

        // Low Iron-Spike Archway scrapes corpse if coffin is not lowered enough!
        for (let a = 0; a < archways.length; a++) {
          const ar = archways[a];
          if (Math.abs(n.x - ar.x) < ar.halfW && n.y - n.r < ar.y - ar.clearance && n.y > ar.y - 135) {
            n.y = ar.y - ar.clearance + n.r;
            // Scrape backwards!
            n.x -= 2.8;
          }
        }

        // World ground collision (Resilient on gentle falls; bloody & dismembering on violent slams!)
        const g = sampleGround(n.x, n.y - 18, false);
        if (g && n.y + n.r > g.y) {
          if ((i === 2 || i === 3) && it === iters - 1) torsoOnGround = true;
          const vyPxSec = (n.y - n.oy) / Math.max(0.001, dt);
          n.y = g.y - n.r;
          // Ground friction
          n.ox = lerp(n.ox, n.x, g.surf === 'mud' ? 0.18 : 0.34);

          if (it === 0 && spawnGrace <= 0 && vyPxSec > 210) {
            audio.playThud(clamp(vyPxSec / 500, 0.25, 1));
            if (vyPxSec > 320 && corpse.bruiseCd <= 0) {
              corpse.bruiseCd = 0.45;
              const dmg = Math.round((vyPxSec - 280) * 0.12);
              corpse.integrity = Math.max(0, corpse.integrity - dmg);
              addBloodStain(n.x, g.y);
              spawnBloodBurst(n.x, g.y - 4, 8);

              if (vyPxSec > 580 || corpse.integrity <= 0) {
                const lkIdx = Math.min(corpse.links.length - 1, Math.floor(Math.random() * corpse.links.length));
                breakCorpseLink(lkIdx, n.x, g.y - 4);
              }
            }
          }
        }
      }
    }

    // Check whether corpse is currently inside coffin or spilled out
    const chest = corpse.nodes[2];
    const head = corpse.nodes[0];
    const dx = chest.x - coffin.x, dy = chest.y - coffin.y;
    // A jump can lift the chest far above the rim. Keep simulating until it
    // returns to the bed or lands outside. Falling into a gap is handled below.
    const nowInCoffin = steady
      ? insideBed(dx * cos + dy * sin, dy * cos - dx * sin)
      : hypot(dx, dy) < COFFIN_HALF + 8 && Math.abs(coffin.angle) < 1.35;

    if (steady) {
      if (nowInCoffin) corpse.spilled = false;
      else if (torsoOnGround && !corpse.spilled) {
        corpse.spilled = true;
        spillCount++;
      }
      if (corpse.spilled && (corpse.brokenCount || corpse.integrity <= 0)) {
        triggerFail('dismembered', '遗体已损毁，无法收回', '请从引魂灯重试。');
      }
    } else if (corpse.inCoffin && !nowInCoffin && spawnGrace <= 0) {
      corpse.spilled = true;
      spillCount++;
      showToast('遗体离棺 · 一人松手救援，另一人稳棺', 'gore-toast');
    }
    corpse.inCoffin = nowInCoffin;

    // Abyss check for corpse
    if (chest.y > maxWorldY + 240 || head.y > maxWorldY + 240) {
      audio.playAbyssFall();
      shatterCorpseCompletely('遗体坠入无底深渊！', '逝者从绝壁跌落粉身碎骨，请从存档点重新护送。');
    }
  }

  function advanceFailure(dt) {
    pendingFail.timer -= dt;
    if (pendingFail.timer > 0) return;
    showFailModal(pendingFail.title, pendingFail.sub);
    pendingFail = null;
  }

  function stepParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { particles.splice(i, 1); continue; }
      if (pt.kind === 'contact') continue;
      pt.vy += (pt.kind === 'dust' ? 140 : 880) * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.rot !== undefined) pt.rot += pt.vrot * dt;
      if (pt.kind === 'blood' || pt.kind === 'bone') {
        const pg = sampleGround(pt.x, pt.y - 12, true);
        if (pg && pt.y > pg.y) {
          pt.y = pg.y;
          pt.vx *= 0.4;
          pt.vy *= -0.2;
          if (pt.kind === 'blood') addBloodStain(pt.x, pg.y);
        }
      }
    }
  }

  function aboard(b, l) {
    return b.grounded && b.x > l.x1 + 17 && b.x < l.x2 - 13 && Math.abs(b.y - l.y) < 12;
  }

  function updateAlert() {
    if (!p1 || !p2) return;
    const alertEl = document.getElementById('alertBanner');
    if (pendingFail || gameState !== 'playing') {
      alertEl.style.display = 'none';
    } else if (Math.abs(windForce) > 0.65) {
      alertEl.style.display = 'block';
      alertEl.textContent = windForce < 0 ? '💨 逆向峡谷强阵风来袭！压低身位稳住遗体！' : '💨 顺向强阵风推动！小心冲入前方断崖！';
    } else if (!steady && corpse && !corpse.inCoffin && !corpse.carriedBy && corpse.brokenCount === 0) {
      alertEl.style.display = 'block';
      alertEl.textContent = '遗体离棺 · 空手靠近可抱起，另一人稳棺';
    } else {
      const current = riverAt(p1.x, p1.y) || riverAt(p2.x, p2.y);
      const gate = duetGates.find(g => p2.x > g.left - 190 && p1.x < g.x);
      const lift = lifts.find(l => l.banks && p2.x > l.x1 - 100 && p1.x < l.x2 + 20);
      let text = '';
      if (gate) {
        text = gate.opened ? '闸门已开 · 可以通过' : [
          '双灯闸门 · 两人各站一块踏板', '等右侧踏板', '等左侧踏板', '双灯已亮 · 站稳等开门'
        ][gate.light];
      } else if (current) {
        text = current.current > 0 ? '顺流 → 两人慢一点，别冲散' : '逆流 ← 一起用力，等搭档跟上';
      } else if (lift) {
        text = lift.ride === 1 ? '已靠岸 · 可以下台' : lift.ride > 0 ? '升降台运行中 · 等靠岸' :
          aboard(p1, lift) ? '等 P2 站稳' : aboard(p2, lift) ? '等 P1 站稳' : '升降台 · 两人都上台';
      }
      if (!text && curLvIdx === 0 && !savedStars[1] && corpse.inCoffin && p1.holding && p2.holding) {
        const arch = archways[0];
        if (p2.x < 365) text = steady ? '同向齐步 · 一人带步速度减半' : '两人一起走 · 棺端绷紧时等一步';
        else if (p1.x < gaps[0].x1) text = '保持向前 · 各自到岸边再跳';
        else if (p2.x > arch.x - 220 && p1.x < arch.x + arch.halfW + 20) text = '一起蹲下 · 后方过拱再起身';
      }
      if (!text && curLvIdx === 24 && stairWait>0 && Math.abs(p1.y-p2.y)>20)
        text = (p1.vx+p2.vx<0?'P1':'P2')+' 等一步';
      alertEl.style.display = text ? 'block' : 'none';
      if (text) alertEl.textContent = text;
    }
  }

  function stepPhysics(dt) {
    if (online.role && (online.role === 'guest' || !onlineCanPlay())) return;
    if (gameState !== 'playing' || !gameSurfaceOpen()) return;
    const lv = LEVEL_DEFS[curLvIdx];
    const biome = BIOMES[lv.biome];

    // Freeze the linked pose on failure instead of stretching arms down a shaft.
    if (steady && pendingFail) {
      shakeAmp = Math.max(0, shakeAmp - dt * 28);
      advanceFailure(dt / pace);
      return;
    }

    // Slow-motion hit-stop for dramatic dismemberment/fails
    let sdt = dt;
    if (slowMoTimer > 0) {
      slowMoTimer = Math.max(0, slowMoTimer - dt);
      sdt = dt * 0.28;
    }

    levelElapsed += dt / pace;
    if (spawnGrace > 0) spawnGrace = Math.max(0, spawnGrace - dt);
    if (shakeAmp > 0) shakeAmp = Math.max(0, shakeAmp - dt * 28);
    contactCd = Math.max(0, contactCd - dt);
    if (flashAlpha > 0) flashAlpha = Math.max(0, flashAlpha - dt * 2.2);

    // 1. Dynamic Wind Gusts & Storm Lightning
    windGustTimer -= dt;
    if (windGustTimer <= 0) {
      windGustTimer = 3.2 + Math.random() * 4.5;
      const gustDir = Math.random() < 0.72 ? -1 : 1;
      windForce = lv.wind * gustDir * (0.45 + Math.random() * 0.75);
      if (lv.biome === 'storm' && Math.random() < 0.55) {
        flashAlpha = 0.75;
        audio.playThunder();
      }
    }

    // 2. Interactive Platforms: Seesaws, Bridges, Lifts, Crumbling Ledges
    for (let i = 0; i < seesaws.length; i++) {
      const s = seesaws[i];
      s.angVel += -s.angle * 3.8 * sdt;
      s.angVel *= Math.pow(0.84, sdt * 60 * 0.25);
      s.angle = clamp(s.angle + s.angVel * sdt, -0.44, 0.44);
    }

    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      b.swayVel += (-b.sway * 18 - b.swayVel * 3.5) * sdt;
      b.sway = clamp(b.sway + b.swayVel * sdt, -18, 28);
    }

    for (let i = 0; i < lifts.length; i++) {
      const l = lifts[i];
      l.prevY = l.y;
      if (l.banks) {
        if (l.ride > 0 || (aboard(p1, l) && aboard(p2, l))) {
          l.ride = Math.min(1, l.ride + sdt / 1.1);
          l.y = lerp(l.banks[0], l.banks[1], l.ride * l.ride * (3 - 2 * l.ride));
        }
      } else {
        l.phase += l.speed * sdt;
        l.y = l.baseY + Math.sin(l.phase) * l.amp;
      }
    }

    const crumbleFuse = Math.max(0.82, 1.62 - lv.diff * 0.13);
    for (let i = 0; i < crumbles.length; i++) {
      const c = crumbles[i];
      if (c.state === 'shaking') {
        const prevTick = Math.floor(c.timer * 5);
        c.timer += sdt;
        if (Math.floor(c.timer * 5) > prevTick) audio.playCrumbleTick(c.timer / crumbleFuse);
        if (c.timer >= crumbleFuse) {
          c.state = 'falling';
          c.vy = 60;
          audio.playCrumbleCollapse();
          spawnDust((c.x1 + c.x2) / 2, c.y, 14, '#5e6470');
        }
      } else if (c.state === 'falling') {
        c.vy += 980 * sdt;
        c.dy += c.vy * sdt;
        if (c.dy > 420) c.state = 'fallen';
      }
    }

    // 3. Rolling Boulders (Mountain, Storm & Town Finale Biomes)
    if (lv.boulders > 0 && !pendingFail) {
      boulderTimer -= sdt;
      if (boulderTimer <= 0) {
        const baseCadence = lv.boulders >= 2 ? 2.1 : Math.max(2.8, 6.6 - lv.diff * 0.62);
        boulderTimer = baseCadence + Math.random() * (lv.boulders >= 2 ? 2.1 : 3.4);
        const spawnX = coffin.x + 760;
        if (spawnX < finishX - 240) {
          const gB = sampleGround(spawnX, coffin.y - 300, true);
          if (gB) {
            const spdBoost = lv.boulders >= 2 ? 45 : 0;
            boulders.push({
              x: spawnX, y: gB.y - 26,
              vx: -195 - spdBoost - Math.random() * 80, vy: 0,
              r: 22 + Math.random() * 8, rot: 0
            });
          }
        }
      }
    }

    let minBoulderDist = 9999;
    for (let i = boulders.length - 1; i >= 0; i--) {
      const bo = boulders[i];
      bo.vy += 1100 * sdt;
      bo.x += bo.vx * sdt;
      bo.y += bo.vy * sdt;
      bo.rot += (bo.vx / bo.r) * sdt;
      const bg = sampleGround(bo.x, bo.y - 20, true);
      if (bg && bo.y + bo.r > bg.y) {
        bo.y = bg.y - bo.r;
        if (bo.vy > 90) { bo.vy *= -0.35; spawnDust(bo.x, bg.y, 4); }
        else bo.vy = 0;
        bo.vx += bg.slope * 180 * sdt;
      }
      const dc = hypot(bo.x - coffin.x, bo.y - coffin.y);
      if (dc < minBoulderDist) minBoulderDist = dc;

      // Boulder hitting corpse -> instant brutal dismemberment!
      if (corpse && corpse.brokenCount === 0) {
        const chest = corpse.nodes[2];
        if (hypot(bo.x - chest.x, bo.y - chest.y) < bo.r + 18) {
          shatterCorpseCompletely('巨石碾碎遗体！', '呼啸而下的绝壁滚石将逝者碾得四分五裂，请及时跳跃躲避！');
        }
      }
      // Boulder knocking coffin/bearers
      if (dc < bo.r + 36) {
        coffin.vx += bo.vx * 0.5;
        coffin.vy -= 180;
        coffin.angVel += (Math.random() - 0.5) * 6;
        shakeAmp = Math.max(shakeAmp, 10);
        audio.playThud(1);
        boulders.splice(i, 1);
        continue;
      }
      if (bo.x < cam.x - 400 || bo.y > maxWorldY + 300) boulders.splice(i, 1);
    }

    // 4. Update Independent Bearers, Coffin & Corpse
    const heightGap = Math.abs(p1.y-p2.y);
    updateBearer(p1, input.p1Left, input.p1Right, input.p1Up, input.p1Down, 'p1JumpBuf', sdt, lv);
    updateBearer(p2, input.p2Left, input.p2Right, input.p2Up, input.p2Down, 'p2JumpBuf', sdt, lv);
    if (steady) {
      const a = Number(input.p1Right) - Number(input.p1Left);
      const b = Number(input.p2Right) - Number(input.p2Left);
      const mode = a === b ? '' : a && b ? 'opposite' : a ? 'rear' : 'front';
      strideTime = mode === strideMode ? strideTime + dt / pace : 0;
      strideMode = mode;
    }
    if (curLvIdx===24) {
      stairWait = p1.grounded && p2.grounded && Math.abs(p1.y-p2.y)>heightGap ? 0.5 : Math.max(0,stairWait-dt);
    }
    consumeDirectionTaps();
    if (steady) {
      constrainStride();
      if (Math.abs(p1.y - p2.y) > COFFIN_LEN) {
        triggerFail('abyss', '同伴坠落！', '两人分别在断崖边起跳，保持棺材平稳。');
      }
    }
    stepDuetGates(sdt);
    updateCoffin(sdt);
    updateCorpse(sdt);
    updateAlert();

    // 5. Particles & Weather
    stepParticles(sdt);

    stepWeather(dt);

    // 6. Checkpoints (引魂灯)
    for (let i = 0; i < checkpoints.length; i++) {
      const cp = checkpoints[i];
      if (!cp.lit && coffin.x >= cp.x - 30 && corpse.inCoffin && corpse.brokenCount === 0) {
        cp.lit = true;
        activeCp = { x: cp.x, y: cp.y, idx: cp.idx };
        audio.playCheckpointBell();
        showToast(`🏮 引魂灯已点亮（存档点 ${cp.idx}/${checkpoints.length}）`, 'cp-toast');
      }
    }

    // 7. Victory Check (Mausoleum Gate)
    if (!pendingFail && coffin.x >= finishX && corpse.inCoffin && corpse.brokenCount === 0 && (p1.holding || p2.holding)) {
      handleVictory();
      return;
    }

    // 8. Pending Fail Countdown -> Show Result Modal
    if (pendingFail) {
      advanceFailure(dt);
      if (!pendingFail) return;
    }

    // 9. Smooth Camera Tracking
    const viewW = W / camScale, viewH = H / camScale;
    const targetCamX = clamp((p1.x + p2.x + coffin.x) / 3 - viewW * 0.40, -240, finishX + 350 - viewW);
    const targetCamY = (coffin.y + Math.min(p1.y, p2.y)) * 0.5 - viewH * cameraAnchorY();
    cam.x = lerp(cam.x, targetCamX, Math.min(1, dt * 6.5));
    cam.y = lerp(cam.y, targetCamY, Math.min(1, dt * 5.2));

    // 10. Real-time Suspense Tension Score (0.0 -> 1.0)
    const tiltRisk = clamp(Math.abs(coffin.angle) / 0.72, 0, 1);
    const nearGap = gaps.some((g) => coffin.x > g.x1 - 120 && coffin.x < g.x2 + 120);
    const nearManhole = manholes.some((m) => Math.abs(coffin.x - m.x) < 130);
    const onCrumble = crumbles.some((c) => c.state === 'shaking');
    const gripRisk = Math.max(p1.gripStrain, p2.gripStrain, (!p1.holding || !p2.holding) ? 0.65 : 0);
    const spillRisk = !corpse.inCoffin ? 0.85 : 0;
    const boulderProx = clamp(1 - minBoulderDist / 560, 0, 1);

    const rawTension = clamp(
      0.12 +
      tiltRisk * 0.42 +
      (nearGap ? 0.24 : 0) +
      (nearManhole ? 0.16 : 0) +
      (onCrumble ? 0.35 : 0) +
      gripRisk * 0.32 +
      spillRisk * 0.35 +
      boulderProx * 0.45 +
      Math.abs(windForce) * 0.18,
      0.08, 1.0
    );

    online.audioState = {
      biomeId: lv.biome,
      active: gameState === 'playing',
      tension: rawTension,
      wind: windForce,
      nearAbyss: nearGap,
      boulderProx
    };
    audio.update(dt, online.audioState);

    updateHud(rawTension);
  }

  function stepWeather(dt) {
    for (const w of weather) {
      w.x += (w.vx + windForce * 140) * dt;
      w.y += w.vy * dt;
      if (w.x < -80) w.x += W + 160;
      if (w.x > W + 80) w.x -= W + 160;
      if (w.y > H + 40) { w.y = -40; w.x = Math.random() * W; }
      if (w.y < -60) w.y = H + 30;
    }
  }

  // =====================================================================
  // 10. VICTORY / FAIL MODALS & HUD
  // =====================================================================
  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function handleVictory() {
    gameState = 'won';
    clearInputs();
    if (steady) updateRecoveryHint();
    audio.playWinCadence();

    const intact = Math.round(corpse.integrity);
    let stars = 1;
    if (intact >= 85 && respawnsCount === 0 && spillCount === 0) {
      stars = 3;
    } else if (intact >= 60 && respawnsCount <= 2) {
      stars = 2;
    }

    const goals = [];
    const target = stars === 1 ? 60 : 85;
    if (intact < target) goals.push('完好至少 ' + target + '%');
    if (respawnsCount > (stars === 1 ? 2 : 0)) goals.push(stars === 1 ? '读档至多 2 次' : '零读档');
    if (stars === 2 && spillCount) goals.push('零掉出');
    const starHint = stars === 3 ? '完美护送 · 零读档零掉出' : '升至 ' + (stars+1) + ' 星还需' + goals.join('、');
    const lvId = LEVEL_DEFS[curLvIdx].id;
    recordStars(lvId, stars);

    document.getElementById('resIcon').textContent = '⚰️';
    document.getElementById('resTitle').textContent = curLvIdx === LEVEL_DEFS.length - 1 ? '全作通关！传奇入殓师！' : '逝者安息 · 护送成功！';
    document.getElementById('resTitle').style.color = '#f3d79e';
    document.getElementById('resSub').textContent = `你们成功跨越「${LEVEL_DEFS[curLvIdx].name}」将逝者送入圣墓。`;
    document.getElementById('resStats').style.display = 'block';
    document.getElementById('resStars').textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
    document.getElementById('resStarHint').textContent = starHint;
    document.getElementById('resSpills').textContent = spillCount + ' 次' + (steady ? '（棺外落地）' : '（离棺）');
    document.getElementById('resTime').textContent = formatTime(levelElapsed);
    document.getElementById('resIntact').textContent = `${intact}%`;
    document.getElementById('resRespawns').textContent = `${respawnsCount}次`;

    const btnPrimary = document.getElementById('btnResPrimary');
    if (curLvIdx < LEVEL_DEFS.length - 1) {
      btnPrimary.textContent = `▶ 挑战第 ${curLvIdx + 2} 关`;
      btnPrimary.onclick = () => loadLevel(curLvIdx + 1);
    } else {
      btnPrimary.textContent = '🔄 重温第 1 关';
      btnPrimary.onclick = () => loadLevel(0);
    }
    document.getElementById('resultModal').classList.remove('hidden');
  }

  function showFailModal(title, sub) {
    gameState = 'lost';
    clearInputs();
    if (steady) updateRecoveryHint();
    document.getElementById('resIcon').textContent = '💀';
    document.getElementById('resTitle').textContent = title;
    document.getElementById('resTitle').style.color = '#f87171';
    document.getElementById('resSub').textContent = sub;
    document.getElementById('resStats').style.display = 'none';

    const btnPrimary = document.getElementById('btnResPrimary');
    btnPrimary.textContent = activeCp && activeCp.idx > 0 ? `🏮 回到第 ${activeCp.idx} 存档点 (R)` : '🏮 重新尝试 (R)';
    btnPrimary.onclick = () => respawnAtCheckpoint();
    document.getElementById('resultModal').classList.remove('hidden');
  }

  function updateRecoveryHint() {
    const hint = document.getElementById('recoveryHint');
    const recovery = steadyRecovery();
    const action = showTouch ? '点「收回」' : online.role ? '按 F 收回' : '按 F 或 K 收回';
    const text = recovery === 'closer' ? '遗体已落地 · 一起把棺材移近' :
      recovery === 'level' ? '已经接近 · 把棺材扶平就能收回' :
      recovery === 'ready' ? `可以收回了 · ${action}` : '';
    if (hint.textContent !== text) hint.textContent = text;
    hint.hidden = !text;
    const ready = String(recovery === 'ready');
    if (hint.getAttribute('data-ready') !== ready) hint.setAttribute('data-ready', ready);
  }

  let hudTick = 0;
  function updateHud(tension = 0.1) {
    hudTick++;
    if (hudTick % 3 !== 0 && gameState === 'playing') return;

    const prog = clamp(Math.round(((coffin ? coffin.x : 0) / Math.max(1, finishX)) * 100), 0, 100);
    document.getElementById('hudProgTxt').textContent = `${prog}%`;
    const litCount = checkpoints.filter((c) => c.lit).length;
    document.getElementById('hudCpTxt').textContent = `🏮 存档点 ${litCount}/${checkpoints.length}`;

    const deg = coffin ? Math.round(Math.abs(coffin.angle * 180 / Math.PI)) : 0;
    const tiltEl = document.getElementById('hudTilt');
    tiltEl.textContent = `${deg}°`;
    tiltEl.style.color = deg > 34 ? '#f87171' : (deg > 20 ? '#fbbf24' : '#4ade80');

    const cEl = document.getElementById('hudCorpseState');
    if (!corpse) {
      cEl.textContent = '完好';
    } else if (corpse.brokenCount > 0) {
      cEl.textContent = `断${corpse.brokenCount}处`;
      cEl.style.color = '#ef4444';
    } else if (corpse.carriedBy) {
      cEl.textContent = `P${corpse.carriedBy.id}抱起`;
      cEl.style.color = '#60a5fa';
    } else if (!corpse.inCoffin) {
      cEl.textContent = steady && !pendingFail
        ? (corpse.spilled ? `待收回 ${Math.round(corpse.integrity)}%` : '腾空中')
        : '掉出棺外!';
      cEl.style.color = '#f87171';
    } else {
      cEl.textContent = `${Math.round(corpse.integrity)}%`;
      cEl.style.color = corpse.integrity > 70 ? '#4ade80' : '#fbbf24';
    }

    document.getElementById('hudTimer').textContent = formatTime(levelElapsed);
    if (steady) updateRecoveryHint();

    const stPanel = document.getElementById('statusPanel');
    if (deg > 34 || (corpse && !corpse.inCoffin)) stPanel.classList.add('danger-pulse');
    else stPanel.classList.remove('danger-pulse');

    // Tension Strip UI
    const pct = Math.round(clamp(tension, 0.08, 1) * 100);
    document.getElementById('tensionFill').style.width = `${pct}%`;
    const tLbl = document.getElementById('tensionLabel');
    if (tension > 0.72) {
      tLbl.textContent = '🫀 生死一线！';
      tLbl.style.color = '#f87171';
      tLbl.style.borderColor = 'rgba(248, 113, 113, 0.65)';
    } else if (tension > 0.50) {
      tLbl.textContent = '💓 屏息险境';
      tLbl.style.color = '#fbbf24';
      tLbl.style.borderColor = 'rgba(251, 191, 36, 0.5)';
    } else if (tension > 0.30) {
      tLbl.textContent = '👁️ 暗流涌动';
      tLbl.style.color = '#d6cfc2';
      tLbl.style.borderColor = 'rgba(176, 142, 82, 0.35)';
    } else {
      tLbl.textContent = '🕯️ 阴森潜行';
      tLbl.style.color = '#a8a092';
      tLbl.style.borderColor = 'rgba(176, 142, 82, 0.25)';
    }

    if (hudTick % 9 === 0) renderMinimap();
  }

  function renderMinimap() {
    const mw = mmCanvas.width, mh = mmCanvas.height;
    mmCtx.clearRect(0, 0, mw, mh);
    const totalX = Math.max(1, finishX + 200);
    const mapX = (wx) => clamp((wx / totalX) * mw, 0, mw);
    const mapY = (wy) => clamp(3 + ((wy - minWorldY) / Math.max(1, maxWorldY - minWorldY)) * (mh - 6), 2, mh - 2);

    // Gaps in red
    mmCtx.fillStyle = 'rgba(220, 38, 38, 0.45)';
    for (const g of gaps) {
      const x1 = mapX(g.x1), x2 = mapX(g.x2);
      mmCtx.fillRect(x1, 0, Math.max(2, x2 - x1), mh);
    }

    mmCtx.fillStyle = 'rgba(116, 182, 176, 0.55)';
    for (const r of rivers) mmCtx.fillRect(mapX(r.x1), 0, Math.max(2, mapX(r.x2) - mapX(r.x1)), mh);

    // Elevation profile spans
    mmCtx.strokeStyle = '#c8a463';
    mmCtx.lineWidth = 1.6;
    for (const sp of spans) {
      mmCtx.beginPath();
      for (let i = 0; i < sp.pts.length; i++) {
        const px = mapX(sp.pts[i].x), py = mapY(sp.pts[i].y);
        if (i === 0) mmCtx.moveTo(px, py);
        else mmCtx.lineTo(px, py);
      }
      mmCtx.stroke();
    }

    // Checkpoints
    for (const cp of checkpoints) {
      mmCtx.fillStyle = cp.lit ? '#fde047' : '#6b7280';
      mmCtx.fillRect(mapX(cp.x) - 1.5, 2, 3, mh - 4);
    }

    // Live coffin indicator
    if (coffin) {
      mmCtx.fillStyle = '#38bdf8';
      mmCtx.beginPath();
      mmCtx.arc(mapX(coffin.x), mapY(coffin.y), 3.2, 0, Math.PI * 2);
      mmCtx.fill();
    }
  }

  // =====================================================================
  // 11. DARK VICTORIAN REALISTIC RENDERER
  // =====================================================================
  function solveTwoBoneIK(sx, sy, tx, ty, l1, l2, bendDir) {
    const dx = tx - sx, dy = ty - sy;
    const d = clamp(hypot(dx, dy), Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.5);
    const base = Math.atan2(dy, dx);
    const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const ang = base + bendDir * Math.acos(cosA);
    return { ex: sx + Math.cos(ang) * l1, ey: sy + Math.sin(ang) * l1 };
  }

  function bearerStepLength(b) {
    const crouch = clamp((b.crouch - 0.2) / 0.8, 0, 1);
    return lerp(48, 32, crouch) * clamp(Math.abs(b.vx) / 100, 0.2, 1);
  }

  function bearerLegPose(b, phaseOff, isBack) {
    const dir = b.facing;
    const hipY = b.y - (44 - b.crouch * 22);
    const kneel = b.grounded ? clamp((b.crouch - 0.2) / 0.8, 0, 1) : 0;
    const moving = b.grounded && Math.abs(b.vx) > 12;
    const motion = moving ? clamp(Math.abs(b.vx) / 80, 0, 1) : 0;
    let fx = b.x + (isBack ? -12 : 12) * dir;
    let fy = b.y - 12;

    if (b.grounded) {
      const cycle = ((b.walkPhase + phaseOff) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) / Math.PI;
      const halfStep = moving ? bearerStepLength(b) / 2 : 0;
      const stride = cycle < 1 ? -halfStep + 2 * halfStep * cycle : halfStep - 2 * halfStep * (cycle - 1);
      const lift = cycle < 1 ? Math.pow(Math.sin(Math.PI * cycle), 1.25) * lerp(9, 6, kneel) * motion : 0;
      fx = b.x + dir * (isBack ? -20 : 20) * kneel * (1 - motion * 0.6) + stride;
      fy = b.y - lift;
    }

    const legLength = lerp(27, 20, kneel);
    const knee = solveTwoBoneIK(b.x, hipY, fx, fy, legLength, legLength, -dir);
    const restingKneel = kneel * (1 - motion);
    return {
      fx, fy,
      kx: lerp(knee.ex, b.x + dir * (isBack ? -12 : 14), restingKneel),
      ky: lerp(knee.ey, b.y - (isBack ? 2 : 18), restingKneel),
    };
  }

  function drawBackground(biome) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, biome.id === 'storm' ? '#737373' : '#898989');
    grad.addColorStop(0.65, '#747474');
    grad.addColorStop(1, '#555555');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.strokeStyle = 'rgba(235,235,235,0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 34; i++) {
      const x = ((i * 137 - cam.x * 0.08) % (W + 180) + W + 180) % (W + 180) - 90;
      const y = (i * 67) % Math.max(1, H);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 28 + (i % 5) * 9, y - 2); ctx.stroke();
    }
    ctx.restore();
  }

  function drawGasLamp(x, y) {
    ctx.save();
    ctx.translate(x, y);
    const glow = ctx.createRadialGradient(0, -190, 2, 0, -190, 82);
    glow.addColorStop(0, 'rgba(255,255,255,0.48)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, -190, 82, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#171717';
    ctx.strokeStyle = '#080808';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-9, 0); ctx.lineTo(-8, -8); ctx.lineTo(-4, -13); ctx.lineTo(-3, -168);
    ctx.lineTo(3, -168); ctx.lineTo(4, -13); ctx.lineTo(8, -8); ctx.lineTo(9, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#777'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-1, -164); ctx.lineTo(-1, -13); ctx.stroke();
    ctx.strokeStyle = '#101010'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-12, -168); ctx.quadraticCurveTo(0, -160, 12, -168); ctx.stroke();

    ctx.fillStyle = '#202020'; ctx.strokeStyle = '#090909'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-14, -211); ctx.lineTo(14, -211); ctx.lineTo(10, -174);
    ctx.lineTo(-10, -174); ctx.closePath(); ctx.fill(); ctx.stroke();
    const glass = ctx.createLinearGradient(0, -207, 0, -177);
    glass.addColorStop(0, '#eeeeee'); glass.addColorStop(1, '#aaaaaa');
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.moveTo(-9, -206); ctx.lineTo(9, -206); ctx.lineTo(6, -178);
    ctx.lineTo(-6, -178); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#202020'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -207); ctx.lineTo(0, -178); ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.moveTo(-18, -211); ctx.quadraticCurveTo(0, -216, 18, -211);
    ctx.lineTo(14, -214); ctx.lineTo(5, -216); ctx.lineTo(2, -225); ctx.lineTo(-2, -225);
    ctx.lineTo(-5, -216); ctx.lineTo(-14, -214); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-13, -211); ctx.bezierCurveTo(-25, -209, -24, -221, -21, -219);
    ctx.moveTo(13, -211); ctx.bezierCurveTo(25, -209, 24, -221, 21, -219); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -228, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawStreetDetails() {
    const viewL = cam.x - 180, viewR = cam.x + W / camScale + 180;
    ctx.save();
    for (const span of spans) {
      const pts = span.pts;
      if (pts[pts.length - 1].x < viewL || pts[0].x > viewR) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b.x - a.x;
        if (dx < 24 || b.x < viewL || a.x > viewR) continue;
        const from = Math.max(a.x, viewL), to = Math.min(b.x, viewR);
        const groundY = (x) => lerp(a.y, b.y, (x - a.x) / dx);
        ctx.strokeStyle = 'rgba(20,20,20,0.72)'; ctx.lineWidth = 2;
        for (const h of [30, 67]) {
          ctx.beginPath(); ctx.moveTo(from, groundY(from) - h); ctx.lineTo(to, groundY(to) - h); ctx.stroke();
        }
        for (let x = Math.ceil(from / 28) * 28; x <= to; x += 28) {
          const y = groundY(x);
          ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y - 94); ctx.stroke();
          ctx.fillStyle = '#181818';
          ctx.beginPath(); ctx.moveTo(x, y - 103); ctx.lineTo(x - 4, y - 94);
          ctx.lineTo(x, y - 88); ctx.lineTo(x + 4, y - 94); ctx.closePath(); ctx.fill();
        }
        for (let x = Math.ceil(from / 560) * 560; x <= to; x += 560) {
          if (!archways.some((ar) => Math.abs(ar.x - x) < 110)) drawGasLamp(x, groundY(x));
        }
      }
    }
    ctx.restore();
  }

  function inkNoise(value) {
    const n = Math.sin(value * 12.9898 + 78.233) * 43758.5453;
    return n - Math.floor(n);
  }

  function drawMourner(m, shocked) {
    ctx.save();
    ctx.translate(m.x, m.y);
    const scale = m.height / 118;
    ctx.scale(scale * m.facing, scale);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = '#101010'; ctx.lineWidth = 1.7;

    if (m.type === 1 || m.type === 3) {
      ctx.fillStyle = '#292929';
      ctx.beginPath(); ctx.moveTo(-12, -67); ctx.quadraticCurveTo(-20, -57, -17, -37);
      ctx.lineTo(-27, -2); ctx.quadraticCurveTo(0, 3, 27, -2); ctx.lineTo(17, -37);
      ctx.quadraticCurveTo(20, -57, 12, -67); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#747474'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(-8, -40); ctx.lineTo(-15, -5); ctx.moveTo(0, -39); ctx.lineTo(0, -3);
      ctx.moveTo(9, -40); ctx.lineTo(16, -5); ctx.moveTo(-12, -62); ctx.quadraticCurveTo(0, -49, 12, -62); ctx.stroke();
      ctx.strokeStyle = '#111'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-12, -59); ctx.quadraticCurveTo(-15, -42, -3, -37); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(12, -59);
      if (m.type === 3) ctx.quadraticCurveTo(19, -69, 10, -80);
      else ctx.quadraticCurveTo(15, -42, 3, -37);
      ctx.stroke();
      ctx.fillStyle = '#dedede'; ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
      if (m.type === 3) {
        ctx.beginPath(); ctx.moveTo(5, -84); ctx.lineTo(15, -82); ctx.lineTo(12, -72); ctx.lineTo(4, -75); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(7, -81); ctx.lineTo(10, -77); ctx.lineTo(13, -79); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.ellipse(0, -37, 6, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = '#181818';
      ctx.beginPath(); ctx.ellipse(0, -86, 15, 18, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.strokeStyle = '#111'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(-6, -33); ctx.lineTo(-8, -4); ctx.lineTo(-13, -2);
      ctx.moveTo(6, -33); ctx.lineTo(8, -4); ctx.lineTo(13, -2); ctx.stroke();
      ctx.fillStyle = '#202020'; ctx.strokeStyle = '#080808'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-14, -67); ctx.lineTo(14, -67); ctx.lineTo(17, -8);
      ctx.lineTo(2, -5); ctx.lineTo(0, -20); ctx.lineTo(-2, -5); ctx.lineTo(-17, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d4d4d4';
      ctx.beginPath(); ctx.moveTo(-5, -66); ctx.lineTo(5, -66); ctx.lineTo(2, -43); ctx.lineTo(-2, -43); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#858585'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-13, -65); ctx.lineTo(-6, -49); ctx.lineTo(-1, -43);
      ctx.moveTo(13, -65); ctx.lineTo(6, -49); ctx.lineTo(1, -43); ctx.stroke();
      ctx.fillStyle = '#ddd'; for (let y = -43; y < -19; y += 8) { ctx.beginPath(); ctx.arc(2, y, 1, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = '#111'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-12, -60); ctx.lineTo(-15, -35); ctx.lineTo(-8, -28);
      ctx.moveTo(12, -60); ctx.lineTo(15, -35); ctx.lineTo(8, -28); ctx.stroke();
      ctx.fillStyle = '#ddd'; ctx.beginPath(); ctx.arc(-8, -28, 3, 0, Math.PI * 2); ctx.arc(8, -28, 3, 0, Math.PI * 2); ctx.fill();
    }

    // Faces are drawn after clothing so the white handkerchief can sit in front.
    ctx.fillStyle = '#cfcfcf'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(0, -84, 9, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#181818'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-6, -88); ctx.lineTo(-2, -89); ctx.moveTo(2, -89); ctx.lineTo(6, -88); ctx.stroke();
    if (shocked) {
      ctx.fillStyle = '#f5f5f5'; ctx.beginPath(); ctx.arc(-3, -85, 2.2, 0, Math.PI * 2); ctx.arc(3, -85, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(-3, -85, 0.9, 0, Math.PI * 2); ctx.arc(3, -85, 0.9, 0, Math.PI * 2); ctx.ellipse(0, -79, 1.8, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#171717'; ctx.beginPath(); ctx.arc(-3, -85, 1.1, 0, Math.PI * 2); ctx.arc(3, -85, 1.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-3, -78); ctx.quadraticCurveTo(0, -80, 3, -78); ctx.stroke();
    }
    if (m.type === 0) {
      ctx.fillStyle = '#101010'; ctx.fillRect(-12, -96, 24, 4); ctx.fillRect(-8, -112, 16, 17);
      ctx.strokeStyle = '#777'; ctx.beginPath(); ctx.moveTo(-7, -98); ctx.lineTo(7, -98); ctx.stroke();
    } else if (m.type === 2) {
      ctx.fillStyle = '#eeeeee'; ctx.strokeStyle = '#555';
      ctx.beginPath(); ctx.moveTo(-8, -82); ctx.quadraticCurveTo(-10, -68, 0, -63);
      ctx.quadraticCurveTo(10, -68, 8, -82); ctx.lineTo(4, -77); ctx.lineTo(-4, -77); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#888'; ctx.beginPath(); ctx.moveTo(-4, -75); ctx.lineTo(-2, -68); ctx.moveTo(3, -75); ctx.lineTo(2, -68); ctx.stroke();
    } else {
      ctx.fillStyle = '#141414'; ctx.beginPath(); ctx.ellipse(0, -95, 12, 6, 0, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = '#999'; ctx.beginPath(); ctx.moveTo(-10, -94); ctx.quadraticCurveTo(0, -90, 10, -94); ctx.stroke();
      if (m.type === 3) {
        ctx.fillStyle = '#efefef'; ctx.strokeStyle = '#222';
        ctx.beginPath(); ctx.moveTo(4, -84); ctx.lineTo(14, -82); ctx.lineTo(11, -73); ctx.lineTo(3, -76); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawTerrainAndHazards(biome) {
    const viewL = cam.x - 160;
    const viewR = cam.x + W / camScale + 160;

    // 1. Static spans
    for (let i = 0; i < spans.length; i++) {
      const pts = spans[i].pts;
      if (pts[pts.length - 1].x < viewL || pts[0].x > viewR) continue;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
      ctx.lineTo(pts[pts.length - 1].x, maxWorldY + 600);
      ctx.lineTo(pts[0].x, maxWorldY + 600);
      ctx.closePath();

      ctx.fillStyle = '#050505';
      ctx.fill();
      ctx.clip();

      for (let j = 0; j < pts.length - 1; j++) {
        const a = pts[j], b = pts[j + 1], dx = b.x - a.x;
        if (dx <= 0 || b.x < viewL || a.x > viewR) continue;
        const from = Math.max(a.x, viewL - 32), to = Math.min(b.x, viewR + 32);
        const groundY = (x) => lerp(a.y, b.y, (x - a.x) / dx);

        // Thick, individually outlined paving blocks follow the actual collision surface.
        for (let x = Math.max(a.x, Math.floor(from / 32) * 32); x < to; x += 32) {
          const end = Math.min(x + 31, b.x);
          const y1 = groundY(x), y2 = groundY(end);
          const shade = Math.round(108 + inkNoise(x * 0.13) * 34);
          ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
          ctx.strokeStyle = '#171717'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(end, y2);
          ctx.lineTo(end, y2 + 12); ctx.lineTo(x, y1 + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = 'rgba(230,230,230,0.48)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x + 2, y1 + 2); ctx.lineTo(end - 2, y2 + 2); ctx.stroke();
        }

        // Small irregular stones fade into the black underground.
        for (let row = 0; row < 6; row++) {
          ctx.fillStyle = `rgba(180,180,180,${0.9 - row * 0.12})`;
          ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let slot = Math.floor(from / 15); slot * 15 < to; slot++) {
            const x = slot * 15 + (row % 2) * 7;
            if (x < a.x || x >= b.x) continue;
            const n = inkNoise(slot * 1.7 + row * 17), n2 = inkNoise(slot * 3.1 + row * 7);
            const px = x + n * 5, py = groundY(x) + 18 + row * 10 + n2 * 5;
            const rx = 3.5 + n * 4.5, ry = 2.2 + n2 * 1.8;
            ctx.moveTo(px - rx, py);
            ctx.quadraticCurveTo(px - rx * 0.7, py - ry * 1.4, px, py - ry);
            ctx.quadraticCurveTo(px + rx * 0.9, py - ry, px + rx, py);
            ctx.quadraticCurveTo(px + rx * 0.6, py + ry * 1.2, px, py + ry);
            ctx.quadraticCurveTo(px - rx * 0.8, py + ry, px - rx, py);
          }
          ctx.fill(); ctx.stroke();
        }

        for (let x = Math.ceil(from / 560) * 560; x <= to; x += 560) {
          const y = groundY(x);
          const light = ctx.createRadialGradient(x, y - 20, 2, x, y - 20, 150);
          light.addColorStop(0, 'rgba(240,240,240,0.12)');
          light.addColorStop(1, 'rgba(240,240,240,0)');
          ctx.fillStyle = light; ctx.fillRect(x - 150, y, 300, 90);
        }
      }
      ctx.restore();
    }

    // 2. Permanent Blood Stains
    ctx.fillStyle = 'rgba(136, 14, 18, 0.85)';
    for (const bs of bloodStains) {
      if (bs.x < viewL || bs.x > viewR) continue;
      ctx.beginPath();
      ctx.ellipse(bs.x, bs.y + 1, bs.w * 0.5, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Open Victorian Manholes (Unclosed Sewer Traps!)
    for (const mh of manholes) {
      if (mh.x < viewL - 80 || mh.x > viewR + 80) continue;
      // Deep dark vertical brick shaft
      ctx.fillStyle = '#040507';
      ctx.fillRect(mh.x - mh.halfW, mh.y - 2, mh.halfW * 2, 260);
      ctx.strokeStyle = '#3c404d';
      ctx.lineWidth = 3;
      ctx.strokeRect(mh.x - mh.halfW, mh.y, mh.halfW * 2, 250);
      // Brick rungs inside shaft
      ctx.strokeStyle = '#525666';
      ctx.lineWidth = 2;
      for (let ry = 20; ry < 140; ry += 24) {
        ctx.beginPath();
        ctx.moveTo(mh.x - mh.halfW + 4, mh.y + ry);
        ctx.lineTo(mh.x - mh.halfW + 14, mh.y + ry);
        ctx.stroke();
      }
      // Cast-iron rim & ajar lid beside hole
      ctx.fillStyle = '#474c5c';
      ctx.fillRect(mh.x - mh.halfW - 6, mh.y - 4, 8, 6);
      ctx.fillRect(mh.x + mh.halfW - 2, mh.y - 4, 8, 6);
      ctx.save();
      ctx.translate(mh.x + mh.halfW + 18, mh.y - 5);
      ctx.rotate(0.28);
      ctx.fillStyle = '#2d313d';
      ctx.strokeStyle = '#6c7387';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-18, -4, 36, 6);
      ctx.strokeRect(-18, -4, 36, 6);
      ctx.restore();
      // Rising eerie sewer mist
      const mistA = 0.14 + Math.sin(timeTotal * 3 + mh.x) * 0.05;
      const mg = ctx.createRadialGradient(mh.x, mh.y - 6, 4, mh.x, mh.y - 22, 34);
      mg.addColorStop(0, `rgba(148, 178, 152, ${mistA})`);
      mg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mh.x, mh.y - 16, 34, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Crumbling Ledges
    for (const c of crumbles) {
      if (c.state === 'fallen' || c.x2 < viewL || c.x1 > viewR) continue;
      const sx = c.state === 'shaking' ? (Math.random() - 0.5) * 6 : 0;
      const sy = c.y + c.dy + (c.state === 'shaking' ? (Math.random() - 0.5) * 4 : 0);
      ctx.fillStyle = c.state === 'shaking' ? '#4a3535' : '#2d313b';
      ctx.strokeStyle = c.state === 'shaking' ? '#ef4444' : '#646b7a';
      ctx.lineWidth = 2;
      ctx.fillRect(c.x1 + sx, sy, c.x2 - c.x1, 24);
      ctx.strokeRect(c.x1 + sx, sy, c.x2 - c.x1, 24);
      // Crack lines
      ctx.beginPath();
      ctx.moveTo(c.x1 + 40 + sx, sy); ctx.lineTo(c.x1 + 52 + sx, sy + 14); ctx.lineTo(c.x1 + 46 + sx, sy + 24);
      ctx.moveTo(c.x2 - 50 + sx, sy); ctx.lineTo(c.x2 - 62 + sx, sy + 16);
      ctx.stroke();
    }

    // 5. Seesaws
    for (const s of seesaws) {
      if (s.cx + s.halfLen < viewL || s.cx - s.halfLen > viewR) continue;
      // Fulcrum pillar
      ctx.fillStyle = '#242731';
      ctx.beginPath();
      ctx.moveTo(s.cx, s.cy + 4);
      ctx.lineTo(s.cx - 18, s.cy + 90);
      ctx.lineTo(s.cx + 18, s.cy + 90);
      ctx.closePath();
      ctx.fill();
      // Plank
      ctx.save();
      ctx.translate(s.cx, s.cy);
      ctx.rotate(s.angle);
      ctx.fillStyle = Tex.oak || '#4c2e19';
      ctx.strokeStyle = '#8b6844';
      ctx.lineWidth = 2;
      ctx.fillRect(-s.halfLen, -5, s.halfLen * 2, 12);
      ctx.strokeRect(-s.halfLen, -5, s.halfLen * 2, 12);
      ctx.restore();
      ctx.fillStyle = '#b48a4e';
      ctx.beginPath(); ctx.arc(s.cx, s.cy + 4, 6, 0, Math.PI * 2); ctx.fill();
    }

    // 6. Rope Bridges
    for (const b of bridges) {
      if (b.x2 < viewL || b.x1 > viewR) continue;
      const segs = 12;
      ctx.strokeStyle = '#6e4e2e';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const px = lerp(b.x1, b.x2, u);
        const py = lerp(b.y1, b.y2, u) + (b.sag + b.sway) * 4 * u * (1 - u);
        if (i === 0) ctx.moveTo(px, py + 3);
        else ctx.lineTo(px, py + 3);
      }
      ctx.stroke();
      if (curLvIdx >= 26) {
        ctx.fillStyle = '#dfc9a4';
        for (const [x,y] of [[b.x1,b.y1],[b.x2,b.y2]]) ctx.fillRect(x-4,y-20,8,24);
      }
      // Handrail rope
      ctx.strokeStyle = 'rgba(130, 102, 70, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const px = lerp(b.x1, b.x2, u);
        const py = lerp(b.y1, b.y2, u) + (b.sag + b.sway) * 3.5 * u * (1 - u) - 28;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 7. Counterweight Lifts
    for (const l of lifts) {
      if (l.x2 < viewL || l.x1 > viewR) continue;
      // Guide chains
      ctx.strokeStyle = '#4b5263';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(l.x1 + 14, l.baseY - l.amp - 160); ctx.lineTo(l.x1 + 14, l.y);
      ctx.moveTo(l.x2 - 14, l.baseY - l.amp - 160); ctx.lineTo(l.x2 - 14, l.y);
      ctx.stroke();
      // Platform deck
      ctx.fillStyle = Tex.oak || '#3c2515';
      ctx.strokeStyle = '#c8a463';
      ctx.lineWidth = 2;
      ctx.fillRect(l.x1, l.y, l.x2 - l.x1, 16);
      ctx.strokeRect(l.x1, l.y, l.x2 - l.x1, 16);
    }

    // Background mourners react when the deceased falls out.
    const shocked = corpse && !corpse.inCoffin;
    for (const m of mourners) {
      if (m.x < viewL - 50 || m.x > viewR + 50) continue;
      drawMourner(m, shocked);
    }
  }

  function drawArchwaysBackAndFront(pass) {
    const viewL = cam.x - 140;
    const viewR = cam.x + W / camScale + 140;
    for (const ar of archways) {
      if (ar.x < viewL || ar.x > viewR) continue;
      const topY = ar.y - ar.clearance;
      const outerTop = topY - 55;
      if (pass === 'back') {
        // Back stone pillar shadow
        ctx.fillStyle = '#373737';
        ctx.fillRect(ar.x - ar.halfW, outerTop + 18, 22, ar.y - (outerTop + 18));
        ctx.fillRect(ar.x + ar.halfW - 22, outerTop + 18, 22, ar.y - (outerTop + 18));
      } else {
        // Foreground carved Gothic stone arch + downward iron spikes!
        ctx.fillStyle = '#858585';
        ctx.strokeStyle = '#171717';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(ar.x - ar.halfW - 6, ar.y);
        ctx.lineTo(ar.x - ar.halfW - 6, outerTop + 26);
        ctx.quadraticCurveTo(ar.x, outerTop - 45, ar.x + ar.halfW + 6, outerTop + 26);
        ctx.lineTo(ar.x + ar.halfW + 6, ar.y);
        ctx.lineTo(ar.x + ar.halfW - 14, ar.y);
        ctx.lineTo(ar.x + ar.halfW - 14, topY);
        ctx.lineTo(ar.x - ar.halfW + 14, topY);
        ctx.lineTo(ar.x - ar.halfW + 14, ar.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.save();
        ctx.clip();
        ctx.strokeStyle = '#333'; ctx.lineWidth = 1.1;
        for (let y = outerTop + 13, row = 0; y < ar.y + 18; y += 18, row++) {
          ctx.beginPath(); ctx.moveTo(ar.x - ar.halfW - 10, y); ctx.lineTo(ar.x + ar.halfW + 10, y); ctx.stroke();
          for (let x = ar.x - ar.halfW - 10 + (row % 2) * 14; x < ar.x + ar.halfW + 12; x += 28) {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 1, y + 18); ctx.stroke();
          }
        }
        ctx.strokeStyle = 'rgba(230,230,230,0.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(ar.x - ar.halfW - 3, outerTop + 26);
        ctx.quadraticCurveTo(ar.x, outerTop - 40, ar.x + ar.halfW + 3, outerTop + 26); ctx.stroke();
        ctx.restore();

        // Wrought-iron lattice and curled ornament above the hanging points.
        ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1.2;
        const ironLeft = ar.x - ar.halfW + 18, ironRight = ar.x + ar.halfW - 18;
        ctx.beginPath(); ctx.moveTo(ironLeft, topY - 19); ctx.lineTo(ironRight, topY - 19);
        ctx.moveTo(ironLeft, topY - 8); ctx.lineTo(ironRight, topY - 8); ctx.stroke();
        for (let x = ironLeft; x <= ironRight; x += 12) {
          ctx.beginPath(); ctx.moveTo(x, topY - 22); ctx.lineTo(x, topY + 1);
          ctx.moveTo(x - 5, topY - 19); ctx.lineTo(x + 5, topY - 8);
          ctx.moveTo(x + 5, topY - 19); ctx.lineTo(x - 5, topY - 8); ctx.stroke();
          ctx.beginPath(); ctx.arc(x, topY - 14, 2.5, 0, Math.PI * 2); ctx.stroke();
        }

        // Hanging iron gate spikes right at clearance line!
        ctx.fillStyle = '#0c0d12';
        ctx.strokeStyle = '#9ca3af';
        ctx.lineWidth = 1;
        const spikeStart = ar.x - ar.halfW + 18;
        const spikeEnd = ar.x + ar.halfW - 18;
        for (let sx = spikeStart; sx <= spikeEnd; sx += 14) {
          ctx.beginPath();
          ctx.moveTo(sx - 4, topY - 8);
          ctx.lineTo(sx + 4, topY - 8);
          ctx.lineTo(sx, topY + 6);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // Perching Crow on top of arch
        if (ar.hasCrow) {
          ctx.save();
          ctx.translate(ar.x - 12, outerTop - 9);
          ctx.fillStyle = '#090a0e';
          ctx.beginPath(); ctx.ellipse(0, 0, 10, 5.5, -0.2, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(8, -5, 4.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.moveTo(12, -6); ctx.lineTo(18, -4); ctx.lineTo(12, -3); ctx.fill();
          ctx.beginPath(); ctx.moveTo(-7, -2); ctx.lineTo(-19, 1); ctx.lineTo(-11, 3); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#777'; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.moveTo(-6, -2); ctx.quadraticCurveTo(1, 2, 6, -1); ctx.moveTo(-3, 5); ctx.lineTo(-5, 9); ctx.moveTo(3, 5); ctx.lineTo(1, 9); ctx.stroke();
          ctx.fillStyle = '#e5e7eb';
          ctx.beginPath(); ctx.arc(9.5, -5.5, 1.3, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  function drawCheckpoints() {
    for (const cp of checkpoints) {
      if (cp.x < cam.x - 100 || cp.x > cam.x + W / camScale + 100) continue;
      ctx.fillStyle = '#252832';
      ctx.fillRect(cp.x - 3, cp.y - 102, 6, 102);
      ctx.fillRect(cp.x - 12, cp.y - 106, 24, 5);
      // Hanging lantern box
      ctx.fillStyle = cp.lit ? '#fef08a' : '#2c303c';
      ctx.strokeStyle = '#9a7b46';
      ctx.lineWidth = 1.5;
      ctx.fillRect(cp.x + 6, cp.y - 101, 11, 16);
      ctx.strokeRect(cp.x + 6, cp.y - 101, 11, 16);
      if (cp.lit) {
        const g = ctx.createRadialGradient(cp.x + 11, cp.y - 93, 2, cp.x + 11, cp.y - 93, 62);
        g.addColorStop(0, 'rgba(253, 224, 71, 0.55)');
        g.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cp.x + 11, cp.y - 93, 62, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawMausoleumGate() {
    if (finishX < cam.x - 240 || finishX > cam.x + W / camScale + 240) return;
    ctx.save();
    ctx.translate(finishX, finishY);
    // Stone sanctuary crypt
    ctx.fillStyle = '#232630';
    ctx.strokeStyle = '#b49256';
    ctx.lineWidth = 3;
    ctx.fillRect(-55, -180, 150, 180);
    ctx.strokeRect(-55, -180, 150, 180);
    // Roof pediment
    ctx.beginPath();
    ctx.moveTo(-70, -180); ctx.lineTo(20, -238); ctx.lineTo(110, -180);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Glowing golden crypt doorway
    const dg = ctx.createLinearGradient(0, -130, 0, 0);
    dg.addColorStop(0, 'rgba(245, 198, 92, 0.55)');
    dg.addColorStop(1, 'rgba(245, 198, 92, 0.08)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(20, -90, 38, Math.PI, 0);
    ctx.lineTo(58, 0); ctx.lineTo(-18, 0);
    ctx.closePath(); ctx.fill();
    // Cross atop pediment
    ctx.strokeStyle = '#e2be76';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(20, -238); ctx.lineTo(20, -274);
    ctx.moveTo(8, -260); ctx.lineTo(32, -260);
    ctx.stroke();
    ctx.restore();
  }

  function drawBoulders() {
    for (const bo of boulders) {
      ctx.save();
      ctx.translate(bo.x, bo.y);
      ctx.rotate(bo.rot);
      ctx.fillStyle = '#2d313a';
      ctx.strokeStyle = '#5c6475';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const rr = bo.r * (k % 2 === 0 ? 1.0 : 0.86);
        if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawCoffinBack() {
    ctx.save();
    ctx.translate(coffin.x, coffin.y);
    ctx.rotate(coffin.angle);
    // Dark lining and a pale pillow behind the deceased.
    ctx.fillStyle = Tex.velvet || '#292929';
    ctx.fillRect(-COFFIN_HALF + 4, -14, COFFIN_LEN - 8, 22);
    ctx.strokeStyle = '#999'; ctx.lineWidth = 1;
    ctx.strokeRect(-COFFIN_HALF + 4, -14, COFFIN_LEN - 8, 22);
    ctx.fillStyle = '#e4e4e4';
    ctx.beginPath();
    ctx.ellipse(-COFFIN_HALF + 20, -3, 14, 6, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#777'; ctx.stroke();
    ctx.restore();
  }

  function drawCoffinFront() {
    ctx.save();
    ctx.translate(coffin.x, coffin.y);
    ctx.rotate(coffin.angle);
    const wood = ctx.createLinearGradient(0, -7, 0, 18);
    wood.addColorStop(0, '#a5a5a5'); wood.addColorStop(0.3, '#5e5e5e'); wood.addColorStop(1, '#323232');
    ctx.fillStyle = wood;
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-COFFIN_HALF, -6);
    ctx.lineTo(COFFIN_HALF, -6);
    ctx.lineTo(COFFIN_HALF - 8, 17);
    ctx.lineTo(-COFFIN_HALF + 8, 17);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#d7d7d7'; ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-COFFIN_HALF + 5, -2); ctx.lineTo(COFFIN_HALF - 5, -2);
    ctx.lineTo(COFFIN_HALF - 12, 13); ctx.lineTo(-COFFIN_HALF + 12, 13); ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = '#ededed'; ctx.lineWidth = 1.1;
    ctx.strokeRect(-16, 3, 32, 5);
    ctx.fillStyle = '#dedede';
    ctx.beginPath(); ctx.arc(-18, 5.5, 1.4, 0, Math.PI * 2); ctx.arc(18, 5.5, 1.4, 0, Math.PI * 2); ctx.fill();

    // Silver scrollwork on both sides of the central handle.
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1); ctx.strokeStyle = '#d8d8d8'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(21, 6); ctx.bezierCurveTo(30, -2, 37, 0, 42, 4);
      ctx.bezierCurveTo(47, 8, 51, 4, 47, 2); ctx.bezierCurveTo(44, 1, 44, 5, 46, 5);
      ctx.moveTo(24, 8); ctx.bezierCurveTo(33, 11, 38, 7, 41, 5);
      ctx.moveTo(30, 4); ctx.lineTo(28, 1); ctx.moveTo(35, 7); ctx.lineTo(37, 10); ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = '#f0f0f0'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-54, 0); ctx.lineTo(-54, 10); ctx.moveTo(-58, 3); ctx.lineTo(-50, 3); ctx.stroke();
    ctx.save(); ctx.translate(55, 5); ctx.fillStyle = '#e7e7e7'; ctx.strokeStyle = '#efefef'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(0, -3, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(-2, 4); ctx.lineTo(3, 4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-1, 0); ctx.quadraticCurveTo(-8, -5, -8, 1); ctx.quadraticCurveTo(-5, 3, -2, 2);
    ctx.moveTo(2, 0); ctx.quadraticCurveTo(8, -5, 8, 1); ctx.quadraticCurveTo(5, 3, 2, 2); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  function drawCorpse() {
    const n = corpse.nodes;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawBoneSeg = (idx, width, color) => {
      const lk = corpse.links[idx];
      if (lk.broken) return;
      const a = n[lk.a], b = n[lk.b];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = '#090909'; ctx.lineWidth = width + 2.5; ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.stroke();
    };

    // Shroud limbs & torso (Victorian dark burial suit + pale collar)
    drawBoneSeg(5, 10, '#232630'); // thigh
    drawBoneSeg(6, 8, '#1a1c24');  // shin
    drawBoneSeg(2, 14, '#1b1d26'); // torso
    drawBoneSeg(1, 13, '#222531'); // upper chest
    drawBoneSeg(3, 6.5, '#2b2e3a'); // left arm
    drawBoneSeg(4, 6.5, '#2b2e3a'); // right arm
    drawBoneSeg(0, 6, '#c7c2b6');   // neck

    // Scalloped lace collar follows the neck as the body tumbles.
    ctx.save(); ctx.translate(n[1].x, n[1].y);
    ctx.rotate(Math.atan2(n[2].y - n[1].y, n[2].x - n[1].x));
    ctx.fillStyle = '#ededed'; ctx.strokeStyle = '#555'; ctx.lineWidth = 0.7;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.ellipse(1, i * 2.4, 5, 2.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();

    // Pale hands & dark shoes
    ctx.fillStyle = '#cfc9bc';
    ctx.beginPath(); ctx.arc(n[4].x, n[4].y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(n[5].x, n[5].y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0d0e12';
    ctx.beginPath(); ctx.ellipse(n[7].x, n[7].y, 7, 4, 0, 0, Math.PI * 2); ctx.fill();

    // Realistic pale Victorian deceased head with messy dark hair & X/closed eyes
    const h = n[0];
    const hAng = Math.atan2(n[1].y - h.y, n[1].x - h.x);
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(hAng);
    ctx.fillStyle = '#d4cfc2';
    ctx.strokeStyle = '#3a3d47';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Hair tuft
    ctx.fillStyle = '#14161d';
    ctx.beginPath();
    ctx.arc(-5, -4, 6, Math.PI * 0.5, Math.PI * 1.9);
    ctx.fill();
    // Eyes
    ctx.strokeStyle = '#1a1c22';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(1, -4); ctx.lineTo(4.5, -1);
    ctx.moveTo(4.5, -4); ctx.lineTo(1, -1);
    ctx.moveTo(1, 1); ctx.lineTo(4.5, 4);
    ctx.moveTo(4.5, 1); ctx.lineTo(1, 4);
    ctx.stroke();
    ctx.restore();

    const recovery = steadyRecovery();
    if (steady && !pendingFail && !corpse.inCoffin && !corpse.spilled) {
      ctx.fillStyle = '#ffdf87';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('移到下方接住', n[2].x, n[2].y - 24);
    }
    if (recovery) {
      ctx.fillStyle = 'rgba(15, 18, 25, 0.85)';
      ctx.fillRect(n[2].x - 38, n[2].y - 36, 76, 18);
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      const hint = { closer: '移近遗体', level: '先扶平', ready: '可收回' };
      ctx.fillText(hint[recovery], n[2].x, n[2].y - 24);
    }
    ctx.restore();
  }

  function drawBearer(b) {
    ctx.save();
    const dir = b.facing;
    const hipY = b.y - (44 - b.crouch * 22);
    const shoulderY = hipY - 34;
    const hipX = b.x;
    const shoulderX = b.x + dir * (b.crouch * 5);
    const scared = !!(coffin && corpse && (Math.abs(coffin.angle) > 0.45 || !corpse.inCoffin || pendingFail));

    // Two inked legs blend into a grounded single-knee pose.
    const drawLeg = (phaseOff, isBack) => {
      const { fx, fy, kx, ky } = bearerLegPose(b, phaseOff, isBack);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(kx, ky);
      ctx.lineTo(fx, fy);
      ctx.strokeStyle = '#090909'; ctx.lineWidth = 9; ctx.stroke();
      ctx.strokeStyle = isBack ? '#383838' : '#777'; ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#080808'; ctx.strokeStyle = '#777'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(fx + dir * 4, fy - 2.5, 9, 3.5, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    };

    drawLeg(Math.PI, true);
    drawLeg(0, false);

    // Frock coat, divided tails, lapels and buttoned white shirt.
    const tailSway = Math.sin(timeTotal * 5 + b.id) * 4 - b.vx * 0.04;
    ctx.fillStyle = '#191919'; ctx.strokeStyle = '#070707'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(shoulderX - dir * 10, shoulderY);
    ctx.lineTo(shoulderX + dir * 10, shoulderY);
    ctx.lineTo(hipX + dir * 8, hipY + 4);
    ctx.lineTo(hipX - dir * (16 + Math.abs(tailSway)), hipY + 20);
    ctx.lineTo(hipX - dir * 7, hipY + 3);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#858585'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(shoulderX - dir * 8, shoulderY + 3); ctx.lineTo(hipX - dir * 5, hipY + 1);
    ctx.lineTo(hipX - dir * (13 + Math.abs(tailSway)), hipY + 15); ctx.stroke();
    ctx.strokeStyle = 'rgba(210,210,210,0.35)'; ctx.lineWidth = 0.6;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(shoulderX - dir * 8, shoulderY + 9 + i * 6);
      ctx.lineTo(shoulderX - dir * 3, shoulderY + 12 + i * 6); ctx.stroke();
    }

    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath();
    ctx.moveTo(shoulderX - dir * 2, shoulderY + 1); ctx.lineTo(shoulderX + dir * 7, shoulderY + 2);
    ctx.lineTo(shoulderX + dir * 3, shoulderY + 24); ctx.lineTo(shoulderX - dir * 2, shoulderY + 19); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(shoulderX + dir, shoulderY + 1);
    ctx.lineTo(shoulderX + dir * 4, shoulderY + 1); ctx.lineTo(shoulderX + dir * 2, shoulderY + 13); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f5f5f5';
    for (let y = shoulderY + 14; y < hipY - 1; y += 7) { ctx.beginPath(); ctx.arc(shoulderX + dir * 5, y, 1, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#aaa'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(shoulderX - dir * 8, shoulderY + 2); ctx.lineTo(shoulderX - dir * 2, shoulderY + 13);
    ctx.moveTo(shoulderX + dir * 9, shoulderY + 2); ctx.lineTo(shoulderX + dir * 4, shoulderY + 12); ctx.stroke();

    // The two faces stay distinct even when the camera zooms out.
    const headX = shoulderX + dir * 2;
    const headY = shoulderY - 12;
    ctx.save(); ctx.translate(headX, headY); ctx.scale(dir, 1);
    ctx.fillStyle = '#e1e1e1'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-9, -5); ctx.quadraticCurveTo(-10, 6, -5, 10);
    ctx.quadraticCurveTo(2, 14, 8, 7); ctx.lineTo(10, -3); ctx.quadraticCurveTo(7, -12, -1, -12);
    ctx.quadraticCurveTo(-8, -12, -9, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(-2, -7); ctx.moveTo(2, -7); ctx.lineTo(7, -6); ctx.stroke();
    if (scared) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111';
      ctx.beginPath(); ctx.ellipse(-4, -3, 2.7, 3.1, 0, 0, Math.PI * 2); ctx.ellipse(4, -3, 2.7, 3.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(-3.5, -3, 1, 0, Math.PI * 2); ctx.arc(4.5, -3, 1, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(-4, -3, 1.2, 0, Math.PI * 2); ctx.arc(4, -3, 1.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#555'; ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(-1, 1); ctx.lineTo(1, 1); ctx.stroke();
    ctx.fillStyle = '#171717';
    if (b.id === 1) {
      ctx.beginPath(); ctx.moveTo(0, 2); ctx.bezierCurveTo(-3, 0, -5, 5, -9, 2);
      ctx.bezierCurveTo(-8, 8, -3, 7, 0, 4); ctx.bezierCurveTo(3, 7, 8, 8, 9, 2);
      ctx.bezierCurveTo(5, 5, 3, 0, 0, 2); ctx.fill();
      ctx.strokeStyle = '#222'; ctx.beginPath(); ctx.moveTo(-2, 8); ctx.quadraticCurveTo(0, scared ? 11 : 7, 3, 8); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(-8, 1); ctx.quadraticCurveTo(-10, 10, 0, 13);
      ctx.quadraticCurveTo(10, 10, 8, 1); ctx.quadraticCurveTo(4, 5, 0, 3); ctx.quadraticCurveTo(-4, 5, -8, 1); ctx.fill();
      ctx.strokeStyle = '#777'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(-5, 6); ctx.lineTo(-3, 10); ctx.moveTo(0, 7); ctx.lineTo(0, 11); ctx.moveTo(5, 6); ctx.lineTo(3, 10); ctx.stroke();
      if (scared) { ctx.fillStyle = '#eee'; ctx.beginPath(); ctx.ellipse(0, 6, 1.5, 2, 0, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.save(); ctx.translate(0, -10); ctx.rotate(b.id === 1 ? -0.14 : 0.1);
    ctx.fillStyle = '#0a0a0a'; ctx.strokeStyle = '#555'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(-10, -19); ctx.quadraticCurveTo(0, -22, 10, -19);
    ctx.lineTo(9, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1a1a1a'; ctx.fillRect(-9, -5, 18, 3);
    ctx.fillStyle = '#080808'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 3.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#999'; ctx.beginPath(); ctx.moveTo(-8, -17); ctx.lineTo(-7, -7); ctx.stroke();
    ctx.restore(); ctx.restore();

    // The white-gloved palm follows the real coffin grip.
    let handX, handY;
    if (b.holding) {
      const g = getCoffinGripWorld(b.id);
      if (steady) {
        const inner = getCoffinGripWorld(b.id, 23, 12);
        drawArm(inner.x, inner.y, dir);
      }
      handX = g.x;
      handY = steady ? g.y : g.y + 5;
    } else if (b.carryCorpse) {
      handX = shoulderX + dir * 18;
      handY = shoulderY + 16;
    } else {
      handX = shoulderX + dir * 6 + Math.sin(b.walkPhase) * 10;
      handY = hipY + 8;
    }

    drawArm(handX, handY, -dir);

    function drawArm(handX, handY, bend) {
      const elbow = solveTwoBoneIK(shoulderX, shoulderY + 5, handX, handY, 22, 22, bend);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY + 5);
      ctx.lineTo(elbow.ex, elbow.ey);
      ctx.lineTo(handX, handY);
      ctx.strokeStyle = '#080808'; ctx.lineWidth = 8; ctx.stroke();
      ctx.strokeStyle = '#777'; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.fillStyle = '#f2f2f2'; ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(handX, handY, 5.5, 3.8, -dir * 0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#777'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(handX - 2, handY - 1); ctx.lineTo(handX - 1, handY + 2);
      ctx.moveTo(handX + 1, handY - 1); ctx.lineTo(handX + 2, handY + 2); ctx.stroke();
    }

    ctx.fillStyle = '#f4f4f4'; ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    const river = riverAt(b.x,b.y);
    if (river) {
      ctx.fillStyle = '#bce5e0';
      for (let i=1;i<=3;i++) ctx.fillRect(b.x - Math.sign(river.current)*i*8, river.y+i%2*3, 7-i, 2);
    }
    if (!pendingFail && b.grounded && curLvIdx===0 && !savedStars[1] &&
        b.x >= gaps[0].x1-65 && b.x <= gaps[0].x1) {
      ctx.fillStyle = '#ffdf87';
      ctx.fillRect(b.x-9,b.y+2,18,3);
      ctx.fillText('跳',b.x,b.y+18);
    }
    if (!steady && b.holding && b.gripStrain>0 && !pendingFail) {
      const g = getCoffinGripWorld(b.id);
      ctx.strokeStyle = b.gripStrain>0.6?'#ff9878':'#f6d483';
      ctx.lineWidth=2;
      const sign=b.id===1?-1:1;
      for(let i=0;i<Math.ceil(b.gripStrain*4);i++){
        const x=g.x+sign*(14+5*i);
        ctx.beginPath();ctx.moveTo(x,g.y-6);ctx.lineTo(x+sign*3,g.y+4);ctx.stroke();
      }
    }
    let label = 'P' + b.id;
    if (!steady && b.holding && b.gripStrain>0.6 && !pendingFail) label+='·绷紧';
    if (!steady && p1.holding && p2.holding && p1.grounded && p2.grounded && !pendingFail &&
        Math.abs(p1.y-p2.y)<5 && p2.vx-p1.vx>20 && p1.vx*p2.vx>=0 &&
        Math.max(p1.gripStrain,p2.gripStrain)>0.15 && b===(p2.vx>0?p2:p1)) label+='·等一步';
    if (steady && strideTime>=0.3 && !pendingFail) {
      if (strideMode==='opposite') label+='·方向相反';
      else if (strideMode===(b.id===1?'rear':'front')) label+='·单人带步';
    }
    if (!steady && (!b.holding || !corpse.inCoffin)) {
      const action = classicAction(b);
      const local = !online.role || b.id === (online.role === 'host' ? 1 : 2);
      const key = showTouch ? '拾/放' : online.role || b.id === 1 ? 'F' : 'K';
      if (action && !b.holding && !b.carryCorpse && action !== '抱起') {
        const grip = getCoffinGripWorld(b.id);
        ctx.strokeStyle = b.id===1 ? '#7dd3fc' : '#fcd34d';
        ctx.lineWidth=2;
        ctx.beginPath();ctx.arc(grip.x,grip.y,6,0,Math.PI*2);ctx.stroke();
      }
      if (action && local) label += action === '移近' ? '·移近' : ' ' + key + ' ' + action;
      else if (b.carryCorpse) label += '·抱起';
    }
    ctx.strokeText(label, headX, headY - 36);
    ctx.fillText(label, headX, headY - 36);

    ctx.restore();
  }

  function drawDuetGates() {
    for (const g of duetGates) {
      if (g.x < cam.x - 40 || g.left > cam.x + W / camScale + 40) continue;
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = g.opened ? '#9cbc99' : '#c39765';
      ctx.beginPath(); ctx.moveTo(g.x - 12, g.y); ctx.lineTo(g.x - 12, g.y - 184);
      ctx.lineTo(g.x + 12, g.y - 184); ctx.lineTo(g.x + 12, g.y); ctx.stroke();
      if (!g.opened) {
        ctx.fillStyle = 'rgba(31,25,23,0.91)'; ctx.fillRect(g.x - 10, g.y - 168, 20, 166);
        ctx.strokeStyle = '#bd925f'; ctx.strokeRect(g.x - 9, g.y - 167, 18, 165);
      }
      for (const [i, x] of [g.left, g.right].entries()) {
        const lit = g.opened || (g.light & (1 << i));
        ctx.fillStyle = lit ? '#cff2ac' : '#e9bb73'; ctx.fillRect(x - 28, g.y - 6, 56, 6);
        ctx.fillStyle = lit ? '#b7e4a0' : '#f5d4a4';
        ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(g.opened ? '通行' : lit ? '✓ 站稳' : '踏板 ' + (i + 1), x, g.y - 14);
      }
      ctx.restore();
    }
  }

  function drawRiverWater() {
    const viewL = cam.x - 30, viewR = cam.x + W / camScale + 30;
    for (const r of rivers) {
      const from = Math.max(r.x1, viewL), to = Math.min(r.x2, viewR);
      if (to <= from) continue;
      ctx.save();
      ctx.fillStyle = 'rgba(28, 94, 91, 0.56)';
      ctx.beginPath();
      ctx.moveTo(r.x1, r.y);
      ctx.lineTo(r.x2, r.y);
      ctx.lineTo(r.x2 - 88, r.y + r.depth - 7);
      ctx.lineTo(r.x1 + 88, r.y + r.depth - 7);
      ctx.closePath(); ctx.fill(); ctx.clip();
      ctx.strokeStyle = 'rgba(159, 220, 204, 0.64)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(from, r.y + 1); ctx.lineTo(to, r.y + 1); ctx.stroke();
      const slide = ((levelElapsed * r.current * 0.55) % 64 + 64) % 64;
      for (let row = 0; row < 3; row++) {
        const y = r.y + 6 + row * 9;
        ctx.beginPath();
        for (let x = Math.floor(from / 64) * 64 - 64 + slide + row * 13; x < to + 24; x += 64) {
          ctx.moveTo(x, y); ctx.lineTo(x + 22, y);
          const tip = x + (r.current > 0 ? 22 : 0), tail = tip + (r.current > 0 ? -5 : 5);
          ctx.moveTo(tail, y - 2.4); ctx.lineTo(tip, y); ctx.lineTo(tail, y + 2.4);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function render() {
    const lv = LEVEL_DEFS[curLvIdx];
    const biome = BIOMES[lv.biome];

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawBackground(biome);

    // Apply world camera + screen shake
    const sx = !motionQuery?.matches && shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
    const sy = !motionQuery?.matches && shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(camScale, camScale);
    ctx.translate(-cam.x, -cam.y);

    drawStreetDetails();
    drawTerrainAndHazards(biome);
    drawRiverWater();
    drawDuetGates();
    drawArchwaysBackAndFront('back');
    drawCheckpoints();
    drawMausoleumGate();
    drawBoulders();

    if (coffin && corpse && p1 && p2) {
      drawCoffinBack();
      drawCorpse();
      drawCoffinFront();
      drawBearer(p1);
      drawBearer(p2);
    }

    drawArchwaysBackAndFront('front');

    // Particles
    for (const pt of particles) {
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      if (pt.kind === 'contact') {
        ctx.strokeStyle = pt.color; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.ellipse(pt.x, pt.y, 4 + (1 - alpha) * 22, 2 + (1 - alpha) * 6, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (pt.kind === 'bone') {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.fillRect(-pt.r, -1.8, pt.r * 2, 3.6);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Screen-space Weather
    for (const w of weather) {
      ctx.fillStyle = biome.weather === 'fog'
        ? `rgba(180, 190, 205, ${w.alpha})`
        : (biome.weather === 'ash' ? `rgba(210, 200, 185, ${w.alpha})` : `rgba(170, 195, 230, ${w.alpha})`);
      if (biome.weather === 'rain' || biome.weather === 'storm') {
        ctx.fillRect(w.x, w.y, 1.5, 14);
      } else {
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Lightning flash
    if (flashAlpha > 0) {
      ctx.fillStyle = `rgba(220, 232, 255, ${flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Cinematic dark vignette
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.32, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();
  }

  // =====================================================================
  // 12. LEVEL SELECT UI & INPUT BINDINGS (WINDOWS + IPHONE)
  // =====================================================================
  const ROOM_SERVER = 'https://midnight-pallbearers-room.brightpeng2020.workers.dev';
  const ROOM_ID = /^[a-f0-9]{32}$/;
  const onlineSounds = ['playStep', 'playJump', 'playLand', 'playCrumbleTick', 'playCrumbleCollapse', 'playCreak', 'playThud', 'playSplash', 'playThunder', 'playAbyssFall', 'playBoneSnap', 'playSlipDrop', 'playPickup', 'playArchBonk', 'playManholeFall', 'playCheckpointBell', 'playHorrorSting', 'playWinCadence'];

  for (const name of onlineSounds) {
    const original = audio[name];
    audio[name] = function (...args) {
      const outermost = online.soundDepth++ === 0;
      try { return original.apply(this, args); }
      finally {
        online.soundDepth--;
        if (outermost && name !== 'playWinCadence' && online.role === 'host' && onlineCanPlay()) sendOnline({ type: 'sound', name, args });
      }
    };
  }

  function randomRoomToken() {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
  }

  function sendOnline(message) {
    if (!online.socket || online.socket.readyState !== 1) return;
    if (message.type === 'state' && online.socket.bufferedAmount > 65536) return;
    try { online.socket.send(JSON.stringify(message)); } catch (_) {}
  }

  function onlineCanPlay() {
    return online.connected && online.peer && online.localReady && online.peerReady;
  }

  function setOnlineStatus() {
    const status = document.getElementById('onlineStatus');
    let message = '';
    if (online.role) {
      if (!online.connected) message = '正在连接房间…';
      else if (!online.peer) message = online.role === 'host' ? '等待伙伴加入，游戏已暂停' : '等待房主连接，游戏已暂停';
      else if (!online.localReady) message = '请返回游戏并保持横屏';
      else if (!online.peerReady) message = '同伴暂离，游戏已暂停';
    }
    status.textContent = message;
    status.classList[message ? 'remove' : 'add']('hidden');
    const roomStatus = document.getElementById('roomStatus');
    roomStatus.textContent = message || (online.role ? `已连接：你是 ${online.role === 'host' ? 'P1 后方' : 'P2 前方'}。` : '一人创建房间，另一人打开邀请链接加入。');
  }

  function updateOnlineAvailability(force = false) {
    const ready = gameSurfaceOpen();
    if (!ready && (!online.role || online.localReady)) clearInputs();
    if (!online.role) return;
    if (force || ready !== online.localReady) {
      online.localReady = ready;
      sendOnline({ type: 'availability', ready });
    }
    setOnlineStatus();
  }

  function sendOnlineInput() {
    if (online.role !== 'guest') return;
    sendOnline({ type: 'input', keys: { left: input.p2Left, right: input.p2Right, up: input.p2Up, down: input.p2Down } });
  }

  function clearRemoteInput() {
    for (const suffix of ['Left', 'Right', 'Up', 'Down']) input['p2' + suffix] = false;
    input.p2JumpBuf = 0;
  }

  function closeOnline() {
    online.closing = true;
    if (online.retry) clearTimeout(online.retry);
    online.retry = null;
    if (online.socket) online.socket.close(1000, 'Left room');
    online.socket = null;
    online.role = null;
    online.room = '';
    online.connected = online.peer = online.peerReady = online.localReady = false;
    online.target = null;
    online.receivedEpoch = -1;
    clearInputs();
    document.body.classList.remove('online-host', 'online-guest');
    document.getElementById('inviteBox').classList.add('hidden');
    document.getElementById('btnLeaveRoom').classList.add('hidden');
    document.getElementById('desktopHint').innerHTML = online.localHint;
    if (window.history && window.location) {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState(null, '', url.toString());
    }
    syncTouchVisibility();
    setOnlineStatus();
  }

  function roomIdFrom(text) {
    const trimmed = text.trim();
    if (ROOM_ID.test(trimmed)) return trimmed;
    try { const value = new URL(trimmed).searchParams.get('room'); return ROOM_ID.test(value || '') ? value : ''; }
    catch (_) { return ''; }
  }

  function connectRoom(role, room) {
    if (!ROOM_ID.test(room)) { document.getElementById('roomStatus').textContent = '请输入有效的房间码或邀请链接。'; return; }
    if (!window.crypto?.getRandomValues) { document.getElementById('roomStatus').textContent = '请使用 HTTPS 打开游戏后再联机。'; return; }
    if (online.role) closeOnline();
    online.role = role;
    online.room = room;
    online.closing = false;
    online.retryCount = 0;
    online.epoch = 0;
    online.receivedEpoch = -1;
    let token = '';
    try { token = sessionStorage.getItem(`midnight-room-${role}-${room}`) || ''; } catch (_) {}
    online.token = ROOM_ID.test(token) ? token : randomRoomToken();
    try { sessionStorage.setItem(`midnight-room-${role}-${room}`, online.token); } catch (_) {}
    clearInputs();
    document.body.classList.add(role === 'host' ? 'online-host' : 'online-guest');
    document.getElementById('desktopHint').textContent = `联机 ${role === 'host' ? 'P1 后方' : 'P2 前方'}：WASD / 方向键移动、蹲下；空格跳跃${steady ? "；F 收回遗体" : "；F 拾放"}`;
    document.getElementById('btnLeaveRoom').classList.remove('hidden');
    document.getElementById('inviteBox').classList[role === 'host' ? 'remove' : 'add']('hidden');
    const invite = new URL(window.location.href);
    invite.search = steady ? '?mode=steady' : '';
    invite.searchParams.set('room', room);
    document.getElementById('roomLink').value = invite.toString();
    if (window.history) window.history.replaceState(null, '', invite.toString());
    document.getElementById('roomCode').value = room;
    syncTouchVisibility();
    if (role === 'host' && gameState === 'menu') {
      try {
        const saved = JSON.parse(sessionStorage.getItem(`midnight-state-${room}`) || 'null');
        if (saved && !!saved.steady === steady && Number.isInteger(saved.epoch) && Number.isInteger(saved.level) && saved.level >= 0 && saved.level < LEVEL_DEFS.length &&
            saved.p1 && saved.p2 && saved.coffin && saved.corpse && saved.timers &&
            ['crumbles', 'seesaws', 'bridges', 'lifts', 'checkpoints', 'boulders'].every((key) => Array.isArray(saved[key]))) {
          loadLevel(saved.level, true);
          if (saved.level===0 && saved.checkpoints.length===checkpoints.length-1) {
            saved.checkpoints.unshift(saved.activeCp?.idx>0);
            if (saved.activeCp?.idx>0) saved.activeCp.idx++;
          }
          online.target = saved;
          applyOnlineState(1);
          online.target = null;
          online.epoch = saved.epoch + 1;
          // Older steady rooms could have frozen a recoverable landing as a loss.
          if (steady && pendingFail?.reason === 'spill' && !corpse.brokenCount && corpse.integrity > 0) {
            pendingFail = null;
            corpse.spilled = true;
            spillCount++;
          }
          ({ timeTotal, spawnGrace, slowMoTimer, windGustTimer, boulderTimer, creakCd } = saved.timers);
          cam.x = clamp((p1.x + p2.x + coffin.x) / 3 - (W / camScale) * 0.40, -240, finishX + 350 - W / camScale);
          cam.y = (coffin.y + Math.min(p1.y, p2.y)) * 0.5 - (H / camScale) * cameraAnchorY();
        }
      } catch (_) {}
    }
    openRoomSocket();
    setOnlineStatus();
  }

  function openRoomSocket() {
    if (!online.role || online.closing) return;
    const endpoint = ROOM_SERVER.replace(/^http/, 'ws') + '/room/' + online.room;
    let socket;
    try { socket = new WebSocket(endpoint); }
    catch (_) { document.getElementById('roomStatus').textContent = '无法连接房间服务，请检查网络。'; return; }
    online.socket = socket;
    socket.addEventListener('open', () => {
      if (online.socket !== socket) return;
      sendOnline({ type: 'join', role: online.role, token: online.token });
    });
    socket.addEventListener('message', (event) => {
      if (online.socket !== socket || typeof event.data !== 'string') return;
      let message;
      try { message = JSON.parse(event.data); } catch (_) { return; }
      handleOnlineMessage(message);
    });
    socket.addEventListener('close', (event) => {
      if (online.socket !== socket || online.closing) return;
      online.connected = online.peer = online.peerReady = false;
      clearInputs();
      clearRemoteInput();
      setOnlineStatus();
      if ([4000, 4001, 4003, 4004].includes(event.code)) {
        document.getElementById('roomModal').classList.remove('hidden');
        document.getElementById('roomStatus').textContent = event.code === 4000 ? '房间已在另一页面接管。' : (event.code === 4001 ? '房间已有两位玩家。' : '房间不存在或已失效，请重新创建。');
        return;
      }
      const delay = Math.min(10000, 1000 * 2 ** Math.min(online.retryCount++, 3));
      online.retry = setTimeout(openRoomSocket, delay);
    });
  }

  function handleOnlineMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'joined') {
      online.connected = true;
      online.retryCount = 0;
      updateOnlineAvailability(true);
    } else if (message.type === 'presence') {
      online.peer = online.role === 'host' ? !!message.guest : !!message.host;
      if (!online.peer) {
        online.peerReady = false;
        clearInputs();
        clearRemoteInput();
      } else {
        online.lastPeerAt = Date.now();
        document.getElementById('roomModal').classList.add('hidden');
        if (online.role === 'host' && gameState === 'menu') loadLevel(curLvIdx);
      }
      updateOnlineAvailability(true);
    } else if (message.type === 'availability') {
      online.lastPeerAt = Date.now();
      online.peerReady = message.ready === true;
      if (!online.peerReady) clearInputs();
      setOnlineStatus();
    } else if (online.role === 'host' && message.type === 'input' && message.keys) {
      online.lastPeerAt = Date.now();
      for (const key of ['left', 'right', 'up', 'down']) input['p2' + key[0].toUpperCase() + key.slice(1)] = message.keys[key] === true && onlineCanPlay();
    } else if (online.role === 'host' && message.type === 'action' && onlineCanPlay()) {
      if (message.action === 'jump') input.p2JumpBuf = 0.14;
      else if (message.action === 'act') handleBearerAction(p2);
    } else if (online.role === 'host' && message.type === 'command') {
      if (message.command === 'respawn') respawnAtCheckpoint();
      else if (message.command === 'level' && Number.isInteger(message.level) && message.level >= 0 && message.level < LEVEL_DEFS.length) loadLevel(message.level);
    } else if (online.role === 'guest' && message.type === 'state' && message.state) {
      online.lastPeerAt = Date.now();
      receiveOnlineState(message.state);
    } else if (online.role === 'guest' && message.type === 'sound' && onlineSounds.includes(message.name) && Array.isArray(message.args)) {
      audio[message.name](...message.args.slice(0, 2));
    }
  }

  function onlineSnapshot() {
    return {
      epoch: online.epoch, level: curLvIdx, steady, gameState, p1, p2, coffin,
      ...(steady && strideTime >= 0.3 ? { strideMode } : {}),
      ...(stairWait>0 ? {stairWait} : {}),
      corpse: { ...corpse, carriedBy: corpse.carriedBy ? corpse.carriedBy.id : null },
      crumbles: crumbles.map((c) => ({ state: c.state, dy: c.dy, timer: c.timer, vy: c.vy })),
      seesaws: seesaws.map((s) => ({ angle: s.angle, angVel: s.angVel })),
      bridges: bridges.map((b) => ({ sway: b.sway, swayVel: b.swayVel })),
      lifts: lifts.map((l) => ({ y: l.y, prevY: l.prevY, ...(l.banks ? { ride: l.ride } : {}) })),
      checkpoints: checkpoints.map((c) => c.lit), boulders,
      ...(duetGates.length ? { duet: duetGates.map(g => [g.opened, g.light]) } : {}),
      activeCp, pendingFail, levelElapsed, respawnsCount, spillCount, windForce,
      timers: { timeTotal, spawnGrace, slowMoTimer, windGustTimer, boulderTimer, creakCd },
      audio: online.audioState, contact: contactEvent,
      resultTitle: document.getElementById('resTitle').textContent,
      resultSub: document.getElementById('resSub').textContent,
    };
  }

  function receiveOnlineState(state) {
    if (!!state.steady !== steady) {
      closeOnline();
      document.getElementById('roomModal').classList.remove('hidden');
      document.getElementById('roomStatus').textContent = '玩法不同，请直接打开房主分享的完整邀请链接。';
      return;
    }
    if (!Number.isInteger(state.level) || state.level < 0 || state.level >= LEVEL_DEFS.length ||
        !Number.isInteger(state.epoch) || !state.p1 || !state.p2 || !state.coffin || !state.corpse ||
        !Array.isArray(state.corpse.nodes) || !Array.isArray(state.crumbles) || !Array.isArray(state.seesaws) ||
        !Array.isArray(state.bridges) || !Array.isArray(state.lifts) || !Array.isArray(state.checkpoints) || !Array.isArray(state.boulders)) return;
    if (online.receivedEpoch !== state.epoch || curLvIdx !== state.level) {
      loadLevel(state.level, true);
      online.receivedEpoch = state.epoch;
      online.target = state;
      applyOnlineState(1);
    } else {
      online.target = state;
    }
  }

  function applyOnlineState(amount) {
    const state = online.target;
    if (!state || !p1 || !p2 || !coffin || !corpse) return;
    const smooth = new Set(['x', 'y', 'angle', 'walkPhase', 'crouch', 'armLift', 'rot']);
    function merge(target, source) {
      for (const [key, value] of Object.entries(source)) {
        if (smooth.has(key) && Number.isFinite(value) && Number.isFinite(target[key])) {
          target[key] = Math.abs(target[key] - value) > 150 ? value : lerp(target[key], value, amount);
        } else target[key] = value;
      }
    }
    merge(p1, state.p1); merge(p2, state.p2); merge(coffin, state.coffin);
    const { nodes, carriedBy, ...body } = state.corpse;
    Object.assign(corpse, body);
    nodes.forEach((node, i) => { if (corpse.nodes[i]) merge(corpse.nodes[i], node); });
    corpse.carriedBy = carriedBy === 1 ? p1 : (carriedBy === 2 ? p2 : null);
    for (const [local, remote] of [[crumbles, state.crumbles], [seesaws, state.seesaws], [bridges, state.bridges], [lifts, state.lifts]]) {
      remote.forEach((item, i) => { if (local[i]) merge(local[i], item); });
    }
    if (Array.isArray(state.duet)) state.duet.slice(0, duetGates.length).forEach((v, i) => {
      if (Array.isArray(v)) {
        duetGates[i].opened = v[0] === true;
        duetGates[i].light = (Number(v[1]) || 0) & 3;
      }
    });
    state.checkpoints.forEach((lit, i) => { if (checkpoints[i]) checkpoints[i].lit = !!lit; });
    if (boulders.length !== state.boulders.length) boulders = state.boulders.map((item) => ({ ...item }));
    else state.boulders.forEach((item, i) => merge(boulders[i], item));
    const hit = state.contact;
    if (online.role === 'guest' && hit && Number.isSafeInteger(hit.id) && hit.id !== remoteContact &&
        Number.isFinite(hit.x) && Number.isFinite(hit.y) && Number.isFinite(hit.power) &&
        ['splash', 'stone'].includes(hit.kind)) {
      remoteContact = hit.id;
      showContact({ ...hit, power: clamp(hit.power, 0.18, 1) });
    }
    activeCp = state.activeCp;
    pendingFail = state.pendingFail;
    levelElapsed = state.levelElapsed;
    respawnsCount = state.respawnsCount;
    spillCount = state.spillCount;
    stairWait = state.stairWait || 0;
    strideMode = state.strideMode || '';
    strideTime = strideMode ? 0.3 : 0;
    windForce = state.windForce;

    if (state.gameState === 'won' && gameState !== 'won') handleVictory();
    else if (state.gameState === 'lost' && gameState !== 'lost') showFailModal(state.resultTitle || '护送失败', state.resultSub || '请与同伴重新尝试。');
    else if (state.gameState === 'playing' && gameState !== 'playing') {
      gameState = 'playing';
      document.getElementById('resultModal').classList.add('hidden');
    }
  }

  function updateOnline(dt) {
    if (!online.role) return;
    online.heartbeatTimer += dt;
    if (online.heartbeatTimer >= 1) { online.heartbeatTimer = 0; updateOnlineAvailability(true); }
    if (online.peer && online.peerReady && Date.now() - online.lastPeerAt > 3000) {
      online.peerReady = false;
      clearInputs();
      setOnlineStatus();
    }
    if (online.role === 'host' && online.connected && online.peer && p1 && p2 && coffin && corpse) {
      online.sendTimer += dt;
      if (online.sendTimer >= 0.08) {
        online.sendTimer = 0;
        const state = onlineSnapshot();
        sendOnline({ type: 'state', state });
        online.saveTimer += 0.08;
        if (online.saveTimer >= 1) {
          online.saveTimer = 0;
          try { sessionStorage.setItem(`midnight-state-${online.room}`, JSON.stringify(state)); } catch (_) {}
        }
      }
    } else if (online.role === 'guest') {
      online.inputTimer += dt;
      if (online.inputTimer >= 0.4) { online.inputTimer = 0; sendOnlineInput(); }
      if (online.target) {
        applyOnlineState(Math.min(1, dt * 18));
        if (onlineCanPlay()) {
          stepWeather(dt);
          stepParticles(dt);
          shakeAmp = Math.max(0, shakeAmp - dt * 28);
        }
        const viewW = W / camScale, viewH = H / camScale;
        const targetX = clamp((p1.x + p2.x + coffin.x) / 3 - viewW * 0.40, -240, finishX + 350 - viewW);
        const targetY = (coffin.y + Math.min(p1.y, p2.y)) * 0.5 - viewH * cameraAnchorY();
        cam.x = lerp(cam.x, targetX, Math.min(1, dt * 6.5));
        cam.y = lerp(cam.y, targetY, Math.min(1, dt * 5.2));
        const audioState = online.target.audio;
        if (audioState) audio.update(dt, { ...audioState, active: onlineCanPlay() && gameState === 'playing' });
        updateHud(audioState?.tension ?? 0.1);
        updateAlert();
      }
    }
  }

  function renderLevelList() {
    refreshStars();
    const body = document.getElementById('levelBody');
    body.innerHTML = '';
    const regionOrder = [
      { id: 'mud', chapter: '第一域' },
      { id: 'mountain', chapter: '第二域' },
      { id: 'storm', chapter: '第三域' },
      { id: 'town', chapter: '第四域 · 终章' },
      { id: 'steps', chapter: '追加关 · 石阶' },
      { id: 'river', chapter: '追加关 · 河流' },
      { id: 'mix', chapter: '追加关 · 混搭' }
    ];
    regionOrder.forEach(({ id: bId, chapter }) => {
      const b = BIOMES[bId];
      const list = LEVEL_DEFS.filter((l) => l.biome === bId);
      const sec = document.createElement('div');
      sec.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
          <span style="width:10px; height:10px; border-radius:50%; background:${b.accent};"></span>
          <span style="font-size:11px; font-weight:800; color:${b.accent}; background:rgba(255,255,255,0.06); padding:1px 7px; border-radius:6px;">${chapter}</span>
          <strong style="font-size:14px; color:#f3d79e;">${b.name}</strong>
          <span style="font-size:11px; color:#9a9285;">第 ${list.length === 1 ? list[0].id : list[0].id + '–' + list[list.length - 1].id} 关${list.some(l => l.boss) ? '（含终极关）' : ''}</span>
        </div>
        <div class="level-grid"></div>
      `;
      const grid = sec.querySelector('.level-grid');
      list.forEach((lv) => {
        const st = savedStars[lv.id] || 0;
        const tier = DIFF_TIERS[lv.diff] || DIFF_TIERS[3];
        const btn = document.createElement('button');
        btn.className = 'lv-card' + (lv.boss ? ' boss' : '') + (lv.id - 1 === curLvIdx ? ' cur' : '');
        const clearBadge = st > 0
          ? `<span style="font-size:10px; color:#fcd34d;">${'⭐'.repeat(st)}</span>`
          : `<span style="font-size:10px; color:#71717a;">未通关</span>`;
        const bossPill = lv.boss
          ? `<div style="font-size:10px; font-weight:900; color:#fda4af; margin-bottom:3px;">👑 地域终极关</div>`
          : '';
        btn.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-size:12px; font-weight:800; color:${lv.boss ? '#fda4af' : '#fcd34d'};">#${lv.id} · ${(lv.len / 1000).toFixed(1)}km</span>
            ${clearBadge}
          </div>
          ${bossPill}
          <div style="font-size:12px; font-weight:700; color:#f4ede0; margin-bottom:4px;">${lv.name}</div>
          <div style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:800; color:${tier.color}; background:${tier.bg}; padding:1px 6px; border-radius:6px; margin-bottom:4px;">
            <span>${'💀'.repeat(lv.diff)}</span><span>${tier.label}</span>
          </div>
          <div style="font-size:10px; color:#9c9487; line-height:1.35;">${lv.desc}</div>
        `;
        btn.onclick = () => { audio.init(); loadLevel(lv.id - 1); };
        grid.appendChild(btn);
      });
      body.appendChild(sec);
    });
  }

  function pressAction(ctrl) {
    const jump = ctrl.endsWith('Jump');
    if (online.role === 'guest') sendOnline({ type: 'action', action: jump ? 'jump' : 'act' });
    else if (jump) input[ctrl + 'Buf'] = 0.14;
    else handleBearerAction(ctrl.startsWith('p1') ? p1 : p2);
  }

  // Keyboard and touch share directional state, but release only their own input.
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || portraitBlocked) return;
    const roomModal = document.getElementById('roomModal');
    const levelModal = document.getElementById('levelModal');
    if (e.code === 'Escape' && !e.repeat && !roomModal.classList.contains('hidden')) {
      roomModal.classList.add('hidden');
      if (document.activeElement?.closest?.('#roomModal')) document.activeElement.blur();
      updateOnlineAvailability();
      return;
    }
    if (e.target?.closest?.('input, textarea, select, [contenteditable="true"], button') && e.code !== 'Escape') return;
    if (!levelModal.classList.contains('hidden') && e.code !== 'Escape') return;
    const mapped = localKeys[e.code];
    if (mapped && canControl()) {
      const action = mapped.slice(2);
      const ctrl = online.role ? (online.role === 'host' ? 'p1' : 'p2') + action : mapped;
      e.preventDefault();
      if (e.repeat) return;
      if (directions.includes(action)) {
        directionKeys.set(e.code, ctrl);
        refreshDirection(ctrl, true);
      } else pressAction(ctrl);
      return;
    }
    if (!roomModal.classList.contains('hidden')) return;
    if (e.code === 'KeyR' && !e.repeat) {
      if (e.shiftKey) loadLevel(curLvIdx);
      else respawnAtCheckpoint();
    } else if (e.code === 'KeyM' && !e.repeat) {
      const muted = audio.toggleBgm();
      document.getElementById('btnBgm').textContent = muted ? '🔇' : '🎵';
    } else if (e.code === 'Escape' && !e.repeat) {
      if (levelModal.classList.contains('hidden')) {
        if (gameState === 'menu') return;
        renderLevelList();
        levelModal.classList.remove('hidden');
      } else {
        levelModal.classList.add('hidden');
        if (document.activeElement?.closest?.('#levelModal')) document.activeElement.blur();
      }
      updateOnlineAvailability();
    }
  });

  window.addEventListener('keyup', (e) => {
    const ctrl = directionKeys.get(e.code);
    if (!ctrl) return;
    directionKeys.delete(e.code);
    refreshDirection(ctrl);
  });

  // Multi-Touch Controls (iPhone / iPad)
  document.querySelectorAll('[data-ctrl]').forEach((btn) => {
    const ctrl = btn.getAttribute('data-ctrl');
    btn.addEventListener('pointerdown', (ev) => {
      if (!canControl() || ev.button !== 0) return;
      if (online.role && !ctrl.startsWith(online.role === 'host' ? 'p1' : 'p2')) return;
      ev.preventDefault();
      audio.init();
      releasePointer(ev.pointerId);
      const alreadyHeld = [...activePointers.values()].some((item) => item.ctrl === ctrl);
      activePointers.set(ev.pointerId, { ctrl, btn });
      try { btn.setPointerCapture(ev.pointerId); } catch (_) {}
      btn.classList.add('active');
      if (alreadyHeld) return;
      if (directions.includes(ctrl.slice(2))) refreshDirection(ctrl, true);
      else pressAction(ctrl);
    }, { passive: false });
    btn.addEventListener('lostpointercapture', ev => releasePointer(ev.pointerId, true));
  });
  window.addEventListener('pointerup', ev => releasePointer(ev.pointerId));
  window.addEventListener('pointercancel', ev => releasePointer(ev.pointerId, true));
  window.addEventListener('pagehide', clearInputs);
  // Pointer use of a toolbar button must not steal Space/arrow keys from the next move.
  document.addEventListener('click', e => {
    const button = e.target?.closest?.('#hudTop button, #btnCloseRoom, #btnCloseLevels');
    if (e.detail > 0 && button === document.activeElement) button?.blur();
  });
  window.addEventListener('blur', clearInputs);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInputs(); updateOnlineAvailability(); });
  ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu', 'dblclick'].forEach((type) => {
    document.addEventListener(type, (ev) => { if (!ev.target?.closest?.('input')) ev.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', (ev) => { if (ev.touches.length > 1) ev.preventDefault(); }, { passive: false });

  // UI Button Listeners
  document.getElementById('btnPlay').onclick = () => { audio.init(); loadLevel(curLvIdx); };
  document.getElementById('btnStartLevels').onclick = () => {
    audio.init();
    renderLevelList();
    document.getElementById('levelModal').classList.remove('hidden');
    updateOnlineAvailability();
  };
  document.getElementById('btnLevels').onclick = () => {
    renderLevelList();
    document.getElementById('levelModal').classList.remove('hidden');
    updateOnlineAvailability();
  };
  document.getElementById('btnCloseLevels').onclick = () => {
    document.getElementById('levelModal').classList.add('hidden');
    updateOnlineAvailability();
  };
  document.getElementById('btnBgm').onclick = () => {
    audio.init();
    const muted = audio.toggleBgm();
    document.getElementById('btnBgm').textContent = muted ? '🔇' : '🎵';
  };
  document.getElementById('btnSfx').onclick = () => {
    audio.init();
    const muted = audio.toggleSfx();
    document.getElementById('btnSfx').textContent = muted ? '🔕' : '🔊';
  };
  document.getElementById('btnTouch').onclick = () => {
    showTouch = !showTouch;
    if (!showTouch) {
      for (const pointerId of activePointers.keys()) releasePointer(pointerId, true);
    }
    syncTouchVisibility();
    if (steady) updateRecoveryHint();
  };
  document.getElementById('btnRespawn').onclick = () => respawnAtCheckpoint();
  document.getElementById('btnRestart').onclick = () => loadLevel(curLvIdx);
  document.getElementById('btnResRestart').onclick = () => loadLevel(curLvIdx);
  document.getElementById('btnResLevels').onclick = () => {
    document.getElementById('resultModal').classList.add('hidden');
    renderLevelList();
    document.getElementById('levelModal').classList.remove('hidden');
    updateOnlineAvailability();
  };

  online.localHint = document.getElementById('desktopHint').innerHTML;
  const openRoomModal = () => { document.getElementById('roomModal').classList.remove('hidden'); updateOnlineAvailability(); };
  document.getElementById('btnOnline').onclick = openRoomModal;
  document.getElementById('btnRoom').onclick = openRoomModal;
  document.getElementById('btnCloseRoom').onclick = () => { document.getElementById('roomModal').classList.add('hidden'); updateOnlineAvailability(); };
  document.getElementById('btnLeaveRoom').onclick = () => { closeOnline(); document.getElementById('roomModal').classList.add('hidden'); };
  document.getElementById('btnCreateRoom').onclick = () => {
    audio.init();
    if (!window.crypto?.getRandomValues) { document.getElementById('roomStatus').textContent = '请使用 HTTPS 打开游戏后再联机。'; return; }
    connectRoom('host', randomRoomToken());
  };
  document.getElementById('btnJoinRoom').onclick = () => {
    audio.init();
    const room = roomIdFrom(document.getElementById('roomCode').value);
    let role = 'guest';
    try { if (sessionStorage.getItem(`midnight-room-host-${room}`)) role = 'host'; } catch (_) {}
    connectRoom(role, room);
  };
  document.getElementById('btnCopyRoom').onclick = async () => {
    const field = document.getElementById('roomLink');
    try { await navigator.clipboard.writeText(field.value); document.getElementById('roomStatus').textContent = '邀请链接已复制，发给伙伴即可。'; }
    catch (_) { field.focus(); field.select(); document.getElementById('roomStatus').textContent = '请复制上方邀请链接发给伙伴。'; }
  };
  if (window.location) {
    const invited = new URL(window.location.href).searchParams.get('room');
    if (ROOM_ID.test(invited || '')) {
      document.getElementById('roomCode').value = invited;
      document.getElementById('roomModal').classList.remove('hidden');
      document.getElementById('roomStatus').textContent = '收到房间邀请，请点击加入房间。';
    }
  }

  // Responsive Canvas Resize
  function resizeCanvas() {
    const resized = W !== window.innerWidth || H !== window.innerHeight;
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    camScale = isTouchDevice ? clamp(W / (W > H ? 1040 : 900), 0.42, 1) : 1;
    portraitBlocked = isTouchDevice && W < H && W <= 700;
    document.getElementById('rotateOverlay').classList[portraitBlocked ? 'remove' : 'add']('hidden');
    if (resized) clearInputs();
    updateOnlineAvailability();
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    if (weather.length === 0) initWeather(BIOMES[LEVEL_DEFS[curLvIdx].biome]);
  }
  window.addEventListener('resize', resizeCanvas);

  // =====================================================================
  // 13. MAIN FIXED-TIMESTEP ANIMATION LOOP
  // =====================================================================
  let lastTs = 0;
  let accum = 0;
  const FIXED_DT = 1 / 60;

  function advanceFrame(frameDt) {
    // Keep each physics step intact so jump range and platform timing stay in sync.
    accum += frameDt * pace;
    while (accum >= FIXED_DT) {
      stepPhysics(FIXED_DT);
      accum -= FIXED_DT;
    }

    updateOnline(frameDt);
  }

  function mainLoop(ts) {
    if (!lastTs) lastTs = ts;
    const frameDt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    timeTotal += frameDt;
    advanceFrame(frameDt);
    render();
    requestAnimationFrame(mainLoop);
  }

  window.render_game_to_text = () => JSON.stringify({
    steady, mode: online.role ? 'online' : 'local', role: online.role, connected: online.connected,
    peer: online.peer, ready: online.role ? onlineCanPlay() : true, gameState, level: curLvIdx + 1,
    p1: p1 && { x: p1.x, y: p1.y, holding: p1.holding },
    p2: p2 && { x: p2.x, y: p2.y, holding: p2.holding },
    coffin: coffin && { x: coffin.x, y: coffin.y, angle: coffin.angle },
    corpse: corpse && { inCoffin: corpse.inCoffin, spilled: corpse.spilled, integrity: corpse.integrity },
    controls: { p1Left: input.p1Left, p1Right: input.p1Right, p2Left: input.p2Left, p2Right: input.p2Right },
    elapsed: levelElapsed,
  });
  window.advanceTime = (ms) => {
    const count = Math.max(1, Math.ceil(ms / (FIXED_DT * 1000)));
    for (let i = 0; i < count; i++) advanceFrame(FIXED_DT);
    render();
  };

  window.onload = function () {
    buildTextures();
    resizeCanvas();
    syncTouchVisibility();
    // Pre-build Level 1 backdrop behind Start Modal
    buildMassiveLevel(LEVEL_DEFS[0]);
    activeCp = { x: 180, y: 460, idx: 0 };
    spawnActorsAt(180, 460);
    initWeather(BIOMES[LEVEL_DEFS[0].biome]);
    renderMinimap();
    requestAnimationFrame(mainLoop);
  };
})();
