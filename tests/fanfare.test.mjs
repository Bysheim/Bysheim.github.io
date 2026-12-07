import test from "node:test";
import assert from "node:assert/strict";
import { remainingFanfare } from "../src/fanfare.ts";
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