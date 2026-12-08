import type { GameMeta } from "./firebase";

export function countdownSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.min(3, Math.ceil((startedAt + 3000 - now) / 1000)));
}

export function finaleRevealDelay(place: number): number {
  if (place === 3) return 0;
  if (place === 2) return 2500;
  if (place === 1) return 5000;
  return 7500;
}

export function taskCelebrationVisible(celebration: { startedAt: number } | null | undefined, now: number | null): boolean {
  return Boolean(celebration && now !== null && now >= celebration.startedAt && now < celebration.startedAt + finaleRevealDelay(1));
}

export function playerGameEnded(game: Pick<GameMeta, "phase" | "handle"> | null, handle: string | undefined, handleExists: boolean): boolean {
  return !game || game.phase === "ended" || game.handle !== handle || !handleExists;
}

export function visiblePlayerQuestion(game: Pick<GameMeta, "phase" | "activeQuestionNo" | "activeQuestionStatus">): number | undefined {
  return game.phase === "active" && (game.activeQuestionStatus === "active" || game.activeQuestionStatus === "paused")
    ? game.activeQuestionNo : undefined;
}