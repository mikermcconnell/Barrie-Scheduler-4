import React, { useMemo, useState } from "react";
import { AlertTriangle, FileUp, Loader2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { useSpecializedTransitHistoryQuery } from "../../hooks/useSpecializedTransitData";
import { summarizeSpecializedTransitHistory } from "../../utils/specialized-transit/history";
import { parseSpecializedTransitHistoryWorkbook } from "../../utils/specialized-transit/historyWorkbook";
import { saveSpecializedTransitHistory } from "../../utils/specialized-transit/service";

const CURRENT_YEAR_COLOR = "#0891B2";
const PRIOR_YEAR_COLOR = "#EA580C";

const whole = (value: number) => value.toLocaleString("en-CA", { maximumFractionDigits: 0 });
const rate = (value: number | null) => (value === null ? "—" : value.toFixed(2));
const share = (value: number | null) => (value === null ? "—" : `${(value * 100).toFixed(1)}%`);
const change = (value: number | null) =>
  value === null ? "—" : `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1)}%`;

function monthLabel(key: string): string {
  return new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${key}-01T12:00:00Z`));
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-2 text-2xl font-black text-gray-900">{value}</div>
      <div className="mt-1 text-xs text-gray-500">{detail}</div>
    </div>
  );
}

/** Multi-year ridership and hours from the Ridership & Hours workbook. */
export const SpecializedTransitHistorySection: React.FC<{ teamId: string; canManage: boolean }> = ({ teamId, canManage }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const historyQuery = useSpecializedTransitHistoryQuery(teamId);
  const history = historyQuery.data ?? null;
  const summary = useMemo(() => (history ? summarizeSpecializedTransitHistory(history) : null), [history]);
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState("");

  const handleFile = async (file: File | undefined) => {
    if (!file || !user) return;
    setBusy(true);
    setImportError("");
    try {
      const parsed = parseSpecializedTransitHistoryWorkbook(await file.arrayBuffer());
      const latestStored = Object.keys(history?.months ?? {}).sort().at(-1);
      const latestParsed = Object.keys(parsed.months).sort().at(-1)!;
      if (latestStored && latestParsed < latestStored && !window.confirm(
        `This workbook ends at ${monthLabel(latestParsed)}, but the saved data runs to ${monthLabel(latestStored)}. Replace the saved data with this older file?`,
      )) return;
      const saved = await saveSpecializedTransitHistory({
        teamId,
        userId: user.uid,
        sourceFileName: file.name,
        ...parsed,
      });
      queryClient.setQueryData(["specializedTransitHistory", teamId], saved);
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "The workbook could not be imported.");
    } finally {
      setBusy(false);
    }
  };

  if (historyQuery.isLoading) return null;
  if (historyQuery.isError) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        Long-term ridership and hours could not be loaded. Check access and try again.
      </div>
    );
  }
  if (!history && !canManage) return null;

  const priorMonth = summary ? monthLabel(`${summary.currentYear - 1}${summary.latestMonth.slice(4)}`) : "";
  const completeYears = summary
    ? summary.years.filter((year) => year.monthsReported === 12).slice().reverse()
    : [];

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="font-bold text-gray-900">Long-term ridership and hours</h3>
          <p className="mt-1 text-xs text-gray-500">
            {history
              ? `From ${history.sourceFileName}, imported ${history.updatedAt.slice(0, 10)}. Service hours are total hours minus deadhead.`
              : "Import the Specialized Transit Ridership & Hours workbook to see ridership and hours by year."}
          </p>
        </div>
        {canManage && (
          <label className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50 ${busy ? "opacity-50" : "cursor-pointer"}`}>
            {busy ? <Loader2 className="animate-spin" size={15} /> : <FileUp size={15} />}
            {history ? "Update workbook" : "Import workbook"}
            <input
              type="file"
              aria-label="Ridership and hours workbook"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy}
              className="sr-only"
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
        )}
      </div>

      {importError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {importError}
        </div>
      )}

      {history && history.checks.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <AlertTriangle className="text-amber-700" size={16} /> Source values to check
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-gray-700">
            {history.checks.map((check) => <li key={check}>{check}</li>)}
          </ul>
        </div>
      )}

      {summary && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label={`${monthLabel(summary.latestMonth)} riders`}
              value={whole(summary.latest.riders)}
              detail={summary.latest.priorRiders === null
                ? "No prior-year month"
                : `${change(summary.latest.change)} from ${whole(summary.latest.priorRiders)} in ${priorMonth}`}
            />
            <Stat
              label={`${summary.currentYear} year to date`}
              value={whole(summary.yearToDate.riders)}
              detail={summary.yearToDate.priorRiders === null
                ? "Prior-year months are incomplete"
                : `${change(summary.yearToDate.change)} from ${whole(summary.yearToDate.priorRiders)} in the same ${summary.yearToDate.monthsReported} months of ${summary.currentYear - 1}`}
            />
            <Stat
              label="Riders per service hour"
              value={rate(summary.latest.ridersPerServiceHour)}
              detail={`${rate(summary.latest.priorRidersPerServiceHour)} in ${priorMonth}`}
            />
            <Stat
              label="Deadhead share of total hours"
              value={share(summary.latest.deadheadShare)}
              detail={`${share(summary.latest.priorDeadheadShare)} in ${priorMonth}`}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <div>
              <h4 className="text-sm font-bold text-gray-900">Riders by month: {summary.currentYear} and {summary.currentYear - 1}</h4>
              <div className="mt-2 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={summary.byMonth} margin={{ top: 5, right: 12, bottom: 5, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={48} tickFormatter={whole} />
                    <Tooltip formatter={(value: number) => whole(value)} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line name={String(summary.currentYear)} type="monotone" dataKey="current" stroke={CURRENT_YEAR_COLOR} strokeWidth={2} dot={{ r: 4 }} />
                    <Line name={String(summary.currentYear - 1)} type="monotone" dataKey="prior" stroke={PRIOR_YEAR_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4, strokeDasharray: "none" }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <h4 className="text-sm font-bold text-gray-900">Riders by completed year</h4>
              <div className="mt-2 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={completeYears}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={48} tickFormatter={whole} />
                    <Tooltip formatter={(value: number) => whole(value)} />
                    <Bar name="Riders" dataKey="riders" fill={CURRENT_YEAR_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-3 py-2">Year</th>
                  <th className="px-3 py-2 text-right">Riders</th>
                  <th className="px-3 py-2 text-right">Change</th>
                  <th className="px-3 py-2 text-right">Service hours</th>
                  <th className="px-3 py-2 text-right">Riders per service hour</th>
                  <th className="px-3 py-2 text-right">Deadhead share</th>
                </tr>
              </thead>
              <tbody>
                {summary.years.map((year) => (
                  <tr key={year.year} className="border-t border-gray-100">
                    <td className="px-3 py-2 font-medium text-gray-900">
                      {year.year}
                      {year.monthsReported < 12 && (
                        <span className="ml-1 text-xs font-normal text-gray-500">({year.monthsReported} months)</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{whole(year.riders)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{change(year.change)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{year.serviceHours === null ? "—" : whole(year.serviceHours)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{rate(year.ridersPerServiceHour)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{share(year.deadheadShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-gray-500">
              Change compares the same months of the prior year. Monthly ridership and hours do not explain why demand changed, and they do not measure denials, cancellations or on-time performance.
            </p>
          </div>
        </>
      )}
    </section>
  );
};
