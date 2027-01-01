import { useEffect, useMemo, useRef, useState } from 'react';
import { projectViewForSeat, type Seat, type TileId } from '../../engine';
import { getCharacterById, type CharacterProfile } from '../characters';
import {
  buildReplayTimeline,
  clampReplayStep,
  exportReplayJson,
  summarizeReplayResult,
  type ReplayRecord,
} from '../replay/replayStore';
import { MahjongTableCanvas } from '../table/MahjongTableCanvas';
import type { WaitHint } from '../useSinglePlayerGame';
import { SeatHud } from './SeatHud';

interface ReplayViewerProps {
  record: ReplayRecord;
  onClose: () => void;
}

const EMPTY_HINTS = new Map<TileId, WaitHint[]>();
const WIND_LABELS = ['東', '南', '西', '北'] as const;

export function ReplayViewer({ record, onClose }: ReplayViewerProps) {
  const frames = useMemo(() => {
    try {
      return buildReplayTimeline(record);
    } catch {
      return null;
    }
  }, [record]);

  if (!frames || frames.length === 0) {
    return (
      <main className="lobby-shell">
        <section className="waiting-room-panel">
          <p role="alert">牌譜資料不完整或規則版本不相容，無法重播。</p>
          <button type="button" className="btn-secondary" onClick={onClose}>返回</button>
        </section>
      </main>
    );
  }
  return (
    <ReplayTable
      key={`${record.id}-${record.createdAt}`}
      record={record}
      frames={frames}
      onClose={onClose}
    />
  );
}

function ReplayTable({ record, frames, onClose }: ReplayViewerProps & {
  frames: ReturnType<typeof buildReplayTimeline>;
}) {
  const [step, setStep] = useState(0);
  const [viewerSeat, setViewerSeat] = useState<Seat>(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState<number>(650);
  const [copiedJson, setCopiedJson] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const exportUrlRef = useRef<string | null>(null);

  const characters = useMemo(
    () =>
      record.seatCharacterIds.map((id) => getCharacterById(id)) as [
        CharacterProfile,
        CharacterProfile,
        CharacterProfile,
        CharacterProfile,
      ],
    [record.seatCharacterIds],
  );

  const clampedStep = clampReplayStep(step, frames.length);
  const curFrame = frames[clampedStep];

  const view = useMemo(
    () => projectViewForSeat(curFrame.state, viewerSeat),
    [curFrame.state, viewerSeat],
  );

  const displayScores =
    clampedStep === frames.length - 1 ? record.scoresAfter : record.scoresBefore;

  useEffect(() => {
    if (!playing) return;
    if (clampedStep >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStep((s) => Math.min(frames.length - 1, s + 1));
    }, speedMs);
    return () => window.clearTimeout(timer);
  }, [playing, clampedStep, frames.length, speedMs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (target?.closest('input, textarea, select, button, a')) return;
      if (e.key === ' ') {
        e.preventDefault();
        if (clampedStep >= frames.length - 1) setStep(0);
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPlaying(false);
        setStep((s) => Math.max(0, s - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPlaying(false);
        setStep((s) => Math.min(frames.length - 1, s + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clampedStep, frames.length, onClose]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      if (exportUrlRef.current !== null) URL.revokeObjectURL(exportUrlRef.current);
    };
  }, []);

  const handleExport = async () => {
    const json = exportReplayJson(record);
    try {
      await navigator.clipboard.writeText(json);
      setCopiedJson(true);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedJson(false);
      }, 1800);
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `twmj-replay-${record.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (exportUrlRef.current !== null) URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = url;
      window.setTimeout(() => {
        if (exportUrlRef.current === url) {
          URL.revokeObjectURL(url);
          exportUrlRef.current = null;
        }
      }, 0);
    }
  };

  return (
    <div className="table-viewport">
      <MahjongTableCanvas
        view={view}
        selectedTileId={null}
        lastDiscard={curFrame.lastDiscard}
        isDealing={false}
        dealEpoch={0}
        tenpaiHints={EMPTY_HINTS}
        onSelectTile={() => {}}
        onDiscardTile={() => {}}
      />

      <SeatHud
        view={view}
        scores={displayScores}
        characters={characters}
        seatNames={record.seatNames}
        roundNumber={record.roundNumber}
        roomCode={record.roomCode ? `牌譜 · ${record.roomCode}` : '牌譜回放'}
        bgmEnabled={false}
        sfxEnabled={false}
        voiceEnabled={false}
        onToggleBgm={() => {}}
        onToggleSfx={() => {}}
        onToggleVoice={() => {}}
        onLeave={onClose}
      />

      <div className="replay-controls-dock">
        <div className="replay-status-row">
          <span className="replay-step-pill">
            第 {clampedStep} / {frames.length - 1} 手
          </span>
          <strong className="replay-action-label">{curFrame.label}</strong>
          <span className="replay-result-tag">{summarizeReplayResult(record)}</span>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(0, frames.length - 1)}
          value={clampedStep}
          onChange={(e) => {
            setPlaying(false);
            setStep(clampReplayStep(Number(e.target.value), frames.length));
          }}
          className="replay-scrubber"
          aria-label="牌譜進度條"
        />

        <div className="replay-buttons-row">
          <div className="replay-btn-group">
            <button
              type="button"
              className="replay-ctrl-btn"
              aria-label="回到最開始"
              onClick={() => {
                setPlaying(false);
                setStep(0);
              }}
            >
              ⏮
            </button>
            <button
              type="button"
              className="replay-ctrl-btn"
              onClick={() => {
                setPlaying(false);
                setStep((s) => Math.max(0, s - 1));
              }}
            >
              ◀ 上一手
            </button>
            <button
              type="button"
              className="replay-ctrl-btn is-primary"
              onClick={() => {
                if (clampedStep >= frames.length - 1) setStep(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? '⏸ 暫停' : '▶ 播放'}
            </button>
            <button
              type="button"
              className="replay-ctrl-btn"
              onClick={() => {
                setPlaying(false);
                setStep((s) => Math.min(frames.length - 1, s + 1));
              }}
            >
              下一手 ▶
            </button>
            <button
              type="button"
              className="replay-ctrl-btn"
              aria-label="切換播放速度"
              onClick={() => setSpeedMs((ms) => (ms === 650 ? 320 : ms === 320 ? 1100 : 650))}
            >
              {speedMs === 320 ? '2x' : speedMs === 1100 ? '0.6x' : '1x'}
            </button>
          </div>

          <div className="replay-btn-group">
            <span className="replay-pov-label">視角：</span>
            {([0, 1, 2, 3] as Seat[]).map((s) => (
              <button
                key={s}
                type="button"
                className={`replay-ctrl-btn ${viewerSeat === s ? 'is-active' : ''}`}
                onClick={() => setViewerSeat(s)}
              >
                {WIND_LABELS[s]} · {record.seatNames[s].slice(0, 4)}
              </button>
            ))}
            <button type="button" className="replay-ctrl-btn" onClick={handleExport}>
              {copiedJson ? '✓ 已複製 JSON' : '匯出牌譜'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
