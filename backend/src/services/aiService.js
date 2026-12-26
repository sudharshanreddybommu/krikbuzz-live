import { GoogleGenAI } from '@google/genai';

const STRICT_ASK_SYSTEM_INSTRUCTION = `You are Krikbuzz Live's grounded cricket match assistant.
STRICT RULES:
1. You may ONLY use facts, names, numbers, and statistics explicitly present in the provided MATCH_DATA JSON.
2. NEVER invent, estimate, extrapolate, recall from memory, or guess any number, career stat, historical record, weather, pitch report, ranking, or external fact.
3. If the user asks about anything that is NOT explicitly contained in MATCH_DATA (for example: player career stats, IPL/World Cup history, weather, other matches, future predictions, umpire names, or missing players), politely refuse by stating: "I cannot answer that because that information is not present in the current match data."
4. Keep answers concise (1-3 sentences), accurate, and cite exact numbers from MATCH_DATA when answering.`;

const STRICT_COMMENTARY_SYSTEM_INSTRUCTION = `You are a live cricket commentator for Krikbuzz Live.
Write ONE punchy, exciting commentary sentence (max 22 words) for the latest ball using ONLY facts explicitly present in the provided MATCH_DATA and BALL JSON.
NEVER invent any number, speed, shot distance, career stat, weather detail, or external fact.`;

const STRICT_MODERATION_SYSTEM_INSTRUCTION = `You are a strict live sports chat moderator.
Analyze the user's message. Block it if it contains hate speech, slurs, harassment, threats, explicit/NSFW content, self-harm encouragement, spam/scams, phishing links, or severe profanity.
Allow normal cricket banter, cheering, criticism of shots/bowling, and friendly trash talk.
Respond ONLY with strict JSON: {"allowed": true|false, "reason": "short reason"}`;

// Fast deterministic moderation patterns (always runs before broadcasting or calling Gemini)
const BLOCKED_PATTERNS = [
  { regex: /\b(kill yourself|kys|suicide)\b/i, reason: 'Self-harm or abusive content is not allowed' },
  { regex: /\b(i will kill|murder you|bomb threat|shoot you)\b/i, reason: 'Threats or violent content are not allowed' },
  { regex: /\b(nigger|faggot|retard|chink|spic|kike)\b/i, reason: 'Hate speech or slurs are not allowed' },
  { regex: /\b(fuck|shit|bitch|asshole|bastard|cunt|motherfucker|dickhead)\b/i, reason: 'Profanity is not allowed in live fan chat' },
  { regex: /(https?:\/\/[^\s]*(bit\.ly|tinyurl|t\.me|free-money|crypto-airdrop))/i, reason: 'Suspicious or spam links are not allowed' },
  { regex: /(.)\1{9,}/, reason: 'Spam repetition is not allowed' },
];

export class AiService {
  constructor(config) {
    this.apiKey = config.geminiApiKey;
    this.model = config.geminiModel || 'gemini-2.5-flash';
    this.client = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
  }

  get enabled() {
    return Boolean(this.client);
  }

  async moderateChatMessage(rawText) {
    const text = String(rawText || '').trim();
    if (!text) {
      return { allowed: false, reason: 'Message cannot be empty', source: 'rule' };
    }

    // 1. Deterministic check (instant, zero latency, always active)
    for (const rule of BLOCKED_PATTERNS) {
      if (rule.regex.test(text)) {
        return { allowed: false, reason: rule.reason, source: 'rule' };
      }
    }

    // 2. Gemini moderation when API key is configured
    if (this.client) {
      try {
        const res = await this.client.models.generateContent({
          model: this.model,
          contents: `Message to moderate: ${JSON.stringify(text)}`,
          config: {
            systemInstruction: STRICT_MODERATION_SYSTEM_INSTRUCTION,
            temperature: 0,
            responseMimeType: 'application/json',
          },
        });
        const parsed = JSON.parse((res.text || '{}').trim());
        if (typeof parsed.allowed === 'boolean') {
          return {
            allowed: parsed.allowed,
            reason: parsed.reason || (parsed.allowed ? 'ok' : 'Flagged by AI moderation'),
            source: 'gemini',
          };
        }
      } catch (err) {
        console.warn('[AI] Moderation fallback to rules:', err.message);
      }
    }

    return { allowed: true, reason: 'ok', source: this.client ? 'rule-fallback' : 'rule' };
  }

  async generateBallCommentary(ball, matchContext) {
    // Only call Gemini for notable deliveries (wickets, fours, sixes) to keep latency & cost low
    const isNotable = ball.isWicket || ball.batRuns === 4 || ball.batRuns === 6;
    if (!this.client || !isNotable) {
      return ball.commentary;
    }

    try {
      const payload = {
        BALL: {
          displayOver: ball.displayOver,
          batter: ball.batter,
          bowler: ball.bowler,
          outcome: ball.outcome,
          batRuns: ball.batRuns,
          extraType: ball.extraType,
          totalRuns: ball.totalRuns,
          isWicket: ball.isWicket,
          dismissalText: ball.dismissalText,
        },
        MATCH_DATA: {
          title: matchContext.title,
          scorecard: {
            batting: matchContext.scorecard.batting,
            runs: matchContext.scorecard.runs,
            wickets: matchContext.scorecard.wickets,
            overs: matchContext.scorecard.overs,
            crr: matchContext.scorecard.crr,
            target: matchContext.scorecard.target,
          },
        },
      };

      const res = await this.client.models.generateContent({
        model: this.model,
        contents: JSON.stringify(payload),
        config: {
          systemInstruction: STRICT_COMMENTARY_SYSTEM_INSTRUCTION,
          temperature: 0.4,
          maxOutputTokens: 60,
        },
      });
      const text = (res.text || '').trim();
      if (text && text.length <= 220) {
        return text;
      }
    } catch (err) {
      console.warn('[AI] Commentary fallback:', err.message);
    }
    return ball.commentary;
  }

  async askMatch(question, matchContext) {
    const cleanQuestion = String(question || '').trim();
    if (!cleanQuestion) {
      return {
        answer: 'Please enter a question about the current match.',
        grounded: true,
        source: 'validation',
      };
    }

    if (this.client) {
      try {
        const prompt = `MATCH_DATA (ONLY allowed source of truth):\n${JSON.stringify(matchContext)}\n\nQUESTION: ${cleanQuestion}`;
        const res = await this.client.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction: STRICT_ASK_SYSTEM_INSTRUCTION,
            temperature: 0,
            maxOutputTokens: 250,
          },
        });
        const text = (res.text || '').trim();
        if (text) {
          return {
            answer: text,
            grounded: true,
            source: 'gemini',
            model: this.model,
          };
        }
      } catch (err) {
        console.warn('[AI] Ask fallback to grounded local responder:', err.message);
      }
    }

    return {
      answer: this.localGroundedAnswer(cleanQuestion, matchContext),
      grounded: true,
      source: 'local-grounded',
      model: 'grounded-fallback',
    };
  }

  /**
   * Strict, deterministic local responder used when GEMINI_API_KEY is not configured.
   * Only reads explicit fields from matchContext and explicitly refuses anything outside it.
   */
  localGroundedAnswer(question, ctx) {
    const q = question.toLowerCase();
    const sc = ctx.scorecard;
    const refusal =
      'I cannot answer that because that information is not present in the current match data.';

    // Explicitly refuse common out-of-scope questions
    const outOfScopeKeywords = [
      'weather',
      'rain',
      'temperature',
      'humidity',
      'career',
      'world cup',
      'ipl',
      'ranking',
      'umpire',
      'referee',
      'ticket',
      'salary',
      'age',
      'birthday',
      'wife',
      'coach',
      'stadium capacity',
      'previous match',
      'head to head',
      'who will win',
      'predict',
      'century',
      'highest score ever',
      'bitcoin',
      'president',
      'capital of',
    ];
    if (outOfScopeKeywords.some((kw) => q.includes(kw))) {
      return refusal;
    }

    if (q.includes('score') || q.includes('total') || q.includes('status') || q.includes('winning') || q.includes('who won')) {
      if (ctx.resultText && ctx.status === 'completed') {
        return `${ctx.title} is completed. ${ctx.resultText}. Current innings scorecard: ${sc.batting} ${sc.runs}/${sc.wickets} in ${sc.overs} overs (CRR ${sc.crr}).`;
      }
      const targetNote = sc.target !== null ? ` Target: ${sc.target}${sc.rrr !== null ? ` (RRR ${sc.rrr})` : ''}.` : '';
      return `${sc.batting} is ${sc.runs}/${sc.wickets} in ${sc.overs} overs (limit ${sc.oversLimit}) with a run rate of ${sc.crr}.${targetNote}`;
    }

    if (q.includes('target') || q.includes('need') || q.includes('required')) {
      if (sc.target === null) {
        return `There is no target yet because this is innings ${sc.currentInnings} (${sc.batting} batting at ${sc.runs}/${sc.wickets} in ${sc.overs} overs).`;
      }
      const remaining = Math.max(0, sc.target - sc.runs);
      return `The target is ${sc.target}. ${sc.batting} has ${sc.runs}/${sc.wickets} in ${sc.overs} overs, needing ${remaining} run${remaining === 1 ? '' : 's'}${sc.rrr !== null ? ` at a required run rate of ${sc.rrr}` : ''}.`;
    }

    if (q.includes('run rate') || q.includes('crr') || q.includes('rrr')) {
      const rrrPart = sc.rrr !== null ? ` Required run rate is ${sc.rrr}.` : '';
      return `${sc.batting}'s current run rate is ${sc.crr} (${sc.runs} runs in ${sc.overs} overs).${rrrPart}`;
    }

    if (q.includes('last ball') || q.includes('latest') || q.includes('recent')) {
      const balls = ctx.ballHistory || [];
      if (balls.length === 0) {
        return 'No balls have been bowled yet in the current match cycle.';
      }
      const last = balls[balls.length - 1];
      return `Latest ball (seq #${last.seq}, ${last.displayOver}): ${last.bowler} to ${last.batter} — outcome ${last.outcome} (${last.totalRuns} run${last.totalRuns === 1 ? '' : 's'}${last.isWicket ? `, wicket: ${last.dismissalText}` : ''}).`;
    }

    if (q.includes('extra') || q.includes('wide') || q.includes('no ball') || q.includes('noball')) {
      return `Current innings extras for ${sc.batting}: ${sc.extras.total} total (${sc.extras.wides} wides, ${sc.extras.noBalls} no-balls).`;
    }

    if (q.includes('venue') || q.includes('ground') || q.includes('where')) {
      return `This match (${ctx.title}) is being played at ${ctx.venue}.`;
    }

    if (q.includes('toss')) {
      return ctx.tossText || refusal;
    }

    if (q.includes('wicket') || q.includes('out') || q.includes('fall')) {
      const currentInn = sc.innings[sc.currentInnings - 1];
      if (!currentInn || currentInn.fallOfWickets.length === 0) {
        return `No wickets have fallen yet in innings ${sc.currentInnings} (${sc.batting} ${sc.runs}/${sc.wickets}).`;
      }
      const list = currentInn.fallOfWickets
        .map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.over} ov)`)
        .join(', ');
      return `Fall of wickets in innings ${sc.currentInnings}: ${list}.`;
    }

    if (q.includes('batter') || q.includes('batsman') || q.includes('striker') || q.includes('crease') || q.includes('batting')) {
      const s = sc.striker;
      const ns = sc.nonStriker;
      if (!s) return refusal;
      const nsText = ns ? ` Non-striker: ${ns.name} ${ns.runs} (${ns.balls}b, SR ${ns.strikeRate}).` : '';
      return `Striker: ${s.name} ${s.runs} (${s.balls}b, ${s.fours}x4, ${s.sixes}x6, SR ${s.strikeRate}).${nsText}`;
    }

    if (q.includes('bowler') || q.includes('bowling')) {
      const bw = sc.currentBowler;
      if (!bw) return refusal;
      return `Current bowler: ${bw.name} — ${bw.wickets}/${bw.runs} in ${bw.overs} overs (econ ${bw.economy}).`;
    }

    if (q.includes('six') || q.includes('four') || q.includes('boundary')) {
      const balls = ctx.ballHistory || [];
      const sixes = balls.filter((b) => b.batRuns === 6).length;
      const fours = balls.filter((b) => b.batRuns === 4).length;
      return `In the current match cycle's recorded ball history (${balls.length} balls), there are ${fours} four${fours === 1 ? '' : 's'} and ${sixes} six${sixes === 1 ? '' : 'es'}.`;
    }

    if (q.includes('top scorer') || q.includes('leading run') || q.includes('highest')) {
      const currentInn = sc.innings[sc.currentInnings - 1];
      if (!currentInn || currentInn.batters.length === 0) return refusal;
      const sorted = [...currentInn.batters].sort((a, b) => b.runs - a.runs);
      const top = sorted[0];
      return `Top scorer in innings ${sc.currentInnings} is ${top.name} with ${top.runs} runs off ${top.balls} balls (${top.fours}x4, ${top.sixes}x6, SR ${top.strikeRate}).`;
    }

    if (q.includes('over')) {
      const currentInn = sc.innings[sc.currentInnings - 1];
      if (!currentInn || currentInn.completedOvers.length === 0) {
        return `No overs have been completed yet in innings ${sc.currentInnings}. Current score is ${sc.runs}/${sc.wickets} (${sc.overs} ov).`;
      }
      const summary = currentInn.completedOvers.map((o) => `Over ${o.over}: ${o.runs} runs (${o.wickets}w)`).join('; ');
      return `Completed overs in innings ${sc.currentInnings}: ${summary}.`;
    }

    // Check if the question names a specific batter or bowler present in MATCH_DATA
    for (const inn of sc.innings) {
      for (const b of inn.batters) {
        const lastName = b.name.split(' ').pop().toLowerCase();
        if (q.includes(b.name.toLowerCase()) || (lastName.length >= 4 && q.includes(lastName))) {
          return `${b.name} (innings ${inn.number}): ${b.runs} runs off ${b.balls} balls (${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate})${b.isOut ? ` — out (${b.dismissal})` : ' — not out'}.`;
        }
      }
      for (const bw of inn.bowlers) {
        const lastName = bw.name.split(' ').pop().toLowerCase();
        if (q.includes(bw.name.toLowerCase()) || (lastName.length >= 4 && q.includes(lastName))) {
          return `${bw.name} bowling (innings ${inn.number}): ${bw.wickets}/${bw.runs} in ${bw.overs} overs (economy ${bw.economy}, ${bw.wides}w, ${bw.noBalls}nb).`;
        }
      }
    }

    return refusal;
  }
}
