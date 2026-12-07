import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, Navigate } from "react-router-dom";
import { db, ref, update, remove, onValue, push } from "../firebase";
import type { DataSnapshot, GameMeta, PlayerEntry, TaskResult } from "../firebase";
import { useAuth, qrUrl, nynorskError, useServerNow } from "../util";
import Timer from "../components/Timer";
import InactiveGame from "./InactiveGame";
import { buzzerDecisionUpdates, pointsByPlayer, questionResetUpdates, rankTaskResults } from "../scoring";
import LoadingScreen from "../components/LoadingScreen";
import { QrCode } from "lucide-react";

export default function GameAdmin() {
  const { handle } = useParams();
  const nav = useNavigate();
  const user = useAuth();
  const now = useServerNow();
  const [gameId, setGameId] = useState<string | null>(null);
  const [meta, setMeta] = useState<GameMeta | null>(null);
  const [questionImages, setQuestionImages] = useState<Record<string, string>>({});
  const [players, setPlayers] = useState<Record<string, PlayerEntry>>({});
  const [taskResults, setTaskResults] = useState<Record<string, Record<string, TaskResult>>>({});
  const [selectedQuestionNo, setSelectedQuestionNo] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const expiredTaskRef = useRef("");

  useEffect(() => {
    if (!handle) return;
    return onValue(ref(db, `handles/${handle}`), (snapshot: DataSnapshot) => {
      setGameId(snapshot.val()?.gameId || "");
    });
  }, [handle]);

  useEffect(() => {
    if (!gameId) return;
    const gameListener = onValue(ref(db, `games/${gameId}`), snapshot => setMeta(snapshot.val()));
    const playersListener = onValue(ref(db, `games/${gameId}/players`), snapshot => setPlayers(snapshot.val() || {}));
    const resultsListener = onValue(ref(db, `games/${gameId}/taskResults`), snapshot => setTaskResults(snapshot.val() || {}));
    return () => { gameListener(); playersListener(); resultsListener(); };
  }, [gameId]);

  useEffect(() => {
    if (!gameId || !user) return;
    return onValue(ref(db, `hostQuestionImages/${user.uid}/${gameId}`), snapshot => setQuestionImages(snapshot.val() || {}), () => {
      setActionError("Klarte ikkje å laste bileta til oppgåvene.");
    });
  }, [gameId, user]);

  useEffect(() => {
    if (now === null || !user || !gameId || !meta || meta.phase !== "active"
      || meta.activeQuestionStatus !== "active" || !meta.activeQuestionNo
      || !meta.endsAt || now < meta.endsAt) return;

    const taskKey = `${gameId}:${meta.activeQuestionNo}:${meta.endsAt}`;
    if (expiredTaskRef.current === taskKey) return;
    expiredTaskRef.current = taskKey;
    const completedQuestions = { ...(meta.completedQuestions || {}), [String(meta.activeQuestionNo)]: true };
    void update(ref(db, `games/${gameId}`), {
      activeQuestionStatus: "stopped",
      endsAt: null,
      completedQuestions
    }).catch(reason => {
      expiredTaskRef.current = "";
      setActionError(nynorskError(reason, "Klarte ikkje å avslutte oppgåva då tida gjekk ut."));
    });
  }, [gameId, meta, now, user]);

  async function runHostAction(action: () => Promise<void>, fallback: string): Promise<boolean> {
    setActionError("");
    setBusy(true);
    try {
      await action();
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setActionError(message.toLowerCase().includes("invalid token in path")
        ? fallback
        : nynorskError(reason, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function beginGame() {
    if (!gameId || !user) return;
    await runHostAction(async () => {
      const historyRef = push(ref(db, `profiles/${user.uid}/history`));
      await update(ref(db, `games/${gameId}`), { phase: "active", historyId: historyRef.key });
    }, "Klarte ikkje å starte spelet.");
  }

  async function startTask(questionNo: number) {
    if (!gameId || !meta) return;
    if (meta.activeQuestionType === "buzzer" && meta.activeQuestionStatus === "active" && meta.activeQuestionNo !== questionNo) {
      setActionError("Godkjenn trykkoppgåva før du startar ei anna oppgåve.");
      return;
    }
    const question = meta.questions?.[questionNo - 1];
    if (question?.type !== "buzzer" && now === null) {
      setActionError("Vent litt medan serverklokka blir lasta.");
      return;
    }
    if (!question) {
      setActionError("Fann ikkje oppgåva.");
      return;
    }
    const answer = question.answer;
    if (question.type !== "buzzer" && (!Array.isArray(answer) || answer.length !== question.routes
      || answer.some(value => !Number.isInteger(value) || value < 1 || value > question.routes)
      || new Set(answer).size !== question.routes)) {
      setActionError("Oppgåva manglar ein gyldig fasit.");
      return;
    }

    setActionError("");
    setBusy(true);
    let failedStep = "lagre oppgåvetilstanden";
    try {
      const attempt = push(ref(db, `games/${gameId}/questionAttempts`)).key;
      if (!attempt) throw new Error("Klarte ikkje å lage ein ny oppgåverunde.");
      const previousNo = meta.activeQuestionNo;
      const completedQuestions = { ...(meta.completedQuestions || {}) };
      delete completedQuestions[String(questionNo)];
      if (previousNo && previousNo !== questionNo
        && (meta.activeQuestionStatus === "paused"
          || (meta.activeQuestionStatus === "active" && (meta.activeQuestionType === "buzzer" || (meta.endsAt !== undefined && now !== null && now < meta.endsAt))))) {
        completedQuestions[String(previousNo)] = true;
      }
      const updates: Record<string, unknown> = {
        phase: "active",
        activeQuestionNo: questionNo,
        activeQuestionKey: String(questionNo),
        activeQuestionAttempt: attempt,
        activeQuestionStatus: "active",
        activeQuestionType: question.type === "buzzer" ? "buzzer" : "order",
        pausedRemainingMs: null,
        endsAt: question.type === "buzzer" ? null : now! + question.durationSec * 1000,
        n: question.routes,
        durationSec: question.durationSec,
        answer: question.type === "buzzer" ? null : answer,
        completedQuestions,
        ...questionResetUpdates(questionNo, question.type)
      };
      await update(ref(db, `games/${gameId}`), updates);
      setSelectedQuestionNo(questionNo);
    } catch (reason) {
      console.error("Start av oppgåve feila", { failedStep, gameId, questionNo, reason });
      const message = reason instanceof Error ? reason.message.toLowerCase() : "";
      setActionError(message.includes("invalid token in path")
        ? `Firebase avviste ei databaseadresse då appen prøvde å ${failedStep}.`
        : nynorskError(reason, `Klarte ikkje å ${failedStep}.`));
    } finally {
      setBusy(false);
    }
  }

  async function stopTask(questionNo: number) {
    if (!gameId) return;
    await runHostAction(async () => {
      const completedQuestions = { ...(meta?.completedQuestions || {}), [String(questionNo)]: true };
      await update(ref(db, `games/${gameId}`), {
        activeQuestionStatus: "stopped",
        pausedRemainingMs: null,
        endsAt: null,
        completedQuestions
      });
    }, "Klarte ikkje å stoppe oppgåva.");
  }

  async function pauseTask(questionNo: number) {
    if (!gameId || !meta || now === null || meta.activeQuestionNo !== questionNo || !meta.endsAt) return;
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), {
        activeQuestionStatus: "paused",
        pausedRemainingMs: Math.max(0, meta.endsAt! - now),
        endsAt: null
      });
    }, "Klarte ikkje å pause oppgåva.");
  }

  async function resumeTask(questionNo: number) {
    if (!gameId || !meta || now === null || meta.activeQuestionNo !== questionNo) return;
    const remaining = meta.pausedRemainingMs;
    if (remaining === undefined || remaining <= 0) {
      await startTask(questionNo);
      return;
    }
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), {
        activeQuestionStatus: "active",
        endsAt: now + remaining,
        pausedRemainingMs: null
      });
    }, "Klarte ikkje å halde fram oppgåva.");
  }

  async function kickPlayer(player: PlayerEntry & { key: string; uid?: string }) {
    if (!gameId) return;
    await runHostAction(async () => {
      await remove(ref(db, `games/${gameId}/players/${player.key}`));
      if (player.uid) await remove(ref(db, `games/${gameId}/playerUids/${player.uid}`));
    }, `Klarte ikkje å kaste ut ${player.name}.`);
  }

  async function judgeBuzz(questionNo: number, decision: "approve" | "reject" | "continue") {
    if (!gameId || !meta || meta.activeQuestionNo !== questionNo || meta.activeQuestionStatus !== "active") return;
    const press = meta.buzzes?.[String(questionNo)];
    if (!press || press.points !== undefined) return;
    await runHostAction(async () => {
      await update(ref(db, `games/${gameId}`), buzzerDecisionUpdates(
        questionNo, press, meta.taskResults?.[String(questionNo)]?.[press.key], meta.completedQuestions || {}, decision
      ));
    }, "Klarte ikkje å registrere avgjerda.");
  }

  if (user === undefined || gameId === null) return <LoadingScreen />;
  if (gameId === "") return <InactiveGame />;
  if (!user) return <Navigate to="/" replace />;
  if (meta && meta.ownerId !== user.uid) return <Navigate to="/" replace />;

  const playerList = Object.entries(players)
    .filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string")
    .map(([key, player]) => ({ key, ...player }));
  const taskScores = pointsByPlayer(taskResults);
  const scoreboard = playerList
    .map(player => ({ ...player, score: taskScores.get(player.key) || 0 }))
    .sort((a, b) => b.score - a.score);
  const questions = meta?.questions || [];
  const selectedQuestion = selectedQuestionNo ? questions[selectedQuestionNo - 1] : null;
  const activeQuestion = meta?.activeQuestionNo === selectedQuestionNo && meta.activeQuestionStatus === "active";
  const pausedQuestion = meta?.activeQuestionNo === selectedQuestionNo && meta.activeQuestionStatus === "paused";
  const correctAnswers = selectedQuestionNo ? rankTaskResults(taskResults[String(selectedQuestionNo)] || {}) : [];
  const taskTimeLeft = meta?.endsAt && now !== null ? Math.max(0, meta.endsAt - now) : 0;
  const taskRemainingMs = pausedQuestion ? meta?.pausedRemainingMs || 0 : taskTimeLeft;
  const taskTimePercent = selectedQuestion && selectedQuestion.type !== "buzzer" && (activeQuestion || pausedQuestion)
    ? Math.max(0, Math.min(100, taskRemainingMs / (selectedQuestion.durationSec * 1000) * 100))
    : 0;
  const joinLink = `${location.origin}/g/${handle}/join`;

  const button: React.CSSProperties = { padding: "10px 14px", border: 0, borderRadius: 4, background: "#155b4c", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600 };
  const secondary: React.CSSProperties = { ...button, border: "1px solid #155b4c", background: "#fff", color: "#155b4c" };
  const danger: React.CSSProperties = { ...button, background: "#a8342c" };
  const panel: React.CSSProperties = { background: "#fff", borderRadius: 6, padding: 20, boxShadow: "0 6px 24px rgba(28,45,38,.07)" };
  const page: React.CSSProperties = { minHeight: "100vh", boxSizing: "border-box", padding: 24, background: "#f2f4ef", color: "#202b27", fontFamily: "system-ui, sans-serif" };

  if (!meta) return <LoadingScreen />;
  if (meta.phase === "ended") return <InactiveGame />;
  if (meta.phase === "lobby") return (
    <main className="game-page game-lobby" style={{ ...page, maxWidth: 850, margin: "0 auto" }}>
      <section className="festive-panel" style={{ ...panel, textAlign: "center" }}>
        <h1 className="host-game-title">{meta.title || `Spel «${handle}»`}</h1>
        <img style={{ width: 200, height: 200, border: "1px solid #ddd", borderRadius: 6 }} src={qrUrl(joinLink)} alt="QR-kode for å bli med i spelet" />
        <div><button type="button" className="host-brand festive-eyebrow" onClick={() => nav("/")} title="Tilbake til spela dine">Høveleg Gissing</button></div>
        <p style={{ margin: "6px 0 0", fontSize: 13 }}><a href={joinLink} target="_blank" rel="noreferrer" style={{ color: "#000" }}>eller trykk her</a></p>
        <h2>Spelarar ({playerList.length})</h2>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
          {playerList.map(player => (
            <button
              key={player.key}
              type="button"
              title={`Trykk for å kaste ut ${player.name}`}
              aria-label={`Kast ut ${player.name}`}
              disabled={busy}
              onClick={() => kickPlayer(player)}
              style={{ padding: "7px 12px", border: "1px solid #cbd9cf", background: "#e4f2e9", borderRadius: 4, color: "#202b27", cursor: busy ? "default" : "pointer" }}
            >{player.name}</button>
          ))}
          {playerList.length === 0 && <p>Ingen har blitt med enno.</p>}
        </div>
        {actionError && <p role="alert" style={{ color: "#a8342c" }}>{actionError}</p>}
        <button type="button" style={{ ...button, marginTop: 20 }} onClick={beginGame} disabled={busy || playerList.length === 0}>Start spelet</button>
      </section>
    </main>
  );

  return (
    <main className="game-page" style={page}>
      <header className="game-header host-header festive-panel">
        <div className="host-title-row">
          <h1 className="host-game-title">{meta.title || `Spel «${handle}»`}</h1>
          <button type="button" className="host-qr-button" onClick={() => setQrOpen(true)} aria-label="Vis QR-kode" title="Vis QR-kode"><QrCode size={21} aria-hidden="true" /></button>
        </div>
        <button type="button" className="host-brand festive-eyebrow" onClick={() => nav("/")} title="Tilbake til spela dine">Høveleg Gissing</button>
      </header>
      {actionError && <p role="alert" style={{ maxWidth: 1200, margin: "0 auto 14px", color: "#a8342c" }}>{actionError}</p>}

      {qrOpen && <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setQrOpen(false); }} style={{ position: "fixed", inset: 0, zIndex: 5, display: "grid", placeItems: "center", padding: 16, background: "rgba(18,30,26,.48)" }}>
        <section role="dialog" aria-modal="true" aria-labelledby="join-qr-title" style={{ width: "min(100%, 340px)", padding: 20, background: "#fff", borderRadius: 6, boxShadow: "0 20px 60px rgba(0,0,0,.2)", textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <h2 id="join-qr-title" style={{ margin: 0, fontSize: 18 }}>Bli med i spelet</h2>
            <button type="button" onClick={() => setQrOpen(false)} style={secondary}>Lukk</button>
          </div>
          <img style={{ display: "block", width: 240, height: 240, maxWidth: "100%", margin: "16px auto 0", border: "1px solid #ddd", borderRadius: 4 }} src={qrUrl(joinLink)} alt="QR-kode for å bli med i spelet" />
          <p style={{ margin: "6px 0 0", fontSize: 13 }}><a href={joinLink} target="_blank" rel="noreferrer" style={{ color: "#000" }}>eller trykk her</a></p>
        </section>
      </div>}

      {selectedQuestion && selectedQuestionNo && <div
        role="presentation"
        onMouseDown={event => { if (event.target === event.currentTarget) setSelectedQuestionNo(null); }}
        style={{ position: "fixed", inset: 0, zIndex: 4, display: "grid", placeItems: "center", padding: 16, background: "rgba(18,30,26,.48)" }}
      >
        <section role="dialog" aria-modal="true" aria-labelledby="task-dialog-title" style={{ width: "min(100%, 700px)", maxHeight: "90vh", overflowY: "auto", padding: 28, background: "#fff", borderRadius: 6, boxShadow: "0 20px 60px rgba(0,0,0,.2)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <p style={{ margin: 0, color: "#637068" }}>Oppgåve {selectedQuestionNo}</p>
            <button type="button" style={secondary} onClick={() => setSelectedQuestionNo(null)}>Lukk</button>
          </div>
          <h1 id="task-dialog-title" style={{ margin: "18px 0 24px", fontSize: 32, lineHeight: 1.2 }}>{selectedQuestion.text}</h1>

          {questionImages[String(selectedQuestionNo - 1)] && <img src={questionImages[String(selectedQuestionNo - 1)]} alt={`Bilete til oppgåve ${selectedQuestionNo}`} style={{ display: "block", width: "min(100%, 420px, 55vh)", aspectRatio: "1", objectFit: "contain", margin: "0 auto 24px", background: "#f2f4ef" }} />}

          {selectedQuestion.type === "buzzer" ? <>
            {activeQuestion ? <>
              {meta.buzzes?.[String(selectedQuestionNo)] ? <>
                <p role="status" className="buzzer-player-name">{meta.buzzes[String(selectedQuestionNo)].name}</p>
                <div style={{ display: "flex", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" style={button} onClick={() => judgeBuzz(selectedQuestionNo, "approve")} disabled={busy}>Godkjenn</button>
                  <button type="button" style={danger} onClick={() => judgeBuzz(selectedQuestionNo, "reject")} disabled={busy}>Underkjenn</button>
                  <button type="button" style={secondary} onClick={() => judgeBuzz(selectedQuestionNo, "continue")} disabled={busy}>Fortsett</button>
                </div>
              </> : <>
                <p role="status">Ventar på første trykk.</p>
                <button type="button" style={danger} onClick={() => stopTask(selectedQuestionNo)} disabled={busy}>Avslutt oppgåva</button>
              </>}
            </> : <button type="button" style={button} onClick={() => startTask(selectedQuestionNo)} disabled={busy}>Start oppgåva</button>}
            {meta.buzzes?.[String(selectedQuestionNo)]?.points !== undefined && <p role="status" className="buzzer-player-name"><span style={{ textTransform: "none" }}>Klart av </span>{meta.buzzes[String(selectedQuestionNo)].name}</p>}
          </> : activeQuestion || pausedQuestion ? <>
            <p style={{ margin: "0 0 8px", color: activeQuestion ? "#155b4c" : "#8a6413", fontWeight: 700 }}>{activeQuestion ? "Oppgåva er aktiv" : "Oppgåva er pausa"}</p>
            <div style={{ display: "flex", justifyContent: "center", padding: "14px 0 18px" }}>
              {pausedQuestion
                ? <Timer remainingMs={taskRemainingMs} size="big" />
                : <Timer endsAt={meta.endsAt} size="big" />}
            </div>
            <div
              role="progressbar"
              aria-label="Tid att på oppgåva"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(taskTimePercent)}
              style={{ height: 12, overflow: "hidden", borderRadius: 6, background: "#e2e8e3" }}
            >
              <div style={{ width: `${taskTimePercent}%`, height: "100%", background: taskTimePercent <= 20 ? "#a8342c" : "#25805d", transition: "width .2s linear" }} />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
              {activeQuestion
                ? <button type="button" style={secondary} onClick={() => pauseTask(selectedQuestionNo)} disabled={busy}>Pause tida</button>
                : <button type="button" style={button} onClick={() => resumeTask(selectedQuestionNo)} disabled={busy}>Hald fram</button>}
              <button type="button" style={secondary} onClick={() => startTask(selectedQuestionNo)} disabled={busy}>Start tida på nytt</button>
              <button type="button" style={danger} onClick={() => stopTask(selectedQuestionNo)} disabled={busy}>Avslutt oppgåva</button>
            </div>
          </> : <button type="button" style={button} onClick={() => startTask(selectedQuestionNo)} disabled={busy}>
            Start oppgåva
          </button>}

          {actionError && <p role="alert" style={{ color: "#a8342c" }}>{actionError}</p>}
          {selectedQuestion.type !== "buzzer" && <><h2 style={{ margin: "28px 0 8px", fontSize: 19 }}>Har svart rett ({correctAnswers.length})</h2>
          {correctAnswers.map(({ key, result, place }) => (
            <div key={key} style={{ padding: "11px 0", borderTop: "1px solid #e1e5e0" }}>
              <span>{place}. {result.name}</span>
            </div>
          ))}
          {correctAnswers.length === 0 && <p style={{ color: "#637068" }}>Ingen har svart rett enno.</p>}
          </>}
        </section>
      </div>}

      <div style={{ width: "min(100%, 1200px)", margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 390px), 1fr))", gap: 18, alignItems: "start" }}>
        <section className="festive-panel" style={panel}>
          <h2 style={{ margin: "0 0 4px" }}>Poengtavle</h2>
          <p style={{ margin: "0 0 12px", color: "#637068" }}>{playerList.length} spelarar</p>
          {scoreboard.map((player, index) => (
            <div key={player.key} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 0", borderTop: "1px solid #e1e5e0" }}>
              <span>{index + 1}. {player.name}</span><strong>{player.score} poeng</strong>
            </div>
          ))}
          {playerList.length === 0 && <p>Ingen spelarar enno.</p>}
        </section>

        <section className="festive-panel" style={panel}>
          <h2 style={{ margin: "0 0 4px" }}>Oppgåver</h2>
          <div>
            {questions.map((question, index) => {
              const questionNo = index + 1;
              const isActive = meta.activeQuestionNo === questionNo && meta.activeQuestionStatus === "active";
                const isPaused = meta.activeQuestionNo === questionNo && meta.activeQuestionStatus === "paused";
              const isFinished = Boolean(meta.completedQuestions?.[String(questionNo)]);
              const isComplete = isFinished && (question.type === "buzzer"
                ? meta.buzzes?.[String(questionNo)]?.points !== undefined
                : Object.keys(meta.taskResults?.[String(questionNo)] || {}).length > 0);
                const timedOut = isActive && now !== null && Boolean(meta.endsAt && now >= meta.endsAt);
              return (
                <button key={questionNo} type="button" onClick={() => setSelectedQuestionNo(questionNo)} style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "14px 0", border: 0, borderTop: "1px solid #e1e5e0", background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                  <span><strong style={{ display: "block" }}>Oppgåve {questionNo}</strong><span style={{ color: "#637068" }}>{question.text}</span></span>
                    <strong style={{ flex: "0 0 auto", color: isActive ? timedOut ? "#a8342c" : "#155b4c" : isPaused ? "#8a6413" : isComplete ? "#237044" : "#637068", fontSize: 13 }}>{isActive ? timedOut ? "Tida er ute" : "Aktiv" : isPaused ? "Pausa" : isComplete ? "Fullført" : isFinished ? "Avslutta" : "Ikkje starta"}</strong>
                </button>
              );
            })}
            {questions.length === 0 && <p>Spelet har ingen oppgåver.</p>}
          </div>
        </section>
      </div>
    </main>
  );
}
