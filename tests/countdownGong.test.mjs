import test from "node:test";
import assert from "node:assert/strict";
import { playCountdownGong } from "../src/countdownGong.ts";

test("countdown gong schedules three short tones", () => {
  const tones = [];
  const context = {
    currentTime: 4,
    destination: {},
    createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }),
    createOscillator: () => {
      const tone = { frequency: { value: 0 }, connect() {}, disconnect() {}, start(time) { this.started = time; }, stop(time) { this.stopped = time; } };
      tones.push(tone);
      return tone;
    }
  };
  playCountdownGong(context);
  assert.deepEqual(tones.map(tone => tone.frequency.value), [440, 660, 1100]);
  assert.ok(tones.every(tone => tone.started === 4 && Math.abs(tone.stopped - 4.81) < 1e-9));
});