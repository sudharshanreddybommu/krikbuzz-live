import {
  applyDelivery,
  buildFullScorecard,
  buildGroundedMatchContext,
  createInitialMatchState,
} from '../engine/cricketEngine.js';

export class MatchSimulator {
  constructor(store, wsHub, aiService, { intervalMs = 2500 } = {}) {
    this.store = store;
    this.wsHub = wsHub;
    this.aiService = aiService;
    this.intervalMs = intervalMs;
    this.timers = new Map(); // matchId -> Interval handle
    this.queues = new Map(); // matchId -> Promise chain to serialize deliveries
  }

  isRunning(matchId) {
    return this.timers.has(matchId);
  }

  start(matchId) {
    if (this.timers.has(matchId)) return true;
    const handle = setInterval(() => {
      void this.step(matchId).catch((err) => {
        console.error(`[Simulator] Error stepping match "${matchId}":`, err.message);
      });
    }, this.intervalMs);
    handle.unref();
    this.timers.set(matchId, handle);
    console.log(`[Simulator] Started auto-simulator for "${matchId}" (every ${this.intervalMs}ms)`);
    return true;
  }

  stop(matchId) {
    const handle = this.timers.get(matchId);
    if (!handle) return false;
    clearInterval(handle);
    this.timers.delete(matchId);
    console.log(`[Simulator] Stopped auto-simulator for "${matchId}"`);
    return true;
  }

  stopAll() {
    for (const [matchId, handle] of this.timers.entries()) {
      clearInterval(handle);
      this.timers.delete(matchId);
    }
  }

  enqueue(matchId, fn) {
    const prev = this.queues.get(matchId) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.queues.set(
      matchId,
      next.finally(() => {
        if (this.queues.get(matchId) === next) {
          this.queues.delete(matchId);
        }
      })
    );
    return next;
  }

  /**
   * Generates a single ball atomically (serialized per matchId), persists it,
   * scores predictions when an over finishes, and broadcasts over WebSocket.
   */
  step(matchId, eventOverride = null) {
    return this.enqueue(matchId, async () => {
      const record = await this.store.getMatch(matchId);
      if (!record) {
        const err = new Error(`Match "${matchId}" not found`);
        err.statusCode = 404;
        throw err;
      }

      const result = applyDelivery(record.state, record.seq, record.cycle, eventOverride);
      const { state, seq, cycle, ball, completedOver, cycleReset } = result;

      await this.store.saveMatchAndBall(matchId, { state, seq, cycle, ball });

      const fullScorecard = buildFullScorecard(state, seq, cycle);

      // Broadcast ball immediately so clients always see updates in <1s
      this.wsHub.broadcastBall(matchId, ball, fullScorecard);

      if (cycleReset) {
        this.wsHub.broadcastEvent(matchId, {
          type: 'cycle_reset',
          matchId,
          cycle,
          seq,
          scorecard: fullScorecard,
        });
      }

      // Score any predictions for the completed over (exact = 10, adjacent = 3)
      if (completedOver) {
        const scoredPredictions = await this.store.scoreOverPredictions(
          matchId,
          completedOver.cycle,
          completedOver.innings,
          completedOver.over,
          completedOver.runs
        );
        const leaderboard = await this.store.getLeaderboard(matchId);
        this.wsHub.broadcastEvent(matchId, {
          type: 'over_complete',
          matchId,
          cycle: completedOver.cycle,
          innings: completedOver.innings,
          over: completedOver.over,
          runs: completedOver.runs,
          wickets: completedOver.wickets,
          scoredCount: scoredPredictions.length,
          scoredPredictions,
          leaderboard,
        });
      }

      // Optional non-blocking AI commentary enrichment for notable deliveries when Gemini is enabled
      if (this.aiService?.enabled && (ball.isWicket || ball.batRuns === 4 || ball.batRuns === 6)) {
        void (async () => {
          try {
            const recent = await this.store.getRecentBalls(matchId, 20, cycle);
            const ctx = buildGroundedMatchContext(state, seq, cycle, recent);
            const enriched = await this.aiService.generateBallCommentary(ball, ctx);
            if (enriched && enriched !== ball.commentary) {
              await this.store.updateBallCommentary(matchId, seq, enriched);
              this.wsHub.broadcastEvent(matchId, {
                type: 'commentary_update',
                matchId,
                seq,
                commentary: enriched,
              });
            }
          } catch (err) {
            console.warn('[Simulator] AI commentary enrichment failed:', err.message);
          }
        })();
      }

      return { ball, scorecard: fullScorecard, completedOver, cycleReset };
    });
  }

  reset(matchId) {
    return this.enqueue(matchId, async () => {
      const record = await this.store.getMatch(matchId);
      if (!record) {
        const err = new Error(`Match "${matchId}" not found`);
        err.statusCode = 404;
        throw err;
      }

      const fresh = createInitialMatchState(
        {
          id: record.state.id,
          title: record.state.title,
          subtitle: record.state.subtitle,
          venue: record.state.venue,
          teams: record.state.teams,
        },
        record.state.oversLimit
      );
      // Keep seq strictly monotonic on reset so WS replay remains intact
      const nextCycle = record.cycle + 1;
      await this.store.resetMatch(matchId, fresh, record.seq, nextCycle);
      const fullScorecard = buildFullScorecard(fresh, record.seq, nextCycle);

      this.wsHub.broadcastEvent(matchId, {
        type: 'cycle_reset',
        matchId,
        cycle: nextCycle,
        seq: record.seq,
        scorecard: fullScorecard,
      });

      return fullScorecard;
    });
  }
}
