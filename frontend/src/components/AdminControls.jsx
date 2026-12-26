import { useState } from 'react';
import { Play, Pause, StepForward, FastForward, RotateCcw, Shield } from 'lucide-react';
import { api } from '../lib/api.js';

export function AdminControls({ matchId, token, simulatorRunning, onSimulatorUpdate }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function runAction(action, payload = {}) {
    setBusy(action);
    setError('');
    try {
      const res = await api.simulate(matchId, { action, ...payload }, token);
      onSimulatorUpdate?.(res);
    } catch (err) {
      setError(err.message || 'Admin action failed');
    } finally {
      setBusy('');
    }
  }

  return (
    <div
      role="region"
      aria-label="Admin simulator controls"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-2.5"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
        <Shield className="h-4 w-4" />
        <span>Admin Simulator Controls</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
            simulatorRunning
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-slate-800 text-slate-400'
          }`}
        >
          {simulatorRunning ? 'Auto ON' : 'Paused'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => runAction('step', { count: 1 })}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/15 disabled:opacity-50"
        >
          <StepForward className="h-3.5 w-3.5" /> +1 Ball
        </button>

        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => runAction('step', { count: 6 })}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/15 disabled:opacity-50"
        >
          <FastForward className="h-3.5 w-3.5" /> +6 Balls
        </button>

        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => runAction(simulatorRunning ? 'stop' : 'start')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
        >
          {simulatorRunning ? (
            <>
              <Pause className="h-3.5 w-3.5" /> Pause
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" /> Auto Start
            </>
          )}
        </button>

        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => runAction('reset')}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/15 disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset
        </button>
      </div>

      {error && <span className="w-full text-[11px] text-rose-300">{error}</span>}
    </div>
  );
}
