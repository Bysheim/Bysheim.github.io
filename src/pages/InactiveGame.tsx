import { Link } from "react-router-dom";

export default function InactiveGame({ player = false }: { player?: boolean }) {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", boxSizing: "border-box", padding: 20, background: "#f2f4ef", color: "#202b27", fontFamily: "system-ui, sans-serif" }}>
      <section className="festive-panel" style={{ width: "min(100%, 440px)", padding: 28, borderRadius: 6, background: "#fff", boxShadow: "0 8px 28px rgba(28,45,38,.1)", textAlign: "center" }}>
        <p className="festive-eyebrow">Høveleg Gissing</p>
        <h1 style={{ marginTop: 0 }}>{player ? "Spelet er avslutta" : "Dette er ikkje eit aktivt spel"}</h1>
        {!player && <Link to="/" style={{ display: "inline-block", marginTop: 8, padding: "11px 16px", borderRadius: 4, background: "#155b4c", color: "#fff", fontWeight: 600, textDecoration: "none" }}>
          Start eit nytt spel
        </Link>}
        <p style={{ margin: "18px 0 0", color: "#637068" }}>{player ? "Skann QR-koden frå verten for å bli med i eit nytt spel." : "eller skann QR-koden frå verten for å delta"}</p>
      </section>
    </main>
  );
}