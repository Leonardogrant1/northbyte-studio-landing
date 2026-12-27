import { colors } from "./theme";
import { t } from "./i18n";

// Gleiche Status wie in apps/web/src/lib/kanban-config.ts
export const BUG_STATUSES = [
  { id: "open", label: t("Offen", "Open"), color: colors.red },
  { id: "in-progress", label: t("In Arbeit", "In progress"), color: colors.yellow },
  { id: "resolved", label: t("Behoben", "Resolved"), color: colors.green },
];

export const FEATURE_STATUSES = [
  { id: "planned", label: t("Geplant", "Planned"), color: colors.blue },
  { id: "in-development", label: t("In Arbeit", "In progress"), color: colors.yellow },
  { id: "completed", label: t("Fertig", "Done"), color: colors.green },
];
