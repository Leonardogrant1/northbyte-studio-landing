import { colors } from "./theme";

// Gleiche Status wie in apps/web/src/lib/kanban-config.ts
export const BUG_STATUSES = [
  { id: "open", label: "Offen", color: colors.red },
  { id: "in-progress", label: "In Arbeit", color: colors.yellow },
  { id: "resolved", label: "Behoben", color: colors.green },
];

export const FEATURE_STATUSES = [
  { id: "planned", label: "Geplant", color: colors.blue },
  { id: "in-development", label: "In Arbeit", color: colors.yellow },
  { id: "completed", label: "Fertig", color: colors.green },
];
