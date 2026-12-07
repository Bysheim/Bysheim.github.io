import { db, ref, get, set, update, push, remove } from "./firebase";
import type { GameMeta, PlayerEntry, TaskResult } from "./firebase";
import { pointsByPlayer } from "./scoring";
import { randomHandle } from "./util";

export async function endGame(gameId: string, userId: string) {
  const gameSnapshot = await get(ref(db, `games/${gameId}`));
  const game = gameSnapshot.val() as GameMeta | null;
  if (!game || game.ownerId !== userId || game.phase !== "active" || !game.handle) {
    throw new Error("Spelet er ikkje aktivt lenger.");
  }
  const oldHandle = game.handle;
  let nextHandle = randomHandle();
  while ((await get(ref(db, `handles/${nextHandle}`))).exists()) nextHandle = randomHandle();

  const [playersSnapshot, resultsSnapshot] = await Promise.all([
    get(ref(db, `games/${gameId}/players`)),
    get(ref(db, `games/${gameId}/taskResults`))
  ]);
  const currentPlayers = (playersSnapshot.val() || {}) as Record<string, PlayerEntry>;
  const currentResults = (resultsSnapshot.val() || {}) as Record<string, Record<string, TaskResult>>;
  const validPlayers = Object.entries(currentPlayers).filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string");
  const pointsByPlayerMap = pointsByPlayer(currentResults, game.scoreAdjustments);
  const scoreboard = validPlayers
    .map(([playerKey, player]) => ({ name: player.name, score: pointsByPlayerMap.get(playerKey) || 0 }))
    .sort((first, second) => second.score - first.score);
  const historyId = game.historyId || push(ref(db, `profiles/${userId}/history`)).key;
  if (!historyId) throw new Error("Klarte ikkje å lage historikk-ID.");
  await set(ref(db, `profiles/${userId}/history/${historyId}`), {
    title: game.title || `Spel ${oldHandle}`,
    endedAt: Date.now(),
    participantCount: validPlayers.length,
    scoreboard
  });

  await update(ref(db, `games/${gameId}`), {
    phase: "lobby", handle: nextHandle, historyId: null, questionNo: 0,
    activeQuestionNo: null, activeQuestionKey: null, activeQuestionAttempt: null,
    countdown: null, finale: null, activeQuestionStatus: null, activeQuestionType: null,
    pausedRemainingMs: null, endsAt: null, answer: null, completedQuestions: null,
    taskResults: null, scoreAdjustments: null, buzzes: null, finishes: null, finishOrder: null
  });
  await set(ref(db, `handles/${nextHandle}`), { gameId, ownerId: userId });
  await remove(ref(db, `handles/${oldHandle}`));
  await remove(ref(db, `playerSounds/${gameId}`));
  await remove(ref(db, `games/${gameId}/players`));
  await remove(ref(db, `games/${gameId}/playerUids`));
}