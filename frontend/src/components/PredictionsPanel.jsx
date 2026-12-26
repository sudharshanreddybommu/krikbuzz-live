import { useMemo, useState } from 'react';
import { Lock, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { api } from '../lib/api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5', desc: 'Quiet over' },
  { id: '6-10', label: '6–10', desc: 'Steady over' },
  { id: '11+', label: '11+', desc: 'Big over' },
];

export function PredictionsPanel({
  matchId,
  scorecard,
  user,
  token,
  predictions,
  onPredictionCreated,
  onOpenAuth,
}) {
  const [selectedOver, setSelectedOver] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'ok' | 'error', text }

  const oversLimit = scorecard?.oversLimit || 6;
  const currentInnings = scorecard?.currentInnings || 1;
  const startedOvers = useMemo(() => new Set(scorecard?.startedOvers || []), [scorecard?.startedOvers]);
  const maxStarted = scorecard?.startedOvers?.length ? Math.max(...scorecard.startedOvers) : 0;

  const overOptions = useMemo(() => {
    const arr = [];
    for (let o = 1; o <= oversLimit; o++) {
      const locked =
        scorecard?.status === 'completed' ||
        startedOvers.has(o) ||
        o <= maxStarted;
      const existing = predictions.find(
        (p) => p.innings === currentInnings && p.over === o
      );
      arr.push({ over: o, locked, existing });
    }
    return arr;
  }, [oversLimit, scorecard?.status, startedOvers, maxStarted, predictions, currentInnings]);

  // Default selection to the next unlocked over
  const activeOverObj =
    overOptions.find((o) => o.over === selectedOver && !o.locked) ||
    overOptions.find((o) => !o.locked && !o.existing) ||
    overOptions.find((o) => !o.locked) ||
    null;

  async function handlePredict(bucket) {
    setFeedback(null);
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    if (!activeOverObj) {
      setFeedback({ type: 'error', text: 'All overs in this innings are currently locked.' });
      return;
    }

    setSubmitting(true);
    try {
      const data = await api.submitPrediction(
        matchId,
        {
          innings: currentInnings,
          over: activeOverObj.over,
          bucket,
        },
        token
      );
      onPredictionCreated(data.prediction);
      setFeedback({
        type: 'ok',
        text: `Locked in "${bucket}" for Innings ${currentInnings}, Over ${activeOverObj.over}!`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not save prediction' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Over predictions"
      className="rounded-2xl border border-slate-800/90 bg-slate-900/90 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Over Predictions</h2>
        </div>
        <span className="text-[11px] font-medium text-slate-400">
          10 pts exact · 3 pts adjacent
        </span>
      </div>

      <div className="p-4 space-y-4">
        {/* Over selector chips */}
        <div>
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>Innings {currentInnings} Overs</span>
            {activeOverObj ? (
              <span className="font-semibold text-emerald-400">
                Predicting Over {activeOverObj.over}
              </span>
            ) : (
              <span className="text-amber-300">All overs locked</span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select an over to predict">
            {overOptions.map((item) => {
              const isSelected = activeOverObj?.over === item.over;
              return (
                <button
                  key={item.over}
                  type="button"
                  disabled={item.locked}
                  onClick={() => {
                    setSelectedOver(item.over);
                    setFeedback(null);
                  }}
                  aria-pressed={isSelected}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    item.locked
                      ? 'cursor-not-allowed border-slate-800 bg-slate-950/50 text-slate-600'
                      : isSelected
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                      : item.existing
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:border-amber-400'
                      : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-slate-500'
                  }`}
                >
                  {item.locked && <Lock className="h-3 w-3" />}
                  Ov {item.over}
                  {item.existing && !item.locked && <span className="ml-0.5 text-[10px]">({item.existing.bucket})</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bucket action buttons */}
        <div className="grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const alreadyPredicted = activeOverObj?.existing;
            const isPicked = alreadyPredicted?.bucket === b.id;
            const disabled = submitting || !activeOverObj || Boolean(alreadyPredicted);

            return (
              <button
                key={b.id}
                type="button"
                disabled={disabled}
                onClick={() => handlePredict(b.id)}
                className={`flex flex-col items-center justify-center rounded-xl border px-2 py-3 text-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isPicked
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : disabled
                    ? 'cursor-not-allowed border-slate-800 bg-slate-950/50 text-slate-600'
                    : 'border-slate-700 bg-slate-800/80 text-white hover:border-emerald-500/70 hover:bg-emerald-500/10'
                }`}
              >
                <span className="font-display text-base font-bold tabular-nums">{b.label}</span>
                <span className="mt-0.5 text-[10px] text-slate-400">{b.desc}</span>
              </button>
            );
          })}
        </div>

        {!user && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            Sign in to submit predictions
          </button>
        )}

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Recent predictions list */}
        <div>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Your Predictions (This Cycle)
          </h3>
          {predictions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-800 px-3 py-4 text-center text-xs text-slate-500">
              {user
                ? 'No predictions yet. Pick an upcoming over above!'
                : 'Sign in to track your over picks and points.'}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {[...predictions].reverse().slice(0, 6).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <span className="tabular-nums text-slate-300">
                    Inn {p.innings} · Over {p.over} —{' '}
                    <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.points === null ? (
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                      Pending
                    </span>
                  ) : (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                        p.points === 10
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : p.points === 3
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.actualRuns}r → +{p.points} pts
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
