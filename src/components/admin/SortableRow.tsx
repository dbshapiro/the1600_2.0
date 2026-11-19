"use client";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

/** Pointer (mouse/touch, after 5px of movement so clicks still work) + keyboard sensors. */
export function useDragSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

/**
 * One draggable row. Only the ⋮⋮ handle starts a drag, so inputs and buttons
 * inside the row stay clickable.
 */
export function SortableRow({
  id,
  children,
  className = "",
}: {
  id: string;
  children: (handle: React.ReactNode) => React.ReactNode;
  className?: string;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label="Drag to reorder"
      className="cursor-grab touch-none select-none px-1 text-neutral-400 hover:text-neutral-700 active:cursor-grabbing"
    >
      ⋮⋮
    </button>
  );
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${className} ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      {children(handle)}
    </div>
  );
}
