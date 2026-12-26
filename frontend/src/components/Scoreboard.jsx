import { useState } from 'react';
import { MapPin, ChevronDown, ChevronUp, Target, Flame } from 'lucide-react';
import { getBallBadgeClasses, getStatusLabel } from '../lib/formatters.js';

export function Scoreboard({ scorecard, loading, flashKey }) {
  const [showFull, setShowFull] = useState(false);

  if (loading && !scorecard) {
    return (
      <section
        aria-label="Loading live scoreboard"
        className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-xl"
      >
        <div className="animate-pulse space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-5 w-40 rounded bg-slate-800" />
            <div className="h-5 w-20 rounded-full bg-slate-800" />
          </div>
          <div className="h-12 w-56 rounded bg-slate-800" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="h-16 rounded-xl bg-slate-800" />
            <div className="h-16 rounded-xl bg-slate-800" />
            <div className="h-16 rounded-xl bg-slate-800" />
          </div>
        </div>
      </section>
    );
  }

  if (!scorecard) return null;

  const statusMeta = getStatusLabel(scorecard.status);
  const firstInnings = scorecard.innings?.[0];
  const needsRuns =
    scorecard.target !== null && scorecard.status !== 'completed'
      ? Math.max(0, scorecard.target - scorecard.runs)
      : null;
  const remainingBalls = Math.max(0, scorecard.oversLimit * 6 - scorecard.legalBalls);

  return (
    <section
      key={flashKey ? `sb-${flashKey}` : 'sb'}
      aria-label="Live match scoreboard"
      className={`relative overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900 via-slate-900 to-[#0d1c2e] p-4 shadow-xl sm:p-6 ${
        flashKey ? 'animate-score-flash' : ''
      }`}
    >
      {/* Subtle emerald stadium glow */}
      <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl" />

      {/* Header row */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider ${statusMeta.cls}`}
          >
            {scorecard.status === 'live' && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" aria-hidden="true" />
            )}
            {statusMeta.text}
          </span>
          <span className="rounded-full border border-slate-700/80 bg-slate-800/70 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
            {scorecard.format} · {scorecard.oversLimit} ov
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
            <MapPin className="h-3.5 w-3.5 text-slate-500" />
            <span className="truncate max-w-[200px] sm:max-w-none">{scorecard.venue}</span>
          </span>
        </div>

        <span className="tabular-nums text-[11px] font-medium text-slate-500">
          Cycle #{scorecard.cycle || 1} · Seq #{scorecard.seq ?? 0}
        </span>
      </div>

      {/* Main score display */}
      <div className="relative mt-4 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2.5 text-sm font-medium text-slate-400">
            <span className="font-display text-base font-bold text-white">{scorecard.title}</span>
            {scorecard.currentInnings === 2 && firstInnings && (
              <span className="rounded-md bg-slate-800/90 px-2 py-0.5 text-xs tabular-nums text-slate-300">
                {firstInnings.battingCode} {firstInnings.runs}/{firstInnings.wickets} ({firstInnings.overs})
              </span>
            )}
          </div>

          <div
            className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className="font-display text-3xl font-bold text-emerald-400 sm:text-4xl">
              {scorecard.battingCode}
            </span>
            <span className="font-display tabular-nums text-4xl font-bold tracking-tight text-white sm:text-5xl">
              {scorecard.runs}/{scorecard.wickets}
            </span>
            <span className="tabular-nums text-lg font-medium text-slate-300 sm:text-xl">
              ({scorecard.overs} <span className="text-slate-500">/ {scorecard.oversLimit}.0 ov</span>)
            </span>
          </div>

          {/* Match status / target line */}
          <p className="mt-2 text-xs text-slate-300 sm:text-sm">
            {scorecard.resultText ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                <Flame className="h-4 w-4" />
                {scorecard.resultText}
              </span>
            ) : (
              scorecard.tossText
            )}
          </p>
        </div>

        {/* Rate metrics */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">CRR</div>
            <div className="tabular-nums text-lg font-bold text-white">{scorecard.crr.toFixed(2)}</div>
          </div>

          {scorecard.target !== null && (
            <>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2">
                <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
                  <Target className="h-3 w-3" /> Target
                </div>
                <div className="tabular-nums text-lg font-bold text-amber-300">{scorecard.target}</div>
              </div>
              {scorecard.rrr !== null && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">RRR</div>
                  <div className="tabular-nums text-lg font-bold text-sky-300">{scorecard.rrr.toFixed(2)}</div>
                </div>
              )}
            </>
          )}

          {needsRuns !== null && needsRuns > 0 && remainingBalls > 0 && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300">
              Need <strong className="tabular-nums">{needsRuns}</strong> in{' '}
              <strong className="tabular-nums">{remainingBalls}</strong>b
            </div>
          )}
        </div>
      </div>

      {/* On-field strip: Batters, Bowler, Current Over */}
      <div className="relative mt-5 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* Batters */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Batting
          </div>
          <div className="space-y-1.5 text-sm">
            {[
              { data: scorecard.striker, onStrike: true },
              { data: scorecard.nonStriker, onStrike: false },
            ].map(
              ({ data, onStrike }, i) =>
                data && (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-slate-100">
                      {data.name}
                      {onStrike && <span className="ml-1 text-emerald-400" aria-label="on strike">*</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-xs text-slate-300">
                      <strong className="text-sm text-white">{data.runs}</strong>
                      <span className="text-slate-400"> ({data.balls})</span>
                      <span className="ml-2 hidden text-slate-500 sm:inline">
                        {data.fours}×4 {data.sixes}×6
                      </span>
                    </span>
                  </div>
                )
            )}
          </div>
        </div>

        {/* Bowler */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Bowling
          </div>
          {scorecard.currentBowler ? (
            <div className="flex items-center justify-between gap-2 text-sm">
              <div>
                <div className="font-medium text-slate-100">{scorecard.currentBowler.name}</div>
                <div className="text-xs text-slate-400">
                  Econ <span className="tabular-nums text-slate-300">{scorecard.currentBowler.economy.toFixed(2)}</span>
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-base font-bold text-white">
                  {scorecard.currentBowler.wickets}-{scorecard.currentBowler.runs}
                </div>
                <div className="text-xs text-slate-400">{scorecard.currentBowler.overs} ov</div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">Waiting for first delivery</div>
          )}
        </div>

        {/* Current Over pills */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <span>This Over (#{scorecard.currentOver})</span>
            <span className="tabular-nums text-slate-400">
              Extras: {scorecard.extras?.total || 0}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {scorecard.activeOverLog?.length > 0 ? (
              scorecard.activeOverLog.map((outcome, idx) => (
                <span
                  key={idx}
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-2 text-xs tabular-nums ${getBallBadgeClasses(
                    outcome
                  )}`}
                >
                  {outcome}
                </span>
              ))
            ) : (
              <span className="text-xs text-slate-500">New over about to begin…</span>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Full Scorecard */}
      <div className="relative mt-4 border-t border-slate-800/70 pt-3">
        <button
          type="button"
          onClick={() => setShowFull((v) => !v)}
          aria-expanded={showFull}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 transition hover:text-emerald-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded"
        >
          {showFull ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          {showFull ? 'Hide Full Scorecard' : 'View Full Scorecard'}
        </button>

        {showFull && (
          <div className="mt-3 space-y-4">
            {scorecard.innings?.map((inn) => (
              <div key={inn.number} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                  <span className="text-white">
                    Innings {inn.number}: {inn.battingName}
                  </span>
                  <span className="tabular-nums text-emerald-400">
                    {inn.runs}/{inn.wickets} ({inn.overs} ov) · Extras {inn.extras.total} (w {inn.extras.wides}, nb{' '}
                    {inn.extras.noBalls})
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="py-1.5 pr-2">Batter</th>
                        <th className="py-1.5 text-right">R</th>
                        <th className="py-1.5 text-right">B</th>
                        <th className="py-1.5 text-right">4s</th>
                        <th className="py-1.5 text-right">6s</th>
                        <th className="py-1.5 text-right">SR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {inn.batters.map((b) => (
                        <tr key={b.name}>
                          <td className="py-1.5 pr-2">
                            <div className="font-medium text-slate-200">
                              {b.name}
                              {b.isStriker && <span className="ml-1 text-emerald-400">*</span>}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {b.isOut ? b.dismissal : 'not out'}
                            </div>
                          </td>
                          <td className="py-1.5 text-right font-semibold tabular-nums text-white">{b.runs}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-400">{b.balls}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-400">{b.fours}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-400">{b.sixes}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-400">{b.strikeRate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {inn.bowlers.length > 0 && (
                  <div className="mt-3 overflow-x-auto border-t border-slate-800/70 pt-2">
                    <table className="w-full min-w-[360px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                          <th className="py-1 pr-2">Bowler</th>
                          <th className="py-1 text-right">O</th>
                          <th className="py-1 text-right">R</th>
                          <th className="py-1 text-right">W</th>
                          <th className="py-1 text-right">Econ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {inn.bowlers.map((bw) => (
                          <tr key={bw.name}>
                            <td className="py-1 pr-2 font-medium text-slate-200">{bw.name}</td>
                            <td className="py-1 text-right tabular-nums text-slate-400">{bw.overs}</td>
                            <td className="py-1 text-right tabular-nums text-slate-300">{bw.runs}</td>
                            <td className="py-1 text-right font-semibold tabular-nums text-white">{bw.wickets}</td>
                            <td className="py-1 text-right tabular-nums text-slate-400">{bw.economy}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
