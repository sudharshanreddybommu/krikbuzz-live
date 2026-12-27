import http from 'node:http';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { createStore } from './db/index.js';
import { createAuthMiddleware, sanitizeUser, signToken } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { AiService } from './services/aiService.js';
import { MatchSimulator } from './services/simulator.js';
import { WsHub } from './ws/hub.js';
import {
  VALID_BUCKETS,
  buildFullScorecard,
  buildGroundedMatchContext,
  isOverLocked,
} from './engine/cricketEngine.js';

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export async function createServerApp(config, { forceMemoryDb = false, autoStart = config.autoStartSimulator } = {}) {
  const store = await createStore(config, { forceMemory: forceMemoryDb });
  const aiService = new AiService(config);
  const app = express();
  const server = http.createServer(app);
  const wsHub = new WsHub(server, store, { path: '/ws' });
  const simulator = new MatchSimulator(store, wsHub, aiService, {
    intervalMs: config.simulatorIntervalMs,
  });

  const { requireAuth, requireAdmin } = createAuthMiddleware(config, store);

  const chatLimiter = createRateLimiter({
    max: config.chatRateLimitMax,
    windowMs: config.chatRateLimitWindowMs,
    keyFn: (req) => `chat:${req.user?.id || req.ip}:${req.params.id}`,
    message: 'You are sending chat messages too fast. Please wait a few seconds.',
  });

  const askLimiter = createRateLimiter({
    max: config.askRateLimitMax,
    windowMs: config.askRateLimitWindowMs,
    keyFn: (req) => `ask:${req.ip}:${req.params.id}`,
    message: 'Too many AI questions in a short window. Please wait a moment.',
  });

  const defaultOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://krikbuzz-live-1-bkr9.onrender.com',
  ];
  const configuredOrigins = [config.corsOrigin, config.allowedOrigins]
    .filter(Boolean)
    .join(',')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedOrigins = Array.from(new Set([...defaultOrigins, ...configuredOrigins]));

  const isOriginAllowed = (origin) => {
    if (!origin) return true;
    const normalized = origin.replace(/\/+$/, '');
    return allowedOrigins.includes('*') || allowedOrigins.includes(normalized);
  };

  console.log(`[CORS] Allowed origins: ${allowedOrigins.join(', ')}`);

  // Explicit CORS & preflight middleware at the very top (before cors(), routes, auth, and error handlers)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');

    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    } else if (origin) {
      console.warn(`[CORS] Blocked origin: ${origin}`);
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  const corsOptions = {
    origin(origin, cb) {
      return cb(null, isOriginAllowed(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    optionsSuccessStatus: 204,
  };

  app.use(cors(corsOptions));
  app.options('/{*splat}', cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));

  // ------------------------------------------------------------------
  // Health Check
  // ------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // ------------------------------------------------------------------
  // Auth Routes
  // ------------------------------------------------------------------
  const handleSignup = async (req, res, next) => {
    try {
      const { email, password, name } = req.body || {};
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'A valid email address is required' });
      }
      if (typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }
      if (typeof name !== 'string' || name.trim().length < 2) {
        return res.status(400).json({ error: 'Name must be at least 2 characters' });
      }

      const existing = await store.findUserByEmail(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with that email already exists' });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const user = await store.createUser({
        email,
        passwordHash,
        name: name.trim().slice(0, 60),
        role: 'user',
      });
      const safeUser = sanitizeUser(user);
      const token = signToken(safeUser, config);
      return res.status(201).json({ token, user: safeUser });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'An account with that email already exists' });
      }
      next(err);
    }
  };

  app.post('/api/auth/signup', handleSignup);
  app.post('/api/auth/register', handleSignup);

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      if (!isValidEmail(email) || typeof password !== 'string' || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      const user = await store.findUserByEmail(email);
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const safeUser = sanitizeUser(user);
      const token = signToken(safeUser, config);
      return res.json({ token, user: safeUser });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ------------------------------------------------------------------
  // Matches Routes
  // ------------------------------------------------------------------
  app.get('/api/matches', async (_req, res, next) => {
    try {
      const records = await store.listMatches();
      const matches = records.map((r) => {
        const sc = buildFullScorecard(r.state, r.seq, r.cycle);
        return {
          id: r.id,
          title: sc.title,
          subtitle: sc.subtitle,
          venue: sc.venue,
          format: sc.format,
          status: sc.status,
          oversLimit: sc.oversLimit,
          currentSeq: r.seq,
          cycle: r.cycle,
          battingCode: sc.battingCode,
          battingName: sc.battingName,
          bowlingCode: sc.bowlingCode,
          runs: sc.runs,
          wickets: sc.wickets,
          overs: sc.overs,
          crr: sc.crr,
          target: sc.target,
          resultText: sc.resultText,
          teams: sc.teams,
          simulatorRunning: simulator.isRunning(r.id),
          updatedAt: r.updatedAt,
        };
      });
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id', async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const scorecard = buildFullScorecard(record.state, record.seq, record.cycle);
      const balls = await store.getRecentBalls(req.params.id, 60, record.cycle);
      res.json({
        ...scorecard,
        id: record.id,
        currentSeq: record.seq,
        cycle: record.cycle,
        simulatorRunning: simulator.isRunning(record.id),
        aiEnabled: aiService.enabled,
        aiModel: aiService.enabled ? aiService.model : 'grounded-fallback',
        scorecard,
        balls,
        updatedAt: record.updatedAt,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/balls', async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const afterSeq = Number(req.query.afterSeq ?? 0) || 0;
      const limit = Math.min(500, Math.max(1, Number(req.query.limit ?? 100) || 100));
      const balls = await store.getBallsAfterSeq(req.params.id, afterSeq, limit);
      res.json({ matchId: record.id, currentSeq: record.seq, balls });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------
  // Predictions & Leaderboard Routes
  // ------------------------------------------------------------------
  app.get('/api/matches/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const allCycles = req.query.allCycles === 'true';
      const predictions = await store.getUserPredictions(
        record.id,
        req.user.id,
        allCycles ? null : record.cycle
      );
      res.json({ matchId: record.id, cycle: record.cycle, predictions });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const { innings, over, bucket } = req.body || {};
      const inningsNum = Number(innings);
      const overNum = Number(over);

      if (!Number.isInteger(inningsNum) || (inningsNum !== 1 && inningsNum !== 2)) {
        return res.status(400).json({ error: 'innings must be 1 or 2' });
      }
      if (!Number.isInteger(overNum) || overNum < 1 || overNum > record.state.oversLimit) {
        return res.status(400).json({
          error: `over must be an integer between 1 and ${record.state.oversLimit}`,
        });
      }
      if (!VALID_BUCKETS.includes(bucket)) {
        return res.status(400).json({
          error: `bucket must be one of: ${VALID_BUCKETS.join(', ')}`,
        });
      }

      if (isOverLocked(record.state, inningsNum, overNum)) {
        return res.status(409).json({
          error: `Over ${overNum} of innings ${inningsNum} is locked because it has already started or finished.`,
          locked: true,
        });
      }

      const prediction = await store.createPrediction({
        matchId: record.id,
        userId: req.user.id,
        userName: req.user.name,
        cycle: record.cycle,
        innings: inningsNum,
        over: overNum,
        bucket,
      });

      res.status(201).json({ prediction });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'You have already submitted a prediction for this over.',
          duplicate: true,
        });
      }
      next(err);
    }
  });

  app.get('/api/matches/:id/leaderboard', async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const leaderboard = await store.getLeaderboard(record.id, 50);
      res.json({ matchId: record.id, leaderboard });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------
  // Moderated Fan Chat Routes
  // ------------------------------------------------------------------
  app.get('/api/matches/:id/chat', async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const messages = await store.getRecentChat(record.id, 50);
      res.json({ matchId: record.id, messages });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/chat', requireAuth, chatLimiter, async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const rawText = req.body?.text;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        return res.status(400).json({ error: 'Message text is required' });
      }
      const text = rawText.trim();
      if (text.length > 300) {
        return res.status(400).json({ error: 'Message must be 300 characters or fewer' });
      }

      const mod = await aiService.moderateChatMessage(text);
      if (!mod.allowed) {
        return res.status(422).json({
          error: mod.reason || 'Message blocked by moderation',
          moderated: true,
          source: mod.source,
        });
      }

      const message = await store.createChatMessage({
        matchId: record.id,
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        text,
      });

      wsHub.broadcastEvent(record.id, {
        type: 'chat',
        matchId: record.id,
        message,
      });

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------
  // Grounded AI "Ask the Match" Route
  // ------------------------------------------------------------------
  app.post('/api/matches/:id/ask', askLimiter, async (req, res, next) => {
    try {
      const record = await store.getMatch(req.params.id);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const question = req.body?.question;
      if (typeof question !== 'string' || !question.trim()) {
        return res.status(400).json({ error: 'A question string is required' });
      }
      if (question.trim().length > 400) {
        return res.status(400).json({ error: 'Question must be 400 characters or fewer' });
      }

      const recentBalls = await store.getRecentBalls(record.id, 120, record.cycle);
      const matchContext = buildGroundedMatchContext(record.state, record.seq, record.cycle, recentBalls);
      const result = await aiService.askMatch(question.trim(), matchContext);
      res.json({
        answer: result.answer,
        grounded: true,
        source: result.source,
        model: result.model,
      });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------
  // Admin Simulator Control Route
  // ------------------------------------------------------------------
  app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const record = await store.getMatch(matchId);
      if (!record) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const action = req.body?.action || 'step';
      if (action === 'start') {
        simulator.start(matchId);
        return res.json({ status: 'running', matchId, simulatorRunning: true });
      }
      if (action === 'stop' || action === 'pause') {
        simulator.stop(matchId);
        return res.json({ status: 'paused', matchId, simulatorRunning: false });
      }
      if (action === 'reset') {
        const scorecard = await simulator.reset(matchId);
        return res.json({ status: 'reset', matchId, scorecard, simulatorRunning: simulator.isRunning(matchId) });
      }

      const count = Math.max(1, Math.min(12, Number(req.body?.count ?? 1) || 1));
      const override = req.body?.eventOverride || null;
      const generatedBalls = [];
      let latestScorecard = null;
      for (let i = 0; i < count; i++) {
        const out = await simulator.step(matchId, override);
        generatedBalls.push(out.ball);
        latestScorecard = out.scorecard;
      }

      res.json({
        status: 'stepped',
        matchId,
        count: generatedBalls.length,
        ball: generatedBalls[generatedBalls.length - 1],
        generatedBalls,
        scorecard: latestScorecard,
        simulatorRunning: simulator.isRunning(matchId),
      });
    } catch (err) {
      next(err);
    }
  });

  // 404 handler for API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Error handler
  app.use((err, _req, res, _next) => {
    const status = err.statusCode || 500;
    if (status >= 500) {
      console.error('[Server Error]', err);
    }
    res.status(status).json({ error: err.message || 'Internal server error' });
  });

  // Auto-start demo match simulator
  if (autoStart) {
    simulator.start('demo');
  }

  async function shutdown() {
    simulator.stopAll();
    await wsHub.close();
    await new Promise((resolve) => server.close(() => resolve()));
    await store.close();
  }

  return { app, server, store, wsHub, simulator, aiService, shutdown };
}
