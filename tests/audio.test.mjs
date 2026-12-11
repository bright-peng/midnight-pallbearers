import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../fallbearers_the_abyss.html', import.meta.url), 'utf8');
const source = html.slice(html.indexOf('      class SoundEngine {'), html.indexOf('      const audio = new SoundEngine();'));
assert.ok(source.includes('class SoundEngine'));

function param(value = 1) {
  return { value, setTargetAtTime(v) { this.value = v; }, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
}
function node() {
  return { outputs: [], gain: param(), frequency: param(), detune: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect(other) { this.outputs.push(other); }, start() {}, stop() {} };
}
class MockAudioContext {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 20; this.destination = node(); this.oscillators = []; }
  createGain() { return node(); }
  createDynamicsCompressor() { return node(); }
  createConvolver() { return node(); }
  createBiquadFilter() { return node(); }
  createOscillator() { const result = node(); this.oscillators.push(result); return result; }
  createBufferSource() { return node(); }
  createBuffer(channels, size) { const data = Array.from({ length: channels }, () => new Float32Array(size)); return { getChannelData: (ch) => data[ch] }; }
  close() { this.state = 'closed'; return Promise.resolve(); }
}
const sandbox = { window: { AudioContext: MockAudioContext }, setInterval() {}, Math, Float32Array };
vm.runInNewContext(`${source}\nglobalThis.SoundEngine = SoundEngine;`, sandbox);
const audio = new sandbox.SoundEngine();
audio.init();
assert.equal(audio.ready, true);

function audible(from, destination, seen = new Set()) {
  if (from === destination) return true;
  if (seen.has(from) || (from.gain && from.gain.value === 0)) return false;
  seen.add(from);
  return from.outputs.some((next) => audible(next, destination, seen));
}

assert.equal(audible(audio.droneGain, audio.ctx.destination), true);
audio.toggleBgm();
assert.equal(audible(audio.droneGain, audio.ctx.destination), false, '关闭音乐后混响也应静音');
assert.equal(audible(audio.sfxReverb, audio.ctx.destination), true, '关闭音乐不应关闭音效');
audio.toggleSfx();
assert.equal(audible(audio.sfxReverb, audio.ctx.destination), false, '关闭音效后混响也应静音');
audio.toggleSfx();

const beforeWin = audio.ctx.oscillators.length;
audio.playWinCadence();
assert.ok(audio.ctx.oscillators.slice(beforeWin).every((osc) => audible(osc, audio.ctx.destination)), '音乐静音时通关音效仍应播放');

audio.ctx.currentTime = 60;
audio.toggleBgm();
const scheduled = [];
audio.scheduleStep = (step, at) => scheduled.push(at);
audio.scheduleLoop();
assert.ok(scheduled.length <= 2 && scheduled.every((at) => at >= 60), '恢复后不能补排静音期间的旧音符');
audio.nextNoteTime = 1;
scheduled.length = 0;
audio.scheduleLoop();
assert.ok(scheduled.length <= 2 && scheduled.every((at) => at >= 60), '后台延迟后不能补排旧音符');
class FailingAudioContext extends MockAudioContext { createConvolver() { throw new Error('unavailable'); } }
sandbox.window.AudioContext = FailingAudioContext;
const retryAudio = new sandbox.SoundEngine();
retryAudio.init();
assert.equal(retryAudio.ready, false);
sandbox.window.AudioContext = MockAudioContext;
retryAudio.init();
assert.equal(retryAudio.ready, true, '音频初始化失败后应允许重试');
console.log('音乐和音效独立静音、通关音效及恢复调度：通过');
