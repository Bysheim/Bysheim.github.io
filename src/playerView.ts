import type { GameMeta } from "./firebase";

export function countdownSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.min(3, Math.ceil((startedAt + 3000 - now) / 1000)));
}

export function visiblePlayerQuestion(game: Pick<GameMeta, "phase" | "activeQuestionNo" | "activeQuestionStatus">): number | undefined {
  return game.phase === "active" && (game.activeQuestionStatus === "active" || game.activeQuestionStatus === "paused")
    ? game.activeQuestionNo : undefined;
}