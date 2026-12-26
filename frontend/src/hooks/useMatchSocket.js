import { useEffect, useRef, useState } from 'react';
import { getWsUrl } from '../lib/api.js';

/**
 * Connects to Krikbuzz Live native WebSocket Hub with automatic reconnect
 * and exact-order replay via `lastSeq`.
 */
export function useMatchSocket(
  matchId,
  initialSeq,
  { onBall, onOverComplete, onChat, onCommentaryUpdate, onCycleReset } = {}
) {
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting | offline
  const [lastSeq, setLastSeq] = useState(initialSeq || 0);
  const [replayedCount, setReplayedCount] = useState(0);

  const lastSeqRef = useRef(initialSeq || 0);
  const handlersRef = useRef({ onBall, onOverComplete, onChat, onCommentaryUpdate, onCycleReset });

  useEffect(() => {
    handlersRef.current = { onBall, onOverComplete, onChat, onCommentaryUpdate, onCycleReset };
  }, [onBall, onOverComplete, onChat, onCommentaryUpdate, onCycleReset]);

  useEffect(() => {
    if (typeof initialSeq === 'number' && initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
      setLastSeq(initialSeq);
    }
  }, [initialSeq]);

  useEffect(() => {
    if (!matchId) return;
    // Reset sequence tracker when switching match
    lastSeqRef.current = initialSeq || 0;
    setLastSeq(lastSeqRef.current);

    let ws = null;
    let closedByUser = false;
    let retryTimer = null;
    let attempt = 0;

    function connect() {
      if (closedByUser) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const base = getWsUrl();
      const sep = base.includes('?') ? '&' : '?';
      const url = `${base}${sep}matchId=${encodeURIComponent(matchId)}&lastSeq=${lastSeqRef.current}`;

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
        // Explicitly send subscribe message with lastSeq to trigger ordered replay
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            matchId,
            lastSeq: lastSeqRef.current,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'replay_start') {
          setReplayedCount(msg.count || 0);
          return;
        }

        if (msg.type === 'ball') {
          const seq = Number(msg.seq || msg.ball?.seq || 0);
          if (seq > lastSeqRef.current) {
            lastSeqRef.current = seq;
            setLastSeq(seq);
          }
          handlersRef.current.onBall?.(msg);
          return;
        }

        if (msg.type === 'over_complete') {
          handlersRef.current.onOverComplete?.(msg);
          return;
        }

        if (msg.type === 'chat') {
          handlersRef.current.onChat?.(msg.message);
          return;
        }

        if (msg.type === 'commentary_update') {
          handlersRef.current.onCommentaryUpdate?.(msg);
          return;
        }

        if (msg.type === 'cycle_reset') {
          handlersRef.current.onCycleReset?.(msg);
        }
      };

      ws.onclose = () => {
        if (!closedByUser) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };
    }

    function scheduleReconnect() {
      if (closedByUser) return;
      attempt += 1;
      setStatus(attempt > 5 ? 'offline' : 'reconnecting');
      const delay = Math.min(8000, 600 * Math.pow(1.6, Math.min(attempt, 6)));
      retryTimer = window.setTimeout(connect, delay);
    }

    connect();

    return () => {
      closedByUser = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (ws) {
        try {
          ws.close(1000, 'cleanup');
        } catch {
          // ignore
        }
      }
    };
  }, [matchId]); // eslint-disable-line react-hooks/exhaustive-deps

  return { status, lastSeq, replayedCount };
}
