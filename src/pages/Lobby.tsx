import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { db, ref, get, set, onValue, onDisconnect, DataSnapshot, GameMeta, PlayerEntry, TaskResult } from "../firebase";
import { lsGet, lsDel, nameKey, getDeviceId, useAuth } from "../util";
import TaskPlay from "./TaskPlay";
import InactiveGame from "./InactiveGame";
import { rankTaskResults, rankPlayerTotals } from "../scoring";
import LoadingScreen from "../components/LoadingScreen";

export default function Lobby() {
  const { handle } = useParams();
  const nav = useNavigate();
  const guestUser = useAuth();
  const [gameId, setGameId] = useState<string | null>(null);
  const [meta, setMeta] = useState<GameMeta | null>(null);
  const [players, setPlayers] = useState<Record<string, PlayerEntry>>({});
  const [results, setResults] = useState<Record<string, Record<string, TaskResult>>>({});
  const [selectedQuestionNo, setSelectedQuestionNo] = useState<number | null>(null);
  const [transitioning, setTransitioning] = useState(false);
  const redirectStartedRef = useRef(false);
  const me = lsGet(`hg_${handle}_name`);
  const myKey = me ? nameKey(me) : "";
  const device = getDeviceId();

  useEffect(() => {
    if (!handle) return;
    return onValue(ref(db, `handles/${handle}`), (s: DataSnapshot) => {
      const v = s.val();
      if (!v && lsGet(`hg_${handle}_name`) && !redirectStartedRef.current) {
        redirectStartedRef.current = true;
        lsDel(`hg_${handle}_name`);
        setTransitioning(true);
        window.setTimeout(() => nav("/", { replace: true }), 220);
      }
      setGameId(v ? v.gameId : "");
    });
  }, [handle, nav]);

  useEffect(() => {
    if (gameId !== "") return;
    lsDel(`hg_${handle}_name`);
  }, [gameId, handle]);

  useEffect(() => {
    if (!gameId) return;
    return onValue(ref(db, `games/${gameId}`), (s: DataSnapshot) => setMeta(s.val()));
  }, [gameId]);

  useEffect(() => {
    if (!gameId) return;
    return onValue(ref(db, `games/${gameId}/players`), (s: DataSnapshot) => setPlayers(s.val() || {}));
  }, [gameId]);

  useEffect(() => {
    if (!gameId) return;
    return onValue(ref(db, `games/${gameId}/taskResults`), (s: DataSnapshot) => setResults(s.val() || {}));
  }, [gameId]);

  // Merk deg som online; rydd ved lukking av fana
  useEffect(() => {
    if (!gameId || !myKey || !guestUser) return;
    const statusRef = ref(db, `games/${gameId}/players/${myKey}/online`);
    const disconnect = onDisconnect(statusRef);
    void disconnect.set(false);
    void set(statusRef, true);
    return () => { void disconnect.cancel().catch(() => undefined); };
  }, [gameId, myKey, guestUser]);

  // Blir namnet fjerna (t.d. eigen post borte) -> tilbake til påmelding
  useEffect(() => {
    if (!gameId || !myKey) return;
    return onValue(ref(db, `games/${gameId}/players/${myKey}`), (s: DataSnapshot) => {
      const v = s.val();
      if ((!v || v.device !== device) && !redirectStartedRef.current) {
        redirectStartedRef.current = true;
        lsDel(`hg_${handle}_name`);
        setTransitioning(true);
        void Promise.all([
          get(ref(db, `games/${gameId}/phase`)),
          get(ref(db, `handles/${handle}`))
        ]).then(([phaseSnapshot, handleSnapshot]) => {
          const destination = phaseSnapshot.val() === "ended" || !handleSnapshot.exists() ? "/" : `/g/${handle}/join`;
          window.setTimeout(() => nav(destination, { replace: true }), 220);
        }).catch(() => window.setTimeout(() => nav(`/g/${handle}/join`, { replace: true }), 220));
      }
    });
  }, [gameId, myKey, handle, device, nav]);

  if (transitioning) return <LoadingScreen />;
  if (gameId === null) return <LoadingScreen />;
  if (!me) { window.location.replace(`/g/${handle}/join`); return null; }
  if (gameId === "") return <InactiveGame />;
  if (!meta) return <LoadingScreen />;
  if (meta.phase === "ended") return <InactiveGame />;

  if (guestUser === undefined) return <LoadingScreen />;
  if (!guestUser) return <p style={{ textAlign: "center" }}>Klarte ikkje å finne spelaren din. Gå inn i spelet på nytt.</p>;
  const playerUid = guestUser.uid;

  const questions = meta.questions || [];
  const selectedQuestion = selectedQuestionNo ? questions[selectedQuestionNo - 1] : null;
  const playerKeys = Object.entries(players)
    .filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string")
    .map(([key]) => key);
  const totalStanding = rankPlayerTotals(playerKeys, results).find(player => player.key === myKey);
  const totalPoints = totalStanding?.points || 0;
  const pageStyle: React.CSSProperties = { minHeight: "100vh", padding: 20, boxSizing: "border-box", background: "#f2f4ef", color: "#202b27", fontFamily: "system-ui, sans-serif" };
  const contentStyle: React.CSSProperties = { width: "min(100%, 760px)", margin: "0 auto" };
  const cardStyle: React.CSSProperties = { padding: 22, background: "#fff", borderRadius: 6, boxShadow: "0 6px 24px rgba(28,45,38,.08)" };

  return (
    <main className="player-page" style={pageStyle}>
      <div style={contentStyle}>
        {selectedQuestion && selectedQuestionNo ? (
          <TaskPlay
            key={selectedQuestionNo}
            gameId={gameId}
            meta={meta}
            questionNo={selectedQuestionNo}
            playerKey={myKey}
            playerUid={playerUid}
            playerName={me}
            results={results}
            onBack={() => setSelectedQuestionNo(null)}
          />
        ) : (
          <section className="festive-panel" style={cardStyle}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "start", gap: "8px 16px", marginBottom: 18 }}>
              <h1 style={{ flex: "1 1 140px", minWidth: 0, margin: 0, fontSize: 28, lineHeight: 1.15, overflowWrap: "anywhere" }}>{me}</h1>
              <p style={{ margin: "0 0 0 auto", color: "#155b4c", fontWeight: 700, textAlign: "right" }}>
                {totalStanding ? `${totalStanding.place}. plass` : "– plass"}<br />
                {totalPoints} poeng totalt
              </p>
            </div>
            {meta.phase === "lobby" && <p style={{ marginTop: 0, color: "#637068" }}>Ventar på at verten startar spelet. Du kan opne oppgåvene, men ikkje sende inn svar enno.</p>}
            {meta.phase === "active" && meta.activeQuestionNo && meta.activeQuestionStatus === "active" && <p style={{ marginTop: 0, color: "#155b4c", fontWeight: 600 }}>Oppgåve {meta.activeQuestionNo} er aktiv no.</p>}
            {meta.phase === "active" && meta.activeQuestionNo && meta.activeQuestionStatus === "paused" && <p style={{ marginTop: 0, color: "#8a6413", fontWeight: 600 }}>Oppgåve {meta.activeQuestionNo} er pausa.</p>}
            <div style={{ display: "grid", gap: 0 }}>
              {questions.map((question, index) => {
                const questionNo = index + 1;
                const completed = question.type === "buzzer" ? Boolean(meta.completedQuestions?.[String(questionNo)]) : Boolean(results[String(questionNo)]?.[myKey]);
                const taskFinished = Boolean(meta.completedQuestions?.[String(questionNo)]);
                const active = meta.phase === "active" && meta.activeQuestionNo === questionNo && meta.activeQuestionStatus === "active";
                const standing = completed ? rankTaskResults(results[String(questionNo)] || {}).find(entry => entry.key === myKey) : undefined;
                const press = meta.buzzes?.[String(questionNo)];
                const winner = press?.points !== undefined ? press.name : undefined;
                return (
                  <button key={questionNo} type="button" onClick={() => setSelectedQuestionNo(questionNo)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, width: "100%", padding: "16px 0", border: 0, borderTop: "1px solid #d6dbd5", background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                    <span style={{ minWidth: 0 }}>
                      <strong style={{ display: "block" }}>Oppgåve {questionNo}</strong>
                      <span style={{ display: "block", marginTop: 4, color: "#637068", overflowWrap: "anywhere" }}>{question.text}</span>
                    </span>
                    <span style={{ flex: "0 1 auto", minWidth: 0, textAlign: "right", overflowWrap: "anywhere", color: completed ? "#237044" : active ? "#155b4c" : "#68736c", fontSize: 13, fontWeight: 700 }}>
                      {question.type === "buzzer" && (active || taskFinished) ? `${active ? "Aktiv · " : winner ? `${winner} · ` : ""}${results[String(questionNo)]?.[myKey]?.points ?? 0} poeng` : completed ? `${standing?.place}. plass · ${standing?.points} poeng` : taskFinished ? "0 poeng" : active ? "Aktiv" : "Ikkje aktiv"}
                    </span>
                  </button>
                );
              })}
              {questions.length === 0 && <p>Dette spelet har ingen oppgåver.</p>}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

