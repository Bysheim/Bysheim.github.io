import { useEffect, useRef, useState } from "react";
import { db, get, ref, serverTimestamp } from "../firebase";
import type { GameMeta, GameQuestion, TaskResult } from "../firebase";
import { runTransaction } from "firebase/database";
import Timer from "../components/Timer";
import { useServerNow, nynorskError } from "../util";
import { rankTaskResults } from "../scoring";
import NumberOrder from "../components/NumberOrder";

function shuffledNumbers(count: number) {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  for (let index = numbers.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [numbers[index], numbers[swapIndex]] = [numbers[swapIndex], numbers[index]];
  }
  return numbers;
}

export default function TaskPlay({ gameId, meta, questionNo, playerKey, playerUid, playerName, results, onBack }: {
  gameId: string;
  meta: GameMeta;
  questionNo: number;
  playerKey: string;
  playerUid: string;
  playerName: string;
  results: Record<string, Record<string, TaskResult>>;
  onBack: () => void;
}) {
  const question: GameQuestion | undefined = meta.questions?.[questionNo - 1];
  const [cards, setCards] = useState<number[]>(() => shuffledNumbers(question?.routes || 0));
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const now = useServerNow();
  const result = results[String(questionNo)]?.[playerKey];
  const taskRanking = rankTaskResults(results[String(questionNo)] || {});
  const playerStanding = taskRanking.find(entry => entry.key === playerKey);
  const isActive = meta.phase === "active"
    && meta.activeQuestionNo === questionNo
    && meta.activeQuestionStatus === "active";
  const isPaused = meta.phase === "active"
    && meta.activeQuestionNo === questionNo
    && meta.activeQuestionStatus === "paused";
  const expired = isActive && now !== null && meta.endsAt !== undefined && now >= meta.endsAt;
  const unavailable = !isActive || expired || (question?.type !== "buzzer" && Boolean(result)) || saving;
  const press = meta.buzzes?.[String(questionNo)];
  const attemptRef = useRef(meta.activeQuestionAttempt);
  attemptRef.current = meta.activeQuestionAttempt;

  useEffect(() => { setMessage(""); }, [press?.key, press?.completedAt, meta.activeQuestionAttempt]);

  async function pressBuzzer() {
    if (!question || question.type !== "buzzer" || unavailable || press) return;
    const attempt = meta.activeQuestionAttempt;
    setSaving(true);
    setMessage("");
    try {
      const transaction = await runTransaction(ref(db, `games/${gameId}/buzzes/${questionNo}`), current => current ? undefined : ({
        uid: playerUid,
        key: playerKey,
        name: playerName,
        completedAt: serverTimestamp(),
        ...(attempt ? { attempt } : {})
      }), { applyLocally: false });
      if (!transaction.committed && attemptRef.current === attempt) setMessage("Ein annan spelar trykte først.");
    } catch (reason) {
      if (attemptRef.current === attempt) setMessage(nynorskError(reason, "Klarte ikkje å registrere trykket. Prøv igjen."));
    } finally {
      setSaving(false);
    }
  }

  async function submitAnswer() {
    if (!question || unavailable) return;
    const attempt = meta.activeQuestionAttempt;
    if (now === null) {
      setMessage("Vent litt medan serverklokka blir lasta.");
      return;
    }
    if (cards.some((value, index) => value !== question.answer[index])) {
      setMessage("Ikkje heilt rett. Prøv ei anna rekkjefølgje.");
      return;
    }

    setSaving(true);
    setMessage("");
    try {
      const gameSnapshot = await get(ref(db, `games/${gameId}`));
      const latest = gameSnapshot.val() as GameMeta | null;
      const serverNow = now;
      if (!latest || latest.phase !== "active" || latest.activeQuestionNo !== questionNo
        || latest.activeQuestionStatus !== "active" || latest.activeQuestionAttempt !== attempt || !latest.endsAt || serverNow >= latest.endsAt) {
        if (attemptRef.current === attempt) setMessage("Oppgåva er ikkje aktiv lenger.");
        return;
      }

      const resultRef = ref(db, `games/${gameId}/taskResults/${questionNo}/${playerKey}`);
      const transaction = await runTransaction(resultRef, current => current ? undefined : ({
        uid: playerUid,
        name: playerName,
        completedAt: serverNow,
        ...(attempt ? { attempt } : {})
      }));
      if (attemptRef.current !== attempt) return;
      if (!transaction.committed) {
        setMessage("Du har alt svart rett på denne oppgåva.");
        return;
      }
      const ranked = rankTaskResults({
        ...(results[String(questionNo)] || {}),
        [playerKey]: { uid: playerUid, name: playerName, completedAt: serverNow }
      }).find(entry => entry.key === playerKey);
      setMessage(ranked ? `Rett svar! Du kom på ${ranked.place}. plass og fekk ${ranked.points} poeng.` : "Rett svar!");
    } catch (reason) {
      if (attemptRef.current === attempt) setMessage(nynorskError(reason, "Klarte ikkje å sende svaret. Prøv igjen."));
    } finally {
      setSaving(false);
    }
  }

  if (!question) return <p role="alert">Fann ikkje oppgåva.</p>;

  const cardStyle: React.CSSProperties = { maxWidth: 620, margin: "0 auto", padding: 22, background: "#fff", borderRadius: 6, boxShadow: "0 6px 24px rgba(28,45,38,.08)", fontFamily: "system-ui, sans-serif" };

  return (
    <section className="festive-panel task-panel" style={cardStyle}>
      <button type="button" onClick={onBack} style={{ border: 0, padding: 0, background: "transparent", color: "#155b4c", cursor: "pointer" }}>Alle oppgåver</button>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 16 }}>
        <p style={{ margin: 0, color: "#66736b" }}>Oppgåve {questionNo}</p>
        {isActive && question.type !== "buzzer" && <Timer endsAt={meta.endsAt} size="small" />}
      </div>
      <h1 style={{ fontSize: 24 }}>{question.text}</h1>

      {question.type === "buzzer" ? <>
        {press ? <p role="status" className="buzzer-player-name">{press.points !== undefined && <span style={{ textTransform: "none" }}>Klart av </span>}{press.name}</p> : !isActive && <p role="status">Oppgåva er ikkje aktiv.</p>}
        {isActive && press?.points === undefined && <button type="button" className="buzzer-button" disabled={unavailable || Boolean(press)} onClick={pressBuzzer}>{saving ? "Registrerer…" : "Trykk!"}</button>}
        {message && <p role="status">{message}</p>}
      </> : result ? <p role="status" style={{ padding: 14, background: "#e4f2e9", color: "#205b38" }}>{playerStanding ? `Du kom på ${playerStanding.place}. plass og fekk ${playerStanding.points} poeng.` : "Du har svart rett."}</p> : (
        <>
          {!isActive && <p style={{ padding: 12, background: "#f1f3ef", color: "#59665e" }}>Du kan sjå oppgåva, men du kan berre svare medan verten har starta henne.</p>}
          {isPaused && <p style={{ padding: 12, background: "#fff1dc", color: "#694811" }}>Oppgåva er pausa. Vent på at verten held fram.</p>}
          {expired && <p role="status" style={{ padding: 12, background: "#fff1dc", color: "#694811" }}>Tida er ute. Vent på at verten startar oppgåva på nytt.</p>}
          <h2 style={{ margin: "22px 0 10px", fontSize: 16 }}>Dra tala til rett rekkjefølgje</h2>
          <NumberOrder
            label={`Talrekkje for oppgåve ${questionNo}`}
            values={cards}
            onChange={next => { setCards(next); setMessage(""); }}
            disabled={unavailable}
          />
          {message && <p role="status" style={{ minHeight: 24, color: message.startsWith("Rett") ? "#205b38" : "#a8342c" }}>{message}</p>}
          <button type="button" disabled={unavailable} onClick={submitAnswer} style={{ marginTop: 24, padding: "12px 20px", border: 0, borderRadius: 4, background: unavailable ? "#adb6b0" : "#155b4c", color: "#fff", fontSize: 16, fontWeight: 600, cursor: unavailable ? "default" : "pointer" }}>
            {saving ? "Sender…" : "Send svar"}
          </button>
        </>
      )}
    </section>
  );
}