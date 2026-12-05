import { useServerNow, fmt } from "../util";

export default function Timer({ endsAt, remainingMs, size = "big" }: { endsAt?: number; remainingMs?: number; size?: "big" | "small" }) {
  const now = useServerNow();
  const left = remainingMs !== undefined ? remainingMs : endsAt && now !== null ? endsAt - now : null;
  return (
    <div className={`timer ${size}`} style={size === "big"
      ? { fontSize: 72, fontWeight: 800, lineHeight: 1 }
      : { fontSize: 28, fontWeight: 700 }}>
      {left === null ? "…" : fmt(left)}
    </div>
  );
}

