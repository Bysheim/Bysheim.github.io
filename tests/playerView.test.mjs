import test from "node:test";
import assert from "node:assert/strict";
import { countdownSeconds, visiblePlayerQuestion } from "../src/playerView.ts";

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