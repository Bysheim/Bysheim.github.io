import { useState } from "react";
import { signOut } from "../firebase";
import { auth } from "../firebase";
import { updateAccountPassword, updateUsername } from "../accounts";
import type { User } from "../firebase";
import { nynorskError } from "../util";

export default function SettingsPanel({ user, currentName, onNameUpdated, onClose }: {
  user: User;
  currentName: string;
  onNameUpdated: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(currentName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function saveName() {
    setError("");
    setMessage("");
    setSaving(true);
    try {
      await updateUsername(user, name);
      onNameUpdated(name.trim());
      setMessage("Profilnamnet er oppdatert.");
    } catch (reason) {
      setError(nynorskError(reason, "Kunne ikkje oppdatere profilnamnet. Prøv igjen."));
    } finally {
      setSaving(false);
    }
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (newPassword !== confirmPassword) {
      setError("Dei nye passorda er ikkje like.");
      return;
    }
    setSaving(true);
    try {
      await updateAccountPassword(user, currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage("Passordet er oppdatert.");
    } catch (reason) {
      setError(nynorskError(reason, "Kunne ikkje oppdatere passordet. Prøv igjen."));
    } finally {
      setSaving(false);
    }
  }

  const inputStyle: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: 11, border: "1px solid #c8c8c2", borderRadius: 4, marginTop: 6 };
  const buttonStyle: React.CSSProperties = { border: 0, borderRadius: 4, padding: "10px 14px", background: "#155b4c", color: "white", cursor: "pointer" };

  return (
    <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 5, display: "grid", placeItems: "center", padding: 16, background: "rgba(18, 30, 26, .48)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="settings-title" style={{ boxSizing: "border-box", width: "min(100%, 440px)", maxHeight: "90vh", overflowY: "auto", background: "#fff", padding: 24, borderRadius: 6, boxShadow: "0 20px 60px rgba(0,0,0,.2)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h2 id="settings-title" style={{ margin: 0 }}>Innstillingar</h2>
          <button type="button" aria-label="Lukk innstillingar" onClick={onClose} style={{ border: 0, background: "transparent", cursor: "pointer" }}>Lukk</button>
        </div>

        <div style={{ marginTop: 20 }}>
          <label htmlFor="profile-name">Profilnamn</label>
          <input id="profile-name" style={inputStyle} value={name} onChange={event => setName(event.target.value)} maxLength={24} autoComplete="username" />
          <p style={{ margin: "6px 0 10px", color: "#676b67", fontSize: 13 }}>3–24 teikn</p>
          <button type="button" style={buttonStyle} onClick={saveName} disabled={saving}>Lagre namn</button>
        </div>

        <form onSubmit={savePassword} style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid #e4e5e0" }}>
          <h3 style={{ margin: "0 0 12px" }}>Endre passord</h3>
          <label htmlFor="current-password" style={{ display: "block", marginTop: 12 }}>Noverande passord</label>
          <input id="current-password" style={inputStyle} type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} autoComplete="current-password" required />
          <label htmlFor="new-password" style={{ display: "block", marginTop: 12 }}>Nytt passord</label>
          <input id="new-password" style={inputStyle} type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" required />
          <label htmlFor="confirm-password" style={{ display: "block", marginTop: 12 }}>Stadfest nytt passord</label>
          <input id="confirm-password" style={inputStyle} type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" required />
          <button type="submit" style={{ ...buttonStyle, marginTop: 14 }} disabled={saving}>Oppdater passord</button>
        </form>

        {error && <p role="alert" style={{ color: "#a8342c", marginBottom: 0 }}>{error}</p>}
        {message && <p role="status" style={{ color: "#155b4c", marginBottom: 0 }}>{message}</p>}
        <button type="button" onClick={() => signOut(auth)} style={{ width: "100%", marginTop: 24, padding: 11, border: "1px solid #a8342c", borderRadius: 4, background: "white", color: "#a8342c", cursor: "pointer" }}>Logg ut</button>
      </section>
    </div>
  );
}