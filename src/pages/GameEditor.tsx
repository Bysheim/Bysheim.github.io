import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  db, ref, get, set, update, push, serverTimestamp
} from "../firebase";
import type { GameMeta, GameQuestion } from "../firebase";
import { useAuth, randomHandle, nynorskError } from "../util";
import NumberOrder from "../components/NumberOrder";
import LoadingScreen from "../components/LoadingScreen";
import { GripVertical, ImagePlus } from "lucide-react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

const sequence = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
let nextQuestionId = 0;
type EditorQuestion = GameQuestion & { editorId: string; image?: string; collapsed?: boolean };
const emptyQuestion = (): EditorQuestion => ({ editorId: String(++nextQuestionId), text: "", routes: 4, durationSec: 60, answer: sequence(4) });

function SortableQuestion({ id, index, disabled, children }: {
  id: string;
  index: number;
  disabled: boolean;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const handle = <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Flytt spørsmål ${index + 1}`} title="Flytt spørsmål" onClick={event => event.stopPropagation()} style={{ display: "grid", placeItems: "center", flex: "0 0 36px", width: 36, height: 36, padding: 0, border: 0, background: "transparent", color: "#67756d", cursor: disabled ? "default" : "grab", touchAction: "none" }}>
    <GripVertical size={20} aria-hidden="true" />
  </button>;
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1, position: "relative", zIndex: isDragging ? 1 : undefined }}>{children(handle)}</div>;
}

export default function GameEditor() {
  const { handle } = useParams();
  const authUser = useAuth();
  const user = authUser?.isAnonymous ? null : authUser;
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState<EditorQuestion[]>([]);
  const [gameId, setGameId] = useState("");
  const [originalMeta, setOriginalMeta] = useState<GameMeta | null>(null);
  const [loading, setLoading] = useState(Boolean(handle));
  const [saving, setSaving] = useState(false);
  const [readingImage, setReadingImage] = useState(false);
  const [error, setError] = useState("");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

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
        const imagesSnapshot = await get(ref(db, `hostQuestionImages/${currentUserId}/${id}`));
        const images = (imagesSnapshot.val() || {}) as Record<string, string>;
        if (active) {
          setGameId(id);
          setOriginalMeta(game);
          setTitle(game.title || "");
          setQuestions(game.questions?.length
            ? game.questions.map((question, index) => ({
              editorId: String(++nextQuestionId),
              ...question,
              image: images[String(index)],
              answer: Array.from({ length: question.routes }, (_, slotIndex) => Array.isArray(question.answer) ? question.answer[slotIndex] || slotIndex + 1 : slotIndex + 1)
            }))
            : [{ ...emptyQuestion(), routes: game.n || 4, durationSec: game.durationSec || 60, answer: sequence(game.n || 4) }]);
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

  function updateQuestion(index: number, patch: Partial<EditorQuestion>) {
    setError("");
    setQuestions(current => current.map((question, currentIndex) => {
      if (currentIndex !== index) return question;
      const updated = { ...question, ...patch };
      if (patch.routes !== undefined && patch.routes !== question.routes) {
        const answerLength = Number.isInteger(patch.routes) ? Math.max(0, Math.min(patch.routes, 99)) : 0;
        updated.answer = sequence(answerLength);
      }
      return updated;
    }));
  }

  function reorderQuestions(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    setQuestions(current => {
      const from = current.findIndex(question => question.editorId === event.active.id);
      const to = current.findIndex(question => question.editorId === event.over?.id);
      return from < 0 || to < 0 ? current : arrayMove(current, from, to);
    });
  }

  async function selectImage(index: number, file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
      setError("Vel ei biletfil på maks 20 MB.");
      return;
    }
    setReadingImage(true);
    setError("");
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Kunne ikkje handsame biletet.");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        updateQuestion(index, { image: canvas.toDataURL("image/webp", 0.85) });
      } finally {
        bitmap.close();
      }
    } catch {
      setError("Kunne ikkje opne biletet. Prøv ei anna biletfil.");
    } finally {
      setReadingImage(false);
    }
  }

  async function saveGame(event: React.FormEvent) {
    event.preventDefault();
    if (saving || readingImage || (handle && !originalMeta)) return;
    setError("");
    const cleanTitle = title.trim();
    const cleanQuestions = questions.map(({ editorId: _editorId, image: _image, collapsed: _collapsed, ...question }) => ({ ...question, text: question.text.trim(), answer: [...question.answer] }));
    const images = Object.fromEntries(questions.flatMap((question, index) => question.image ? [[String(index), question.image]] : []));
    if (!cleanTitle) {
      setError("Skriv inn eit namn på spelet.");
      return;
    }
    if (!cleanQuestions.length || cleanQuestions.some(question => !question.text)) {
      setError("Legg til tekst for alle spørsmåla.");
      return;
    }
    if (cleanQuestions.some(question => question.type !== "buzzer" && (!Number.isInteger(question.routes) || question.routes < 2 || question.routes > 99))) {
      setError("Talet på ruter må vere mellom 2 og 99.");
      return;
    }
    if (cleanQuestions.some(question => question.type !== "buzzer" && (question.answer.length !== question.routes
      || question.answer.some(answer => !Number.isInteger(answer) || answer < 1 || answer > question.routes)
      || new Set(question.answer).size !== question.routes))) {
      setError("Fasiten må bruke kvart tal frå 1 til n éin gong.");
      return;
    }
    if (cleanQuestions.some(question => question.type !== "buzzer" && (!Number.isInteger(question.durationSec)
      || question.durationSec < 60 || question.durationSec > 3600 || question.durationSec % 60 !== 0))) {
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
        await update(ref(db), {
          [`hostQuestionImages/${user!.uid}/${gameId}`]: Object.keys(images).length ? images : null,
          [`games/${gameId}/title`]: cleanTitle,
          [`games/${gameId}/questions`]: cleanQuestions,
          [`games/${gameId}/n`]: cleanQuestions[0].routes,
          [`games/${gameId}/durationSec`]: cleanQuestions[0].durationSec,
          ...(originalMeta.phase === "ended" ? Object.fromEntries(Object.entries({
            phase: "lobby", questionNo: 0, activeQuestionNo: null, activeQuestionKey: null,
            activeQuestionStatus: null, countdown: null, endsAt: null, answer: null, completedQuestions: null, taskResults: null, scoreAdjustments: null
          }).map(([key, value]) => [`games/${gameId}/${key}`, value])) : {})
        });
        nav("/");
        return;
      }

      let candidate = randomHandle();
      while ((await get(ref(db, `handles/${candidate}`))).exists()) candidate = randomHandle();
      const newRef = push(ref(db, "games"));
      if (!newRef.key) throw new Error("Kunne ikkje lage ein spel-ID.");
      await update(ref(db), {
        [`hostQuestionImages/${user!.uid}/${newRef.key}`]: Object.keys(images).length ? images : null,
        [`games/${newRef.key}`]: {
        handle: candidate,
        ownerId: user!.uid,
        title: cleanTitle,
        questions: cleanQuestions,
        n: cleanQuestions[0].routes,
        durationSec: cleanQuestions[0].durationSec,
        createdAt: serverTimestamp(),
        phase: "lobby",
        questionNo: 0
        }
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

  if (user === undefined || loading) return <LoadingScreen />;
  if (!user) return null;

  return (
    <div className="editor-page" style={page}>
      <main style={content}>
          <button type="button" onClick={() => nav("/")} style={{ marginBottom: 22, padding: 0, border: 0, background: "transparent", color: "#155b4c", cursor: "pointer" }}>Tilbake</button>
      <p className="festive-eyebrow">Høveleg Gissing</p>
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
          </div>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setQuestions(current => current.map(question => ({ ...question, collapsed: true })))} onDragEnd={reorderQuestions}>
          <SortableContext items={questions.map(question => question.editorId)} strategy={verticalListSortingStrategy}>
          {questions.map((question, index) => (
            <SortableQuestion key={question.editorId} id={question.editorId} index={index} disabled={readingImage || saving}>
            {dragHandle => <section style={{ marginTop: 16, padding: "18px 0 22px", borderBottom: "1px solid #cbd2ca" }}>
              <div onClick={() => updateQuestion(index, { collapsed: !question.collapsed })} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer" }}>
                {dragHandle}
                <button type="button" aria-expanded={!question.collapsed} aria-controls={`question-details-${index}`} style={{ flex: 1, padding: 0, border: 0, background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                  <span style={{ display: "block", fontFamily: '"DM Serif Display", Georgia, serif', fontSize: 17 }}>Spørsmål {index + 1}</span>
                  <span style={{ display: "block", marginTop: 6, color: "#67756d", fontSize: 13, overflowWrap: "anywhere" }}>
                    {question.type === "buzzer" ? "Trykknapp" : "Talrekkjefølgje"}
                    {question.text && <> · {Array.from(question.text).slice(0, 30).join("")}{Array.from(question.text).length > 30 ? "..." : ""}</>}
                  </span>
                </button>
                <button type="button" disabled={readingImage} onClick={event => { event.stopPropagation(); setQuestions(current => current.filter((_, currentIndex) => currentIndex !== index)); }} aria-label={`Fjern spørsmål ${index + 1}`} style={{ border: 0, background: "transparent", color: "#a8342c", cursor: "pointer" }}>Fjern</button>
              </div>
              <div id={`question-details-${index}`} hidden={question.collapsed}>
              <div style={{ marginTop: 16 }}>
                <h4 style={{ margin: "0 0 6px", fontSize: 14, fontWeight: 600 }}>Bilete</h4>
                {question.image ? <button type="button" disabled={readingImage} aria-label={`Fjern bilete frå spørsmål ${index + 1}`} title="Fjern bilete" onClick={() => { if (window.confirm("Er du sikker på at du vil fjerne biletet?")) updateQuestion(index, { image: undefined }); }} style={{ display: "block", maxWidth: "100%", padding: 0, border: 0, background: "transparent", cursor: "pointer" }}>
                  <img src={question.image} alt={`Bilete til spørsmål ${index + 1}`} style={{ display: "block", height: 200, width: "auto", maxWidth: "100%", objectFit: "contain", objectPosition: "left center" }} />
                </button> : <label className="question-image-picker" title="Legg til bilete">
                  <ImagePlus size={19} aria-hidden="true" />
                  <input type="file" accept="image/*" aria-label={`Legg til bilete for spørsmål ${index + 1}`} disabled={readingImage} onChange={event => { void selectImage(index, event.target.files?.[0]); event.target.value = ""; }} />
                </label>}
              </div>
              <label htmlFor={`question-${index}`} style={fieldLabel}>Spørsmålstekst</label>
              <textarea id={`question-${index}`} style={{ ...input, minHeight: 92, resize: "vertical" }} value={question.text} onChange={event => updateQuestion(index, { text: event.target.value })} maxLength={500} />
              {question.type !== "buzzer" && <>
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
                <p style={{ margin: "5px 0 10px", color: "#67756d", fontSize: 13 }}>Dra korta til rett rekkjefølgje.</p>
                <NumberOrder
                  label={`Fasit for spørsmål ${index + 1}`}
                  values={question.answer}
                  onChange={answer => updateQuestion(index, { answer })}
                />
              </fieldset>
              </>}
              </div>
            </section>}
            </SortableQuestion>
          ))}
          </SortableContext>
          </DndContext>

          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 20 }}>
            <button type="button" style={primary} onClick={() => setQuestions(current => [...current, emptyQuestion()])}>Ny talrekkjefølgje</button>
            <button type="button" style={{ ...primary, background: "#a8342c" }} onClick={() => setQuestions(current => [...current, { ...emptyQuestion(), type: "buzzer" }])}>Ny trykknapp</button>
          </div>

          {error && <p role="alert" style={{ color: "#a8342c" }}>{error}</p>}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 24 }}>
            <button type="submit" style={primary} disabled={!questions.length || saving || readingImage || Boolean(handle && !originalMeta) || originalMeta?.phase === "active"}>{saving ? "Lagrar…" : handle ? "Lagre endringar" : "Opprett spel"}</button>
            <button type="button" onClick={() => nav("/")} style={{ padding: "12px 18px", border: "1px solid #aeb9b0", borderRadius: 4, background: "transparent", cursor: "pointer" }}>Avbryt</button>
          </div>
        </form>
      </main>
    </div>
  );
}