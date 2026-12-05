import { useRef, useState } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors
} from "@dnd-kit/core";
import type { DragCancelEvent, DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

function SortableNumberCard({ value, label, selected, dragging, disabled, onClick, onKeyDown }: {
  value: number;
  label: string;
  selected: boolean;
  dragging: boolean;
  disabled: boolean;
  onClick: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(value), disabled });

  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      data-order-value={value}
      aria-label={label}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      onKeyDown={onKeyDown}
      style={{
        width: 54,
        height: 54,
        flex: "0 0 54px",
        display: "grid",
        placeItems: "center",
        border: dragging || selected ? "3px solid #155b4c" : "1px solid #155b4c",
        borderRadius: 6,
        background: dragging ? "#a9d1bb" : selected ? "#d8ebe4" : "#fff",
        color: "#155b4c",
        fontSize: 22,
        fontWeight: 700,
        cursor: disabled ? "default" : dragging ? "grabbing" : "grab",
        touchAction: "none",
        userSelect: "none",
        transform: CSS.Transform.toString(transform),
        transition
      }}
    >{value}</button>
  );
}

function releaseInsideRow(event: DragEndEvent, row: HTMLDivElement | null) {
  if (!row) return false;
  const activator = event.activatorEvent as MouseEvent | TouchEvent;
  const touch = "changedTouches" in activator ? activator.changedTouches[0] : undefined;
  const startX = touch?.clientX ?? ("clientX" in activator ? activator.clientX : undefined);
  const startY = touch?.clientY ?? ("clientY" in activator ? activator.clientY : undefined);
  if (typeof startX !== "number" || typeof startY !== "number") return Boolean(event.over);

  const x = startX + event.delta.x;
  const y = startY + event.delta.y;
  const bounds = row.getBoundingClientRect();
  return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

export default function NumberOrder({ values, onChange, disabled = false, label }: {
  values: number[];
  onChange: (values: number[]) => void;
  disabled?: boolean;
  label: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const [selectedValue, setSelectedValue] = useState<number | null>(null);
  const [draggingValue, setDraggingValue] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  function moveValue(value: number, targetValue: number) {
    const from = values.indexOf(value);
    const to = values.indexOf(targetValue);
    if (from < 0 || to < 0 || from === to) return;
    onChange(arrayMove(values, from, to));
    setSelectedValue(null);
  }

  function onDragStart(event: DragStartEvent) {
    setDraggingValue(Number(event.active.id));
    setSelectedValue(null);
  }

  function onDragEnd(event: DragEndEvent) {
    const draggedValue = Number(event.active.id);
    setDraggingValue(null);
    if (!event.over || !releaseInsideRow(event, rowRef.current)) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      return;
    }

    const from = values.indexOf(draggedValue);
    const to = values.indexOf(Number(event.over.id));
    if (from !== -1 && to !== -1 && from !== to) {
      onChange(arrayMove(values, from, to));
      setSelectedValue(null);
    }
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);
  }

  function onDragCancel(_event: DragCancelEvent) {
    setDraggingValue(null);
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);
  }

  function onCardClick(value: number) {
    if (suppressClickRef.current || disabled || draggingValue !== null) return;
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
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <div
        ref={rowRef}
        aria-label={label}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, touchAction: "pan-y" }}
      >
        <SortableContext items={values.map(String)} strategy={rectSortingStrategy}>
          {values.map((value, index) => (
            <SortableNumberCard
              key={value}
              value={value}
              label={`${label}, plass ${index + 1}, tal ${value}`}
              selected={selectedValue === value}
              dragging={draggingValue === value}
              disabled={disabled}
              onClick={() => onCardClick(value)}
              onKeyDown={event => onCardKeyDown(event, value)}
            />
          ))}
        </SortableContext>
      </div>
    </DndContext>
  );
}
