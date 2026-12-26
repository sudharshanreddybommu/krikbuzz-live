export const VALID_BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Bucket index helper for exact (10 pts) / adjacent (3 pts) scoring.
 */
export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const predIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIdx = VALID_BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) {
    return { actualBucket, points: 0, outcome: 'invalid' };
  }
  const diff = Math.abs(predIdx - actualIdx);
  if (diff === 0) return { actualBucket, points: 10, outcome: 'exact' };
  if (diff === 1) return { actualBucket, points: 3, outcome: 'adjacent' };
  return { actualBucket, points: 0, outcome: 'miss' };
}

export function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const remainder = legalBalls % 6;
  return `${completed}.${remainder}`;
}

export function calcRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number((runs / (legalBalls / 6)).toFixed(2));
}

export function calcRequiredRunRate(target, runs, legalBalls, oversLimit) {
  if (!target) return null;
  const remainingRuns = target - runs;
  if (remainingRuns <= 0) return 0;
  const remainingBalls = oversLimit * 6 - legalBalls;
  if (remainingBalls <= 0) return null;
  return Number((remainingRuns / (remainingBalls / 6)).toFixed(2));
}

function createInningsState(battingTeam, bowlingTeam, number, target = null) {
  const batters = battingTeam.batters.map((name, idx) => ({
    name,
    order: idx + 1,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    isOut: false,
    dismissal: '',
    hasBatted: idx < 2,
  }));

  const bowlers = bowlingTeam.bowlers.map((name) => ({
    name,
    legalBalls: 0,
    runs: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
  }));

  return {
    number,
    battingCode: battingTeam.code,
    battingName: battingTeam.name,
    bowlingCode: bowlingTeam.code,
    bowlingName: bowlingTeam.name,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, total: 0 },
    target,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    currentBowlerIdx: 0,
    lastBowlerIdx: -1,
    startedOvers: [], // array of 1-based over numbers that have at least 1 ball
    completedOvers: [], // array of { over, runs, wickets, legalBalls }
    activeOverRuns: 0,
    activeOverWickets: 0,
    activeOverLegalBalls: 0,
    activeOverLog: [], // compact outcome strings for current over
    isComplete: false,
    batters,
    bowlers,
    fallOfWickets: [],
  };
}

export function createInitialMatchState(matchMeta, oversLimit = 6) {
  const [teamA, teamB] = matchMeta.teams;
  return {
    id: matchMeta.id,
    title: matchMeta.title,
    subtitle: matchMeta.subtitle || '',
    venue: matchMeta.venue || 'Krikbuzz Stadium',
    format: `T${oversLimit}`,
    oversLimit,
    teams: [
      { code: teamA.code, name: teamA.name, color: teamA.color, batters: teamA.batters, bowlers: teamA.bowlers },
      { code: teamB.code, name: teamB.name, color: teamB.color, batters: teamB.batters, bowlers: teamB.bowlers },
    ],
    status: 'live',
    currentInnings: 1,
    resultText: '',
    tossText: `${teamA.name} won the toss and elected to bat`,
    pauseTicksRemaining: 0,
    innings: [createInningsState(teamA, teamB, 1, null)],
  };
}

function chooseNextBowler(innings) {
  const total = innings.bowlers.length;
  // Rotate bowlers avoiding bowling two consecutive overs when possible
  for (let offset = 1; offset <= total; offset++) {
    const candidate = (innings.currentBowlerIdx + offset) % total;
    if (candidate !== innings.currentBowlerIdx) {
      return candidate;
    }
  }
  return innings.currentBowlerIdx;
}

/**
 * Generates a realistic cricket delivery event using either rng() or explicit override.
 * Overrides are great for deterministic unit tests.
 */
export function generateDeliveryEvent(innings, rng = Math.random) {
  const r = rng();
  // Balanced, exciting T6/T20 distribution
  if (r < 0.24) return { type: 'run', batRuns: 0 };
  if (r < 0.56) return { type: 'run', batRuns: 1 };
  if (r < 0.68) return { type: 'run', batRuns: 2 };
  if (r < 0.70) return { type: 'run', batRuns: 3 };
  if (r < 0.83) return { type: 'run', batRuns: 4 };
  if (r < 0.90) return { type: 'run', batRuns: 6 };
  if (r < 0.945) return { type: 'wide', extraRuns: 1 };
  if (r < 0.965) return { type: 'noball', batRuns: rng() < 0.35 ? 1 : 0, extraRuns: 1 };
  // Wicket (skip if already 9 wickets? Actually 10th wicket ends innings cleanly!)
  const dismissalRoll = rng();
  if (dismissalRoll < 0.35) return { type: 'wicket', dismissalType: 'bowled' };
  if (dismissalRoll < 0.75) return { type: 'wicket', dismissalType: 'caught' };
  if (dismissalRoll < 0.90) return { type: 'wicket', dismissalType: 'lbw' };
  return { type: 'wicket', dismissalType: 'run out' };
}

function buildDismissalText(dismissalType, bowlerName, fieldingTeamBatters, rng = Math.random) {
  if (dismissalType === 'bowled') return `b ${bowlerName}`;
  if (dismissalType === 'lbw') return `lbw b ${bowlerName}`;
  if (dismissalType === 'run out') {
    const fielder = fieldingTeamBatters[Math.floor(rng() * fieldingTeamBatters.length)] || 'fielder';
    return `run out (${fielder})`;
  }
  const fielder = fieldingTeamBatters[Math.floor(rng() * fieldingTeamBatters.length)] || 'fielder';
  return `c ${fielder} b ${bowlerName}`;
}

export function buildGroundedBallCommentary(ball, innings) {
  const overLabel = ball.displayOver;
  if (ball.isWicket) {
    return `${overLabel} — WICKET! ${ball.batter} is out (${ball.dismissalText}). ${innings.battingCode} moves to ${innings.runs}/${innings.wickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel} — Wide ball bowled by ${ball.bowler}. ${ball.totalRuns} extra run(s) added; ${innings.battingCode} ${innings.runs}/${innings.wickets}.`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel} — No-ball by ${ball.bowler}${ball.batRuns > 0 ? `, ${ball.batRuns} off the bat` : ''}. ${ball.totalRuns} total run(s); ${innings.battingCode} ${innings.runs}/${innings.wickets}.`;
  }
  if (ball.batRuns === 6) {
    return `${overLabel} — SIX! ${ball.batter} hits ${ball.bowler} for 6 runs. Score: ${innings.runs}/${innings.wickets} (${formatOvers(innings.legalBalls)} ov).`;
  }
  if (ball.batRuns === 4) {
    return `${overLabel} — FOUR! ${ball.batter} scores 4 runs off ${ball.bowler}. Score: ${innings.runs}/${innings.wickets} (${formatOvers(innings.legalBalls)} ov).`;
  }
  if (ball.batRuns === 0) {
    return `${overLabel} — Dot ball. ${ball.bowler} to ${ball.batter}, no run.`;
  }
  return `${overLabel} — ${ball.batRuns} run${ball.batRuns === 1 ? '' : 's'} taken by ${ball.batter} off ${ball.bowler}.`;
}

/**
 * Pure state transition: applies one delivery (or auto-loops to a new cycle if completed).
 * Always increments `seq` strictly monotonically.
 */
export function applyDelivery(prevState, prevSeq, prevCycle, eventOverride = null, rng = Math.random) {
  const state = structuredClone(prevState);
  let cycle = prevCycle;
  let cycleReset = false;

  // If match is completed, immediately start a fresh cycle with a monotonically higher seq
  if (state.status === 'completed') {
    const fresh = createInitialMatchState(
      {
        id: state.id,
        title: state.title,
        subtitle: state.subtitle,
        venue: state.venue,
        teams: state.teams,
      },
      state.oversLimit
    );
    Object.assign(state, fresh);
    cycle += 1;
    cycleReset = true;
  }

  // If innings break, move seamlessly into innings 2
  if (state.status === 'innings_break') {
    const first = state.innings[0];
    const target = first.runs + 1;
    const battingTeam = state.teams.find((t) => t.code === first.bowlingCode);
    const bowlingTeam = state.teams.find((t) => t.code === first.battingCode);
    state.innings.push(createInningsState(battingTeam, bowlingTeam, 2, target));
    state.currentInnings = 2;
    state.status = 'live';
  }

  const innings = state.innings[state.currentInnings - 1];
  const fieldingTeam = state.teams.find((t) => t.code === innings.bowlingCode);
  const event = eventOverride || generateDeliveryEvent(innings, rng);

  const overNum = Math.floor(innings.legalBalls / 6) + 1;
  const isFirstBallOfOver = innings.activeOverLegalBalls === 0 && !innings.startedOvers.includes(overNum);
  if (isFirstBallOfOver) {
    innings.startedOvers.push(overNum);
    innings.activeOverRuns = 0;
    innings.activeOverWickets = 0;
    innings.activeOverLegalBalls = 0;
    innings.activeOverLog = [];
  }

  const striker = innings.batters[innings.strikerIdx];
  const nonStriker = innings.batters[innings.nonStrikerIdx];
  const bowler = innings.bowlers[innings.currentBowlerIdx];

  let isLegal = true;
  let extraType = null;
  let batRuns = 0;
  let extraRuns = 0;
  let isWicket = false;
  let dismissalType = null;
  let dismissalText = null;
  let outcome = '0';

  if (event.type === 'wide') {
    isLegal = false;
    extraType = 'wide';
    extraRuns = event.extraRuns ?? 1;
    innings.extras.wides += extraRuns;
    innings.extras.total += extraRuns;
    bowler.wides += extraRuns;
    outcome = extraRuns > 1 ? `WD+${extraRuns - 1}` : 'WD';
  } else if (event.type === 'noball') {
    isLegal = false;
    extraType = 'noball';
    extraRuns = event.extraRuns ?? 1;
    batRuns = event.batRuns ?? 0;
    innings.extras.noBalls += extraRuns;
    innings.extras.total += extraRuns;
    bowler.noBalls += extraRuns;
    striker.runs += batRuns;
    if (batRuns === 4) striker.fours += 1;
    if (batRuns === 6) striker.sixes += 1;
    outcome = batRuns > 0 ? `NB+${batRuns}` : 'NB';
  } else if (event.type === 'wicket') {
    isLegal = true;
    isWicket = true;
    dismissalType = event.dismissalType || 'bowled';
    dismissalText =
      event.dismissalText ||
      buildDismissalText(dismissalType, bowler.name, fieldingTeam.batters, rng);
    striker.balls += 1;
    striker.isOut = true;
    striker.dismissal = dismissalText;
    innings.wickets += 1;
    if (dismissalType !== 'run out') {
      bowler.wickets += 1;
    }
    outcome = 'W';
    innings.fallOfWickets.push({
      wicket: innings.wickets,
      runs: innings.runs,
      over: formatOvers(innings.legalBalls + 1),
      batter: striker.name,
    });
  } else {
    isLegal = true;
    batRuns = Math.max(0, Math.min(6, event.batRuns ?? 0));
    striker.runs += batRuns;
    striker.balls += 1;
    if (batRuns === 4) striker.fours += 1;
    if (batRuns === 6) striker.sixes += 1;
    outcome = String(batRuns);
  }

  const totalRuns = batRuns + extraRuns;
  innings.runs += totalRuns;
  bowler.runs += totalRuns;
  innings.activeOverRuns += totalRuns;
  if (isWicket) innings.activeOverWickets += 1;

  let ballInOver;
  if (isLegal) {
    innings.legalBalls += 1;
    bowler.legalBalls += 1;
    innings.activeOverLegalBalls += 1;
    ballInOver = innings.activeOverLegalBalls;
  } else {
    ballInOver = innings.activeOverLegalBalls + 1;
  }

  const displayOver = isLegal
    ? `${overNum - 1}.${ballInOver}`
    : `${overNum - 1}.${innings.activeOverLegalBalls} (${extraType === 'wide' ? 'WD' : 'NB'})`;

  innings.activeOverLog.push(outcome);

  // Swap batter on dismissal
  if (isWicket && innings.wickets < 10 && innings.nextBatterIdx < innings.batters.length) {
    innings.strikerIdx = innings.nextBatterIdx;
    innings.batters[innings.strikerIdx].hasBatted = true;
    innings.nextBatterIdx += 1;
  }

  // Strike rotation on odd runs off the bat (if not wicket)
  if (!isWicket && batRuns % 2 === 1) {
    const tmp = innings.strikerIdx;
    innings.strikerIdx = innings.nonStrikerIdx;
    innings.nonStrikerIdx = tmp;
  }

  let completedOver = null;
  let inningsJustEnded = false;
  let matchJustCompleted = false;

  const isAllOut = innings.wickets >= 10;
  const isTargetChased = innings.number === 2 && innings.target !== null && innings.runs >= innings.target;
  const isOverComplete = isLegal && innings.activeOverLegalBalls === 6;
  const isOversExhausted = innings.legalBalls >= state.oversLimit * 6;

  if (isOverComplete) {
    completedOver = {
      cycle,
      innings: innings.number,
      over: overNum,
      runs: innings.activeOverRuns,
      wickets: innings.activeOverWickets,
      legalBalls: innings.activeOverLegalBalls,
    };
    innings.completedOvers.push(completedOver);

    // Swap strike at end of over
    const tmp = innings.strikerIdx;
    innings.strikerIdx = innings.nonStrikerIdx;
    innings.nonStrikerIdx = tmp;

    // Reset active over counters & rotate bowler if innings continues
    if (!isOversExhausted && !isAllOut && !isTargetChased) {
      innings.activeOverRuns = 0;
      innings.activeOverWickets = 0;
      innings.activeOverLegalBalls = 0;
      innings.currentBowlerIdx = chooseNextBowler(innings);
    }
  } else if (isAllOut || isTargetChased) {
    // Score the partial over cleanly on innings completion
    completedOver = {
      cycle,
      innings: innings.number,
      over: overNum,
      runs: innings.activeOverRuns,
      wickets: innings.activeOverWickets,
      legalBalls: innings.activeOverLegalBalls,
    };
    innings.completedOvers.push(completedOver);
  }

  if (isAllOut || isOversExhausted || isTargetChased) {
    innings.isComplete = true;
    inningsJustEnded = true;
    if (innings.number === 1) {
      // Transition cleanly into innings 2 on next ball, mark innings_break so UI shows it!
      state.status = 'innings_break';
      state.resultText = `${innings.battingName} scored ${innings.runs}/${innings.wickets}. Target for ${innings.bowlingName}: ${innings.runs + 1}`;
    } else {
      state.status = 'completed';
      matchJustCompleted = true;
      const first = state.innings[0];
      if (innings.runs >= innings.target) {
        const wktsLeft = 10 - innings.wickets;
        state.resultText = `${innings.battingName} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
      } else if (innings.runs === first.runs) {
        state.resultText = `Match tied (${first.runs} each)`;
      } else {
        const margin = first.runs - innings.runs;
        state.resultText = `${first.battingName} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  const nextSeq = prevSeq + 1;

  const ball = {
    seq: nextSeq,
    matchId: state.id,
    cycle,
    innings: innings.number,
    over: overNum,
    ballInOver,
    displayOver,
    isLegal,
    extraType,
    batRuns,
    extraRuns,
    totalRuns,
    isWicket,
    dismissalType,
    dismissalText,
    batter: striker.name,
    nonStriker: nonStriker.name,
    bowler: bowler.name,
    outcome,
    commentary: '',
    createdAt: new Date().toISOString(),
  };

  ball.commentary = buildGroundedBallCommentary(ball, innings);
  ball.scoreSnapshot = buildScoreSummary(state, nextSeq, cycle);

  return {
    state,
    seq: nextSeq,
    cycle,
    ball,
    completedOver,
    inningsJustEnded,
    matchJustCompleted,
    cycleReset,
  };
}

export function buildScoreSummary(state, seq, cycle) {
  const inn = state.innings[state.currentInnings - 1];
  const rrr =
    inn.number === 2 && inn.target !== null
      ? calcRequiredRunRate(inn.target, inn.runs, inn.legalBalls, state.oversLimit)
      : null;

  return {
    seq,
    cycle,
    status: state.status,
    currentInnings: state.currentInnings,
    battingCode: inn.battingCode,
    battingName: inn.battingName,
    bowlingCode: inn.bowlingCode,
    bowlingName: inn.bowlingName,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: formatOvers(inn.legalBalls),
    oversLimit: state.oversLimit,
    crr: calcRunRate(inn.runs, inn.legalBalls),
    target: inn.target,
    rrr,
    extras: inn.extras,
    resultText: state.resultText,
    currentOver: Math.min(state.oversLimit, Math.floor(inn.legalBalls / 6) + 1),
    startedOvers: [...inn.startedOvers],
    activeOverLog: [...inn.activeOverLog],
  };
}

export function buildFullScorecard(state, seq, cycle) {
  const activeInn = state.innings[state.currentInnings - 1];
  const summary = buildScoreSummary(state, seq, cycle);

  const inningsSummaries = state.innings.map((inn) => ({
    number: inn.number,
    battingCode: inn.battingCode,
    battingName: inn.battingName,
    bowlingCode: inn.bowlingCode,
    bowlingName: inn.bowlingName,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: formatOvers(inn.legalBalls),
    crr: calcRunRate(inn.runs, inn.legalBalls),
    target: inn.target,
    rrr:
      inn.number === 2 && inn.target !== null
        ? calcRequiredRunRate(inn.target, inn.runs, inn.legalBalls, state.oversLimit)
        : null,
    extras: inn.extras,
    isComplete: inn.isComplete,
    startedOvers: [...inn.startedOvers],
    completedOvers: [...inn.completedOvers],
    batters: inn.batters
      .filter((b) => b.hasBatted)
      .map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
        isOut: b.isOut,
        dismissal: b.dismissal,
        isStriker: inn.number === activeInn.number && b.name === inn.batters[inn.strikerIdx]?.name && !b.isOut,
        isNonStriker: inn.number === activeInn.number && b.name === inn.batters[inn.nonStrikerIdx]?.name && !b.isOut,
      })),
    bowlers: inn.bowlers
      .filter((bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0 || bw.name === inn.bowlers[inn.currentBowlerIdx]?.name)
      .map((bw) => ({
        name: bw.name,
        overs: formatOvers(bw.legalBalls),
        legalBalls: bw.legalBalls,
        runs: bw.runs,
        wickets: bw.wickets,
        wides: bw.wides,
        noBalls: bw.noBalls,
        economy: bw.legalBalls > 0 ? Number((bw.runs / (bw.legalBalls / 6)).toFixed(2)) : 0,
        isCurrent: inn.number === activeInn.number && bw.name === inn.bowlers[inn.currentBowlerIdx]?.name,
      })),
    fallOfWickets: inn.fallOfWickets,
  }));

  const strikerObj = activeInn.batters[activeInn.strikerIdx];
  const nonStrikerObj = activeInn.batters[activeInn.nonStrikerIdx];
  const bowlerObj = activeInn.bowlers[activeInn.currentBowlerIdx];

  return {
    ...summary,
    title: state.title,
    subtitle: state.subtitle,
    venue: state.venue,
    format: state.format,
    tossText: state.tossText,
    teams: state.teams.map((t) => ({ code: t.code, name: t.name, color: t.color })),
    striker: strikerObj
      ? {
          name: strikerObj.name,
          runs: strikerObj.runs,
          balls: strikerObj.balls,
          fours: strikerObj.fours,
          sixes: strikerObj.sixes,
          strikeRate: strikerObj.balls > 0 ? Number(((strikerObj.runs / strikerObj.balls) * 100).toFixed(1)) : 0,
          isOut: strikerObj.isOut,
        }
      : null,
    nonStriker: nonStrikerObj
      ? {
          name: nonStrikerObj.name,
          runs: nonStrikerObj.runs,
          balls: nonStrikerObj.balls,
          fours: nonStrikerObj.fours,
          sixes: nonStrikerObj.sixes,
          strikeRate:
            nonStrikerObj.balls > 0 ? Number(((nonStrikerObj.runs / nonStrikerObj.balls) * 100).toFixed(1)) : 0,
          isOut: nonStrikerObj.isOut,
        }
      : null,
    currentBowler: bowlerObj
      ? {
          name: bowlerObj.name,
          overs: formatOvers(bowlerObj.legalBalls),
          runs: bowlerObj.runs,
          wickets: bowlerObj.wickets,
          economy: bowlerObj.legalBalls > 0 ? Number((bowlerObj.runs / (bowlerObj.legalBalls / 6)).toFixed(2)) : 0,
        }
      : null,
    innings: inningsSummaries,
  };
}

/**
 * Checks whether an over is locked for prediction.
 * An over locks the moment its first ball is bowled (or once that innings/match has passed it).
 */
export function isOverLocked(state, inningsNum, overNum) {
  if (state.status === 'completed') return true;
  if (inningsNum < state.currentInnings) return true;
  if (inningsNum === state.currentInnings) {
    const inn = state.innings[inningsNum - 1];
    if (!inn) return true;
    if (inn.isComplete) return true;
    if (inn.startedOvers.includes(overNum)) return true;
    const activeStartedMax = inn.startedOvers.length > 0 ? Math.max(...inn.startedOvers) : 0;
    if (overNum <= activeStartedMax) return true;
  }
  return false;
}

/**
 * Builds the strict, minimal JSON object sent to Gemini for grounded Q&A and commentary.
 */
export function buildGroundedMatchContext(state, seq, cycle, recentBalls) {
  const scorecard = buildFullScorecard(state, seq, cycle);
  const currentCycleBalls = recentBalls
    .filter((b) => b.cycle === cycle)
    .map((b) => ({
      seq: b.seq,
      innings: b.innings,
      over: b.over,
      displayOver: b.displayOver,
      outcome: b.outcome,
      batter: b.batter,
      bowler: b.bowler,
      batRuns: b.batRuns,
      extraType: b.extraType,
      extraRuns: b.extraRuns,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
      dismissalText: b.dismissalText,
    }));

  return {
    matchId: state.id,
    title: state.title,
    venue: state.venue,
    format: state.format,
    status: state.status,
    tossText: state.tossText,
    resultText: state.resultText,
    scorecard: {
      currentInnings: scorecard.currentInnings,
      batting: scorecard.battingName,
      bowling: scorecard.bowlingName,
      runs: scorecard.runs,
      wickets: scorecard.wickets,
      overs: scorecard.overs,
      oversLimit: scorecard.oversLimit,
      crr: scorecard.crr,
      target: scorecard.target,
      rrr: scorecard.rrr,
      extras: scorecard.extras,
      striker: scorecard.striker,
      nonStriker: scorecard.nonStriker,
      currentBowler: scorecard.currentBowler,
      innings: scorecard.innings.map((i) => ({
        number: i.number,
        battingName: i.battingName,
        bowlingName: i.bowlingName,
        runs: i.runs,
        wickets: i.wickets,
        overs: i.overs,
        crr: i.crr,
        target: i.target,
        extras: i.extras,
        completedOvers: i.completedOvers,
        batters: i.batters,
        bowlers: i.bowlers,
        fallOfWickets: i.fallOfWickets,
      })),
    },
    ballHistory: currentCycleBalls,
  };
}
