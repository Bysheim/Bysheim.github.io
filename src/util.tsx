import { useEffect, useRef, useState } from "react";
import { db, ref, onValue, onAuthStateChanged, auth } from "./firebase";
import type { DataSnapshot, User } from "./firebase";

// --- localStorage-hjelparar ---
export const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
export const lsDel = (k: string) => { try { localStorage.removeItem(k); } catch {} };

export function nynorskError(error: unknown, fallback: string): string {
  if (error instanceof Error && !("code" in error)) return error.message;
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const messages: Record<string, string> = {
    "auth/email-already-in-use": "Dette profilnamnet er allereie i bruk.",
    "auth/invalid-email": "Profilnamnet er ugyldig.",
    "auth/weak-password": "Passordet vart avvist. Prøv eit anna passord.",
    "auth/invalid-credential": "Feil profilnamn eller passord.",
    "auth/wrong-password": "Feil profilnamn eller passord.",
    "auth/user-not-found": "Feil profilnamn eller passord.",
    "auth/too-many-requests": "For mange forsøk. Vent litt og prøv igjen.",
    "auth/network-request-failed": "Fekk ikkje kontakt med tenesta. Kontroller nettverket.",
    "auth/operation-not-allowed": "Denne innloggingsmåten er ikkje slått på.",
    "database/permission-denied": "Du har ikkje løyve til å utføre denne handlinga.",
    "PERMISSION_DENIED": "Du har ikkje løyve til å utføre denne handlinga."
  };
  return messages[code] || fallback;
}

export function getDeviceId(): string {
  let id = lsGet("hg_device");
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    lsSet("hg_device", id);
  }
  return id;
}

// --- Namn -> gyldig RTDB-nøkkel ---
export const nameKey = (name: string) =>
  name.toLowerCase().replace(/[.$#[\]/]/g, "").trim();

// --- Tilfeldig URL-handle ---
export function randomHandle(len = 8): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// --- Fisher-Yates-stokking ---
export function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// --- Servertid: estimert "no" basert på .info/serverTimeOffset ---
export function useServerNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  const offsetRef = useRef<number | null>(null);
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const off = onValue(ref(db, ".info/serverTimeOffset"), snapshot => {
      const offset = snapshot.val();
      if (typeof offset !== "number") return;
      offsetRef.current = offset;
      setNow(Date.now() + offset);
      if (!interval) interval = setInterval(() => {
        if (offsetRef.current !== null) setNow(Date.now() + offsetRef.current);
      }, 250);
    });
    return () => {
      off();
      if (interval) clearInterval(interval);
    };
  }, []);
  return now;
}

// --- Auth-hook ---
export function useAuth(): User | null | undefined {
  const [u, setU] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, u => setU(u)), []);
  return u;
}


// --- generisk snap-hook: gir verdi frå ein DB-ref live ---
export function useDb<T>(path: string | null): T | undefined {
  const [val, setVal] = useState<T | undefined>(undefined);
  useEffect(() => {
    if (!path) return;
    const unsub = onValue(ref(db, path), (s: DataSnapshot) => setVal(s.val()), () => setVal(undefined));
    return unsub;
  }, [path]);
  return val;
}

// --- QR-kode-URL (samme teneste som før) ---
export const qrUrl = (data: string) =>
  "https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=" + encodeURIComponent(data);

// --- fmt sekunder -> mm:ss ---
export const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

