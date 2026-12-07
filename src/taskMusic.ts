import type { GameMeta } from "./firebase";

export function shouldPlayTaskMusic(game: Pick<GameMeta, "phase" | "activeQuestionStatus" | "activeQuestionType" | "endsAt" | "finale"> | null, now: number | null): boolean {
  if (!game || game.phase !== "active" || game.activeQuestionStatus !== "active" || game.finale) return false;
  if (game.activeQuestionType === "buzzer") return true;
  return typeof game.endsAt === "number" && now !== null && now < game.endsAt;
}

export function startTaskMusic(context: AudioContext): () => void {
  const melody = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46, 659.25, 783.99, 987.77, 783.99, 698.46, 659.25, 587.33, 523.25];
  const noteLength = 0.5;
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * melody.length * noteLength), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) {
    const time = index / context.sampleRate;
    const noteIndex = Math.min(melody.length - 1, Math.floor(time / noteLength));
    const noteTime = time - noteIndex * noteLength;
    const envelope = Math.min(1, noteTime / 0.02) * Math.exp(-noteTime * 6) * Math.min(1, (noteLength - noteTime) / 0.02);
    samples[index] = Math.sin(2 * Math.PI * melody[noteIndex] * noteTime) * envelope;
  }
  const output = context.createGain();
  output.gain.value = 0.045;
  output.connect(context.destination);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(output);
  source.start();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    source.stop();
    source.disconnect();
    output.disconnect();
  };
}