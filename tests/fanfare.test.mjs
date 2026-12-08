import test from "node:test";
import assert from "node:assert/strict";
import { remainingFanfare, scheduleFanfare } from "../src/fanfare.ts";
import { finaleRevealDelay } from "../src/playerView.ts";

test("fanfare ends with the first-place reveal, even when started late", () => {
  const reveal = finaleRevealDelay(1);
  for (const elapsed of [0, 250, 2500, 4999]) {
    const notes = remainingFanfare(elapsed, reveal);
    assert.ok(notes.length);
    assert.equal(notes.at(-1).start + notes.at(-1).duration, reveal - elapsed);
  }
  assert.deepEqual(remainingFanfare(reveal, reveal), []);
  assert.deepEqual(remainingFanfare(reveal + 1000, reveal), []);
});

test("fanfare scheduler plays the complete sequence", () => {
  const notes = [];
  const context = {
    currentTime: 3,
    destination: {},
    createOscillator() {
      const oscillator = {
        frequency: { value: 0 },
        connect() {},
        start(time) { this.startedAt = time; },
        stop(time) { this.stoppedAt = time; }
      };
      notes.push(oscillator);
      return oscillator;
    },
    createGain() {
      return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} };
    }
  };
  scheduleFanfare(context, 0, 5000);
  assert.equal(notes.length, 10);
  assert.equal(notes[0].frequency.value, 392);
  assert.equal(notes[0].startedAt, 3);
  assert.equal(notes.at(-1).stoppedAt, 8);
});