import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDelivery,
  buildGroundedMatchContext,
  calcRunRate,
  createInitialMatchState,
  formatOvers,
  isOverLocked,
  scorePrediction,
} from '../src/engine/cricketEngine.js';
import { SEED_MATCHES } from '../src/engine/matchData.js';
import { AiService } from '../src/services/aiService.js';

test('formatOvers and calcRunRate compute legal-ball overs accurately', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
  assert.equal(calcRunRate(0, 0), 0);
  assert.equal(calcRunRate(12, 6), 12);
  assert.equal(calcRunRate(18, 9), 12);
});

test('scorePrediction awards 10 exact, 3 adjacent, and 0 miss', () => {
  assert.deepEqual(scorePrediction('0-5', 0), { actualBucket: '0-5', points: 10, outcome: 'exact' });
  assert.deepEqual(scorePrediction('0-5', 5), { actualBucket: '0-5', points: 10, outcome: 'exact' });
  assert.deepEqual(scorePrediction('0-5', 8), { actualBucket: '6-10', points: 3, outcome: 'adjacent' });
  assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0, outcome: 'miss' });

  assert.deepEqual(scorePrediction('6-10', 6), { actualBucket: '6-10', points: 10, outcome: 'exact' });
  assert.deepEqual(scorePrediction('6-10', 4), { actualBucket: '0-5', points: 3, outcome: 'adjacent' });
  assert.deepEqual(scorePrediction('6-10', 11), { actualBucket: '11+', points: 3, outcome: 'adjacent' });

  assert.deepEqual(scorePrediction('11+', 15), { actualBucket: '11+', points: 10, outcome: 'exact' });
  assert.deepEqual(scorePrediction('11+', 9), { actualBucket: '6-10', points: 3, outcome: 'adjacent' });
  assert.deepEqual(scorePrediction('11+', 3), { actualBucket: '0-5', points: 0, outcome: 'miss' });
});

test('applyDelivery handles wides, no-balls, legal balls, wickets, and over locking', () => {
  let state = createInitialMatchState(SEED_MATCHES[0], 2);
  let seq = 0;
  let cycle = 1;

  assert.equal(isOverLocked(state, 1, 1), false);

  // Bowl a wide -> legalBalls stays 0, runs = 1, over 1 is now started & locked
  let res = applyDelivery(state, seq, cycle, { type: 'wide', extraRuns: 1 });
  state = res.state;
  seq = res.seq;
  assert.equal(seq, 1);
  assert.equal(state.innings[0].runs, 1);
  assert.equal(state.innings[0].legalBalls, 0);
  assert.equal(state.innings[0].extras.wides, 1);
  assert.equal(isOverLocked(state, 1, 1), true);
  assert.equal(isOverLocked(state, 1, 2), false);

  // Bowl a no-ball with 4 off the bat -> legalBalls stays 0, runs = 1 + 5 = 6
  res = applyDelivery(state, seq, cycle, { type: 'noball', extraRuns: 1, batRuns: 4 });
  state = res.state;
  seq = res.seq;
  assert.equal(state.innings[0].runs, 6);
  assert.equal(state.innings[0].legalBalls, 0);
  assert.equal(state.innings[0].extras.noBalls, 1);

  // Bowl 5 legal singles + 1 wicket to finish over 1
  for (let i = 0; i < 5; i++) {
    res = applyDelivery(state, seq, cycle, { type: 'run', batRuns: 1 });
    state = res.state;
    seq = res.seq;
  }
  assert.equal(res.completedOver, null);
  res = applyDelivery(state, seq, cycle, { type: 'wicket', dismissalType: 'bowled' });
  state = res.state;
  seq = res.seq;

  assert.equal(state.innings[0].legalBalls, 6);
  assert.equal(state.innings[0].wickets, 1);
  assert.equal(state.innings[0].runs, 11);
  assert.ok(res.completedOver);
  assert.equal(res.completedOver.over, 1);
  assert.equal(res.completedOver.runs, 11);
});

test('applyDelivery loops completed match into a new cycle with monotonic seq', () => {
  let state = createInitialMatchState(SEED_MATCHES[0], 1);
  let seq = 0;
  let cycle = 1;

  // Complete innings 1 (6 legal balls of 2 runs = 12)
  for (let i = 0; i < 6; i++) {
    const r = applyDelivery(state, seq, cycle, { type: 'run', batRuns: 2 });
    state = r.state;
    seq = r.seq;
    cycle = r.cycle;
  }
  assert.equal(state.status, 'innings_break');
  assert.equal(seq, 6);

  // Complete innings 2 chase (6 legal balls of 4 runs -> chased on ball 4 = 16 >= 13)
  let r;
  for (let i = 0; i < 4; i++) {
    r = applyDelivery(state, seq, cycle, { type: 'run', batRuns: 4 });
    state = r.state;
    seq = r.seq;
    cycle = r.cycle;
  }
  assert.equal(state.status, 'completed');
  assert.equal(state.innings[1].target, 13);
  assert.equal(seq, 10);

  // Next delivery auto-loops into cycle 2 while keeping seq strictly increasing (11)
  r = applyDelivery(state, seq, cycle, { type: 'run', batRuns: 1 });
  assert.equal(r.cycleReset, true);
  assert.equal(r.cycle, 2);
  assert.equal(r.seq, 11);
  assert.equal(r.state.status, 'live');
  assert.equal(r.state.currentInnings, 1);
  assert.equal(r.state.innings[0].runs, 1);
});

test('AiService grounded fallback refuses external questions and answers strictly from match JSON', async () => {
  const ai = new AiService({ geminiApiKey: '' });
  let state = createInitialMatchState(SEED_MATCHES[0], 6);
  const r = applyDelivery(state, 0, 1, { type: 'run', batRuns: 6 });
  const ctx = buildGroundedMatchContext(r.state, r.seq, r.cycle, [r.ball]);

  const scoreAns = await ai.askMatch('What is the current score?', ctx);
  assert.match(scoreAns.answer, /6\/0/);

  const refusalAns = await ai.askMatch('What is the weather forecast tomorrow?', ctx);
  assert.match(refusalAns.answer, /not present in the current match data/i);

  const careerAns = await ai.askMatch('What is Virat Kohli career batting average?', ctx);
  assert.match(careerAns.answer, /not present in the current match data/i);
});
