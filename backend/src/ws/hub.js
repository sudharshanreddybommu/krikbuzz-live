import { WebSocketServer, WebSocket } from 'ws';

/**
 * Race-free native WebSocket Hub with exact-order reconnect replay.
 *
 * Clients can subscribe/replay via:
 *   1) Query params on connect: ws://host/ws?matchId=demo&lastSeq=12
 *   2) JSON message after connect: { type: "subscribe" | "replay", matchId: "demo", lastSeq: 12 }
 *      (also accepts shorthand { lastSeq: 12 } or { matchId: "demo", lastSeq: 12 })
 *
 * Guarantee:
 *   While missed balls (seq > lastSeq) are being loaded from the store, any live ball
 *   emitted for that match is queued in `pendingLive` for that client. After sending all
 *   missed balls in strictly ascending `seq` order, `pendingLive` is drained for any ball
 *   with `seq > lastSentSeq` (deduplicated) BEFORE switching back to direct live delivery.
 */
export class WsHub {
  constructor(server, store, { path = '/ws' } = {}) {
    this.store = store;
    this.wss = new WebSocketServer({ server, path });
    this.clients = new Set();

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    // Keep-alive heartbeat every 30s
    this.heartbeat = setInterval(() => {
      for (const client of this.clients) {
        if (!client.isAlive) {
          this.clients.delete(client);
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      }
    }, 30000);
    this.heartbeat.unref();
  }

  close() {
    clearInterval(this.heartbeat);
    for (const client of this.clients) {
      try {
        client.ws.close(1000, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    return new Promise((resolve) => this.wss.close(() => resolve()));
  }

  sendJson(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  handleConnection(ws, req) {
    const client = {
      ws,
      matchId: null,
      isAlive: true,
      replaying: false,
      lastSentSeq: 0,
      pendingLive: [],
      replayToken: 0,
    };
    this.clients.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      this.clients.delete(client);
    });

    ws.on('error', () => {
      this.clients.delete(client);
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        this.sendJson(ws, { type: 'error', error: 'Invalid JSON message' });
        return;
      }

      if (msg.type === 'ping') {
        this.sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (
        msg.type === 'subscribe' ||
        msg.type === 'replay' ||
        (msg.lastSeq !== undefined && msg.lastSeq !== null) ||
        msg.matchId
      ) {
        const matchId = msg.matchId || client.matchId || 'demo';
        const hasLastSeq = msg.lastSeq !== undefined && msg.lastSeq !== null;
        const lastSeq = hasLastSeq ? Math.max(0, Number(msg.lastSeq) || 0) : null;
        void this.subscribeAndReplay(client, matchId, lastSeq);
      }
    });

    // Support immediate subscription via query params
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const matchId = url.searchParams.get('matchId');
      const lastSeqParam = url.searchParams.get('lastSeq');
      if (matchId || lastSeqParam !== null) {
        const lastSeq = lastSeqParam !== null ? Math.max(0, Number(lastSeqParam) || 0) : null;
        void this.subscribeAndReplay(client, matchId || 'demo', lastSeq);
      } else {
        this.sendJson(ws, {
          type: 'connected',
          message: 'Send { type: "subscribe", matchId: "demo", lastSeq: 0 } to receive replay and live balls.',
        });
      }
    } catch {
      this.sendJson(ws, { type: 'connected' });
    }
  }

  async subscribeAndReplay(client, matchId, lastSeq) {
    const match = await this.store.getMatch(matchId);
    if (!match) {
      this.sendJson(client.ws, { type: 'error', error: `Match "${matchId}" not found` });
      return;
    }

    const token = ++client.replayToken;
    client.matchId = matchId;
    client.replaying = true;
    client.pendingLive = [];

    this.sendJson(client.ws, {
      type: 'subscribed',
      matchId,
      currentSeq: match.seq,
      replaying: lastSeq !== null,
      fromSeq: lastSeq,
    });

    if (lastSeq !== null) {
      client.lastSentSeq = lastSeq;
      let missedBalls = [];
      try {
        missedBalls = await this.store.getBallsAfterSeq(matchId, lastSeq, 1000);
      } catch (err) {
        console.error('[WS] Failed to fetch replay balls:', err);
      }

      // Abort if a newer subscribe superseded this one or socket closed
      if (token !== client.replayToken || client.ws.readyState !== WebSocket.OPEN) {
        return;
      }

      if (missedBalls.length > 0) {
        this.sendJson(client.ws, {
          type: 'replay_start',
          matchId,
          fromSeq: lastSeq,
          count: missedBalls.length,
        });

        for (const ball of missedBalls) {
          if (ball.seq > client.lastSentSeq) {
            this.sendJson(client.ws, {
              type: 'ball',
              matchId,
              seq: ball.seq,
              replay: true,
              ball,
              scorecard: ball.scoreSnapshot,
            });
            client.lastSentSeq = ball.seq;
          }
        }

        this.sendJson(client.ws, {
          type: 'replay_complete',
          matchId,
          lastSeq: client.lastSentSeq,
        });
      }
    } else {
      client.lastSentSeq = match.seq;
    }

    // Drain any live events buffered while we were awaiting DB replay (exact order, deduplicated)
    if (token === client.replayToken && client.ws.readyState === WebSocket.OPEN) {
      const queued = client.pendingLive.sort((a, b) => (a.seq || 0) - (b.seq || 0));
      client.pendingLive = [];

      for (const evt of queued) {
        if (evt.type === 'ball') {
          if (evt.seq > client.lastSentSeq) {
            this.sendJson(client.ws, evt);
            client.lastSentSeq = evt.seq;
          }
        } else {
          this.sendJson(client.ws, evt);
        }
      }

      client.replaying = false;
    }
  }

  broadcastBall(matchId, ball, fullScorecard) {
    const payload = {
      type: 'ball',
      matchId,
      seq: ball.seq,
      replay: false,
      ball,
      scorecard: fullScorecard,
    };

    for (const client of this.clients) {
      if (client.matchId !== matchId) continue;
      if (client.replaying) {
        client.pendingLive.push(payload);
        continue;
      }
      if (ball.seq > client.lastSentSeq) {
        this.sendJson(client.ws, payload);
        client.lastSentSeq = ball.seq;
      }
    }
  }

  broadcastEvent(matchId, eventPayload) {
    for (const client of this.clients) {
      if (client.matchId !== matchId) continue;
      if (client.replaying) {
        client.pendingLive.push(eventPayload);
        continue;
      }
      this.sendJson(client.ws, eventPayload);
    }
  }
}
