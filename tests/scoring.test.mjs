import test from "node:test";
import assert from "node:assert/strict";
import { allPlayersAnswered, buzzerDecisionUpdates, completedQuestionResetUpdates, pointsByPlayer, questionResetUpdates, rankPlayerTotals, rankTaskResults, totalPointsForPlayer } from "../src/scoring.ts";

test("an order task is complete only after every player answers in the current attempt", () => {
  const results = {
    first: { uid: "one", name: "One", completedAt: 100, attempt: "current" },
    second: { uid: "two", name: "Two", completedAt: 200, attempt: "current" }
  };
  assert.equal(allPlayersAnswered(["first", "second"], results, "current"), true);
  assert.equal(allPlayersAnswered(["first", "third"], results, "current"), false);
  assert.equal(allPlayersAnswered(["first", "second"], { ...results, second: { ...results.second, attempt: "old" } }, "current"), false);
  assert.equal(allPlayersAnswered([], results, "current"), false);
});

test("starting either question type clears its results only", () => {
  assert.deepEqual(questionResetUpdates(3), { "taskResults/3": null });
  assert.deepEqual(questionResetUpdates(3, "order"), { "taskResults/3": null });
  assert.deepEqual(questionResetUpdates(3, "buzzer"), { "taskResults/3": null, "buzzes/3": null });
});

test("resetting a completed question preserves a different active question", () => {
  assert.deepEqual(completedQuestionResetUpdates(3, 4), {
    "taskResults/3": null, "buzzes/3": null, "completedQuestions/3": null
  });
  assert.deepEqual(completedQuestionResetUpdates(3, 3), {
    "taskResults/3": null, "buzzes/3": null, "completedQuestions/3": null,
    activeQuestionNo: null, activeQuestionKey: null, activeQuestionAttempt: null,
    activeQuestionStatus: null, activeQuestionType: null, pausedRemainingMs: null,
    endsAt: null, answer: null
  });
});

test("ordering questions retain their placement scores", () => {
  const results = {
    second: { uid: "two", name: "Two", completedAt: 200 },
    first: { uid: "one", name: "One", completedAt: 100 }
  };
  assert.deepEqual(rankTaskResults(results).map(entry => [entry.key, entry.points]), [["first", 10], ["second", 7]]);
});

test("manual adjustments affect total scores and rankings without changing task results", () => {
  const results = { "1": { first: { uid: "one", name: "One", completedAt: 100 }, second: { uid: "two", name: "Two", completedAt: 200 } } };
  const adjustments = { first: -5, second: 2, third: -1 };
  assert.deepEqual([...pointsByPlayer(results, adjustments)], [["first", 5], ["second", 9], ["third", -1]]);
  assert.deepEqual(rankPlayerTotals(["first", "second", "third"], results, adjustments).map(({ key, points, place }) => [key, points, place]), [["second", 9, 1], ["first", 5, 2], ["third", -1, 3]]);
  assert.deepEqual(rankTaskResults(results["1"]).map(result => result.points), [10, 7]);
});

test("buzzer results preserve positive, negative and zero scores", () => {
  const results = {
    order: { first: { uid: "one", name: "One", completedAt: 100 } },
    approved: { second: { uid: "two", name: "Two", completedAt: 200, points: 1 } },
    rejected: { first: { uid: "one", name: "One", completedAt: 300, points: -1 } },
    neutral: { third: { uid: "three", name: "Three", completedAt: 400, points: 0 } }
  };
  assert.equal(rankTaskResults(results.neutral)[0].points, 0);
  assert.equal(totalPointsForPlayer(results, "first"), 9);
  assert.equal(totalPointsForPlayer(results, "second"), 1);
  assert.deepEqual([...pointsByPlayer(results)], [["first", 9], ["second", 1], ["third", 0]]);
  assert.deepEqual(rankPlayerTotals(["first", "second", "third"], results).map(entry => entry.place), [1, 2, 3]);
});

test("buzzer decisions accumulate and only approval ends the question", () => {
  const press = { uid: "one", key: "first", name: "One", completedAt: 100 };
  const rejected = buzzerDecisionUpdates(2, press, undefined, {}, "reject");
  assert.equal(rejected["taskResults/2/first"].points, -1);
  assert.equal(rejected["buzzes/2"], null);
  assert.equal(rejected.activeQuestionStatus, undefined);
  const continued = buzzerDecisionUpdates(2, press, rejected["taskResults/2/first"], {}, "continue");
  assert.deepEqual(continued, { "buzzes/2": null });
  const approved = buzzerDecisionUpdates(2, press, rejected["taskResults/2/first"], {}, "approve");
  assert.equal(approved["taskResults/2/first"].points, 0);
  assert.equal(approved.activeQuestionStatus, "stopped");
  assert.deepEqual(approved.completedQuestions, { "2": true });
});

test("repeated buzzer rejections accumulate negative points", () => {
  const press = { uid: "one", key: "first", name: "One", completedAt: 100 };
  const first = buzzerDecisionUpdates(2, press, undefined, {}, "reject")["taskResults/2/first"];
  const second = buzzerDecisionUpdates(2, press, first, {}, "reject")["taskResults/2/first"];
  const third = buzzerDecisionUpdates(2, press, second, {}, "reject")["taskResults/2/first"];
  assert.equal(third.points, -3);
  assert.equal(totalPointsForPlayer({ "2": { first: third } }, "first"), -3);
});