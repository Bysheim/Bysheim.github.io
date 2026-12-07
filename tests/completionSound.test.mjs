import test from "node:test";
import assert from "node:assert/strict";
import { newCompletionKeys, playCompletionChime } from "../src/completionSound.ts";

test("only new results from the current attempt produce a notification", () => {
  const results = {
    previous: { attempt: "new" },
    first: { attempt: "new" },
    second: { attempt: "new" },
    old: { attempt: "old" }
  };
  assert.deepEqual(newCompletionKeys(new Set(["previous"]), results, "new"), ["first", "second"]);
  assert.deepEqual(newCompletionKeys(new Set(Object.keys(results)), results, "new"), []);
});

test("completion chime is short and can be staggered", () => {
  const events = [];
  const context = {
    currentTime: 2,
    destination: {},
    createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }),
    createOscillator: () => ({ frequency: { value: 0 }, connect() {}, disconnect() {}, start(time) { events.push(time); }, stop(time) { events.push(time); } })
  };
  playCompletionChime(context, 0.3);
  assert.ok(Math.abs(events[0] - 2.3) < 1e-9);
  assert.ok(Math.abs(events[1] - 2.71) < 1e-9);
});