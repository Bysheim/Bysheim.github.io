import { useServerNow, fmt } from "../util";

export default function Timer({ endsAt, size = "big" }: { endsAt?: number; size?: "big" | "small" }) {
  const now = useServerNow();
  const left = endsAt ? endsAt - now : 0;
  return (
    <div className={`timer ${size}`} style={size === "big"
      ? { fontSize: 72, fontWeight: 800, lineHeight: 1 }
      : { fontSize: 28, fontWeight: 700 }}>
      {fmt(left)}
    </div>
  );
}

