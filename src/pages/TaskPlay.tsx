import { useState } from "react";
import { db, get, ref } from "../firebase";
import type { GameMeta, GameQuestion, TaskResult } from "../firebase";
import { runTransaction } from "firebase/database";
import Timer from "../components/Timer";
import { useServerNow, nynorskError } from "../util";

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
  const [slots, setSlots] = useState<number[]>(() => Array(question?.routes || 0).fill(0));
  const [cards, setCards] = useState<number[]>(() => shuffledNumbers(question?.routes || 0));
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const now = useServerNow();
  const result = results[String(questionNo)]?.[playerKey];
  const isActive = meta.phase === "active"
    && meta.activeQuestionNo === questionNo
    && meta.activeQuestionStatus === "active";
  const expired = isActive && meta.endsAt !== undefined && now >= meta.endsAt;
  const unavailable = !isActive || expired || Boolean(result) || saving;
  const placed = new Set(slots.filter(value => value > 0));
  const availableCards = cards.filter(value => !placed.has(value));

  function putCard(slotIndex: number, value: number) {
    if (unavailable || !question) return;
    setSlots(current => {
      const next = [...current];
      next[slotIndex] = next[slotIndex] === value ? 0 : value;
      return next;
    });
    setSelected(null);
    setMessage("");
  }

  async function submitAnswer() {
    if (!question || unavailable || slots.some(value => value === 0)) return;
    if (slots.some((value, index) => slots.indexOf(value) !== index)) {
      setMessage("Bruk kvart tal berre éin gong.");
      return;
    }
    if (slots.some((value, index) => value !== question.answer[index])) {
      setCards([...slots]);
      setSlots(Array(question.routes).fill(0));
      setSelected(null);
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
        || latest.activeQuestionStatus !== "active" || !latest.endsAt || serverNow >= latest.endsAt) {
        setMessage("Oppgåva er ikkje aktiv lenger.");
        return;
      }

      const resultRef = ref(db, `games/${gameId}/taskResults/${questionNo}/${playerKey}`);
      const transaction = await runTransaction(resultRef, current => current ? undefined : ({
        uid: playerUid,
        name: playerName,
        points: 10,
        completedAt: serverNow
      }));
      if (!transaction.committed) {
        setMessage("Du har alt svart rett på denne oppgåva.");
        return;
      }
      setMessage("Rett svar! Du fekk 10 poeng.");
    } catch (reason) {
      setMessage(nynorskError(reason, "Klarte ikkje å sende svaret. Prøv igjen."));
    } finally {
      setSaving(false);
    }
  }

  if (!question) return <p role="alert">Fann ikkje oppgåva.</p>;

  const cardStyle: React.CSSProperties = { maxWidth: 620, margin: "0 auto", padding: 22, background: "#fff", borderRadius: 6, boxShadow: "0 6px 24px rgba(28,45,38,.08)", fontFamily: "system-ui, sans-serif" };
  const numberButton: React.CSSProperties = { width: 54, height: 54, flex: "0 0 54px", display: "grid", placeItems: "center", border: "1px solid #155b4c", borderRadius: 6, background: selected ? "#d8ebe4" : "#fff", color: "#155b4c", fontSize: 24, fontWeight: 700, touchAction: "none", cursor: unavailable ? "default" : "grab" };
  const slotStyle: React.CSSProperties = { width: 58, height: 58, flex: "0 0 58px", display: "grid", placeItems: "center", border: "2px dashed #9aaba0", borderRadius: 5, background: "#fff", color: "#202b27", fontSize: 24, fontWeight: 700, touchAction: "manipulation" };

  return (
    <section style={cardStyle}>
      <button type="button" onClick={onBack} style={{ border: 0, padding: 0, background: "transparent", color: "#155b4c", cursor: "pointer" }}>Alle oppgåver</button>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 16 }}>
        <p style={{ margin: 0, color: "#66736b" }}>Oppgåve {questionNo}</p>
        {isActive && <Timer endsAt={meta.endsAt} size="small" />}
      </div>
      <h1 style={{ fontSize: 24 }}>{question.text}</h1>

      {result ? <p role="status" style={{ padding: 14, background: "#e4f2e9", color: "#205b38" }}>Du har svart rett og fått 10 poeng.</p> : (
        <>
          {!isActive && <p style={{ padding: 12, background: "#f1f3ef", color: "#59665e" }}>Du kan sjå oppgåva, men du kan berre svare medan verten har starta henne.</p>}
          {expired && <p role="status" style={{ padding: 12, background: "#fff1dc", color: "#694811" }}>Tida er ute. Vent på at verten startar oppgåva på nytt.</p>}
          <h2 style={{ margin: "22px 0 10px", fontSize: 16 }}>Tala dine</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {slots.map((value, slotIndex) => (
              <button
                key={slotIndex}
                type="button"
                aria-label={`Rute ${slotIndex + 1}${value ? `, tal ${value}` : ", tom"}`}
                onDragOver={event => event.preventDefault()}
                onDrop={event => { event.preventDefault(); const dropped = Number(event.dataTransfer.getData("text/plain")); if (dropped) putCard(slotIndex, dropped); }}
                onClick={() => {
                  if (selected !== null) putCard(slotIndex, selected);
                  else if (value) {
                    setSlots(current => current.map((item, index) => index === slotIndex ? 0 : item));
                  }
                }}
                style={{ ...slotStyle, borderStyle: value ? "solid" : "dashed", cursor: unavailable ? "default" : "pointer" }}
              >{value || ""}</button>
            ))}
          </div>

          <h2 style={{ margin: "24px 0 10px", fontSize: 16 }}>Dra tala hit, eller trykk på eit tal og ei rute</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {availableCards.map(value => (
              <button
                key={value}
                type="button"
                draggable={!unavailable}
                onDragStart={event => event.dataTransfer.setData("text/plain", String(value))}
                onClick={() => setSelected(current => current === value ? null : value)}
                aria-pressed={selected === value}
                style={{ ...numberButton, background: selected === value ? "#d8ebe4" : "#fff", opacity: unavailable ? 0.55 : 1 }}
              >{value}</button>
            ))}
          </div>
          {message && <p role="status" style={{ minHeight: 24, color: message.startsWith("Rett") ? "#205b38" : "#a8342c" }}>{message}</p>}
          <button type="button" disabled={unavailable || slots.some(value => value === 0)} onClick={submitAnswer} style={{ marginTop: 24, padding: "12px 20px", border: 0, borderRadius: 4, background: unavailable || slots.some(value => value === 0) ? "#adb6b0" : "#155b4c", color: "#fff", fontSize: 16, fontWeight: 600, cursor: unavailable ? "default" : "pointer" }}>
            {saving ? "Sender…" : "Send svar"}
          </button>
        </>
      )}
    </section>
  );
}