import type { TaskResult } from "./firebase";

export function newCompletionKeys(previous: ReadonlySet<string>, results: Record<string, TaskResult>, attempt?: string): string[] {
  return Object.entries(results)
    .filter(([key, result]) => !previous.has(key) && (!attempt || result.attempt === attempt))
    .map(([key]) => key);
}

export function playCompletionChime(context: AudioContext, offset = 0) {
  const start = context.currentTime + offset;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = 1046.5;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.08, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  oscillator.start(start);
  oscillator.stop(start + 0.41);
}