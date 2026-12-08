import type { BuzzerPress, TaskResult } from "./firebase";

export function questionResetUpdates(questionNo: number, type?: "order" | "buzzer"): Record<string, null> {
  return type === "buzzer"
    ? { [`taskResults/${questionNo}`]: null, [`buzzes/${questionNo}`]: null }
    : { [`taskResults/${questionNo}`]: null };
}

export function completedQuestionResetUpdates(questionNo: number, activeQuestionNo?: number): Record<string, null> {
  return {
    [`taskResults/${questionNo}`]: null,
    [`buzzes/${questionNo}`]: null,
    [`completedQuestions/${questionNo}`]: null,
    ...(activeQuestionNo === questionNo ? {
      activeQuestionNo: null,
      activeQuestionKey: null,
      activeQuestionAttempt: null,
      activeQuestionStatus: null,
      activeQuestionType: null,
      pausedRemainingMs: null,
      endsAt: null,
      answer: null
    } : {})
  };
}

export function buzzerDecisionUpdates(questionNo: number, press: BuzzerPress, previous: TaskResult | undefined, completedQuestions: Record<string, boolean>, decision: "approve" | "reject" | "continue"): Record<string, unknown> {
  if (decision === "continue") return { [`buzzes/${questionNo}`]: null };

  const points = (previous?.points ?? 0) + (decision === "approve" ? 1 : -1);
  const updates: Record<string, unknown> = {
    [`taskResults/${questionNo}/${press.key}`]: { uid: press.uid, name: press.name, completedAt: press.completedAt, points },
    [`buzzes/${questionNo}`]: decision === "approve" ? { ...press, points } : null
  };
  if (decision === "approve") {
    updates.activeQuestionStatus = "stopped";
    updates.completedQuestions = { ...completedQuestions, [String(questionNo)]: true };
  }
  return updates;
}

export function rankTaskResults(results: Record<string, TaskResult>) {
  return Object.entries(results)
    .sort(([keyA, resultA], [keyB, resultB]) => resultA.completedAt - resultB.completedAt || keyA.localeCompare(keyB))
    .map(([key, result], index) => ({ key, result, place: index + 1, points: result.points ?? pointsForPlace(index + 1) }));
}

export function allPlayersAnswered(playerKeys: string[], results: Record<string, TaskResult>, attempt?: string): boolean {
  return playerKeys.length > 0 && playerKeys.every(key => {
    const result = results[key];
    return Boolean(result && (!attempt || result.attempt === attempt));
  });
}

export function pointsForPlace(place: number) {
  if (place === 1) return 10;
  if (place === 2) return 7;
  if (place === 3) return 5;
  return 2;
}

export function totalPointsForPlayer(results: Record<string, Record<string, TaskResult>>, playerKey: string) {
  return Object.values(results).reduce((total, taskResults) => {
    const ranked = rankTaskResults(taskResults);
    const playerResult = ranked.find(entry => entry.key === playerKey);
    return total + (playerResult?.points || 0);
  }, 0);
}

export function pointsByPlayer(results: Record<string, Record<string, TaskResult>>, adjustments: Record<string, number> = {}) {
  const totals = new Map<string, number>();
  Object.values(results).forEach(taskResults => {
    rankTaskResults(taskResults).forEach(({ key, points }) => {
      totals.set(key, (totals.get(key) || 0) + points);
    });
  });
  Object.entries(adjustments).forEach(([key, points]) => {
    if (typeof points === "number" && Number.isFinite(points)) totals.set(key, (totals.get(key) || 0) + points);
  });
  return totals;
}

export function rankPlayerTotals(playerKeys: string[], results: Record<string, Record<string, TaskResult>>, adjustments: Record<string, number> = {}) {
  const totals = pointsByPlayer(results, adjustments);
  const ranked = playerKeys
    .map(key => ({ key, points: totals.get(key) || 0 }))
    .sort((a, b) => b.points - a.points || a.key.localeCompare(b.key));

  let currentPlace = 0;
  let previousPoints: number | undefined;
  return ranked.map((player, index) => {
    if (player.points !== previousPoints) currentPlace = index + 1;
    previousPoints = player.points;
    return { ...player, place: currentPlace };
  });
}
