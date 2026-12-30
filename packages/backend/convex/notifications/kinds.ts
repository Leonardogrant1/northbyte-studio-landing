import { Doc } from "../_generated/dataModel";

export type Role = Doc<"users">["type"];

/** Alle Push-Arten: wer sie bekommen kann und wie sie in den Einstellungen heißen. */
export const NOTIFICATION_KINDS = {
  new_ticket: { label: "Neue Tickets", roles: ["admin", "support"] },
  ticket_reply: { label: "Antworten auf Tickets", roles: ["admin", "support"] },
  new_bug: { label: "Neue Bugs", roles: ["admin"] },
  new_feature: { label: "Neue Feature-Wünsche", roles: ["admin"] },
  affiliate_payment: { label: "Neue Zahlungen", roles: ["admin", "affiliate"] },
  affiliate_trial: { label: "Neue Testphasen", roles: ["affiliate"] },
  affiliate_refund: { label: "Rückerstattungen", roles: ["affiliate"] },
  affiliate_statement: { label: "Abrechnungen", roles: ["admin", "affiliate"] },
} as const satisfies Record<string, { label: string; roles: readonly Role[] }>;

export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

export function kindsForRole(role: Role): NotificationKind[] {
  return (Object.keys(NOTIFICATION_KINDS) as NotificationKind[]).filter((kind) =>
    (NOTIFICATION_KINDS[kind].roles as readonly Role[]).includes(role),
  );
}
