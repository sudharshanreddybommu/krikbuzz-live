-- Krikbuzz Live PostgreSQL Schema

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'T6 Demo',
  venue TEXT NOT NULL DEFAULT 'Krikbuzz Stadium',
  overs_limit INT NOT NULL DEFAULT 6,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('upcoming', 'live', 'innings_break', 'completed')),
  current_seq BIGINT NOT NULL DEFAULT 0,
  cycle INT NOT NULL DEFAULT 1,
  state_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  cycle INT NOT NULL DEFAULT 1,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_num INT NOT NULL CHECK (over_num >= 1),
  ball_in_over INT NOT NULL CHECK (ball_in_over >= 1),
  display_over TEXT NOT NULL,
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  extra_type TEXT CHECK (extra_type IN ('wide', 'noball')),
  bat_runs INT NOT NULL DEFAULT 0,
  extra_runs INT NOT NULL DEFAULT 0,
  total_runs INT NOT NULL DEFAULT 0,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  dismissal_type TEXT,
  dismissal_text TEXT,
  batter TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  outcome TEXT NOT NULL,
  commentary TEXT NOT NULL DEFAULT '',
  score_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq ASC);
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_over ON balls (match_id, cycle, innings, over_num);

CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  cycle INT NOT NULL DEFAULT 1,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_num INT NOT NULL CHECK (over_num >= 1),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  actual_runs INT,
  actual_bucket TEXT CHECK (actual_bucket IN ('0-5', '6-10', '11+')),
  points INT,
  scored_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, user_id, cycle, innings, over_num)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions (match_id, user_id);
CREATE INDEX IF NOT EXISTS idx_predictions_match_unscored ON predictions (match_id, cycle, innings, over_num) WHERE points IS NULL;

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL DEFAULT 'user',
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages (match_id, created_at DESC);
