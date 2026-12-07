import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  db, ref, get, set, update, push, onValue, remove
} from "../firebase";
import type { User } from "../firebase";
import type { GameHistoryEntry, GameMeta, PlayerEntry, TaskResult } from "../firebase";
import { nynorskError, randomHandle, useAuth } from "../util";
import { registerWithUsername, signInWithUsername } from "../accounts";
import SettingsPanel from "../components/SettingsPanel";
import HistoryPanel from "../components/HistoryPanel";
import LoadingScreen from "../components/LoadingScreen";
import { pointsByPlayer } from "../scoring";

interface OwnedGame {
  handle: string;
  ownerId: string;
  title?: string;
  createdAt?: number;
  phase?: "lobby" | "active" | "ended";
}

export default function Home() {
  const user = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [games, setGames] = useState<Record<string, OwnedGame>>({});
  const [gamesOwnerId, setGamesOwnerId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<Record<string, GameHistoryEntry>>({});
  const [deleteError, setDeleteError] = useState("");
  const [endingGame, setEndingGame] = useState(false);

  useEffect(() => {
    setSettingsOpen(false);
    setHistoryOpen(false);
  }, [user?.uid]);

  useEffect(() => {
    if (!user) {
      setGames({});
      setGamesOwnerId(null);
      return;
    }
    setGamesOwnerId(null);
    return onValue(ref(db, "games"), snapshot => {
      setGames(snapshot.val() || {});
      setGamesOwnerId(user.uid);
    });
  }, [user]);

  useEffect(() => {
    if (!user) {
      setProfileName("");
      setHistory({});
      return;
    }
    return onValue(ref(db, `profiles/${user.uid}`), snapshot => {
      const profile = snapshot.val();
      setProfileName(profile?.username || user.displayName || user.email?.split("@")[0] || "Profil");
      setHistory(profile?.history || {});
    });
  }, [user]);

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (mode === "register" && password !== confirmPassword) {
      setErr("Passorda er ikkje like.");
      return;
    }
    try {
      if (mode === "login") await signInWithUsername(username, password);
      else await registerWithUsername(username, password);
    } catch (reason) {
      setErr(nynorskError(reason, "Kunne ikkje logge inn. Prøv igjen."));
    }
  }

  async function deleteGame(id: string, game: OwnedGame) {
    if (!user) return;
    if (!window.confirm(`Vil du sletta «${game.title || game.handle}»? Dette kan ikkje angrast.`)) return;
    setDeleteError("");
    try {
      await update(ref(db), {
        [`hostQuestionImages/${user.uid}/${id}`]: null,
        [`handles/${game.handle}`]: null,
        [`games/${id}`]: null
      });
    } catch {
      setDeleteError("Spelet kunne ikkje slettast. Prøv igjen.");
    }
  }

  async function endGame(id: string) {
    if (!user || endingGame) return;
    setDeleteError("");
    setEndingGame(true);
    try {
      const gameSnapshot = await get(ref(db, `games/${id}`));
      const game = gameSnapshot.val() as GameMeta | null;
      if (!game || game.ownerId !== user.uid || game.phase !== "active" || !game.handle) {
        throw new Error("Spelet er ikkje aktivt lenger.");
      }
      const oldHandle = game.handle;
      let nextHandle = randomHandle();
      while ((await get(ref(db, `handles/${nextHandle}`))).exists()) nextHandle = randomHandle();

      const [playersSnapshot, resultsSnapshot] = await Promise.all([
        get(ref(db, `games/${id}/players`)),
        get(ref(db, `games/${id}/taskResults`))
      ]);
      const currentPlayers = (playersSnapshot.val() || {}) as Record<string, PlayerEntry>;
      const currentResults = (resultsSnapshot.val() || {}) as Record<string, Record<string, TaskResult>>;
      const validPlayers = Object.entries(currentPlayers).filter(([, player]) => typeof player?.name === "string" && typeof player.device === "string");
      const pointsByPlayerMap = pointsByPlayer(currentResults);
      const scoreboard = validPlayers
        .map(([playerKey, player]) => ({ name: player.name, score: pointsByPlayerMap.get(playerKey) || 0 }))
        .sort((first, second) => second.score - first.score);
      const historyId = game.historyId || push(ref(db, `profiles/${user.uid}/history`)).key;
      if (!historyId) throw new Error("Klarte ikkje å lage historikk-ID.");
      await set(ref(db, `profiles/${user.uid}/history/${historyId}`), {
        title: game.title || `Spel ${oldHandle}`,
        endedAt: Date.now(),
        participantCount: validPlayers.length,
        scoreboard
      });

      await update(ref(db, `games/${id}`), {
        phase: "lobby",
        handle: nextHandle,
        historyId: null,
        questionNo: 0,
        activeQuestionNo: null,
        activeQuestionKey: null,
        activeQuestionAttempt: null,
        countdown: null,
        activeQuestionStatus: null,
        activeQuestionType: null,
        pausedRemainingMs: null,
        endsAt: null,
        answer: null,
        completedQuestions: null,
        taskResults: null,
        buzzes: null,
        finishes: null,
        finishOrder: null
      });
      await set(ref(db, `handles/${nextHandle}`), { gameId: id, ownerId: user.uid });
      await remove(ref(db, `handles/${oldHandle}`));
      await remove(ref(db, `games/${id}/players`));
      await remove(ref(db, `games/${id}/playerUids`));
    } catch (reason) {
      setDeleteError(nynorskError(reason, "Klarte ikkje å avslutte spelet."));
    } finally {
      setEndingGame(false);
    }
  }

  if (endingGame || user === undefined || (user && gamesOwnerId !== user.uid)) return <LoadingScreen />;

  const pageStyle: React.CSSProperties = { minHeight: "100vh", background: "#f2f4ef", color: "#202b27", fontFamily: "system-ui, sans-serif" };
  const inputStyle: React.CSSProperties = { boxSizing: "border-box", width: "100%", padding: 12, marginTop: 6, border: "1px solid #b9c3bc", borderRadius: 4, fontSize: 16 };
  const primaryButton: React.CSSProperties = { padding: "12px 18px", border: 0, borderRadius: 4, background: "#155b4c", color: "#fff", cursor: "pointer", fontSize: 16, fontWeight: 600 };
  const ownedGames = user ? Object.entries(games)
    .filter(([, game]) => game.ownerId === user.uid)
    .sort(([, a], [, b]) => (b.createdAt || 0) - (a.createdAt || 0)) : [];

  return (
    <div className={`home-page festive-page${user ? "" : " home-page--guest"}`} style={pageStyle}>
      {!user ? (
        <form className="auth-form" onSubmit={submitAuth} style={{ boxSizing: "border-box", width: "min(100% - 32px, 400px)", margin: "10vh auto", padding: 28, background: "#fff", borderTop: "5px solid #155b4c", boxShadow: "0 12px 35px rgba(28,45,38,.1)" }}>
          <p className="auth-brand">Høveleg<br />Gissing<span>.</span></p>
          <h1 style={{ margin: "0 0 24px" }}>{mode === "login" ? "Logg inn" : "Opprett profil"}</h1>
          <label htmlFor="username">Profilnamn</label>
          <input id="username" style={inputStyle} autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required maxLength={254} />
          {mode === "register" && <p style={{ margin: "6px 0 14px", color: "#67756d", fontSize: 13 }}>3–24 teikn</p>}
          <label htmlFor="password" style={{ display: "block", marginTop: 16 }}>Passord</label>
          <input id="password" style={inputStyle} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={event => setPassword(event.target.value)} required />
          {mode === "register" && <>
            <label htmlFor="confirm-password" style={{ display: "block", marginTop: 16 }}>Stadfest passord</label>
            <input id="confirm-password" style={inputStyle} type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required />
          </>}
          {err && <p role="alert" style={{ color: "#a8342c", fontSize: 14 }}>{err}</p>}
          <button type="submit" style={{ ...primaryButton, width: "100%", marginTop: 20 }}>{mode === "login" ? "Logg inn" : "Lag profil"}</button>
          <button type="button" onClick={() => { setErr(""); setMode(mode === "login" ? "register" : "login"); }} style={{ display: "block", margin: "16px auto 0", border: 0, background: "transparent", color: "#155b4c", textDecoration: "underline", cursor: "pointer" }}>
            {mode === "login" ? "Ny her? Registrer deg" : "Har konto? Logg inn"}
          </button>
        </form>
      ) : (
        <main className="home-content" style={{ width: "min(100% - 40px, 850px)", minHeight: "100vh", boxSizing: "border-box", margin: "0 auto", display: "flex", flexDirection: "column", padding: "28px 0" }}>
          <header className="home-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, paddingBottom: 22, borderBottom: "1px solid #cbd2ca" }}>
            <div>
              <p className="festive-eyebrow">Høveleg Gissing</p>
              <h1 style={{ margin: "5px 0 0", fontSize: 25 }}>Hei, {profileName}</h1>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setHistoryOpen(true)} style={{ padding: "9px 12px", border: "1px solid #aeb9b0", borderRadius: 4, background: "#fff", cursor: "pointer" }}>Historie</button>
              <button type="button" onClick={() => setSettingsOpen(true)} style={{ padding: "9px 12px", border: "1px solid #aeb9b0", borderRadius: 4, background: "#fff", cursor: "pointer" }}>Innstillingar</button>
            </div>
          </header>

          <section style={{ padding: "24px 0 32px", borderBottom: "1px solid #cbd2ca" }}>
            <button type="button" style={primaryButton} onClick={() => nav("/new")}>Opprett nytt spel</button>
          </section>

          <section style={{ flex: 1, paddingTop: 28 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Spela dine spel</h2>
            <p style={{ margin: "0 0 18px", color: "#67756d" }}>{ownedGames.length} spel</p>
            {deleteError && <p role="alert" style={{ color: "#a8342c" }}>{deleteError}</p>}
            {ownedGames.length === 0 ? <p style={{ padding: "20px 0", color: "#67756d" }}>Du har ikkje oppretta nokon spel enno.</p> : (
              <div>
                {ownedGames.map(([id, game]) => (
                  <article key={id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", padding: "18px 0", borderTop: "1px solid #d6dbd5" }}>
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ margin: 0, overflowWrap: "anywhere", fontSize: 17 }}>{game.title || `Spel ${game.handle}`}</h3>
                      <p style={{ margin: "5px 0 0", color: "#67756d", fontSize: 13 }}>/{game.handle}</p>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" onClick={() => nav(`/g/${game.handle}`)} style={{ ...primaryButton, padding: "9px 14px" }}>Opne</button>
                      {game.phase === "active" && <button type="button" onClick={() => endGame(id)} style={{ padding: "9px 14px", border: "1px solid #a8342c", borderRadius: 4, background: "transparent", color: "#a8342c", cursor: "pointer" }}>Avslutt</button>}
                      {game.phase !== "active" && <button type="button" onClick={() => nav(`/g/${game.handle}/edit`)} style={{ padding: "9px 14px", border: "1px solid #155b4c", borderRadius: 4, background: "transparent", color: "#155b4c", cursor: "pointer" }}>Rediger</button>}
                      {game.phase !== "active" && <button type="button" onClick={() => deleteGame(id, game)} style={{ padding: "9px 14px", border: "1px solid #a8342c", borderRadius: 4, background: "transparent", color: "#a8342c", cursor: "pointer" }}>Slett</button>}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </main>
      )}
      {user && settingsOpen && <SettingsPanel user={user as User} currentName={profileName} onNameUpdated={setProfileName} onClose={() => setSettingsOpen(false)} />}
      {user && historyOpen && <HistoryPanel
        history={history}
        onClose={() => setHistoryOpen(false)}
        onDelete={id => remove(ref(db, `profiles/${user.uid}/history/${id}`))}
      />}
    </div>
  );
}

