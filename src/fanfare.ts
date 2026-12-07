const notes = [392, 494, 587, 784, 587, 698, 784, 988, 784, 1047];

export function remainingFanfare(elapsedMs: number, duration: number) {
  const elapsed = Math.max(0, elapsedMs);
  const noteDuration = duration / notes.length;
  return notes.flatMap((frequency, index) => {
    const start = index * noteDuration;
    const end = start + noteDuration;
    if (end <= elapsed) return [];
    return [{ frequency, start: Math.max(0, start - elapsed), duration: end - Math.max(start, elapsed) }];
  });
}