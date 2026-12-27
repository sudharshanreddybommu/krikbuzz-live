import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServerApp } from '../src/app.js';

function createTestConfig() {
  return {
    port: 0,
    nodeEnv: 'test',
    corsOrigin: '*',
    jwtSecret: 'test-jwt-secret-123456',
    jwtExpiresIn: '1h',
    databaseUrl: '',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    autoStartSimulator: false,
    simulatorIntervalMs: 2500,
    demoOvers: 4,
    adminEmail: 'admin@krikbuzz.live',
    adminPassword: 'admin-password',
    adminName: 'Admin',
    demoUserEmail: 'fan@krikbuzz.live',
    demoUserPassword: 'fan-password',
    demoUserName: 'Fan',
    chatRateLimitMax: 3,
    chatRateLimitWindowMs: 10000,
    askRateLimitMax: 20,
    askRateLimitWindowMs: 10000,
  };
}

async function startTestServer() {
  const ctx = await createServerApp(createTestConfig(), { forceMemoryDb: true, autoStart: false });
  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  return { ...ctx, baseUrl, wsUrl };
}

async function jsonReq(baseUrl, path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('GET /api/health returns exact contract { status: "ok" }', async () => {
  const srv = await startTestServer();
  try {
    const res = await jsonReq(srv.baseUrl, '/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { status: 'ok' });

    // CORS preflight from Render frontend origin succeeds with 204 (GET & POST with auth headers)
    const preflight = await fetch(`${srv.baseUrl}/api/matches/demo/leaderboard`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://krikbuzz-live-1-bkr9.onrender.com',
        'Access-Control-Request-Method': 'GET',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      'https://krikbuzz-live-1-bkr9.onrender.com'
    );
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');

    const signupPreflight = await fetch(`${srv.baseUrl}/api/auth/signup`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://krikbuzz-live-1-bkr9.onrender.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,authorization',
      },
    });
    assert.equal(signupPreflight.status, 204);
    assert.equal(
      signupPreflight.headers.get('access-control-allow-origin'),
      'https://krikbuzz-live-1-bkr9.onrender.com'
    );
    assert.match(signupPreflight.headers.get('access-control-allow-methods') || '', /POST/);
    assert.match(signupPreflight.headers.get('access-control-allow-headers') || '', /Authorization/i);
  } finally {
    await srv.shutdown();
  }
});

test('Auth signup, duplicate check, login, and admin-only simulate enforcement', async () => {
  const srv = await startTestServer();
  try {
    // Signup valid user
    const signup = await jsonReq(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'secretpassword', name: 'Alice' },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.email, 'alice@example.com');
    assert.equal(signup.data.user.role, 'user');
    assert.equal(signup.data.user.passwordHash, undefined);

    // Duplicate signup rejected
    const dup = await jsonReq(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'secretpassword', name: 'Alice' },
    });
    assert.equal(dup.status, 409);

    // Wrong password rejected
    const badLogin = await jsonReq(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'wrongpassword' },
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds
    const login = await jsonReq(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'secretpassword' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    // Simulate requires admin
    const unauthSim = await jsonReq(srv.baseUrl, '/api/matches/demo/simulate', { method: 'POST' });
    assert.equal(unauthSim.status, 401);

    const userSim = await jsonReq(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: login.data.token,
    });
    assert.equal(userSim.status, 403);

    // Admin login & simulate succeeds
    const adminLogin = await jsonReq(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@krikbuzz.live', password: 'admin-password' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');

    const adminSim = await jsonReq(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminLogin.data.token,
      body: { action: 'step', count: 1 },
    });
    assert.equal(adminSim.status, 200);
    assert.equal(adminSim.data.ball.seq, 1);
  } finally {
    await srv.shutdown();
  }
});

test('Predictions enforce bucket validation, 1 per over, locking, and exact/adjacent scoring', async () => {
  const srv = await startTestServer();
  try {
    const admin = await jsonReq(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@krikbuzz.live', password: 'admin-password' },
    });
    const alice = await jsonReq(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'alice@pred.test', password: 'password123', name: 'Alice' },
    });
    const bob = await jsonReq(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'bob@pred.test', password: 'password123', name: 'Bob' },
    });

    // Invalid bucket rejected
    const badBucket = await jsonReq(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: alice.data.token,
      body: { innings: 1, over: 1, bucket: '100+' },
    });
    assert.equal(badBucket.status, 400);

    // Alice predicts "6-10" (will be exact if over scores 6)
    const p1 = await jsonReq(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: alice.data.token,
      body: { innings: 1, over: 1, bucket: '6-10' },
    });
    assert.equal(p1.status, 201);

    // Duplicate prediction rejected
    const dup = await jsonReq(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: alice.data.token,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(dup.status, 409);

    // Bob predicts "0-5" (adjacent to 6-10 -> 3 pts)
    const p2 = await jsonReq(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: bob.data.token,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(p2.status, 201);

    // Start over 1 with 1 ball (1 run) -> over 1 is now locked!
    await jsonReq(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: admin.data.token,
      body: { action: 'step', count: 1, eventOverride: { type: 'run', batRuns: 1 } },
    });

    const carol = await jsonReq(srv.baseUrl, '/api/matches/demo/signup', { method: 'POST' });
    assert.equal(carol.status, 404); // sanity check path separation

    const lateUser = await jsonReq(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'late@pred.test', password: 'password123', name: 'Late' },
    });
    const lockedPred = await jsonReq(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: lateUser.data.token,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(lockedPred.status, 409);
    assert.equal(lockedPred.data.locked, true);

    // Finish over 1 with 5 more singles -> total 6 runs ("6-10")
    await jsonReq(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: admin.data.token,
      body: { action: 'step', count: 5, eventOverride: { type: 'run', batRuns: 1 } },
    });

    const lb = await jsonReq(srv.baseUrl, '/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard.length, 2);
    assert.equal(lb.data.leaderboard[0].name, 'Alice');
    assert.equal(lb.data.leaderboard[0].points, 10);
    assert.equal(lb.data.leaderboard[0].exactHits, 1);
    assert.equal(lb.data.leaderboard[1].name, 'Bob');
    assert.equal(lb.data.leaderboard[1].points, 3);
    assert.equal(lb.data.leaderboard[1].adjacentHits, 1);
  } finally {
    await srv.shutdown();
  }
});

test('Chat enforces moderation and rate limiting, and Ask AI stays grounded', async () => {
  const srv = await startTestServer();
  try {
    const user = await jsonReq(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'chatter@test.com', password: 'password123', name: 'Chatter' },
    });
    const token = user.data.token;

    // Profanity blocked before broadcasting
    const blocked = await jsonReq(srv.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token,
      body: { text: 'what a shit shot' },
    });
    assert.equal(blocked.status, 422);
    assert.equal(blocked.data.moderated, true);

    // Valid messages up to rate limit (max=3) succeed; 4th triggers 429
    for (let i = 0; i < 2; i++) {
      const ok = await jsonReq(srv.baseUrl, '/api/matches/demo/chat', {
        method: 'POST',
        token,
        body: { text: `Great bowling #${i + 1}!` },
      });
      assert.equal(ok.status, 201);
    }
    const rateLimited = await jsonReq(srv.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token,
      body: { text: 'One message too fast' },
    });
    assert.equal(rateLimited.status, 429);

    // Ask endpoint contract
    const askRefuse = await jsonReq(srv.baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the stadium capacity and weather?' },
    });
    assert.equal(askRefuse.status, 200);
    assert.match(askRefuse.data.answer, /not present in the current match data/i);
  } finally {
    await srv.shutdown();
  }
});

test('WebSocket reconnect replay sends missed balls (seq > lastSeq) in exact order BEFORE live balls', async () => {
  const srv = await startTestServer();
  try {
    // Generate initial 8 balls (seq 1..8)
    for (let i = 0; i < 8; i++) {
      await srv.simulator.step('demo', { type: 'run', batRuns: i % 5 === 0 ? 4 : 1 });
    }

    const received = [];
    let replayComplete = false;
    let liveStartedAfterReplay = false;

    const ws = new WebSocket(`${srv.wsUrl}`);

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('WS test timed out')), 5000);

      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'subscribe', matchId: 'demo', lastSeq: 3 }));
      });

      ws.on('message', async (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ball') {
          received.push({ seq: msg.seq, replay: msg.replay });
          if (replayComplete && msg.replay === false) {
            liveStartedAfterReplay = true;
          }
          if (received.length === 7) {
            clearTimeout(timeout);
            resolve();
          }
        }
        if (msg.type === 'replay_complete') {
          replayComplete = true;
          // Emit live balls AFTER replay completes
          await srv.simulator.step('demo', { type: 'run', batRuns: 6 });
          await srv.simulator.step('demo', { type: 'run', batRuns: 2 });
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });

    ws.close();

    // Must receive seq 4, 5, 6, 7, 8 (replayed), THEN seq 9, 10 (live), in exact order with no dupes
    assert.deepEqual(
      received.map((r) => r.seq),
      [4, 5, 6, 7, 8, 9, 10]
    );
    assert.deepEqual(
      received.map((r) => r.replay),
      [true, true, true, true, true, false, false]
    );
    assert.equal(liveStartedAfterReplay, true);
  } finally {
    await srv.shutdown();
  }
});
