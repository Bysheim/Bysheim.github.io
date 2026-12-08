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

export function scheduleFanfare(context: AudioContext, elapsedMs: number, duration: number) {
  const audioStart = context.currentTime;
  remainingFanfare(elapsedMs, duration).forEach(note => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const noteStart = audioStart + note.start / 1000;
    const noteEnd = noteStart + note.duration / 1000;
    oscillator.type = "triangle";
    oscillator.frequency.value = note.frequency;
    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.linearRampToValueAtTime(0.035, noteStart + Math.min(0.03, note.duration / 2000));
    gain.gain.linearRampToValueAtTime(0.0001, noteEnd);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteEnd);
  });
}