import { query } from "../_generated/server";
import { v } from "convex/values";
import { optionalServerArgs, requireAdminOrServer } from "../lib/auth";

export const getAll = query({
    args: { ...optionalServerArgs },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        return await ctx.db.query("expenses").collect();
    },
});

export const getByDateRange = query({
    args: { ...optionalServerArgs,
        startDate: v.string(),
        endDate: v.string(),
    },
    handler: async (ctx, { serverSecret, startDate, endDate }) => {
        await requireAdminOrServer(ctx, serverSecret);
        const expenses = await ctx.db.query("expenses").collect();
        const filtered = expenses.filter((e) => {
            const d = e.date.slice(0, 10);
            return d >= startDate && d <= endDate;
        });

        return await Promise.all(
            filtered.map(async (expense) => {
                const vendor = await ctx.db.get(expense.vendor_id);
                const category = await ctx.db.get(expense.category_id);
                return {
                    ...expense,
                    vendorName: vendor?.name ?? "Unknown",
                    categoryName: category?.name ?? "Unknown",
                };
            })
        );
    },
});
