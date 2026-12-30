import { query, QueryCtx } from "../_generated/server";
import { v } from "convex/values";
import { optionalServerArgs, requireAdminOrServer } from "../lib/auth";
import { TableNames } from "../_generated/dataModel";

// Bank- und Steuerdaten sowie ausgestellte Abrechnungen: nur über affiliate_billing/* und
// affiliate_statements/*, nie über die generischen Funktionen (auch nicht mit Server-Secret).
const PROTECTED_TABLES: readonly TableNames[] = [
    "affiliate_billing",
    "billing_issuer",
    "affiliate_statement",
    "affiliate_statement_item",
    "affiliate_statement_counter",
    "affiliate_statement_run",
];

function assertTableAllowed(table: string) {
    if ((PROTECTED_TABLES as readonly string[]).includes(table)) {
        throw new Error("Zugriff auf diese Tabelle ist hier nicht erlaubt");
    }
}

export function assertIdAllowed(ctx: Pick<QueryCtx, "db">, id: string) {
    for (const table of PROTECTED_TABLES) {
        if (ctx.db.normalizeId(table, id) !== null) assertTableAllowed(table);
    }
}

export const getAll = query({
    args: { ...optionalServerArgs, table: v.string() },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        assertTableAllowed(args.table);
        return await ctx.db.query(args.table as TableNames).collect();
    },
});

export const getById = query({
    args: { ...optionalServerArgs, id: v.string() },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        assertIdAllowed(ctx, args.id);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return await ctx.db.get(args.id as any);
    },
});

export const findByField = query({
    args: { ...optionalServerArgs, table: v.string(), field: v.string(), value: v.optional(v.any()), exists: v.optional(v.boolean()) },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        assertTableAllowed(args.table);
        const records = await ctx.db.query(args.table as TableNames).collect();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return records.filter((r: any) => {
            if (args.exists !== undefined) {
                const fieldExists = r[args.field] !== undefined && r[args.field] !== null;
                return args.exists ? fieldExists : !fieldExists;
            }
            return r[args.field] === args.value;
        });
    },
});

// Each condition: { field, value } for equality or { field, exists: true/false } for null-check
export const findByFilters = query({
    args: { ...optionalServerArgs,
        table: v.string(),
        conditions: v.array(
            v.union(
                v.object({ field: v.string(), value: v.any() }),
                v.object({ field: v.string(), exists: v.boolean() }),
                v.object({ field: v.string(), contains: v.string() }),
                v.object({ field: v.string(), containedIn: v.string() }),
            )
        ),
    },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        assertTableAllowed(args.table);
        const records = await ctx.db.query(args.table as TableNames).collect();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return records.filter((r: any) =>
            args.conditions.every((condition) => {
                if ("exists" in condition) {
                    const fieldExists = r[condition.field] !== undefined && r[condition.field] !== null;
                    return condition.exists ? fieldExists : !fieldExists;
                }
                if ("contains" in condition) {
                    return typeof r[condition.field] === "string" &&
                        r[condition.field].toLowerCase().includes(condition.contains.toLowerCase());
                }
                if ("containedIn" in condition) {
                    return typeof r[condition.field] === "string" &&
                        condition.containedIn.toLowerCase().includes(r[condition.field].toLowerCase());
                }
                return r[condition.field] === condition.value;
            })
        );
    },
});
