import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { api } from '../lib/api.js';

export function ChatPanel({ matchId, messages, user, token, loading, onMessageSent, onOpenAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    const clean = text.trim();
    if (!clean) return;

    setSending(true);
    try {
      const data = await api.sendChat(matchId, clean, token);
      onMessageSent(data.message);
      setText('');
    } catch (err) {
      setError(err.message || 'Message could not be sent');
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Moderated live fan chat"
      className="flex flex-col rounded-2xl border border-slate-800/90 bg-slate-900/90 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-sky-400" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Fan Chat</h2>
        </div>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
          AI Moderated
        </span>
      </div>

      <div
        className="h-[260px] overflow-y-auto px-3 py-3 space-y-2.5 sm:px-4"
        aria-live="polite"
      >
        {loading && messages.length === 0 ? (
          <div className="animate-pulse space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-xl bg-slate-800/70" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-800 px-4 text-center">
            <p className="text-xs text-slate-500">
              No messages yet. Kick off the match banter!
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isMine
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-slate-800/80 bg-slate-950/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                    {m.userName}
                    {m.userRole === 'admin' && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                        Admin
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums text-[10px] text-slate-500">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-1 break-words text-slate-300">{m.text}</p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-slate-800/80 p-3">
        {error && (
          <div
            role="alert"
            className="mb-2 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300"
          >
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <label htmlFor="fan-chat-input" className="sr-only">
            Fan chat message
          </label>
          <input
            id="fan-chat-input"
            type="text"
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={user ? 'Cheer your team…' : 'Sign in to chat'}
            onFocus={() => {
              if (!user) onOpenAuth();
            }}
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30 sm:text-sm"
          />
          <button
            type="submit"
            disabled={sending || (user && !text.trim())}
            aria-label="Send chat message"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-slate-950 transition hover:bg-sky-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </section>
  );
}
