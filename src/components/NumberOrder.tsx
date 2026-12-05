import { useEffect, useRef, useState } from "react";

export default function NumberOrder({ values, onChange, disabled = false, label }: {
  values: number[];
  onChange: (values: number[]) => void;
  disabled?: boolean;
  label: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ id: number; value: number } | null>(null);
  const previewOrderRef = useRef<number[] | null>(null);
  const suppressClickRef = useRef(false);
  const [selectedValue, setSelectedValue] = useState<number | null>(null);
  const [draggingValue, setDraggingValue] = useState<number | null>(null);
  const [previewOrder, setPreviewOrder] = useState<number[] | null>(null);

  useEffect(() => {
    if (selectedValue !== null && !values.includes(selectedValue)) setSelectedValue(null);
  }, [selectedValue, values]);

  function moveValue(value: number, targetValue: number) {
    const from = values.indexOf(value);
    const to = values.indexOf(targetValue);
    if (from < 0 || to < 0 || from === to) return false;
    const next = [...values];
    next.splice(from, 1);
    next.splice(to, 0, value);
    onChange(next);
    setSelectedValue(null);
    return true;
  }

  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>, value: number) {
    if (disabled) return;
    pointerRef.current = { id: event.pointerId, value };
    previewOrderRef.current = [...values];
    setPreviewOrder([...values]);
    setDraggingValue(value);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resolveDrop(clientX: number, clientY: number, draggedValue: number, order: number[], allowOutside = false) {
    const row = rowRef.current;
    if (!row) return null;
    const rowRect = row.getBoundingClientRect();
    if (!allowOutside && (clientX < rowRect.left || clientX > rowRect.right || clientY < rowRect.top || clientY > rowRect.bottom)) return null;

    const from = order.indexOf(draggedValue);
    const hit = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-order-value]");
    const hitValue = Number(hit?.dataset.orderValue);
    if (hit && hitValue === draggedValue) return null;

    const candidates = Array.from(row.querySelectorAll<HTMLElement>("[data-order-value]"))
      .filter(card => Number(card.dataset.orderValue) !== draggedValue);
    const target = hit && candidates.includes(hit)
      ? hit
      : candidates
        .map(card => {
          const rect = card.getBoundingClientRect();
          const dx = Math.max(rect.left - clientX, 0, clientX - rect.right);
          const dy = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
          return { card, distance: dx * dx + dy * dy };
        })
        .sort((a, b) => a.distance - b.distance)[0]?.card;
    if (!target) return null;

    const targetValue = Number(target.dataset.orderValue);
    const targetIndex = order.indexOf(targetValue);
    const rect = target.getBoundingClientRect();
    const insertAfter = clientX >= rect.left + rect.width / 2;
    const rawIndex = targetIndex + (insertAfter ? 1 : 0);
    return Math.max(0, Math.min(order.length - 1, rawIndex > from ? rawIndex - 1 : rawIndex));
  }

  function movePreview(clientX: number, clientY: number, draggedValue: number, allowOutside = false) {
    const current = previewOrderRef.current || values;
    const targetIndex = resolveDrop(clientX, clientY, draggedValue, current, allowOutside);
    if (targetIndex === null) return;
    const from = current.indexOf(draggedValue);
    if (from < 0 || targetIndex === from) return;
    const next = [...current];
    next.splice(from, 1);
    next.splice(targetIndex, 0, draggedValue);
    previewOrderRef.current = next;
    setPreviewOrder(next);
  }

  function onPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    movePreview(event.clientX, event.clientY, pointer.value, true);
  }

  function onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    movePreview(event.clientX, event.clientY, pointer.value);
    pointerRef.current = null;
    setDraggingValue(null);
    const next = previewOrderRef.current;
    previewOrderRef.current = null;
    setPreviewOrder(null);
    if (next && next.some((value, index) => value !== values[index])) {
      onChange(next);
      setSelectedValue(null);
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    }
  }

  function onCardClick(value: number) {
    if (suppressClickRef.current || disabled) return;
    if (selectedValue === null) {
      setSelectedValue(value);
      return;
    }
    if (selectedValue === value) {
      setSelectedValue(null);
      return;
    }
    moveValue(selectedValue, value);
  }

  function onCardKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, value: number) {
    if (disabled || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    const index = values.indexOf(value);
    const targetIndex = index + (event.key === "ArrowLeft" ? -1 : 1);
    if (targetIndex < 0 || targetIndex >= values.length) return;
    event.preventDefault();
    moveValue(value, values[targetIndex]);
    requestAnimationFrame(() => rowRef.current?.querySelector<HTMLButtonElement>(`[data-order-value="${value}"]`)?.focus());
  }

  return (
    <div
      ref={rowRef}
      aria-label={label}
      style={{ position: "relative", display: "flex", flexWrap: "wrap", gap: 8, touchAction: "pan-y" }}
    >
      {(previewOrder || values).map((value, index) => (
        <button
            key={`${value}-${index}`}
            type="button"
            data-order-value={value}
            aria-label={`${label}, plass ${index + 1}, tal ${value}`}
            aria-pressed={selectedValue === value}
            disabled={disabled}
            onPointerDown={event => onPointerDown(event, value)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { pointerRef.current = null; previewOrderRef.current = null; setDraggingValue(null); setPreviewOrder(null); }}
            onClick={() => onCardClick(value)}
            onKeyDown={event => onCardKeyDown(event, value)}
            style={{
              width: 54,
              height: 54,
              flex: "0 0 54px",
              display: "grid",
              placeItems: "center",
              border: draggingValue === value || selectedValue === value ? "3px solid #155b4c" : "1px solid #155b4c",
              borderRadius: 6,
              background: draggingValue === value ? "#a9d1bb" : selectedValue === value ? "#d8ebe4" : "#fff",
              color: "#155b4c",
              fontSize: 22,
              fontWeight: 700,
              cursor: disabled ? "default" : draggingValue === value ? "grabbing" : "grab",
              opacity: 1,
              transform: draggingValue === value ? "scale(1.06)" : undefined,
              zIndex: draggingValue === value ? 2 : 0,
              touchAction: "none",
              userSelect: "none"
            }}
          >{value}</button>
      ))}
    </div>
  );
}
