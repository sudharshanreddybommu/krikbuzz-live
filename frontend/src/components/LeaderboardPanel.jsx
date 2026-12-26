import { Trophy } from 'lucide-react';

export function LeaderboardPanel({ entries, currentUserId, loading }) {
  return (
    <section
      aria-label="Live predictions leaderboard"
      className="rounded-2xl border border-slate-800/90 bg-slate-900/90 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Live Leaderboard</h2>
        </div>
        <span className="text-[11px] font-medium text-slate-500">Top predictors</span>
      </div>

      <div className="p-3 sm:p-4">
        {loading && entries.length === 0 ? (
          <div className="animate-pulse space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-slate-800/70" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 px-3 py-6 text-center">
            <p className="text-xs font-medium text-slate-300">No scores on the board yet</p>
            <p className="mt-1 text-[11px] text-slate-500">
              Predict an upcoming over to claim #1 when it finishes!
            </p>
          </div>
        ) : (
          <ol className="space-y-1.5">
            {entries.slice(0, 10).map((entry) => {
              const isMe = currentUserId && entry.userId === currentUserId;
              const rankBadge =
                entry.rank === 1
                  ? 'bg-amber-400 text-slate-950'
                  : entry.rank === 2
                  ? 'bg-slate-300 text-slate-950'
                  : entry.rank === 3
                  ? 'bg-orange-400/90 text-slate-950'
                  : 'bg-slate-800 text-slate-300';

              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                    isMe
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-slate-800/80 bg-slate-950/60'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${rankBadge}`}
                    >
                      {entry.rank}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-100">
                        {entry.name} {isMe && <span className="text-emerald-400">(you)</span>}
                      </div>
                      <div className="text-[10px] tabular-nums text-slate-500">
                        {entry.exactHits} exact · {entry.adjacentHits} adj · {entry.totalPredictions} picks
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-display text-sm font-bold text-white">{entry.points}</div>
                    <div className="text-[10px] text-slate-500">pts</div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
