import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { auth, db, ref, get, set, onValue, DataSnapshot } from "../firebase";
import { getDeviceId, nameKey, lsGet, lsSet, nynorskError } from "../util";
import InactiveGame from "./InactiveGame";

// Merk: runTransaction er importert direkte under (modular API)
import { runTransaction } from "firebase/database";
import { signInAnonymously } from "firebase/auth";
import LoadingScreen from "../components/LoadingScreen";
import PlayerSoundRecorder from "../components/PlayerSoundRecorder";

export default function Join() {
  const { handle } = useParams();
  const nav = useNavigate();
  const [gameId, setGameId] = useState<string | null>(null);
  const [gamePhase, setGamePhase] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [sound, setSound] = useState("");
  const [joining, setJoining] = useState(false);
  const storeKey = gameId ? `hg_${handle}_name` : "";
  const device = getDeviceId();

  useEffect(() => {
    if (!handle) return;
    return onValue(ref(db, `handles/${handle}`), (s: DataSnapshot) => {
      const v = s.val();
      setGameId(v ? v.gameId : "");
    });
  }, [handle]);

  useEffect(() => {
    if (!gameId) {
      setGamePhase(null);
      return;
    }
    return onValue(ref(db, `games/${gameId}/phase`), snapshot => setGamePhase(snapshot.val() || "missing"));
  }, [gameId]);

  // allereie påmeltd? rett til ventelobby
  useEffect(() => {
    if (gameId && lsGet(`hg_${handle}_name`)) nav(`/g/${handle}/play`, { replace: true });
  }, [gameId, handle]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const clean = nameKey(name);
    if (!clean) { setErr("Skriv inn eit gyldig namn."); return; }
    if (!sound) { setErr("Ta opp ein lyd før du blir med."); return; }
    if (!gameId) { setErr("Fann ikkje spelet."); return; }
    if (joining) return;

    setJoining(true);
    try {
      const phaseSnapshot = await get(ref(db, `games/${gameId}/phase`));
      if (phaseSnapshot.val() === "ended") {
        setErr("Spelet er avslutta.");
        return;
      }
      const guest = auth.currentUser || (await signInAnonymously(auth)).user;
      const result = await runTransaction(ref(db, `games/${gameId}/players/${clean}`), (cur: any) => {
        const isPlayer = cur && typeof cur.name === "string" && typeof cur.device === "string" && typeof cur.uid === "string";
        if (isPlayer && cur.device === device) return cur.uid === guest.uid ? undefined : { ...cur, uid: guest.uid };
        if (isPlayer) return undefined;
        return { name: name.trim(), device, uid: guest.uid, score: 0 };
      });
      const player = result.snapshot.val();
      if (!result.committed) {
        const cur = player;
        if (cur && cur.device === device) {
          await set(ref(db, `playerSounds/${gameId}/${clean}`), sound);
          await set(ref(db, `games/${gameId}/playerUids/${guest.uid}`), { key: clean });
          lsSet(`hg_${handle}_name`, name.trim());
          nav(`/g/${handle}/play`);
          return;
        }
        setErr("Namnet er allereie teke.");
        return;
      }
      await set(ref(db, `playerSounds/${gameId}/${clean}`), sound);
      await set(ref(db, `games/${gameId}/playerUids/${guest.uid}`), { key: clean });
      lsSet(`hg_${handle}_name`, name.trim());
      nav(`/g/${handle}/play`);
    } catch (reason) {
      setErr(nynorskError(reason, "Kunne ikkje bli med i spelet. Prøv igjen."));
    } finally {
      setJoining(false);
    }
  }

  const card: React.CSSProperties = { maxWidth: 400, margin: "40px auto", padding: 32, background: "#fff", borderRadius: 12, boxShadow: "0 4px 20px rgba(0,0,0,.08)", textAlign: "center", fontFamily: "system-ui" };
  if (gameId === null) return <LoadingScreen />;
  if (gameId === "") return <InactiveGame />;
  if (gamePhase === null) return <LoadingScreen />;
  if (gamePhase !== "lobby" && gamePhase !== "active") return <InactiveGame />;

  return (
    <form className="join-form" style={card} onSubmit={submit}>
      <p className="festive-eyebrow">Høveleg Gissing</p>
      <h1>Skriv inn namnet ditt</h1>
      <input style={{ padding: 10, fontSize: 16, width: "100%", border: err ? "1px solid #c62828" : "1px solid #ccc", borderRadius: 8 }} autoFocus maxLength={50} value={name} onChange={e => setName(e.target.value)} />
      <PlayerSoundRecorder value={sound} onChange={setSound} disabled={joining} />
      {err && <p style={{ color: "#c62828", fontSize: 14 }}>{err}</p>}
      <button disabled={!sound || joining} style={{ marginTop: 12, padding: 12, fontSize: 18, border: "none", borderRadius: 4, background: "#a92f38", color: "#fff", cursor: "pointer" }}>{joining ? "Blir med…" : "Bli med"}</button>
    </form>
  );
}

