import { Activity } from 'lucide-react';
import { getBallBadgeClasses } from '../lib/formatters.js';

export function BallFeed({ balls, loading }) {
  // Show newest balls first
  const ordered = [...balls].reverse();

  return (
    <section
      aria-label="Ball-by-ball commentary feed"
      className="flex flex-col rounded-2xl border border-slate-800/90 bg-slate-900/90 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Ball-by-Ball</h2>
        </div>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-400">
          {balls.length} deliveries
        </span>
      </div>

      <div className="max-h-[460px] overflow-y-auto p-3 sm:p-4" aria-live="polite">
        {loading && ordered.length === 0 ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="animate-pulse flex items-start gap-3 rounded-xl bg-slate-950/60 p-3">
                <div className="h-9 w-9 shrink-0 rounded-full bg-slate-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-28 rounded bg-slate-800" />
                  <div className="h-3.5 w-full rounded bg-slate-800" />
                </div>
              </div>
            ))}
          </div>
        ) : ordered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 px-4 py-10 text-center">
            <p className="text-sm font-medium text-slate-300">Waiting for the first ball…</p>
            <p className="mt-1 text-xs text-slate-500">
              Live deliveries stream automatically every few seconds via WebSocket.
            </p>
          </div>
        ) : (
          <ol className="space-y-2.5">
            {ordered.map((ball, idx) => (
              <li
                key={ball.seq}
                className={`flex items-start gap-3 rounded-xl border border-slate-800/70 bg-slate-950/60 p-3 transition hover:border-slate-700 ${
                  idx === 0 ? 'animate-ball-pop border-emerald-500/30 bg-emerald-500/[0.04]' : ''
                }`}
              >
                <div className="flex flex-col items-center gap-1 pt-0.5">
                  <span
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-1.5 text-xs tabular-nums ${getBallBadgeClasses(
                      ball.outcome
                    )}`}
                  >
                    {ball.outcome}
                  </span>
                  <span className="tabular-nums text-[10px] font-medium text-slate-500">
                    {ball.displayOver}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-slate-200">
                      {ball.bowler} <span className="font-normal text-slate-500">to</span> {ball.batter}
                    </span>
                    <span className="tabular-nums text-[10px] text-slate-500">
                      Inn {ball.innings} · #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300 sm:text-sm">
                    {ball.commentary}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
