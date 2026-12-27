import { query } from "../_generated/server";
import { getCaller } from "../lib/auth";
import { kindsForRole, NOTIFICATION_KINDS } from "./kinds";

/** Push-Einstellungen des eingeloggten Users — nur die Arten, die zu seiner Rolle gehören. */
export const getMySettings = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCaller(ctx);
    if (!user) return [];
    const settings = await ctx.db
      .query("notification_settings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    const disabled = new Set(settings?.disabled ?? []);
    return kindsForRole(user.type).map((kind) => ({
      kind,
      label: NOTIFICATION_KINDS[kind].label,
      enabled: !disabled.has(kind),
    }));
  },
});
