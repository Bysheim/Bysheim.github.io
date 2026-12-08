import { useEffect, useRef, useState } from "react";
import { Mic, RotateCcw } from "lucide-react";

export default function PlayerSoundRecorder({ value, onChange, disabled }: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (recorderRef.current?.state !== "inactive") recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  async function record() {
    if (recording || requesting || processing || disabled) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Nettlesaren støttar ikkje lydopptak. Bruk ein oppdatert nettlesar over HTTPS.");
      return;
    }
    setRequesting(true);
    if (previewRef.current) {
      previewRef.current.pause();
      previewRef.current.removeAttribute("src");
      previewRef.current.load();
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      let failed = false;
      let completed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => { failed = true; if (mountedRef.current) setError("Opptaket feila. Prøv igjen."); };
      recorder.onstart = () => {
        if (!mountedRef.current || recorderRef.current !== recorder || recorder.state !== "recording") return;
        timer = setTimeout(() => {
          if (recorder.state === "recording") {
            completed = true;
            recorder.stop();
          }
        }, 3000);
        timerRef.current = timer;
      };
      recorder.onstop = () => {
        if (timer) clearTimeout(timer);
        if (timerRef.current === timer) timerRef.current = null;
        stream.getTracks().forEach(track => track.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (recorderRef.current === recorder) recorderRef.current = null;
        if (!mountedRef.current) return;
        setRecording(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks.find(chunk => chunk.type)?.type || "audio/webm" });
        if (failed || !completed || !blob.size || blob.size > 250000) {
          setError("Kunne ikkje lagre opptaket. Prøv igjen.");
          return;
        }
        setProcessing(true);
        const reader = new FileReader();
        reader.onload = () => {
          if (!mountedRef.current) return;
          if (typeof reader.result === "string") onChange(reader.result);
          setProcessing(false);
        };
        reader.onerror = () => { if (mountedRef.current) { setProcessing(false); setError("Kunne ikkje lese opptaket. Prøv igjen."); } };
        reader.readAsDataURL(blob);
      };
      onChange("");
      recorder.start(250);
      setRecording(true);
    } catch {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (mountedRef.current) setError("Fekk ikkje tilgang til mikrofonen. Tillat mikrofon og prøv igjen.");
    } finally {
      if (mountedRef.current) setRequesting(false);
    }
  }

  return <div className="player-sound-recorder">
    <button type="button" className={`record-sound-button${recording ? " record-sound-button--recording" : ""}`} onClick={record} disabled={disabled || recording || requesting || processing}>
      <span className="record-sound-label" role="status" aria-live="polite">
        {value ? <RotateCcw size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
        {recording ? "Tek opp lyd…" : requesting ? "Ventar på mikrofon…" : processing ? "Lagrar lyd…" : value ? "Ta opp på nytt" : "Ta opp julelyd"}
      </span>
    </button>
    {value && <audio ref={previewRef} controls src={value} aria-label="Høyr opptaket ditt" />}
    {error && <p role="alert" className="player-sound-error">{error}</p>}
  </div>;
}