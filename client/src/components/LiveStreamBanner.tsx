import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, Square } from 'lucide-react';
import type { LiveStreamStatus } from '../../../shared/types';

interface LiveStreamBannerProps {
  agentName: string;
  speechOrTitle: string;
  stream?: LiveStreamStatus | null;
  onStop?: () => void;
  defaultExpanded?: boolean;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const LiveStreamBanner: React.FC<LiveStreamBannerProps> = ({
  agentName,
  speechOrTitle,
  stream,
  onStop,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [now, setNow] = useState(() => Date.now());
  const startedAtRef = useRef<number>(stream?.startedAt ?? Date.now());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (stream?.startedAt) {
      startedAtRef.current = stream.startedAt;
    }
  }, [stream?.startedAt, speechOrTitle]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [expanded, stream?.thoughtText, stream?.outputText]);

  const totalChars = (stream?.thoughtChars ?? 0) + (stream?.outputChars ?? 0);
  const estTokens = totalChars > 0 ? Math.max(1, Math.round(totalChars / 3.6)) : 0;
  const phaseLabel =
    stream && totalChars > 0
      ? stream.phase === 'thinking'
        ? 'Thinking'
        : 'Writing'
      : 'Working';
  const hasLiveText = Boolean(stream?.thoughtText || stream?.outputText);

  return (
    <div className="live-stream-card" data-testid="live-stream-banner">
      <div className="stage-running-bar live-stream-top">
        <button
          type="button"
          className="live-stream-toggle"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          title="Toggle live AI thought & output stream"
        >
          <span className="proj-status-dot proj-st-running" />
          <span className="live-stream-summary">
            <strong>{agentName}:</strong> {speechOrTitle}
          </span>
          <span className={`stream-phase-pill phase-${stream?.phase ?? 'thinking'}`}>
            <Sparkles size={10} />
            {phaseLabel}
          </span>
          <span className="stream-timer-meta">
            {formatElapsed(now - (stream?.startedAt ?? startedAtRef.current))}
            {estTokens > 0 ? ` · ~${estTokens} tok` : ''}
          </span>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>

        {onStop && (
          <button
            type="button"
            className="btn-secondary-sm"
            style={{ padding: '3px 8px', fontSize: '0.7rem', flexShrink: 0 }}
            onClick={onStop}
          >
            <Square size={10} /> Stop
          </button>
        )}
      </div>

      {expanded && (
        <div ref={scrollRef} className="live-stream-drawer" data-testid="live-stream-drawer">
          {!hasLiveText ? (
            <div className="live-stream-waiting">
              Connecting to live AI stream — thoughts and output will appear here as tokens arrive...
            </div>
          ) : (
            <>
              {stream?.thoughtText && (
                <div className="live-thought-block">
                  <span className="live-block-tag">THOUGHT STREAM</span>
                  <pre>{stream.thoughtText}</pre>
                </div>
              )}
              {stream?.outputText && (
                <div className="live-output-block">
                  <span className="live-block-tag">LIVE OUTPUT</span>
                  <pre>{stream.outputText}</pre>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
