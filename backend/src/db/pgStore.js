import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { SEED_MATCHES } from '../engine/matchData.js';
import { createInitialMatchState, scorePrediction } from '../engine/cricketEngine.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function mapBallRow(row) {
  return {
    seq: Number(row.seq),
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    displayOver: row.display_over,
    isLegal: row.is_legal,
    extraType: row.extra_type,
    batRuns: row.bat_runs,
    extraRuns: row.extra_runs,
    totalRuns: row.total_runs,
    isWicket: row.is_wicket,
    dismissalType: row.dismissal_type,
    dismissalText: row.dismissal_text,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    outcome: row.outcome,
    commentary: row.commentary,
    scoreSnapshot: row.score_snapshot,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

function mapPredictionRow(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    bucket: row.bucket,
    actualRuns: row.actual_runs,
    actualBucket: row.actual_bucket,
    points: row.points,
    scoredAt: row.scored_at instanceof Date ? row.scored_at.toISOString() : row.scored_at,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

export class PgStore {
  constructor(databaseUrl) {
    this.kind = 'postgres';
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  async init(config) {
    const schemaSql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf-8');
    await this.pool.query(schemaSql);

    // Seed matches if missing
    for (const meta of SEED_MATCHES) {
      const state = createInitialMatchState(meta, config.demoOvers);
      await this.pool.query(
        `INSERT INTO matches (id, title, subtitle, format, venue, overs_limit, status, current_seq, cycle, state_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 1, $8::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [meta.id, state.title, state.subtitle, state.format, state.venue, state.oversLimit, state.status, JSON.stringify(state)]
      );
    }

    // Seed admin and demo user if missing
    const existingAdmin = await this.findUserByEmail(config.adminEmail);
    if (!existingAdmin) {
      const hash = await bcrypt.hash(config.adminPassword, 10);
      await this.createUser({
        email: config.adminEmail,
        passwordHash: hash,
        name: config.adminName,
        role: 'admin',
      });
    }

    const existingDemo = await this.findUserByEmail(config.demoUserEmail);
    if (!existingDemo) {
      const hash = await bcrypt.hash(config.demoUserPassword, 10);
      await this.createUser({
        email: config.demoUserEmail,
        passwordHash: hash,
        name: config.demoUserName,
        role: 'user',
      });
    }
  }

  async close() {
    await this.pool.end();
  }

  async findUserByEmail(email) {
    const { rows } = await this.pool.query(
      'SELECT id, email, password_hash, name, role, created_at FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      email: r.email,
      passwordHash: r.password_hash,
      name: r.name,
      role: r.role,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  async findUserById(id) {
    const { rows } = await this.pool.query(
      'SELECT id, email, password_hash, name, role, created_at FROM users WHERE id = $1',
      [id]
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      email: r.email,
      passwordHash: r.password_hash,
      name: r.name,
      role: r.role,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  async createUser({ email, passwordHash, name, role = 'user' }) {
    const id = crypto.randomUUID();
    const safeRole = role === 'admin' ? 'admin' : 'user';
    const { rows } = await this.pool.query(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email, password_hash, name, role, created_at`,
      [id, email.toLowerCase().trim(), passwordHash, name.trim(), safeRole]
    );
    const r = rows[0];
    return {
      id: r.id,
      email: r.email,
      passwordHash: r.password_hash,
      name: r.name,
      role: r.role,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  async listMatches() {
    const { rows } = await this.pool.query(
      'SELECT id, state_json, current_seq, cycle, updated_at FROM matches ORDER BY id ASC'
    );
    return rows.map((r) => ({
      id: r.id,
      state: r.state_json,
      seq: Number(r.current_seq),
      cycle: r.cycle,
      updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at,
    }));
  }

  async getMatch(matchId) {
    const { rows } = await this.pool.query(
      'SELECT id, state_json, current_seq, cycle, updated_at FROM matches WHERE id = $1',
      [matchId]
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      state: r.state_json,
      seq: Number(r.current_seq),
      cycle: r.cycle,
      updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at,
    };
  }

  async saveMatchAndBall(matchId, { state, seq, cycle, ball }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE matches
         SET status = $2, current_seq = $3, cycle = $4, state_json = $5::jsonb, updated_at = NOW()
         WHERE id = $1`,
        [matchId, state.status, seq, cycle, JSON.stringify(state)]
      );

      if (ball) {
        await client.query(
          `INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over, display_over,
            is_legal, extra_type, bat_runs, extra_runs, total_runs,
            is_wicket, dismissal_type, dismissal_text, batter, non_striker, bowler,
            outcome, commentary, score_snapshot, created_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12,
            $13, $14, $15, $16, $17, $18,
            $19, $20, $21::jsonb, $22
          )`,
          [
            matchId,
            ball.seq,
            ball.cycle,
            ball.innings,
            ball.over,
            ball.ballInOver,
            ball.displayOver,
            ball.isLegal,
            ball.extraType,
            ball.batRuns,
            ball.extraRuns,
            ball.totalRuns,
            ball.isWicket,
            ball.dismissalType,
            ball.dismissalText,
            ball.batter,
            ball.nonStriker,
            ball.bowler,
            ball.outcome,
            ball.commentary,
            JSON.stringify(ball.scoreSnapshot),
            ball.createdAt,
          ]
        );
      }

      await client.query('COMMIT');
      return { state, seq, cycle };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async resetMatch(matchId, freshState, nextSeq, nextCycle) {
    await this.pool.query(
      `UPDATE matches
       SET status = $2, current_seq = $3, cycle = $4, state_json = $5::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [matchId, freshState.status, nextSeq, nextCycle, JSON.stringify(freshState)]
    );
    return { state: freshState, seq: nextSeq, cycle: nextCycle };
  }

  async getBallsAfterSeq(matchId, lastSeq = 0, limit = 500) {
    const { rows } = await this.pool.query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT $3`,
      [matchId, Number(lastSeq) || 0, limit]
    );
    return rows.map(mapBallRow);
  }

  async getRecentBalls(matchId, limit = 60, cycle = null) {
    if (cycle !== null) {
      const { rows } = await this.pool.query(
        `SELECT * FROM (
           SELECT * FROM balls
           WHERE match_id = $1 AND cycle = $2
           ORDER BY seq DESC
           LIMIT $3
         ) sub ORDER BY seq ASC`,
        [matchId, cycle, limit]
      );
      return rows.map(mapBallRow);
    }
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM balls
         WHERE match_id = $1
         ORDER BY seq DESC
         LIMIT $2
       ) sub ORDER BY seq ASC`,
      [matchId, limit]
    );
    return rows.map(mapBallRow);
  }

  async updateBallCommentary(matchId, seq, commentary) {
    await this.pool.query(
      'UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2',
      [matchId, seq, commentary]
    );
  }

  async createPrediction({ matchId, userId, userName, cycle, innings, over, bucket }) {
    const id = crypto.randomUUID();
    const { rows } = await this.pool.query(
      `INSERT INTO predictions (id, match_id, user_id, user_name, cycle, innings, over_num, bucket)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [id, matchId, userId, userName, cycle, innings, over, bucket]
    );
    return mapPredictionRow(rows[0]);
  }

  async getUserPredictions(matchId, userId, cycle = null) {
    if (cycle !== null) {
      const { rows } = await this.pool.query(
        `SELECT * FROM predictions
         WHERE match_id = $1 AND user_id = $2 AND cycle = $3
         ORDER BY cycle ASC, innings ASC, over_num ASC`,
        [matchId, userId, cycle]
      );
      return rows.map(mapPredictionRow);
    }
    const { rows } = await this.pool.query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY cycle ASC, innings ASC, over_num ASC`,
      [matchId, userId]
    );
    return rows.map(mapPredictionRow);
  }

  async scoreOverPredictions(matchId, cycle, innings, over, actualRuns) {
    const { rows } = await this.pool.query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND points IS NULL`,
      [matchId, cycle, innings, over]
    );
    const scored = [];
    for (const row of rows) {
      const { actualBucket, points, outcome } = scorePrediction(row.bucket, actualRuns);
      const updated = await this.pool.query(
        `UPDATE predictions
         SET actual_runs = $2, actual_bucket = $3, points = $4, scored_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [row.id, actualRuns, actualBucket, points]
      );
      scored.push({ ...mapPredictionRow(updated.rows[0]), outcome });
    }
    return scored;
  }

  async getLeaderboard(matchId, limit = 50) {
    const { rows } = await this.pool.query(
      `SELECT
         user_id,
         MAX(user_name) AS name,
         COALESCE(SUM(points), 0)::int AS points,
         COUNT(*) FILTER (WHERE points = 10)::int AS exact_hits,
         COUNT(*) FILTER (WHERE points = 3)::int AS adjacent_hits,
         COUNT(*) FILTER (WHERE points = 0)::int AS misses,
         COUNT(*)::int AS total_predictions,
         COUNT(*) FILTER (WHERE points IS NOT NULL)::int AS scored_predictions
       FROM predictions
       WHERE match_id = $1
       GROUP BY user_id
       ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, name ASC
       LIMIT $2`,
      [matchId, limit]
    );
    return rows.map((r, idx) => ({
      rank: idx + 1,
      userId: r.user_id,
      name: r.name,
      points: r.points,
      exactHits: r.exact_hits,
      adjacentHits: r.adjacent_hits,
      misses: r.misses,
      totalPredictions: r.total_predictions,
      scoredPredictions: r.scored_predictions,
    }));
  }

  async createChatMessage({ matchId, userId, userName, userRole, text }) {
    const id = crypto.randomUUID();
    const { rows } = await this.pool.query(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [id, matchId, userId, userName, userRole, text]
    );
    const r = rows[0];
    return {
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      userName: r.user_name,
      userRole: r.user_role,
      text: r.text,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  async getRecentChat(matchId, limit = 50) {
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM chat_messages
         WHERE match_id = $1
         ORDER BY created_at DESC
         LIMIT $2
       ) sub ORDER BY created_at ASC`,
      [matchId, limit]
    );
    return rows.map((r) => ({
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      userName: r.user_name,
      userRole: r.user_role,
      text: r.text,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    }));
  }
}
