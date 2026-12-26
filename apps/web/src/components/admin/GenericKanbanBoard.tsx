"use client";

import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  Modifier,
  pointerWithin,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS, getEventCoordinates } from "@dnd-kit/utilities";
import React, { useEffect, useMemo, useState } from "react";
import { ChevronUp, X } from "lucide-react";
import { KanbanColumn } from "@/lib/kanban-config";

// Base interface for kanban items
export interface KanbanItem {
  _id: string;
  title: string;
  description: string;
  upvotes: number;
  status: string;
  _creationTime?: number;
}

interface GenericKanbanBoardProps<TItem extends KanbanItem> {
  /** undefined, solange geladen wird */
  items: TItem[] | undefined;
  columns: readonly KanbanColumn[];
  onStatusChange: (itemId: string, newStatus: string) => void;
  renderCardContent?: (item: TItem) => React.ReactNode;
  renderDetailContent?: (item: TItem) => React.ReactNode;
}

function DefaultCardContent<TItem extends KanbanItem>({ item }: { item: TItem }) {
  const dateStr = item._creationTime
    ? new Date(item._creationTime).toLocaleDateString(undefined, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : null;

  return (
    <>
      <h3 className="font-semibold leading-snug text-primary [overflow-wrap:anywhere]">{item.title}</h3>
      {item.description && (
        <p className="mt-1 line-clamp-2 text-sm text-secondary [overflow-wrap:anywhere]">{item.description}</p>
      )}
      <div className="mt-3 flex items-center gap-3 text-xs text-secondary">
        <span className="flex items-center gap-1 font-semibold text-primary" title="Upvotes">
          <ChevronUp size={14} className="text-accent" />
          {item.upvotes}
        </span>
        {dateStr && <span>{dateStr}</span>}
      </div>
    </>
  );
}

function ItemCard<TItem extends KanbanItem>({
  item,
  isOverlay = false,
  renderCardContent,
  onExpand,
}: {
  item: TItem;
  isOverlay?: boolean;
  renderCardContent?: (item: TItem) => React.ReactNode;
  onExpand?: (item: TItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item._id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const content = renderCardContent ? (
    renderCardContent(item)
  ) : (
    <DefaultCardContent item={item} />
  );

  // For overlay, we render a "static" card without sortable behavior
  if (isOverlay) {
    return (
      <div className="rounded-xl border border-accent bg-surface2 p-4 shadow-2xl">
        {content}
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      // Nach einem Drag unterdrückt dnd-kit den Klick selbst
      onClick={() => onExpand?.(item)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onExpand?.(item);
      }}
      className="cursor-pointer select-none rounded-xl border border-border bg-surface p-4 transition-colors hover:border-accent/60 focus-visible:border-accent focus-visible:outline-none"
    >
      {content}
    </div>
  );
}

function KanbanDetailDialog<TItem extends KanbanItem>({
  item,
  columns,
  onClose,
  onStatusChange,
  renderDetailContent,
}: {
  item: TItem;
  columns: readonly KanbanColumn[];
  onClose: () => void;
  onStatusChange: (itemId: string, newStatus: string) => void;
  renderDetailContent?: (item: TItem) => React.ReactNode;
}) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const column = columns.find((col) => col.id === item.status);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Dialog */}
      <div className="relative w-full max-w-2xl max-h-[90dvh] overflow-y-auto bg-surface rounded-2xl border border-border shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 sm:py-5 border-b border-border sticky top-0 bg-surface z-10">
          <h2 className="text-lg font-bold text-primary">{item.title}</h2>
          <button
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 rounded-lg text-secondary hover:text-primary hover:bg-surface2 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-4 sm:px-6 py-6 space-y-4">
          <label className="flex items-center gap-3 text-sm text-secondary">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${column?.dot ?? "bg-secondary"}`} />
            <span className="sr-only">Status</span>
            <select
              value={item.status}
              onChange={(e) => onStatusChange(item._id, e.target.value)}
              className="rounded-xl border border-border bg-surface2 px-3 py-2 text-sm font-semibold text-primary focus:border-accent focus:outline-none"
            >
              {columns.map((col) => (
                <option key={col.id} value={col.id} className="bg-surface text-primary">
                  {col.title}
                </option>
              ))}
            </select>
          </label>

          {renderDetailContent ? (
            renderDetailContent(item)
          ) : (
            <>
              <p className="leading-relaxed text-primary whitespace-pre-wrap [overflow-wrap:anywhere]">
                {item.description || "Keine Beschreibung vorhanden."}
              </p>
              <div className="flex justify-between items-center pt-4 text-xs text-secondary border-t border-border/50">
                <span>
                  {item.upvotes} {item.upvotes === 1 ? "Upvote" : "Upvotes"}
                </span>
                {item._creationTime && (
                  <span>
                    Erstellt am:{" "}
                    {new Date(item._creationTime).toLocaleString(undefined, {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Column<TItem extends KanbanItem>({
  column,
  items,
  visibleOnMobile,
  renderCardContent,
  onExpand,
}: {
  column: KanbanColumn;
  items: TItem[];
  visibleOnMobile: boolean;
  renderCardContent?: (item: TItem) => React.ReactNode;
  onExpand?: (item: TItem) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });

  return (
    <section
      ref={setNodeRef}
      aria-label={column.title}
      className={`min-w-0 rounded-2xl transition-colors md:block md:min-h-[240px] md:p-3 ${
        visibleOnMobile ? "" : "hidden"
      } ${isOver ? "bg-accent/10" : "md:bg-surface2/20"}`}
    >
      <h2 className="mb-3 hidden items-center gap-2 px-1 text-sm font-semibold md:flex">
        <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${column.dot}`} />
        {column.title}
        <span className="font-normal text-secondary">{items.length}</span>
      </h2>

      <div className="space-y-2.5">
        <SortableContext items={items.map((item) => item._id)} strategy={verticalListSortingStrategy}>
          {items.map((item) => (
            <ItemCard key={item._id} item={item} renderCardContent={renderCardContent} onExpand={onExpand} />
          ))}
        </SortableContext>
        {items.length === 0 && <p className="px-1 py-6 text-sm text-secondary">Keine Einträge.</p>}
      </div>
    </section>
  );
}

const TAB_PREFIX = "tab:";

/** Status-Reiter auf dem Handy; Karten lassen sich auch darauf ablegen. */
function ColumnTab({
  column,
  count,
  active,
  onSelect,
}: {
  column: KanbanColumn;
  count: number;
  active: boolean;
  onSelect: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: TAB_PREFIX + column.id });

  return (
    <button
      ref={setNodeRef}
      onClick={onSelect}
      aria-pressed={active}
      className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2.5 text-[13px] font-semibold transition-colors ${
        isOver ? "bg-accent/30 text-primary" : active ? "bg-surface2 text-primary" : "text-secondary"
      }`}
    >
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${column.dot}`} />
      <span className="truncate">{column.title}</span>
      <span className="font-normal text-secondary">{count}</span>
    </button>
  );
}

// Custom modifier to snap the dragged element to cursor position
const snapToCursor: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  const start = activatorEvent && getEventCoordinates(activatorEvent);
  if (start && draggingNodeRect) {
    const offsetX = start.x - draggingNodeRect.left - draggingNodeRect.width / 2;
    const offsetY = start.y - draggingNodeRect.top - draggingNodeRect.height / 2;

    return {
      ...transform,
      x: transform.x + offsetX,
      y: transform.y + offsetY,
    };
  }
  return transform;
};

export function GenericKanbanBoard<TItem extends KanbanItem>({
  items: loadedItems,
  columns,
  onStatusChange,
  renderCardContent,
  renderDetailContent,
}: GenericKanbanBoardProps<TItem>) {
  const items = useMemo(() => loadedItems ?? [], [loadedItems]);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailItemId, setDetailItemId] = useState<string | null>(null);

  // Resolve from items so the dialog reflects live updates and closes if the item is deleted
  const detailItem = detailItemId
    ? items.find((item) => item._id === detailItemId) ?? null
    : null;

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // Auf Touch erst nach kurzem Halten ziehen, damit Wischen weiter scrollt
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    setActiveId(null);

    if (!over) return;

    const itemId = active.id as string;
    const overId = String(over.id).replace(TAB_PREFIX, "");

    // Dropped on a column (status)
    if (columns.some((col) => col.id === overId)) {
      const item = items.find((i) => i._id === itemId);
      if (item && item.status !== overId) {
        onStatusChange(itemId, overId);
      }
      return;
    }

    // Dropped on another item -> adopt that item's column
    const targetItem = items.find((i) => i._id === overId);
    if (targetItem) {
      const item = items.find((i) => i._id === itemId);
      if (item && item.status !== targetItem.status) {
        onStatusChange(itemId, targetItem.status);
      }
    }
  };

  const activeItem = activeId ? items.find((item) => item._id === activeId) : null;

  if (loadedItems === undefined) {
    return <p className="text-sm text-secondary">Wird geladen…</p>;
  }

  const itemsIn = (columnId: string) => items.filter((item) => item.status === columnId);
  // Auf dem Handy ohne Auswahl den ersten Status mit Einträgen zeigen
  const mobileColumn =
    selectedColumn ?? (columns.find((col) => itemsIn(col.id).length > 0) ?? columns[0])?.id;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="mb-4 flex gap-1 rounded-xl border border-border p-1 md:hidden">
        {columns.map((column) => (
          <ColumnTab
            key={column.id}
            column={column}
            count={itemsIn(column.id).length}
            active={mobileColumn === column.id}
            onSelect={() => setSelectedColumn(column.id)}
          />
        ))}
      </div>

      <div className="md:grid md:auto-cols-fr md:grid-flow-col md:gap-4">
        {columns.map((column) => (
          <Column
            key={column.id}
            column={column}
            items={itemsIn(column.id)}
            visibleOnMobile={mobileColumn === column.id}
            renderCardContent={renderCardContent}
            onExpand={(item) => setDetailItemId(item._id)}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={null} modifiers={[snapToCursor]}>
        {activeItem ? (
          <ItemCard item={activeItem} isOverlay renderCardContent={renderCardContent} />
        ) : null}
      </DragOverlay>

      {detailItem && (
        <KanbanDetailDialog
          item={detailItem}
          columns={columns}
          onClose={() => setDetailItemId(null)}
          onStatusChange={onStatusChange}
          renderDetailContent={renderDetailContent}
        />
      )}
    </DndContext>
  );
}
