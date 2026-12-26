"use client";

import { useMemo, useState } from "react";

type Metric = "revenue" | "referredUsers" | "convertedUsers";

export interface AffiliateShareRow {
    profileId: string;
    name: string;
    email: string | null;
    affiliateCode: string;
    stats: {
        revenue: number;
        referredUsers: number;
        convertedUsers: number;
    };
}

interface Slice {
    key: string;
    label: string;
    color: string;
    value: number;
}

const METRICS: { key: Metric; label: string }[] = [
    { key: "revenue", label: "Umsatz" },
    { key: "referredUsers", label: "Referrals" },
    { key: "convertedUsers", label: "Converted" },
];

// Validated against the dark card surface (CVD + contrast checks); order is
// the safety mechanism — don't reshuffle.
const SLICE_COLORS = ["#0D9FBE", "#D55181", "#C98500", "#5B8DF2", "#D95926"];
const OTHER_COLOR = "#8496B5";
const MAX_SLICES = 5;

const CX = 100;
const CY = 100;
const R = 78;
const STROKE = 26;
const CIRCUMFERENCE = 2 * Math.PI * R;
const GAP = 2.5;

function displayName(row: AffiliateShareRow) {
    if (row.name && row.name !== "—") return row.name;
    return row.email ?? row.affiliateCode;
}

function formatValue(metric: Metric, value: number) {
    if (metric === "revenue") {
        return `$${value.toLocaleString("de-DE", { minimumFractionDigits: 2 })}`;
    }
    return value.toLocaleString("de-DE");
}

export function AffiliateShareChart({ rows }: { rows: AffiliateShareRow[] }) {
    const [metric, setMetric] = useState<Metric>("revenue");
    const [hovered, setHovered] = useState<string | null>(null);
    const [tooltip, setTooltip] = useState<{ x: number; y: number } | null>(null);

    // Stable ranking: top affiliates by revenue (fallback: referrals when the
    // range has no revenue), so slice order and colors never change when the
    // metric toggles — color follows the affiliate, not its rank.
    const ranked = useMemo(() => {
        const anyRevenue = rows.some((r) => r.stats.revenue > 0);
        const score = (r: AffiliateShareRow) =>
            anyRevenue ? r.stats.revenue : r.stats.referredUsers;
        return [...rows].sort(
            (a, b) =>
                score(b) - score(a) ||
                b.stats.referredUsers - a.stats.referredUsers ||
                displayName(a).localeCompare(displayName(b)),
        );
    }, [rows]);

    const slices: Slice[] = useMemo(() => {
        const top = ranked.slice(0, MAX_SLICES);
        const rest = ranked.slice(MAX_SLICES);
        const result: Slice[] = top.map((row, i) => ({
            key: row.profileId,
            label: displayName(row),
            color: SLICE_COLORS[i],
            value: row.stats[metric],
        }));
        if (rest.length > 0) {
            result.push({
                key: "__other__",
                label: `Andere (${rest.length})`,
                color: OTHER_COLOR,
                value: rest.reduce((sum, row) => sum + row.stats[metric], 0),
            });
        }
        return result;
    }, [ranked, metric]);

    const total = slices.reduce((sum, s) => sum + s.value, 0);

    const arcs = useMemo(() => {
        if (total <= 0) return [];
        let start = 0;
        return slices.map((slice) => {
            const fraction = slice.value / total;
            const raw = fraction * CIRCUMFERENCE;
            // Gaps only make sense between visible slices; a full-circle
            // single slice keeps its full length.
            const visibleCount = slices.filter((s) => s.value > 0).length;
            const length = visibleCount > 1 ? Math.max(raw - GAP, 0) : raw;
            const arc = { ...slice, fraction, length, offset: start };
            start += raw;
            return arc;
        });
    }, [slices, total]);

    const hoveredSlice = arcs.find((a) => a.key === hovered) ?? null;
    const metricLabel = METRICS.find((m) => m.key === metric)!.label;

    return (
        <div className="bg-surface2/50 border border-border rounded-2xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
                <div>
                    <h2 className="text-sm font-semibold text-primary">Anteil pro Affiliate</h2>
                    <p className="text-xs text-secondary mt-0.5">
                        Verteilung im gewählten Zeitraum
                    </p>
                </div>
                <div className="flex items-center gap-1.5">
                    {METRICS.map((m) => (
                        <button
                            key={m.key}
                            onClick={() => setMetric(m.key)}
                            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                                metric === m.key
                                    ? "bg-accent/10 border-accent/40 text-accent"
                                    : "border-border text-secondary hover:border-accent/50"
                            }`}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
            </div>

            {total <= 0 ? (
                <p className="text-sm text-secondary py-10 text-center">
                    Keine Daten im gewählten Zeitraum.
                </p>
            ) : (
                <div className="flex items-center justify-center gap-8 flex-wrap">
                    <div
                        className="relative shrink-0"
                        onMouseMove={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setTooltip({ x: e.clientX - rect.left, y: e.clientY - rect.top });
                        }}
                        onMouseLeave={() => {
                            setHovered(null);
                            setTooltip(null);
                        }}
                    >
                        <svg
                            viewBox="0 0 200 200"
                            className="w-52 h-52"
                            role="img"
                            aria-label={`Donut-Chart: ${metricLabel}-Anteil pro Affiliate`}
                        >
                            <g transform={`rotate(-90 ${CX} ${CY})`}>
                                {arcs
                                    .filter((arc) => arc.length > 0)
                                    .map((arc) => (
                                        <circle
                                            key={arc.key}
                                            cx={CX}
                                            cy={CY}
                                            r={R}
                                            fill="none"
                                            stroke={arc.color}
                                            strokeWidth={hovered === arc.key ? STROKE + 4 : STROKE}
                                            strokeDasharray={`${arc.length} ${CIRCUMFERENCE - arc.length}`}
                                            strokeDashoffset={-arc.offset - (arc.length < arc.fraction * CIRCUMFERENCE ? GAP / 2 : 0)}
                                            opacity={hovered === null || hovered === arc.key ? 1 : 0.35}
                                            style={{
                                                transition:
                                                    "stroke-dasharray 0.4s ease, stroke-dashoffset 0.4s ease, opacity 0.15s ease, stroke-width 0.15s ease",
                                                cursor: "pointer",
                                            }}
                                            onMouseEnter={() => setHovered(arc.key)}
                                        />
                                    ))}
                            </g>
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-lg font-semibold text-primary">
                                {formatValue(metric, total)}
                            </span>
                            <span className="text-xs text-secondary">{metricLabel} gesamt</span>
                        </div>
                        {hoveredSlice && tooltip && (
                            <div
                                className="absolute z-10 pointer-events-none bg-surface2 border border-border rounded-xl px-3 py-2 text-xs shadow-xl whitespace-nowrap"
                                style={{ left: tooltip.x + 12, top: tooltip.y + 12 }}
                            >
                                <span className="text-primary font-medium">{hoveredSlice.label}</span>
                                <span className="block text-secondary mt-0.5">
                                    {formatValue(metric, hoveredSlice.value)} ·{" "}
                                    {(hoveredSlice.fraction * 100).toFixed(1)}%
                                </span>
                            </div>
                        )}
                    </div>

                    <ul className="flex-1 min-w-0 basis-56 space-y-1">
                        {arcs.map((arc) => (
                            <li
                                key={arc.key}
                                onMouseEnter={() => setHovered(arc.key)}
                                onMouseLeave={() => setHovered(null)}
                                className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-colors cursor-default ${
                                    hovered === arc.key ? "bg-surface2/80" : ""
                                }`}
                            >
                                <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: arc.color }}
                                />
                                <span className="text-sm text-primary truncate flex-1">{arc.label}</span>
                                <span className="text-xs text-secondary tabular-nums">
                                    {formatValue(metric, arc.value)}
                                </span>
                                <span className="text-sm font-medium text-primary tabular-nums w-14 text-right">
                                    {(arc.fraction * 100).toFixed(1)}%
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
