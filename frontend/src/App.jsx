import { useCallback, useEffect, useState } from 'react';
import {
  Radio,
  Wifi,
  WifiOff,
  LogOut,
  LogIn,
  AlertCircle,
  RefreshCw,
  Activity,
  Sparkles,
  Trophy,
  MessageSquare,
  Bot,
} from 'lucide-react';
import { api } from './lib/api.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.jsx';
import { ChatPanel } from './components/ChatPanel.jsx';
import { AskMatchPanel } from './components/AskMatchPanel.jsx';
import { AdminControls } from './components/AdminControls.jsx';
import { AuthModal } from './components/AuthModal.jsx';

const TOKEN_STORAGE_KEY = 'krikbuzz_token';

const MOBILE_TABS = [
  { id: 'feed', label: 'Feed', icon: Activity },
  { id: 'predict', label: 'Predict', icon: Sparkles },
  { id: 'board', label: 'Board', icon: Trophy },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Bot },
];

export default function App() {
  const [matches, setMatches] = useState([]);
  const [activeMatchId, setActiveMatchId] = useState('demo');
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [initialSeq, setInitialSeq] = useState(0);
  const [simulatorRunning, setSimulatorRunning] = useState(false);
  const [aiModel, setAiModel] = useState('grounded-fallback');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [flashKey, setFlashKey] = useState(0);
  const [mobileTab, setMobileTab] = useState('feed');
  const [toast, setToast] = useState(null);

  // Auth state
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '');
  const [user, setUser] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');

  // Auto-dismiss transient toast notifications (e.g. over scored!)
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Restore session on mount
  useEffect(() => {
    if (!token) return;
    api
      .me(token)
      .then((data) => setUser(data.user))
      .catch(() => {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken('');
        setUser(null);
      });
  }, [token]);

  // Load match list
  useEffect(() => {
    api
      .listMatches()
      .then((data) => {
        const list = data.matches || [];
        setMatches(list);
        if (list.length > 0 && !list.some((m) => m.id === activeMatchId)) {
          setActiveMatchId(list[0].id);
        }
      })
      .catch(() => {
        // Handled by main match load error state
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMatchData = useCallback(async (matchId) => {
    setLoading(true);
    setError('');
    try {
      const [matchRes, lbRes, chatRes] = await Promise.allSettled([
        api.getMatch(matchId),
        api.getLeaderboard(matchId),
        api.getChat(matchId),
      ]);

      if (matchRes.status === 'fulfilled') {
        const matchData = matchRes.value;
        setScorecard(matchData.scorecard);
        setBalls(matchData.balls || []);
        setInitialSeq(matchData.currentSeq || 0);
        setSimulatorRunning(Boolean(matchData.simulatorRunning));
        setAiModel(matchData.aiModel || 'grounded-fallback');
      } else {
        setError(matchRes.reason?.message || 'Could not load live match data.');
      }

      if (lbRes.status === 'fulfilled') {
        setLeaderboard(lbRes.value.leaderboard || []);
      }
      if (chatRes.status === 'fulfilled') {
        setChatMessages(chatRes.value.messages || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatchData(activeMatchId);
  }, [activeMatchId, loadMatchData]);

  // Load authenticated user's predictions
  const loadMyPredictions = useCallback(async () => {
    if (!token || !activeMatchId) {
      setPredictions([]);
      return;
    }
    try {
      const data = await api.getMyPredictions(activeMatchId, token);
      setPredictions(data.predictions || []);
    } catch {
      // ignore quietly
    }
  }, [activeMatchId, token]);

  useEffect(() => {
    void loadMyPredictions();
  }, [loadMyPredictions]);

  // Live WebSocket handlers
  const handleWsBall = useCallback((msg) => {
    const incomingBall = msg.ball;
    if (!incomingBall) return;

    setError('');
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incomingBall.seq)) return prev;
      const merged = [...prev, incomingBall].sort((a, b) => a.seq - b.seq);
      return merged.slice(-120);
    });

    if (msg.scorecard) {
      setScorecard((prev) => {
        // Replay packets carry compact scoreSnapshot; live packets carry full scorecard
        if (msg.scorecard.innings) return msg.scorecard;
        return prev ? { ...prev, ...msg.scorecard } : msg.scorecard;
      });
    }

    if (!msg.replay) {
      setFlashKey(incomingBall.seq);
    }
  }, []);

  const handleWsOverComplete = useCallback(
    (msg) => {
      if (msg.leaderboard) setLeaderboard(msg.leaderboard);
      if (token) void loadMyPredictions();
      if (msg.scoredCount > 0) {
        setToast(
          `Over ${msg.over} finished (${msg.runs} runs). ${msg.scoredCount} prediction${
            msg.scoredCount === 1 ? '' : 's'
          } scored!`
        );
      }
      // Refresh full scorecard cleanly on over boundary
      api
        .getMatch(activeMatchId)
        .then((d) => setScorecard(d.scorecard))
        .catch(() => {});
    },
    [activeMatchId, loadMyPredictions, token]
  );

  const handleWsChat = useCallback((message) => {
    if (!message) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message].slice(-100);
    });
  }, []);

  const handleWsCommentaryUpdate = useCallback((msg) => {
    setBalls((prev) =>
      prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
    );
  }, []);

  const handleWsCycleReset = useCallback(
    (msg) => {
      if (msg.scorecard) setScorecard(msg.scorecard);
      setBalls([]);
      setPredictions([]);
      setToast(`New match cycle (#${msg.cycle}) started — live scores reset!`);
    },
    []
  );

  const { status: wsStatus, lastSeq } = useMatchSocket(activeMatchId, initialSeq, {
    onBall: handleWsBall,
    onOverComplete: handleWsOverComplete,
    onChat: handleWsChat,
    onCommentaryUpdate: handleWsCommentaryUpdate,
    onCycleReset: handleWsCycleReset,
  });

  function handleAuthSuccess(newToken, newUser) {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
    setToast(`Welcome, ${newUser.name}!`);
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken('');
    setUser(null);
    setPredictions([]);
  }

  function handleSimulatorUpdate(res) {
    if (typeof res.simulatorRunning === 'boolean') {
      setSimulatorRunning(res.simulatorRunning);
    }
    if (res.scorecard) {
      setScorecard(res.scorecard);
    }
  }

  const wsBadge =
    wsStatus === 'live'
      ? { label: 'WS Live', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300', icon: Wifi }
      : wsStatus === 'reconnecting' || wsStatus === 'connecting'
      ? { label: 'Reconnecting', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300', icon: Radio }
      : { label: 'Offline', cls: 'border-rose-500/30 bg-rose-500/10 text-rose-300', icon: WifiOff };
  const WsIcon = wsBadge.icon;

  return (
    <div className="min-h-screen bg-[#080d17] text-slate-100">
      {/* Skip link for keyboard accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-950"
      >
        Skip to match centre
      </a>

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#080d17]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Radio className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-sm font-bold leading-none text-white sm:text-base">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </h1>
              <p className="hidden text-[10px] font-medium text-slate-400 sm:block">
                AI Cricket Match Centre
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Match Selector */}
            {matches.length > 0 && (
              <>
                <label htmlFor="match-selector" className="sr-only">
                  Select match
                </label>
                <select
                  id="match-selector"
                  value={activeMatchId}
                  onChange={(e) => setActiveMatchId(e.target.value)}
                  className="hidden rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none sm:block"
                >
                  {matches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} ({m.id})
                    </option>
                  ))}
                </select>
              </>
            )}

            {/* WS Status Pill */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${wsBadge.cls}`}
              title={`WebSocket status: ${wsStatus}, lastSeq: ${lastSeq}`}
            >
              <WsIcon className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">{wsBadge.label}</span>
              <span className="tabular-nums opacity-75">#{lastSeq}</span>
            </div>

            {/* Auth Actions */}
            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 md:inline-flex">
                  {user.name}
                  {user.role === 'admin' && (
                    <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Transient Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-emerald-500/40 bg-slate-900/95 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-2xl backdrop-blur-md"
        >
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main id="main-content" className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
        {/* Global Error Banner (hidden when WS Live is active or scorecard is already streaming) */}
        {error && wsStatus !== 'live' && !scorecard && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadMatchData(activeMatchId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        )}

        {/* Mobile Match Switcher */}
        {matches.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1 sm:hidden">
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveMatchId(m.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${
                  m.id === activeMatchId
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {m.title}
              </button>
            ))}
          </div>
        )}

        {/* Admin Controls Bar (admin role only) */}
        {user?.role === 'admin' && (
          <AdminControls
            matchId={activeMatchId}
            token={token}
            simulatorRunning={simulatorRunning}
            onSimulatorUpdate={handleSimulatorUpdate}
          />
        )}

        {/* Hero Live Scoreboard */}
        <Scoreboard scorecard={scorecard} loading={loading} flashKey={flashKey} />

        {/* Mobile Tab Switcher */}
        <nav
          aria-label="Match centre sections"
          className="sticky top-[53px] z-20 flex gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/95 p-1 backdrop-blur-md lg:hidden"
        >
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-1 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Desktop 12-column grid / Mobile tabbed view */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left column: Ball-by-ball + Ask the Match */}
          <div className="space-y-4 lg:col-span-7">
            <div className={mobileTab === 'feed' ? 'block' : 'hidden lg:block'}>
              <BallFeed balls={balls} loading={loading} />
            </div>
            <div className={mobileTab === 'ask' ? 'block' : 'hidden lg:block'}>
              <AskMatchPanel matchId={activeMatchId} aiModel={aiModel} />
            </div>
          </div>

          {/* Right column: Predictions, Leaderboard, Fan Chat */}
          <div className="space-y-4 lg:col-span-5">
            <div className={mobileTab === 'predict' ? 'block' : 'hidden lg:block'}>
              <PredictionsPanel
                matchId={activeMatchId}
                scorecard={scorecard}
                user={user}
                token={token}
                predictions={predictions}
                onPredictionCreated={(p) => setPredictions((prev) => [...prev, p])}
                onOpenAuth={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
              />
            </div>

            <div className={mobileTab === 'board' ? 'block' : 'hidden lg:block'}>
              <LeaderboardPanel
                entries={leaderboard}
                currentUserId={user?.id}
                loading={loading}
              />
            </div>

            <div className={mobileTab === 'chat' ? 'block' : 'hidden lg:block'}>
              <ChatPanel
                matchId={activeMatchId}
                messages={chatMessages}
                user={user}
                token={token}
                loading={loading}
                onMessageSent={(msg) =>
                  setChatMessages((prev) =>
                    prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                  )
                }
                onOpenAuth={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        Krikbuzz Live · Native WebSocket Replay · Grounded AI via Gemini · Built with Node.js, React &amp; Tailwind CSS
      </footer>

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
