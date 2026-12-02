/** Cell colours shared by the on-screen ridership heatmap and its Excel export. */

/** Sqrt-scaled color interpolation for better low-value visibility. */
export function heatmapCellRgb(value: number, max: number, channel: 'green' | 'purple'): [number, number, number] {
    if (value === 0 || max === 0) return [255, 255, 255];
    const ratio = Math.sqrt(Math.min(value / max, 1)); // sqrt for better spread
    return channel === 'green'
        // white → #22c55e (green-500)
        ? [Math.round(255 - ratio * 221), Math.round(255 - ratio * 58), Math.round(255 - ratio * 161)]
        // white → #a78bfa (violet-400)
        : [Math.round(255 - ratio * 88), Math.round(255 - ratio * 116), Math.round(255 - ratio * 5)];
}

export function heatmapTextColor(value: number, max: number): string {
    if (max === 0) return '#6b7280';
    const ratio = Math.sqrt(Math.min(value / max, 1));
    return ratio > 0.55 ? '#ffffff' : '#374151';
}
