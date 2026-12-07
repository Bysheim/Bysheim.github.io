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

export default function TaskPlay({ gameId, meta, questionNo, playerKey, playerUid, playerName, results }: {
  gameId: string;
  meta: GameMeta;
  questionNo: number;
  playerKey: string;
  playerUid: string;
  playerName: string;
  results: Record<string, Record<string, TaskResult>>;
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

  return (
    <section className="player-task">
      <div className="player-task-header">
        <p className="stage-eyebrow">Oppgåve {questionNo} · {question.type === "buzzer" ? "Trykknapp" : "Talrekkjefølgje"}</p>
        {isActive && question.type !== "buzzer" && <Timer endsAt={meta.endsAt} size="small" />}
      </div>
      <h1 className="host-task-title">{question.text}</h1>

      {question.type === "buzzer" ? <>
        {press ? <p role="status" className="buzzer-player-name">{press.points !== undefined && <span style={{ textTransform: "none" }}>Klart av </span>}{press.name}</p> : !isActive && <p role="status">Oppgåva er ikkje aktiv.</p>}
        {isActive && press?.points === undefined && <button type="button" className="buzzer-button" disabled={unavailable || Boolean(press)} onClick={pressBuzzer}>{saving ? "Registrerer…" : "Trykk!"}</button>}
        {message && <p role="status">{message}</p>}
      </> : result ? <p role="status" className="player-feedback">{playerStanding ? `Du kom på ${playerStanding.place}. plass og fekk ${playerStanding.points} poeng.` : "Du har svart rett."}</p> : (
        <>
          {isPaused && <p role="status" className="player-feedback">Oppgåva er pausa. Vent på at verten held fram.</p>}
          {expired && <p role="status" className="player-feedback">Tida er ute. Vent på verten.</p>}
          <h2 className="player-order-heading">Dra tala til rett rekkjefølgje</h2>
          <div className="player-order"><NumberOrder
              label={`Talrekkje for oppgåve ${questionNo}`}
              values={cards}
              onChange={next => { setCards(next); setMessage(""); }}
              disabled={unavailable}
            /></div>
          {message && <p role="status" className="player-feedback">{message}</p>}
          <button type="button" className="host-white-button player-submit" disabled={unavailable} onClick={submitAnswer}>
            {saving ? "Sender…" : "Send svar"}
          </button>
        </>
      )}
    </section>
  );
}