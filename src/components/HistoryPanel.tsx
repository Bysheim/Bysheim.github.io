import { useState } from "react";
import type { GameHistoryEntry } from "../firebase";

export default function HistoryPanel({ history, onClose, onDelete }: {
  history: Record<string, GameHistoryEntry>;
  onClose: () => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState<GameHistoryEntry | null>(null);
  const [error, setError] = useState("");
  const games = Object.entries(history).sort(([, a], [, b]) => b.endedAt - a.endedAt);
  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const months = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    return `${date.getDate()}. ${months[date.getMonth()]} ${date.getFullYear()} kl. ${hour}:${minute}`;
  };
  const button: React.CSSProperties = { padding: "10px 12px", border: "1px solid #155b4c", borderRadius: 4, background: "#fff", color: "#155b4c", cursor: "pointer" };

  async function deleteGame(id: string, title: string) {
    if (!window.confirm(`Vil du sletta «${title}» frå historikken?`)) return;
    setError("");
    try {
      await onDelete(id);
    } catch {
      setError("Klarte ikkje å slette spelet frå historikken.");
    }
  }

  return (
    <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 5, display: "grid", placeItems: "center", padding: 16, background: "rgba(18,30,26,.48)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="history-title" style={{ boxSizing: "border-box", width: "min(100%, 520px)", maxHeight: "85vh", overflowY: "auto", padding: 22, background: "#fff", borderRadius: 6, boxShadow: "0 20px 60px rgba(0,0,0,.2)" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
          {selected ? <button type="button" onClick={() => setSelected(null)} style={button}>Tilbake</button> : <span />}
          <h2 id="history-title" style={{ margin: 0 }}>{selected ? selected.title : "Historie"}</h2>
          <button type="button" onClick={onClose} style={button}>Lukk</button>
        </header>

        {selected ? (
          <>
            <p style={{ margin: "0 0 4px", color: "#637068" }}>{formatDate(selected.endedAt)}</p>
            <p style={{ margin: "0 0 16px", color: "#637068" }}>{selected.participantCount} deltakarar</p>
            <h3 style={{ margin: "0 0 8px" }}>Poengtavle</h3>
            {selected.scoreboard.map((player, index) => (
              <div key={`${player.name}-${index}`} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "11px 0", borderTop: "1px solid #e1e5e0" }}>
                <span>{index + 1}. {player.name}</span>
                <strong>{player.score} poeng</strong>
              </div>
            ))}
            {selected.scoreboard.length === 0 && <p>Ingen deltakarar i spelet.</p>}
          </>
        ) : games.length ? (
          <div>
            {error && <p role="alert" style={{ color: "#a8342c" }}>{error}</p>}
            {games.map(([id, game]) => (
              <article key={id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderTop: "1px solid #e1e5e0" }}>
                <button type="button" onClick={() => setSelected(game)} style={{ flex: 1, minWidth: 0, padding: 0, border: 0, background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                  <strong style={{ display: "block" }}>{game.title}</strong>
                  <span style={{ display: "block", marginTop: 4, color: "#637068", fontSize: 13 }}>{formatDate(game.endedAt)} · {game.participantCount} deltakarar</span>
                </button>
                <button type="button" onClick={() => deleteGame(id, game.title)} style={{ ...button, flex: "0 0 auto", borderColor: "#a8342c", color: "#a8342c" }}>Slett</button>
              </article>
            ))}
          </div>
        ) : <p style={{ color: "#637068" }}>Ingen spel i historikken enno.</p>}
      </section>
    </div>
  );
}