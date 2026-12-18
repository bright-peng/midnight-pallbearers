/* Procedural Web Audio; no DOM or game-state dependencies. */
'use strict';

const createMidnightSoundEngine = ({ clamp, lerp }) => {
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.ready = false;
      this.bgmMuted = false;
      this.sfxMuted = false;

      this.masterGain = null;
      this.bgmGain = null;
      this.sfxGain = null;
      this.bgmReverb = null;
      this.sfxReverb = null;

      this.droneFilter = null;
      this.droneGain = null;
      this.windFilter = null;
      this.windGain = null;
      this.boulderFilter = null;
      this.boulderGain = null;

      this.nextNoteTime = 0;
      this.stepIdx = 0;
      this.schedTimer = null;

      this.tension = 0.08;
      this.biomeId = 'mud';
      this.isPlaying = false;
      this.hbTimer = 0;
      this.hornCooldown = 0;
      this.tremoloCooldown = 0;
      this.noiseBuf = null;
      this.pinkBuf = null;
    }

    init() {
      if (this.ready) {
        if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {});
        return;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.92;
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.18;

        this.masterGain.connect(comp);
        comp.connect(this.ctx.destination);

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = this.bgmMuted ? 0 : 0.72;
        this.bgmGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxMuted ? 0 : 0.95;
        this.sfxGain.connect(this.masterGain);

        const impulse = this.createReverbIR(2.4, 2.8);
        this.bgmReverb = this.ctx.createConvolver();
        this.sfxReverb = this.ctx.createConvolver();
        for (const [reverb, output] of [[this.bgmReverb, this.bgmGain], [this.sfxReverb, this.sfxGain]]) {
          reverb.buffer = impulse;
          const wet = this.ctx.createGain();
          wet.gain.value = 0.38;
          reverb.connect(wet);
          wet.connect(output);
        }

        this.noiseBuf = this.createNoiseBuffer(2.0, false);
        this.pinkBuf = this.createNoiseBuffer(3.0, true);

        this.setupDroneAndWind();

        this.nextNoteTime = this.ctx.currentTime + 0.08;
        this.schedTimer = setInterval(() => this.scheduleLoop(), 50);
        this.ready = true;
      } catch (_) {
        if (this.ctx) this.ctx.close().catch(() => {});
        this.ctx = null;
        this.ready = false;
      }
    }

    createReverbIR(duration, decay) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * duration);
      const buf = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const env = Math.pow(1 - t, decay);
          d[i] = (Math.random() * 2 - 1) * env * (i < rate * 0.04 ? 0.65 : 0.42);
        }
      }
      return buf;
    }

    createNoiseBuffer(seconds, isPink) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          if (isPink) {
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520;
            b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.0168980;
            d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
            b6 = w * 0.115926;
          } else {
            d[i] = w;
          }
        }
      }
      return buf;
    }

    setupDroneAndWind() {
      if (!this.ctx) return;
      this.droneFilter = this.ctx.createBiquadFilter();
      this.droneFilter.type = 'lowpass';
      this.droneFilter.frequency.value = 140;
      this.droneFilter.Q.value = 2.2;

      this.droneGain = this.ctx.createGain();
      this.droneGain.gain.value = 0.09;

      const droneFreqs = [36.71, 55.0, 77.78];
      const droneTypes = ['sawtooth', 'triangle', 'sine'];
      droneFreqs.forEach((f, idx) => {
        const o = this.ctx.createOscillator();
        o.type = droneTypes[idx];
        o.frequency.value = f;
        o.detune.value = (idx - 1) * 7;
        const g = this.ctx.createGain();
        g.gain.value = idx === 2 ? 0.18 : 0.45;
        o.connect(g);
        g.connect(this.droneFilter);
        o.start();
      });

      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 45;
      lfo.connect(lfoGain);
      lfoGain.connect(this.droneFilter.frequency);
      lfo.start();

      this.droneFilter.connect(this.droneGain);
      this.droneGain.connect(this.bgmGain);
      this.droneGain.connect(this.bgmReverb);

      const wSrc = this.ctx.createBufferSource();
      wSrc.buffer = this.pinkBuf;
      wSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 280;
      this.windFilter.Q.value = 1.8;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.04;
      wSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.bgmGain);
      this.windGain.connect(this.bgmReverb);
      wSrc.start();

      const bSrc = this.ctx.createBufferSource();
      bSrc.buffer = this.pinkBuf;
      bSrc.loop = true;
      this.boulderFilter = this.ctx.createBiquadFilter();
      this.boulderFilter.type = 'lowpass';
      this.boulderFilter.frequency.value = 110;
      this.boulderGain = this.ctx.createGain();
      this.boulderGain.gain.value = 0;
      bSrc.connect(this.boulderFilter);
      this.boulderFilter.connect(this.boulderGain);
      this.boulderGain.connect(this.sfxGain);
      bSrc.start();
    }

    toggleBgm() {
      this.bgmMuted = !this.bgmMuted;
      if (this.bgmGain && this.ctx) {
        if (!this.bgmMuted) this.nextNoteTime = Math.max(this.nextNoteTime, this.ctx.currentTime + 0.03);
        this.bgmGain.gain.setTargetAtTime(this.bgmMuted ? 0 : 0.72, this.ctx.currentTime, 0.08);
      }
      return this.bgmMuted;
    }

    toggleSfx() {
      this.sfxMuted = !this.sfxMuted;
      if (this.sfxGain && this.ctx) {
        this.sfxGain.gain.setTargetAtTime(this.sfxMuted ? 0 : 0.95, this.ctx.currentTime, 0.05);
      }
      return this.sfxMuted;
    }

    update(dt, state) {
      this.biomeId = state.biomeId || 'mud';
      this.isPlaying = !!state.active;
      this.tension = lerp(this.tension, clamp(state.tension, 0, 1), Math.min(1, dt * 4.5));

      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;

      const windLvl = Math.min(0.28, 0.035 + Math.abs(state.wind) * 0.22 + (state.nearAbyss ? 0.07 : 0));
      this.windGain.gain.setTargetAtTime(windLvl, now, 0.14);
      this.windFilter.frequency.setTargetAtTime(240 + Math.abs(state.wind) * 520 + this.tension * 220, now, 0.16);

      this.droneFilter.frequency.setTargetAtTime(115 + this.tension * 260, now, 0.2);
      this.droneGain.gain.setTargetAtTime(0.075 + this.tension * 0.09, now, 0.2);
      this.boulderGain.gain.setTargetAtTime(clamp(state.boulderProx, 0, 1) * 0.28, now, 0.08);

      if (!this.isPlaying || this.bgmMuted) return;

      if (this.tension > 0.35) {
        const normT = clamp((this.tension - 0.35) / 0.65, 0, 1);
        const bpm = 65 + normT * 90;
        const beatSec = 60 / bpm;
        this.hbTimer += dt;
        if (this.hbTimer >= beatSec) {
          this.hbTimer = 0;
          this.playHeartbeat(now, 0.09 + normT * 0.22);
        }
      } else {
        this.hbTimer = 0;
      }

      this.tremoloCooldown = Math.max(0, this.tremoloCooldown - dt);
      if (this.tension > 0.52 && this.tremoloCooldown <= 0) {
        this.tremoloCooldown = 1.9 - this.tension * 0.8;
        this.playDissonantStrings(now, (this.tension - 0.5) * 0.26);
      }

      this.hornCooldown = Math.max(0, this.hornCooldown - dt);
      if (this.tension > 0.72 && this.hornCooldown <= 0) {
        this.hornCooldown = 4.2;
        this.playHorrorHorn(now, 0.24);
      }
    }

    scheduleLoop() {
      if (!this.ctx || this.ctx.state !== 'running' || this.bgmMuted) return;
      const lookahead = 0.12;
      if (this.nextNoteTime < this.ctx.currentTime - lookahead) this.nextNoteTime = this.ctx.currentTime + 0.03;
      while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
        this.scheduleStep(this.stepIdx, this.nextNoteTime);
        const bpm = 82 + this.tension * 36;
        const sixteenth = (60 / bpm) / 4;
        this.nextNoteTime += sixteenth;
        this.stepIdx = (this.stepIdx + 1) % 32;
      }
    }

    scheduleStep(step, t) {
      if (!this.isPlaying && step % 4 !== 0) return;

      if (this.isPlaying && this.tension > 0.50) {
        const accent = step % 4 === 0 ? 1.0 : 0.45;
        this.playTick(t, (this.tension - 0.48) * 0.14 * accent, step % 2 === 0 ? 3200 : 4800);
      }

      if (this.biomeId === 'town') {
        if (step % 2 === 0) this.playTick(t, 0.045, step % 4 === 0 ? 1850 : 2400);
        const arp = [146.83, 174.61, 220.0, 233.08, 220.0, 174.61, 164.81, 138.59];
        if (step % 2 === 0) this.playPluck(t, arp[(step / 2) % arp.length], 0.065 + this.tension * 0.03);
        if (step === 0 || step === 16) this.playBowedBass(t, step === 0 ? 73.42 : 69.30, 1.4, 0.11);
      } else if (this.biomeId === 'mud') {
        if (step % 4 === 0) this.playSubPulse(t, step < 16 ? 55.0 : 51.91, 0.14);
        const phr = [293.66, 311.13, 349.23, 311.13, 293.66, 261.63, 233.08, 220.0];
        if (step % 4 === 2) this.playMetallicChime(t, phr[Math.floor(step / 4) % phr.length], 0.055);
        if (step === 7 || step === 23) this.playSwampDrip(t);
      } else if (this.biomeId === 'mountain') {
        const taikoSteps = [0, 6, 8, 14, 16, 22, 24, 28, 30];
        if (taikoSteps.includes(step)) {
          const heavy = step % 8 === 0;
          this.playTaiko(t, heavy ? 62 : 88, heavy ? 0.22 : 0.13);
        }
        const stacc = [146.83, 146.83, 174.61, 207.65, 220.0, 207.65, 174.61, 155.56];
        if (step % 2 === 0) this.playStaccatoString(t, stacc[(step / 2) % stacc.length], 0.055 + this.tension * 0.04);
      } else {
        if (step === 0 || step === 16) {
          const chord = step === 0 ? [73.42, 110.0, 146.83, 174.61] : [69.30, 103.83, 138.59, 164.81];
          this.playPipeOrganChord(t, chord, 1.5, 0.095);
        }
        if (step % 4 === 0 || step % 8 === 6) this.playTaiko(t, step % 8 === 0 ? 58 : 82, 0.19);
      }
    }

    playHeartbeat(t, vol) {
      const thump = (start, f0, f1, v) => {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(f0, start);
        o.frequency.exponentialRampToValueAtTime(f1, start + 0.11);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(v, start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
        o.connect(g); g.connect(this.bgmGain);
        o.start(start); o.stop(start + 0.16);
      };
      thump(t, 76, 30, vol);
      thump(t + 0.15, 62, 26, vol * 0.72);
    }

    playDissonantStrings(t, vol) {
      [622.25, 659.25].forEach((freq) => {
        const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.frequency.linearRampToValueAtTime(freq * 1.03, t + 0.85);
        f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 2.5;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(vol * 0.32, t + 0.25);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
        o.connect(f); f.connect(g);
        g.connect(this.bgmGain); g.connect(this.bgmReverb);
        o.start(t); o.stop(t + 0.92);
      });
    }

    playHorrorHorn(t, vol) {
      [55.0, 55.4, 82.41].forEach((freq, i) => {
        const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        f.type = 'lowpass';
        f.frequency.setValueAtTime(90, t);
        f.frequency.exponentialRampToValueAtTime(680, t + 0.55);
        f.frequency.exponentialRampToValueAtTime(140, t + 1.8);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(vol * (i === 2 ? 0.45 : 0.6), t + 0.25);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.85);
        o.connect(f); f.connect(g);
        g.connect(this.bgmGain); g.connect(this.bgmReverb);
        o.start(t); o.stop(t + 1.9);
      });
    }

    playTick(t, vol, freq) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 5.0;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.028);
      n.connect(f); f.connect(g); g.connect(this.bgmGain);
      n.start(t); n.stop(t + 0.032);
    }

    playPluck(t, freq, vol) {
      const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass'; f.frequency.setValueAtTime(1400, t);
      f.frequency.exponentialRampToValueAtTime(220, t + 0.26);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(f); f.connect(g);
      g.connect(this.bgmGain); g.connect(this.bgmReverb);
      o.start(t); o.stop(t + 0.32);
    }

    playBowedBass(t, freq, dur, vol) {
      const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass'; f.frequency.value = 260;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(f); f.connect(g);
      g.connect(this.bgmGain); g.connect(this.bgmReverb);
      o.start(t); o.stop(t + dur + 0.04);
    }

    playSubPulse(t, freq, vol) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      o.connect(g); g.connect(this.bgmGain);
      o.start(t); o.stop(t + 0.35);
    }

    playMetallicChime(t, freq, vol) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      o.connect(g); g.connect(this.bgmGain); g.connect(this.bgmReverb);
      o.start(t); o.stop(t + 0.58);
    }

    playSwampDrip(t) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(520 + Math.random() * 220, t);
      o.frequency.exponentialRampToValueAtTime(1180, t + 0.08);
      g.gain.setValueAtTime(0.035, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      o.connect(g); g.connect(this.bgmReverb);
      o.start(t); o.stop(t + 0.1);
    }

    playTaiko(t, freq, vol) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq * 1.65, t);
      o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.24);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g); g.connect(this.bgmGain); g.connect(this.bgmReverb);
      o.start(t); o.stop(t + 0.3);
    }

    playStaccatoString(t, freq, vol) {
      const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t);
      f.type = 'bandpass'; f.frequency.value = freq * 2.5; f.Q.value = 1.6;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(f); f.connect(g); g.connect(this.bgmGain); g.connect(this.bgmReverb);
      o.start(t); o.stop(t + 0.14);
    }

    playPipeOrganChord(t, freqs, dur, vol, isSfx = false) {
      freqs.forEach((freq) => {
        const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t);
        o.detune.value = (Math.random() - 0.5) * 9;
        f.type = 'lowpass'; f.frequency.value = 620;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(vol / freqs.length, t + 0.12);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(f); f.connect(g);
        g.connect(isSfx ? this.sfxGain : this.bgmGain); g.connect(isSfx ? this.sfxReverb : this.bgmReverb);
        o.start(t); o.stop(t + dur + 0.05);
      });
    }

    playCheckpointBell() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      [220, 440, 523.25, 659.25, 880 * 1.18].forEach((freq, i) => {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.14 / (i + 1), t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 2.2 - i * 0.2);
        o.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
        o.start(t); o.stop(t + 2.3);
      });
    }

    playWinCadence() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      this.playPipeOrganChord(t, [146.83, 174.61, 220.0, 293.66], 2.8, 0.24, true);
      this.playCheckpointBell();
    }

    playHorrorSting() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      [932.33, 987.77].forEach((freq) => {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 1.42, t + 0.55);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
        o.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
        o.start(t); o.stop(t + 0.68);
      });
      this.playPulse(95, 22, 0.9, 0.34, 'sine');
      this.playPulse(130.81, 130.81, 1.8, 0.14, 'triangle');
    }

    playPulse(f0, f1, dur, vol, type = 'sine') {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.02);
      o.connect(g); g.connect(this.sfxGain);
      o.start(t); o.stop(t + dur + 0.03);
    }

    playStep(surface) {
      if (!this.ctx || this.sfxMuted) return;
      if (surface === 'mud') this.playPulse(110, 38, 0.085, 0.07, 'sine');
      else if (surface === 'wood') this.playPulse(195, 62, 0.06, 0.065, 'triangle');
      else this.playPulse(165 + Math.random() * 35, 48, 0.045, 0.055, 'triangle');
    }

    playJump() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      this.playPulse(115, 240, 0.11, 0.08, 'sine');
      const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      f.type = 'bandpass'; f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(1200, t + 0.11);
      g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      n.connect(f); f.connect(g); g.connect(this.sfxGain);
      n.start(t); n.stop(t + 0.13);
    }

    playSplash(power) {
      this.playPulse(182, 84, 0.13, 0.04 + power * 0.07, 'triangle');
      this.playPulse(490, 135, 0.08, 0.018 + power * 0.05, 'sine');
    }
    playLand() { this.playPulse(95, 28, 0.1, 0.11, 'triangle'); }

    playCrumbleTick(progress) {
      if (!this.ctx || this.sfxMuted) return;
      const freq = 320 + progress * 680;
      this.playPulse(freq, freq * 0.65, 0.055, 0.09, 'sawtooth');
    }

    playCrumbleCollapse() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      const n = this.ctx.createBufferSource(); n.buffer = this.pinkBuf;
      const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      f.type = 'lowpass'; f.frequency.setValueAtTime(480, t); f.frequency.exponentialRampToValueAtTime(90, t + 0.55);
      g.gain.setValueAtTime(0.28, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
      n.connect(f); f.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
      n.start(t); n.stop(t + 0.6);
    }

    playCreak() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime, base = 160 + Math.random() * 75;
      const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(base, t);
      o.frequency.linearRampToValueAtTime(base * 0.62, t + 0.19);
      f.type = 'bandpass'; f.frequency.value = 390; f.Q.value = 3.2;
      g.gain.setValueAtTime(0.045, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.2);
      o.connect(f); f.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
      o.start(t); o.stop(t + 0.22);
    }

    playThud(power) { this.playPulse(105, 24, 0.13, Math.min(0.26, 0.06 + power * 0.18), 'sine'); }

    playThunder() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      const n = this.ctx.createBufferSource(); n.buffer = this.pinkBuf;
      const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      f.type = 'lowpass'; f.frequency.setValueAtTime(2200, t); f.frequency.exponentialRampToValueAtTime(110, t + 1.3);
      g.gain.setValueAtTime(0.36, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.45);
      n.connect(f); f.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
      n.start(t); n.stop(t + 1.5);
    }

    playAbyssFall() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(580, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 1.1);
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
      o.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
      o.start(t); o.stop(t + 1.2);
      this.playHorrorSting();
    }

    playBoneSnap() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      f.type = 'bandpass'; f.frequency.value = 1650; f.Q.value = 1.6;
      g.gain.setValueAtTime(0.38, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      n.connect(f); f.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
      n.start(t); n.stop(t + 0.16);
      this.playPulse(210, 32, 0.18, 0.26, 'sawtooth');
    }

    playSlipDrop() {
      if (!this.ctx || this.sfxMuted) return;
      this.playPulse(280, 75, 0.14, 0.18, 'sawtooth');
      this.playPulse(90, 28, 0.22, 0.24, 'triangle');
    }

    playPickup() {
      if (!this.ctx || this.sfxMuted) return;
      this.playPulse(160, 340, 0.11, 0.11, 'sine');
    }

    playArchBonk() {
      if (!this.ctx || this.sfxMuted) return;
      this.playPulse(320, 110, 0.1, 0.16, 'square');
      this.playPulse(140, 45, 0.12, 0.18, 'triangle');
    }

    playManholeFall() {
      if (!this.ctx || this.sfxMuted) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(440, t);
      o.frequency.exponentialRampToValueAtTime(115, t + 0.55);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
      o.connect(g); g.connect(this.sfxGain); g.connect(this.sfxReverb);
      o.start(t); o.stop(t + 0.6);

      const n = this.ctx.createBufferSource(); n.buffer = this.pinkBuf;
      const f = this.ctx.createBiquadFilter(), sg = this.ctx.createGain();
      f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 1.2;
      sg.gain.setValueAtTime(0.001, t + 0.42);
      sg.gain.linearRampToValueAtTime(0.32, t + 0.48);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
      n.connect(f); f.connect(sg); sg.connect(this.sfxGain); sg.connect(this.sfxReverb);
      n.start(t + 0.42); n.stop(t + 1.0);
      this.playHorrorSting();
    }
  }
  return new SoundEngine();
};
