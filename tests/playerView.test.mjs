import test from "node:test";
import assert from "node:assert/strict";
import { countdownSeconds, finaleRevealDelay, playerGameEnded, taskCelebrationVisible, visiblePlayerQuestion } from "../src/playerView.ts";

test("finale reveals third, second and first before other places", () => {
  assert.equal(finaleRevealDelay(3), 0);
  assert.equal(finaleRevealDelay(2), 2500);
  assert.equal(finaleRevealDelay(1), 5000);
  assert.equal(finaleRevealDelay(4), 7500);
});

test("task celebration is visible for five seconds from server time", () => {
  const celebration = { startedAt: 10000 };
  assert.equal(taskCelebrationVisible(celebration, 9999), false);
  assert.equal(taskCelebrationVisible(celebration, 10000), true);
  assert.equal(taskCelebrationVisible(celebration, 14999), true);
  assert.equal(taskCelebrationVisible(celebration, 15000), false);
  assert.equal(taskCelebrationVisible(celebration, null), false);
});

test("player exit distinguishes ending a game from removing a player", () => {
  assert.equal(playerGameEnded({ phase: "active", handle: "old" }, "old", true), false);
  assert.equal(playerGameEnded({ phase: "lobby", handle: "new" }, "old", true), true);
  assert.equal(playerGameEnded({ phase: "active", handle: "old" }, "old", false), true);
  assert.equal(playerGameEnded({ phase: "ended", handle: "old" }, "old", true), true);
  assert.equal(playerGameEnded(null, "old", false), true);
});

test("shared countdown follows the server start time", () => {
  assert.equal(countdownSeconds(10000, 10000), 3);
  assert.equal(countdownSeconds(10000, 11000), 2);
  assert.equal(countdownSeconds(10000, 12000), 1);
  assert.equal(countdownSeconds(10000, 13000), 0);
  assert.equal(countdownSeconds(10000, 14000), 0);
  assert.equal(countdownSeconds(10000, 9000), 3);
});

test("player sees only the active or paused question during a game", () => {
  assert.equal(visiblePlayerQuestion({ phase: "lobby", activeQuestionNo: 2, activeQuestionStatus: "active" }), undefined);
  assert.equal(visiblePlayerQuestion({ phase: "active" }), undefined);
  assert.equal(visiblePlayerQuestion({ phase: "active", activeQuestionNo: 2, activeQuestionStatus: "active" }), 2);
  assert.equal(visiblePlayerQuestion({ phase: "active", activeQuestionNo: 2, activeQuestionStatus: "paused" }), 2);
  assert.equal(visiblePlayerQuestion({ phase: "active", activeQuestionNo: 2, activeQuestionStatus: "stopped" }), undefined);
  assert.equal(visiblePlayerQuestion({ phase: "ended", activeQuestionNo: 2, activeQuestionStatus: "active" }), undefined);
});