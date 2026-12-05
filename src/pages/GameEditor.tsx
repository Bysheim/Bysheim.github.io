import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  db, ref, get, set, update, push, serverTimestamp
} from "../firebase";
import type { GameMeta, GameQuestion } from "../firebase";
import { useAuth, randomHandle, nynorskError } from "../util";

const emptyQuestion = (): GameQuestion => ({ text: "", routes: 4, durationSec: 60, answer: Array(4).fill(0) });

export default function GameEditor() {
  const { handle } = useParams();
  const user = useAuth();
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState<GameQuestion[]>([emptyQuestion()]);
  const [gameId, setGameId] = useState("");
  const [originalMeta, setOriginalMeta] = useState<GameMeta | null>(null);
  const [loading, setLoading] = useState(Boolean(handle));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [answerErrors, setAnswerErrors] = useState<Record<number, string>>({});
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (user === undefined) return;
    if (!user) {
      nav("/", { replace: true });
      return;
    }
    if (!handle) {
      setLoading(false);
      return;
    }

    const currentUserId = user.uid;
    let active = true;
    async function loadGame() {
      try {
        const handleSnapshot = await get(ref(db, `handles/${handle}`));
        const id = handleSnapshot.val()?.gameId as string | undefined;
        if (!id) throw new Error("Fann ikkje spelet.");
        const gameSnapshot = await get(ref(db, `games/${id}`));
        const game = gameSnapshot.val() as GameMeta | null;
        if (!game) throw new Error("Fann ikkje spelet.");
        if (game.ownerId !== currentUserId) {
          nav("/", { replace: true });
          return;
        }
        if (active) {
          setGameId(id);
          setOriginalMeta(game);
          setTitle(game.title || "");
          setQuestions(game.questions?.length
            ? game.questions.map(question => ({
              ...question,
              answer: Array.from({ length: question.routes }, (_, slotIndex) => Array.isArray(question.answer) ? question.answer[slotIndex] || 0 : 0)
            }))
            : [{ ...emptyQuestion(), routes: game.n || 4, durationSec: game.durationSec || 60, answer: Array(game.n || 4).fill(0) }]);
        }
      } catch (reason) {
        if (active) setError(nynorskError(reason, "Kunne ikkje opne spelet. Prøv igjen."));
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadGame();
    return () => { active = false; };
  }, [handle, user, nav]);

  function updateQuestion(index: number, patch: Partial<GameQuestion>) {
    setError("");
    if (patch.routes !== undefined) {
      setAnswerDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${index}:`))));
    }
    setAnswerErrors(current => {
      const next = { ...current };
      delete next[index];
      return next;
    });
    setQuestions(current => current.map((question, currentIndex) => {
      if (currentIndex !== index) return question;
      const updated = { ...question, ...patch };
      if (patch.routes !== undefined && patch.routes !== question.routes) {
        const answerLength = Number.isInteger(patch.routes) ? Math.max(0, Math.min(patch.routes, 99)) : 0;
        updated.answer = Array(answerLength).fill(0);
      }
      return updated;
    }));
  }

  function answerDraftKey(questionIndex: number, slotIndex: number) {
    return `${questionIndex}:${slotIndex}`;
  }

  function commitAnswer(questionIndex: number, slotIndex: number, question: GameQuestion) {
    const key = answerDraftKey(questionIndex, slotIndex);
    const raw = answerDrafts[key] ?? String(question.answer[slotIndex] || "");
    const value = Number(raw);
    let validationError = "";
    if (raw && (!/^\d+$/.test(raw) || !Number.isInteger(value) || value < 1 || value > question.routes)) {
      validationError = `Skriv inn eit heiltal frå 1 til ${question.routes}.`;
    } else if (raw && question.answer.some((selected, selectedIndex) => selectedIndex !== slotIndex && selected === value)) {
      validationError = "Det same talet kan ikkje brukast i to ruter.";
    }

    setAnswerErrors(current => ({ ...current, [questionIndex]: validationError }));
    setAnswerDrafts(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (!validationError) {
      const answer = [...question.answer];
      answer[slotIndex] = raw ? value : 0;
      updateQuestion(questionIndex, { answer });
    }
  }

  async function saveGame(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const cleanTitle = title.trim();
    const cleanQuestions = questions.map(question => ({ ...question, text: question.text.trim(), answer: [...question.answer] }));
    if (!cleanTitle) {
      setError("Skriv inn eit namn på spelet.");
      return;
    }
    if (!cleanQuestions.length || cleanQuestions.some(question => !question.text)) {
      setError("Legg til tekst for alle spørsmåla.");
      return;
    }
    if (cleanQuestions.some(question => !Number.isInteger(question.routes) || question.routes < 2 || question.routes > 99)) {
      setError("Talet på ruter må vere mellom 2 og 99.");
      return;
    }
    if (cleanQuestions.some(question => question.answer.length !== question.routes
      || question.answer.some(answer => !Number.isInteger(answer) || answer < 1 || answer > question.routes)
      || new Set(question.answer).size !== question.routes)) {
      setError("Fasiten må bruke kvart tal frå 1 til n éin gong.");
      return;
    }
    if (cleanQuestions.some(question => !Number.isInteger(question.durationSec)
      || question.durationSec < 60 || question.durationSec > 3600 || question.durationSec % 60 !== 0)) {
      setError("Tidsgrensa må vere mellom 1 og 60 heile minutt.");
      return;
    }
    if (originalMeta?.phase === "active") {
      setError("Spelet kan berre redigerast før det har starta.");
      return;
    }

    setSaving(true);
    try {
      if (handle && gameId && originalMeta) {
        await update(ref(db, `games/${gameId}`), {
          title: cleanTitle,
          questions: cleanQuestions,
          n: cleanQuestions[0].routes,
          durationSec: cleanQuestions[0].durationSec,
          ...(originalMeta.phase === "ended" ? {
            phase: "lobby",
            questionNo: 0,
            activeQuestionNo: null,
            activeQuestionKey: null,
            activeQuestionStatus: null,
            endsAt: null,
            answer: null,
            completedQuestions: null,
            taskResults: null
          } : {})
        });
        nav(`/g/${handle}`);
        return;
      }

      let candidate = randomHandle();
      while ((await get(ref(db, `handles/${candidate}`))).exists()) candidate = randomHandle();
      const newRef = push(ref(db, "games"));
      await set(newRef, {
        handle: candidate,
        ownerId: user!.uid,
        title: cleanTitle,
        questions: cleanQuestions,
        n: cleanQuestions[0].routes,
        durationSec: cleanQuestions[0].durationSec,
        createdAt: serverTimestamp(),
        phase: "lobby",
        questionNo: 0
      });
      await set(ref(db, `handles/${candidate}`), { gameId: newRef.key, ownerId: user!.uid });
      nav("/");
    } catch (reason) {
      setError(nynorskError(reason, "Kunne ikkje lagre spelet. Prøv igjen."));
    } finally {
      setSaving(false);
    }
  }

  const page: React.CSSProperties = { minHeight: "100vh", padding: "28px 20px 52px", boxSizing: "border-box", background: "#f2f4ef", color: "#202b27", fontFamily: "system-ui, sans-serif" };
  const content: React.CSSProperties = { width: "min(100%, 760px)", margin: "0 auto" };
  const input: React.CSSProperties = { boxSizing: "border-box", width: "100%", padding: 12, marginTop: 6, border: "1px solid #b9c3bc", borderRadius: 4, fontSize: 16 };
  const fieldLabel: React.CSSProperties = { display: "block", marginTop: 16, fontWeight: 600, fontSize: 14 };
  const primary: React.CSSProperties = { padding: "12px 18px", border: 0, borderRadius: 4, background: "#155b4c", color: "white", cursor: "pointer", fontSize: 16, fontWeight: 600 };

  if (user === undefined || loading) return <p style={{ textAlign: "center" }}>…</p>;
  if (!user) return null;

  return (
    <div style={page}>
      <main style={content}>
          <button type="button" onClick={() => nav("/")} style={{ marginBottom: 22, padding: 0, border: 0, background: "transparent", color: "#155b4c", cursor: "pointer" }}>Tilbake</button>
        <h1 style={{ margin: "0 0 24px", fontSize: 30 }}>{handle ? "Rediger spel" : "Opprett nytt spel"}</h1>
        {originalMeta?.phase === "active" && <p role="alert" style={{ padding: 12, background: "#fff1dc", color: "#694811" }}>Dette spelet har starta og kan ikkje redigerast no.</p>}
        <form onSubmit={saveGame}>
          <label htmlFor="game-title" style={{ fontWeight: 700 }}>Namn på spelet</label>
          <input id="game-title" style={input} value={title} onChange={event => { setTitle(event.target.value); setError(""); }} maxLength={80} autoFocus />

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 32, paddingBottom: 12, borderBottom: "1px solid #cbd2ca" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 20 }}>Spørsmål</h2>
              <p style={{ margin: "4px 0 0", color: "#67756d", fontSize: 14 }}>{questions.length} spørsmål</p>
            </div>
            <button type="button" onClick={() => setQuestions(current => [...current, emptyQuestion()])} style={{ padding: "9px 12px", border: "1px solid #155b4c", borderRadius: 4, background: "transparent", color: "#155b4c", cursor: "pointer" }}>Legg til spørsmål</button>
          </div>

          {questions.map((question, index) => (
            <section key={index} style={{ marginTop: 16, padding: "18px 0 22px", borderBottom: "1px solid #cbd2ca" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <h3 style={{ margin: 0, fontSize: 17 }}>Spørsmål {index + 1}</h3>
                {questions.length > 1 && <button type="button" onClick={() => setQuestions(current => current.filter((_, currentIndex) => currentIndex !== index))} aria-label={`Fjern spørsmål ${index + 1}`} style={{ border: 0, background: "transparent", color: "#a8342c", cursor: "pointer" }}>Fjern</button>}
              </div>
              <label htmlFor={`question-${index}`} style={fieldLabel}>Spørsmålstekst</label>
              <textarea id={`question-${index}`} style={{ ...input, minHeight: 92, resize: "vertical" }} value={question.text} onChange={event => updateQuestion(index, { text: event.target.value })} maxLength={500} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 16 }}>
                <label style={fieldLabel}>Talet på ruter
                  <input
                    style={input}
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={question.routes || ""}
                    onChange={event => {
                      const raw = event.target.value;
                      if ((raw === "" || /^\d+$/.test(raw)) && Number(raw || 0) <= 99) updateQuestion(index, { routes: Number(raw) || 0 });
                    }}
                  />
                </label>
                <label style={fieldLabel}>Tidsgrense (minutt)
                  <input
                    style={input}
                    type="text"
                    inputMode="numeric"
                    value={question.durationSec ? question.durationSec / 60 : ""}
                    onChange={event => {
                      const raw = event.target.value;
                      if (raw === "" || /^\d+$/.test(raw)) updateQuestion(index, { durationSec: (Number(raw) || 0) * 60 });
                    }}
                  />
                </label>
              </div>
              <fieldset style={{ margin: "20px 0 0", padding: 0, border: 0 }}>
                <legend style={{ fontWeight: 600, fontSize: 14 }}>Fasit, i rett rekkjefølgje</legend>
                <p style={{ margin: "5px 0 10px", color: "#67756d", fontSize: 13 }}>Bruk kvart tal frå 1 til {question.routes} éin gong.</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                  {Array.from({ length: Math.max(0, Math.min(question.routes, 99)) }, (_, slotIndex) => {
                    const draftKey = answerDraftKey(index, slotIndex);
                    return <label key={slotIndex} style={{ display: "grid", justifyItems: "center", fontSize: 12, fontWeight: 600 }}>Rute {slotIndex + 1}
                      <input
                        id={`answer-${index}-${slotIndex}`}
                        aria-label={`Fasit for rute ${slotIndex + 1}`}
                        style={{ boxSizing: "border-box", width: 60, height: 60, marginTop: 5, padding: 4, border: answerErrors[index] ? "1px solid #a8342c" : "1px solid #b9c3bc", borderRadius: 3, background: "#fff", color: "#202b27", fontSize: 24, textAlign: "center" }}
                        type="text"
                        value={answerDrafts[draftKey] ?? (question.answer[slotIndex] || "")}
                        onFocus={() => setAnswerDrafts(current => current[draftKey] === undefined
                          ? { ...current, [draftKey]: String(question.answer[slotIndex] || "") }
                          : current)}
                        onChange={event => {
                          const raw = event.target.value;
                          if (/^\d{0,3}$/.test(raw)) {
                            setAnswerDrafts(current => ({ ...current, [draftKey]: raw }));
                            setAnswerErrors(current => ({ ...current, [index]: "" }));
                          }
                        }}
                        onBlur={() => commitAnswer(index, slotIndex, question)}
                        onKeyDown={event => {
                          if (event.key === "ArrowRight" && slotIndex < question.routes - 1) {
                            event.preventDefault();
                            document.getElementById(`answer-${index}-${slotIndex + 1}`)?.focus();
                          } else if (event.key === "ArrowLeft" && slotIndex > 0) {
                            event.preventDefault();
                            document.getElementById(`answer-${index}-${slotIndex - 1}`)?.focus();
                          }
                        }}
                        inputMode="numeric"
                        autoComplete="off"
                      />
                    </label>;
                  })}
                </div>
                {answerErrors[index] && <p role="alert" style={{ margin: "8px 0 0", color: "#a8342c", fontSize: 13 }}>{answerErrors[index]}</p>}
              </fieldset>
            </section>
          ))}

          {error && <p role="alert" style={{ color: "#a8342c" }}>{error}</p>}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 24 }}>
            <button type="submit" style={primary} disabled={saving || originalMeta?.phase === "active"}>{saving ? "Lagrar…" : handle ? "Lagre endringar" : "Opprett spel"}</button>
            <button type="button" onClick={() => nav("/")} style={{ padding: "12px 18px", border: "1px solid #aeb9b0", borderRadius: 4, background: "transparent", cursor: "pointer" }}>Avbryt</button>
          </div>
        </form>
      </main>
    </div>
  );
}