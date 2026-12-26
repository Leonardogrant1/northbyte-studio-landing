export interface KanbanColumn {
  id: string;
  title: string;
  dot: string; // Farbe des Status-Punkts (CSS-Klasse)
}

export const BUG_COLUMNS: readonly KanbanColumn[] = [
  {
    id: "open",
    title: "Open",
    dot: "bg-red-400",
  },
  {
    id: "in-progress",
    title: "In Progress",
    dot: "bg-yellow-400",
  },
  {
    id: "resolved",
    title: "Resolved",
    dot: "bg-green-400",
  },
] as const;

export const FEATURE_COLUMNS: readonly KanbanColumn[] = [
  {
    id: "planned",
    title: "Planned",
    dot: "bg-blue-400",
  },
  {
    id: "in-development",
    title: "In Development",
    dot: "bg-yellow-400",
  },
  {
    id: "completed",
    title: "Completed",
    dot: "bg-green-400",
  },
] as const;

export const CREATOR_APPLICATION_COLUMNS: readonly KanbanColumn[] = [
  {
    id: "pending",
    title: "Pending",
    dot: "bg-yellow-400",
  },
  {
    id: "contacted",
    title: "Contacted",
    dot: "bg-blue-400",
  },
  {
    id: "rejected",
    title: "Rejected",
    dot: "bg-red-400",
  },
] as const;
