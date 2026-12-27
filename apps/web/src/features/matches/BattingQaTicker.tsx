import { useEffect, useMemo, useState } from 'react';
import type { ChatMessageDto, MatchSummary } from '@crcibuzz/contracts';
import type { ProjectedMatchData } from '../../shared/playerProjection';

interface TickerItem {
  key: string;
  kind: 'chat' | 'qa';
  label: string;
  text: string;
}

interface BattingQaTickerProps {
  match: MatchSummary | null;
  projected: ProjectedMatchData;
  chatMessages: ChatMessageDto[];
}

export function BattingQaTicker({
  match,
  projected,
  chatMessages,
}: BattingQaTickerProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const items = useMemo<TickerItem[]>(() => {
    const qaItems: TickerItem[] = [];
    if (match) {
      qaItems.push({
        key: 'qa-toss',
        kind: 'qa',
        label: 'Toss Winner',
        text: `${projected.tossWinner} won the toss & chose to bat`,
      });
      qaItems.push({
        key: 'qa-teams',
        kind: 'qa',
        label: 'Now Playing',
        text: `Batting: ${match.battingTeam} • Bowling: ${match.bowlingTeam}`,
      });
      if (projected.lineup.striker && projected.lineup.bowler) {
        qaItems.push({
          key: 'qa-crease',
          kind: 'qa',
          label: 'At the Crease',
          text: `${projected.lineup.striker.name}* (${projected.lineup.striker.runs} off ${projected.lineup.striker.balls}) • Bowl: ${projected.lineup.bowler.name}`,
        });
      }
      if (projected.topBatter && projected.topBatter.runs > 0) {
        qaItems.push({
          key: 'qa-top',
          kind: 'qa',
          label: 'Top Scorer',
          text: `${projected.topBatter.name} — ${projected.topBatter.runs} runs (${projected.topBatter.balls} balls)`,
        });
      }
      if (projected.highestOverRuns !== null && projected.lowestOverRuns !== null) {
        qaItems.push({
          key: 'qa-overs',
          kind: 'qa',
          label: 'Over Range',
          text: `Highest over: ${projected.highestOverRuns} runs • Lowest over: ${projected.lowestOverRuns} runs`,
        });
      }
    }

    const recentChats: TickerItem[] = [...chatMessages]
      .slice(-4)
      .reverse()
      .map((msg) => ({
        key: `chat-${msg.id}`,
        kind: 'chat',
        label: msg.userName,
        text: msg.text,
      }));

    if (recentChats.length === 0) return qaItems;

    // Interleave live fan chat messages with audience Q&A smoothly
    const merged: TickerItem[] = [];
    const maxLen = Math.max(recentChats.length, qaItems.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (recentChats[i]) merged.push(recentChats[i]);
      if (qaItems[i]) merged.push(qaItems[i]);
    }
    return merged;
  }, [chatMessages, match, projected]);

  useEffect(() => {
    if (paused || items.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [items.length, paused]);

  if (items.length === 0) return null;

  const safeIndex = index % items.length;
  const active = items[safeIndex];

  return (
    <div
      className="flex items-center gap-3 overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Minimalist batting SVG animation */}
      <div
        aria-hidden="true"
        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary-soft/80"
      >
        <svg viewBox="0 0 36 36" className="h-8 w-8 overflow-visible">
          {/* Stumps */}
          <line x1="7" y1="29" x2="7" y2="17" stroke="#52645C" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="9.5" y1="29" x2="9.5" y2="17" stroke="#52645C" strokeWidth="1.4" strokeLinecap="round" />
          {/* Batter stick + swinging bat */}
          <g className="animate-bat-swing">
            <rect x="14" y="13" width="3.5" height="13" rx="1.2" fill="#9E712A" />
            <rect x="15" y="7" width="1.5" height="6.5" rx="0.7" fill="#1F2D27" />
          </g>
          {/* Rising popped ball */}
          <circle cx="17" cy="24" r="2.2" fill="#BC5A50" className="animate-ball-pop" />
        </svg>
      </div>

      {/* Rising & fading chat / Q&A bubble */}
      <div className="min-w-0 flex-1 overflow-hidden">
        <div
          key={active.key}
          className="animate-bubble-rise-fade flex min-h-[2.5rem] flex-col justify-center"
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                active.kind === 'chat'
                  ? 'bg-primary-soft text-primary'
                  : 'bg-secondary-soft text-secondary'
              }`}
            >
              {active.kind === 'chat' ? `Chat • ${active.label}` : active.label}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs font-medium text-ink">
            {active.kind === 'chat' ? `"${active.text}"` : active.text}
          </p>
        </div>
      </div>
    </div>
  );
}
