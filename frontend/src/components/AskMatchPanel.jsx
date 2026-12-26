import { useState } from 'react';
import { Bot, Send, ShieldCheck, AlertCircle } from 'lucide-react';
import { api } from '../lib/api.js';

const SUGGESTIONS = [
  'What is the current score and run rate?',
  'Who is batting right now?',
  'How many fours and sixes so far?',
  'What was the weather yesterday?',
];

export function AskMatchPanel({ matchId, aiModel }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState([]);

  async function ask(q) {
    const clean = q.trim();
    if (!clean) return;
    setError('');
    setLoading(true);
    try {
      const data = await api.askMatch(matchId, clean);
      setEntries((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          question: clean,
          answer: data.answer,
          source: data.source,
          model: data.model,
        },
        ...prev.slice(0, 4),
      ]);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Unable to get an answer right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    void ask(question);
  }

  return (
    <section
      aria-label="Ask the match AI assistant"
      className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-slate-900 to-[#0a1820] shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Ask the Match</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3 w-3" />
          Grounded JSON · {aiModel || 'AI'}
        </span>
      </div>

      <div className="p-4 space-y-3">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the current match
          </label>
          <input
            id="ask-match-input"
            type="text"
            maxLength={400}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask only about this match’s live stats…"
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 sm:text-sm"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            aria-label="Ask match AI"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>

        {/* Quick suggestions */}
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={loading}
              onClick={() => void ask(s)}
              className="rounded-full border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading && (
          <div className="animate-pulse rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="h-3 w-2/3 rounded bg-slate-800" />
            <div className="h-3.5 w-full rounded bg-slate-800" />
          </div>
        )}

        {entries.length === 0 && !loading ? (
          <p className="text-[11px] text-slate-500">
            Strictly grounded to the live scorecard &amp; ball history. External facts and missing stats are refused.
          </p>
        ) : (
          <div className="space-y-2">
            {entries.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 text-xs"
              >
                <div className="font-semibold text-slate-300">Q: {item.question}</div>
                <p className="mt-1.5 leading-relaxed text-emerald-100">{item.answer}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
