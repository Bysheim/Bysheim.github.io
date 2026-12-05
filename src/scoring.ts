import type { TaskResult } from "./firebase";

export function rankTaskResults(results: Record<string, TaskResult>) {
  return Object.entries(results)
    .sort(([keyA, resultA], [keyB, resultB]) => resultA.completedAt - resultB.completedAt || keyA.localeCompare(keyB))
    .map(([key, result], index) => ({ key, result, place: index + 1, points: pointsForPlace(index + 1) }));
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

export function pointsByPlayer(results: Record<string, Record<string, TaskResult>>) {
  const totals = new Map<string, number>();
  Object.values(results).forEach(taskResults => {
    rankTaskResults(taskResults).forEach(({ key, points }) => {
      totals.set(key, (totals.get(key) || 0) + points);
    });
  });
  return totals;
}

export function rankPlayerTotals(playerKeys: string[], results: Record<string, Record<string, TaskResult>>) {
  const totals = pointsByPlayer(results);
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
