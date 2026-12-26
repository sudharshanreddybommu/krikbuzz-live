import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SEED_MATCHES } from '../engine/matchData.js';
import { createInitialMatchState, scorePrediction } from '../engine/cricketEngine.js';

export class MemoryStore {
  constructor() {
    this.kind = 'memory';
    this.usersByEmail = new Map();
    this.usersById = new Map();
    this.matches = new Map(); // matchId -> { id, state, seq, cycle, updatedAt }
    this.balls = new Map(); // matchId -> Ball[] ordered by seq asc
    this.predictions = new Map(); // id -> Prediction
    this.chat = new Map(); // matchId -> ChatMessage[] ordered oldest -> newest
  }

  async init(config) {
    // Seed matches
    for (const meta of SEED_MATCHES) {
      if (!this.matches.has(meta.id)) {
        const state = createInitialMatchState(meta, config.demoOvers);
        this.matches.set(meta.id, {
          id: meta.id,
          state,
          seq: 0,
          cycle: 1,
          updatedAt: new Date().toISOString(),
        });
        this.balls.set(meta.id, []);
        this.chat.set(meta.id, []);
      }
    }

    // Seed admin and demo fan accounts
    if (!this.usersByEmail.has(config.adminEmail.toLowerCase())) {
      const hash = await bcrypt.hash(config.adminPassword, 10);
      await this.createUser({
        email: config.adminEmail,
        passwordHash: hash,
        name: config.adminName,
        role: 'admin',
      });
    }
    if (!this.usersByEmail.has(config.demoUserEmail.toLowerCase())) {
      const hash = await bcrypt.hash(config.demoUserPassword, 10);
      await this.createUser({
        email: config.demoUserEmail,
        passwordHash: hash,
        name: config.demoUserName,
        role: 'user',
      });
    }
  }

  async close() {}

  // Users
  async findUserByEmail(email) {
    const u = this.usersByEmail.get(email.toLowerCase().trim());
    return u ? { ...u } : null;
  }

  async findUserById(id) {
    const u = this.usersById.get(id);
    return u ? { ...u } : null;
  }

  async createUser({ email, passwordHash, name, role = 'user' }) {
    const normalized = email.toLowerCase().trim();
    if (this.usersByEmail.has(normalized)) {
      const err = new Error('Email already registered');
      err.code = '23505';
      throw err;
    }
    const user = {
      id: crypto.randomUUID(),
      email: normalized,
      passwordHash,
      name: name.trim(),
      role: role === 'admin' ? 'admin' : 'user',
      createdAt: new Date().toISOString(),
    };
    this.usersByEmail.set(normalized, user);
    this.usersById.set(user.id, user);
    return { ...user };
  }

  // Matches
  async listMatches() {
    return Array.from(this.matches.values()).map((m) => ({
      id: m.id,
      state: structuredClone(m.state),
      seq: m.seq,
      cycle: m.cycle,
      updatedAt: m.updatedAt,
    }));
  }

  async getMatch(matchId) {
    const m = this.matches.get(matchId);
    if (!m) return null;
    return {
      id: m.id,
      state: structuredClone(m.state),
      seq: m.seq,
      cycle: m.cycle,
      updatedAt: m.updatedAt,
    };
  }

  async saveMatchAndBall(matchId, { state, seq, cycle, ball }) {
    const record = this.matches.get(matchId);
    if (!record) throw new Error(`Match ${matchId} not found`);
    record.state = structuredClone(state);
    record.seq = seq;
    record.cycle = cycle;
    record.updatedAt = new Date().toISOString();

    if (ball) {
      let arr = this.balls.get(matchId);
      if (!arr) {
        arr = [];
        this.balls.set(matchId, arr);
      }
      arr.push(structuredClone(ball));
      // Keep bounded memory if simulator runs forever (last 5000 balls per match)
      if (arr.length > 5000) {
        arr.splice(0, arr.length - 5000);
      }
    }
    return { state: structuredClone(state), seq, cycle };
  }

  async resetMatch(matchId, freshState, nextSeq, nextCycle) {
    const record = this.matches.get(matchId);
    if (!record) throw new Error(`Match ${matchId} not found`);
    record.state = structuredClone(freshState);
    record.seq = nextSeq;
    record.cycle = nextCycle;
    record.updatedAt = new Date().toISOString();
    return { state: structuredClone(freshState), seq: nextSeq, cycle: nextCycle };
  }

  // Balls
  async getBallsAfterSeq(matchId, lastSeq = 0, limit = 500) {
    const arr = this.balls.get(matchId) || [];
    const target = Number(lastSeq) || 0;
    return arr
      .filter((b) => b.seq > target)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit)
      .map((b) => structuredClone(b));
  }

  async getRecentBalls(matchId, limit = 60, cycle = null) {
    const arr = this.balls.get(matchId) || [];
    const filtered = cycle === null ? arr : arr.filter((b) => b.cycle === cycle);
    return filtered.slice(-limit).map((b) => structuredClone(b));
  }

  async updateBallCommentary(matchId, seq, commentary) {
    const arr = this.balls.get(matchId) || [];
    const found = arr.find((b) => b.seq === seq);
    if (found) {
      found.commentary = commentary;
    }
  }

  // Predictions
  async createPrediction({ matchId, userId, userName, cycle, innings, over, bucket }) {
    for (const p of this.predictions.values()) {
      if (
        p.matchId === matchId &&
        p.userId === userId &&
        p.cycle === cycle &&
        p.innings === innings &&
        p.over === over
      ) {
        const err = new Error('You have already submitted a prediction for this over');
        err.code = '23505';
        throw err;
      }
    }
    const pred = {
      id: crypto.randomUUID(),
      matchId,
      userId,
      userName,
      cycle,
      innings,
      over,
      bucket,
      actualRuns: null,
      actualBucket: null,
      points: null,
      scoredAt: null,
      createdAt: new Date().toISOString(),
    };
    this.predictions.set(pred.id, pred);
    return { ...pred };
  }

  async getUserPredictions(matchId, userId, cycle = null) {
    const out = [];
    for (const p of this.predictions.values()) {
      if (p.matchId !== matchId || p.userId !== userId) continue;
      if (cycle !== null && p.cycle !== cycle) continue;
      out.push({ ...p });
    }
    return out.sort((a, b) => a.cycle - b.cycle || a.innings - b.innings || a.over - b.over);
  }

  async scoreOverPredictions(matchId, cycle, innings, over, actualRuns) {
    const scored = [];
    const now = new Date().toISOString();
    for (const p of this.predictions.values()) {
      if (
        p.matchId === matchId &&
        p.cycle === cycle &&
        p.innings === innings &&
        p.over === over &&
        p.points === null
      ) {
        const { actualBucket, points, outcome } = scorePrediction(p.bucket, actualRuns);
        p.actualRuns = actualRuns;
        p.actualBucket = actualBucket;
        p.points = points;
        p.scoredAt = now;
        scored.push({ ...p, outcome });
      }
    }
    return scored;
  }

  async getLeaderboard(matchId, limit = 50) {
    const stats = new Map();
    for (const p of this.predictions.values()) {
      if (p.matchId !== matchId) continue;
      if (!stats.has(p.userId)) {
        stats.set(p.userId, {
          userId: p.userId,
          name: p.userName,
          points: 0,
          exactHits: 0,
          adjacentHits: 0,
          misses: 0,
          totalPredictions: 0,
          scoredPredictions: 0,
        });
      }
      const entry = stats.get(p.userId);
      entry.totalPredictions += 1;
      if (p.points !== null) {
        entry.scoredPredictions += 1;
        entry.points += p.points;
        if (p.points === 10) entry.exactHits += 1;
        else if (p.points === 3) entry.adjacentHits += 1;
        else entry.misses += 1;
      }
    }

    return Array.from(stats.values())
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.exactHits - a.exactHits ||
          b.adjacentHits - a.adjacentHits ||
          a.name.localeCompare(b.name)
      )
      .slice(0, limit)
      .map((entry, idx) => ({ rank: idx + 1, ...entry }));
  }

  // Chat
  async createChatMessage({ matchId, userId, userName, userRole, text }) {
    const msg = {
      id: crypto.randomUUID(),
      matchId,
      userId,
      userName,
      userRole,
      text,
      createdAt: new Date().toISOString(),
    };
    let arr = this.chat.get(matchId);
    if (!arr) {
      arr = [];
      this.chat.set(matchId, arr);
    }
    arr.push(msg);
    if (arr.length > 200) {
      arr.splice(0, arr.length - 200);
    }
    return { ...msg };
  }

  async getRecentChat(matchId, limit = 50) {
    const arr = this.chat.get(matchId) || [];
    return arr.slice(-limit).map((m) => ({ ...m }));
  }
}
