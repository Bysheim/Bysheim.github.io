import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { db, ref, get, set, onValue, onDisconnect, DataSnapshot, GameMeta, PlayerEntry, TaskResult } from "../firebase";
import { lsGet, lsDel, nameKey, getDeviceId, useAuth, useServerNow } from "../util";
import TaskPlay from "./TaskPlay";
import InactiveGame from "./InactiveGame";
import { rankPlayerTotals } from "../scoring";
import { countdownSeconds, visiblePlayerQuestion } from "../playerView";
import LoadingScreen from "../components/LoadingScreen";

export default function Lobby() {
  const { handle } = useParams();
  const nav = useNavigate();
  const guestUser = useAuth();
  const now = useServerNow();
  const [gameId, setGameId] = useState<string | null>(null);
  const [meta, setMeta] = useState<GameMeta | null>(null);
  const [players, setPlayers] = useState<Record<string, PlayerEntry>>({});
  const [results, setResults] = useState<Record<string, Record<string, TaskResult>>>({});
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

  const activeQuestionNo = visiblePlayerQuestion(meta);
  const playerKeys = Object.entries(players)
    .filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string")
    .map(([key]) => key);
  const totalStanding = rankPlayerTotals(playerKeys, results).find(player => player.key === myKey);
  const totalPoints = totalStanding?.points || 0;
  return (
    <main className="player-page player-experience">
      <div className="player-screen">
        {meta.phase === "active" && meta.countdown ? (
          <section className="host-intro player-countdown">
            <p className="stage-eyebrow">Oppgåve {meta.countdown.questionNo}</p>
            <div className={`host-countdown${now !== null && countdownSeconds(meta.countdown.startedAt, now) === 0 ? " host-countdown--starting" : ""}`} role="status" aria-live="polite">
              {now === null ? "…" : countdownSeconds(meta.countdown.startedAt, now) || "Startar…"}
            </div>
          </section>
        ) : activeQuestionNo ? (
          <TaskPlay
            key={`${activeQuestionNo}:${meta.activeQuestionAttempt || ""}`}
            gameId={gameId}
            meta={meta}
            questionNo={activeQuestionNo}
            playerKey={myKey}
            playerUid={playerUid}
            playerName={me}
            results={results}
          />
        ) : (
          <section className="player-waiting" aria-labelledby="player-name">
            <p className="stage-eyebrow">Høveleg Gissing</p>
            <h1 id="player-name">{me}</h1>
            <div className="player-standing">
              <p><strong>{totalStanding ? `${totalStanding.place}.` : "–"}</strong><span>plass</span></p>
              <p><strong>{totalPoints}</strong><span>poeng totalt</span></p>
            </div>
            <p className="player-waiting-message" role="status">Ventar på at verten skal starte neste oppgåve.</p>
          </section>
        )}
      </div>
    </main>
  );
}

