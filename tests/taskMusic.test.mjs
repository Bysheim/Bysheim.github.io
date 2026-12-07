import test from "node:test";
import assert from "node:assert/strict";
import { shouldPlayTaskMusic, startTaskMusic } from "../src/taskMusic.ts";

test("music follows timed and buzzer task states", () => {
  const timed = { phase: "active", activeQuestionStatus: "active", activeQuestionType: "order", endsAt: 5000 };
  assert.equal(shouldPlayTaskMusic(timed, 4999), true);
  assert.equal(shouldPlayTaskMusic(timed, 5000), false);
  assert.equal(shouldPlayTaskMusic(timed, null), false);
  assert.equal(shouldPlayTaskMusic({ ...timed, activeQuestionStatus: "paused" }, 1000), false);
  assert.equal(shouldPlayTaskMusic({ ...timed, activeQuestionStatus: "stopped" }, 1000), false);
  assert.equal(shouldPlayTaskMusic({ ...timed, phase: "lobby" }, 1000), false);
  assert.equal(shouldPlayTaskMusic({ ...timed, activeQuestionType: "buzzer", endsAt: undefined }, null), true);
  assert.equal(shouldPlayTaskMusic({ ...timed, finale: {} }, 1000), false);
  assert.equal(shouldPlayTaskMusic(null, 1000), false);
});

test("music loops in the audio engine and disconnects when stopped", () => {
  let started = 0;
  let stopped = 0;
  let disconnected = false;
  const source = { buffer: null, loop: false, connect() {}, disconnect() {}, start() { started++; }, stop() { stopped++; } };
  const context = {
    sampleRate: 8000,
    destination: {},
    createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() { disconnected = true; } }),
    createBufferSource: () => source
  };
  const stop = startTaskMusic(context);
  assert.equal(started, 1);
  assert.equal(source.loop, true);
  stop();
  stop();
  assert.equal(stopped, 1);
  assert.equal(disconnected, true);
});