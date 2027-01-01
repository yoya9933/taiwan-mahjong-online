import { lazy, Suspense, useEffect, useState } from 'react';
import { tileKindOf, type TileId } from '../engine';
import { bgmEngine } from './audio/bgmEngine';
import { ActionBar } from './components/ActionBar';
import { AutoPlayDock } from './components/AutoPlayDock';
import { CalloutBanner } from './components/CalloutBanner';
import { LobbyScreen } from './components/LobbyScreen';
import { ReconnectBanner } from './components/ReconnectBanner';
import { SeatHud } from './components/SeatHud';
import { SettlementModal } from './components/SettlementModal';
import { TenpaiHintBar } from './components/TenpaiHintBar';
import { TurnPrompt } from './components/TurnPrompt';
import { WaitingRoom } from './components/WaitingRoom';
import { WinCelebrationOverlay } from './components/WinCelebrationOverlay';
import type { ReplayRecord } from './replay/replayStore';
import { useOnlineRoom } from './useOnlineRoom';
import { useSinglePlayerGame } from './useSinglePlayerGame';

const LazyReplayListModal = lazy(() =>
  import('./components/ReplayListModal').then((module) => ({
    default: module.ReplayListModal,
  })),
);

const LazyReplayViewer = lazy(() =>
  import('./components/ReplayViewer').then((module) => ({
    default: module.ReplayViewer,
  })),
);

const LazyMahjongTableCanvas = lazy(() =>
  import('./table/MahjongTableCanvas').then((module) => ({
    default: module.MahjongTableCanvas,
  })),
);

export function App() {
  const single = useSinglePlayerGame();
  const online = useOnlineRoom();
  const [hoveredTileId, setHoveredTileId] = useState<TileId | null>(null);
  const [showReplayList, setShowReplayList] = useState(false);
  const [activeReplay, setActiveReplay] = useState<ReplayRecord | null>(null);
  const [finishedWinAnimKey, setFinishedWinAnimKey] = useState<string | null>(null);
  const [autoTsumogiri, setAutoTsumogiri] = useState(false);
  const [autoWin, setAutoWin] = useState(false);
  const [autoPass, setAutoPass] = useState(false);

  const isOnlinePlaying = Boolean(online.room && online.room.phase !== 'waiting' && online.playerView);
  const isSinglePlaying = !isOnlinePlaying && single.inGame && Boolean(single.playerView);
  const isInActiveTable = !activeReplay && (isOnlinePlaying || isSinglePlaying);

  const activeView = isOnlinePlaying ? online.playerView : single.playerView;
  const activeSelectedTileId = isOnlinePlaying ? online.selectedTileId : single.selectedTileId;
  const activeIsDealing = isOnlinePlaying ? online.isDealing : single.isDealing;
  const activeDealEpoch = isOnlinePlaying ? online.dealEpoch : single.dealEpoch;
  const activeDispatch = isOnlinePlaying ? online.dispatchAction : single.dispatchAction;
  const setActiveSelectedTileId = isOnlinePlaying
    ? online.setSelectedTileId
    : single.setSelectedTileId;

  // Reset autoTsumogiri at the start of every new round so opening hands are never auto-discarded
  useEffect(() => {
    setAutoTsumogiri(false);
  }, [activeDealEpoch, isInActiveTable]);

  // Execute auto-win, auto-pass, and auto-tsumogiri safely
  useEffect(() => {
    if (!isInActiveTable || !activeView || activeIsDealing || activeView.phase === 'round_over') {
      return;
    }

    const legal = activeView.legalActions;
    if (legal.length === 0) return;

    // 1. Auto-Win (highest priority: win_self or win_discard)
    const winAction = legal.find((a) => a.type === 'win_self' || a.type === 'win_discard');
    if (winAction) {
      if (autoWin) {
        const timer = window.setTimeout(() => activeDispatch(winAction), 150);
        return () => window.clearTimeout(timer);
      }
      // Never auto-pass or auto-tsumogiri when a winning action is available!
      return;
    }

    // 2. Auto-Pass (only skips non-winning claim windows)
    if (activeView.phase === 'claim_window' && autoPass) {
      const passAct = legal.find((a) => a.type === 'pass');
      if (passAct) {
        const timer = window.setTimeout(() => activeDispatch(passAct), 160);
        return () => window.clearTimeout(timer);
      }
    }

    // 3. Auto-Tsumogiri (discards newly drawn tile automatically on self_action)
    if (
      activeView.phase === 'self_action' &&
      activeView.turn === activeView.viewerSeat &&
      autoTsumogiri &&
      activeView.lastDrawnTile !== null &&
      activeView.hand.includes(activeView.lastDrawnTile)
    ) {
      const drawn = activeView.lastDrawnTile;
      const timer = window.setTimeout(() => {
        activeDispatch({ type: 'discard', seat: activeView.viewerSeat, tile: drawn });
      }, 250);
      return () => window.clearTimeout(timer);
    }
  }, [
    isInActiveTable,
    activeView,
    activeIsDealing,
    autoWin,
    autoPass,
    autoTsumogiri,
    activeDispatch,
  ]);

  // Auto-start gentle Japanese BGM while at the table (when enabled), fade out in lobby
  useEffect(() => {
    if (isInActiveTable && single.bgmEnabled) {
      bgmEngine.start();
    } else {
      bgmEngine.stop();
    }
    return () => {
      bgmEngine.stop();
    };
  }, [isInActiveTable, single.bgmEnabled]);

  // Keyboard shortcuts during live match (Left/Right select tile, Enter/Space discard or pass, Esc deselect/pass, M mute SFX, B toggle BGM)
  useEffect(() => {
    if (!isInActiveTable || !activeView || activeIsDealing) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'm' || e.key === 'M') {
        single.toggleSfx();
        return;
      }
      if (e.key === 'b' || e.key === 'B') {
        single.toggleBgm();
        return;
      }

      const mySeat = activeView.viewerSeat;

      if (activeView.phase === 'claim_window') {
        if (e.key === 'Escape' || e.key === ' ') {
          const passAct = activeView.legalActions.find((a) => a.type === 'pass');
          if (passAct) {
            e.preventDefault();
            activeDispatch(passAct);
          }
        }
        return;
      }

      if (activeView.phase === 'self_action' && activeView.turn === mySeat) {
        const hand = activeView.hand;
        if (hand.length === 0) return;

        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const curIdx =
            activeSelectedTileId !== null ? hand.indexOf(activeSelectedTileId) : -1;
          const nextIdx =
            curIdx === -1
              ? e.key === 'ArrowLeft'
                ? hand.length - 1
                : 0
              : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + hand.length) % hand.length;
          setActiveSelectedTileId(hand[nextIdx]);
        } else if (e.key === 'Enter' || e.key === ' ') {
          if (activeSelectedTileId !== null && hand.includes(activeSelectedTileId)) {
            e.preventDefault();
            setHoveredTileId(null);
            activeDispatch({ type: 'discard', seat: mySeat, tile: activeSelectedTileId });
          }
        } else if (e.key === 'Escape') {
          setActiveSelectedTileId(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isInActiveTable,
    activeView,
    activeIsDealing,
    activeSelectedTileId,
    activeDispatch,
    setActiveSelectedTileId,
    single,
  ]);

  // 0. Interactive Replay Playback Mode
  if (activeReplay) {
    return (
      <Suspense
        fallback={
          <main className="lobby-shell">
            <section className="waiting-room-panel">
              <p>正在載入牌譜回放…</p>
            </section>
          </main>
        }
      >
        <LazyReplayViewer record={activeReplay} onClose={() => setActiveReplay(null)} />
      </Suspense>
    );
  }

  // 1. Online Waiting Room
  if (online.room && online.room.phase === 'waiting') {
    return (
      <WaitingRoom
        room={online.room}
        mySeat={online.mySeat}
        error={online.error}
        reconnectExhausted={online.reconnectExhausted}
        onManualReconnect={online.manualReconnect}
        onSit={online.sit}
        onToggleReady={online.toggleReady}
        onUpdateConfig={online.updateConfig}
        onStartMatch={online.startMatch}
        onLeave={online.leaveRoom}
      />
    );
  }

  // 2. Lobby
  if (!isOnlinePlaying && !isSinglePlaying) {
    return (
      <>
        <LobbyScreen
          initialSettings={single.settings}
          onlineError={online.error}
          onlineStatus={online.status}
          onStartMatch={single.startNewMatch}
          onCreateOnlineRoom={online.createRoom}
          onJoinOnlineRoom={online.joinRoom}
          onOpenReplayList={() => setShowReplayList(true)}
        />
        {showReplayList && (
          <Suspense fallback={null}>
            <LazyReplayListModal
              onSelectReplay={(rec) => {
                setShowReplayList(false);
                setActiveReplay(rec);
              }}
              onClose={() => setShowReplayList(false)}
            />
          </Suspense>
        )}
      </>
    );
  }

  const view = activeView!;
  const activeScores = isOnlinePlaying ? online.scores : single.scores;
  const activeCharacters = isOnlinePlaying ? online.seatCharacters : single.seatCharacters;
  const activeSeatNames = isOnlinePlaying
    ? (online.room!.seats.map((s) => s.name) as [string, string, string, string])
    : undefined;
  const activeRoundNumber = isOnlinePlaying ? online.room!.roundNumber : single.roundNumber;
  const activeRoomCode = isOnlinePlaying ? online.room!.roomCode : undefined;
  const activeTurnDeadline = isOnlinePlaying ? online.room!.turnDeadline : null;
  const activeLastDiscard = isOnlinePlaying ? online.lastDiscard : single.lastDiscard;
  const activeFinishDealing = isOnlinePlaying ? online.finishDealing : single.finishDealing;
  const activeTenpaiHints = isOnlinePlaying ? online.tenpaiHints : single.tenpaiHints;
  const activeCallout = isOnlinePlaying ? online.activeCallout : single.activeCallout;
  const activeSettlement = isOnlinePlaying ? online.settlement : single.settlement;
  const activeLeave = isOnlinePlaying ? online.leaveRoom : single.leaveToLobby;
  const activeNextRound = isOnlinePlaying ? online.nextRound : single.nextRound;
  const activeLastReplay = isOnlinePlaying ? online.lastReplay : single.lastReplay;
  const canAdvance = isOnlinePlaying ? online.mySeat === online.room!.hostSeat : true;

  const focusTileId = hoveredTileId ?? activeSelectedTileId;
  const highlightKind = !activeIsDealing && focusTileId !== null ? tileKindOf(focusTileId) : null;

  const winAnimKey = activeSettlement
    ? `${isOnlinePlaying ? `ol:${activeRoomCode}` : 'sp'}:${activeRoundNumber}:${activeSettlement.winType}:${activeSettlement.winners.map((w) => w.winnerSeat).join(',')}`
    : null;
  const isPlayingWinAnim = Boolean(activeSettlement && winAnimKey && finishedWinAnimKey !== winAnimKey);

  return (
    <div className="table-viewport">
      <Suspense fallback={null}>
        <LazyMahjongTableCanvas
          view={view}
          selectedTileId={activeSelectedTileId}
          highlightKind={highlightKind}
          lastDiscard={activeLastDiscard}
          isDealing={activeIsDealing}
          dealEpoch={activeDealEpoch}
          onDealComplete={activeFinishDealing}
          tenpaiHints={activeTenpaiHints}
          onSelectTile={(id) => {
            if (activeIsDealing) return;
            setActiveSelectedTileId((prev) => (prev === id ? null : id));
          }}
          onHoverTile={(id) => {
            if (activeIsDealing) return;
            setHoveredTileId(id);
          }}
          onDiscardTile={(id) => {
            if (activeIsDealing) return;
            setHoveredTileId(null);
            activeDispatch({
              type: 'discard',
              seat: view.viewerSeat,
              tile: id,
            });
          }}
        />
      </Suspense>

      <SeatHud
        view={view}
        scores={activeScores}
        characters={activeCharacters}
        seatNames={activeSeatNames}
        roundNumber={activeRoundNumber}
        roomCode={activeRoomCode}
        bgmEnabled={single.bgmEnabled}
        sfxEnabled={single.sfxEnabled}
        voiceEnabled={single.voiceEnabled}
        onToggleBgm={single.toggleBgm}
        onToggleSfx={single.toggleSfx}
        onToggleVoice={single.toggleVoice}
        onLeave={activeLeave}
      />

      <TurnPrompt
        view={view}
        isDealing={activeIsDealing}
        turnDeadline={activeTurnDeadline}
      />

      {!activeIsDealing && (
        <TenpaiHintBar selectedTileId={focusTileId} tenpaiHints={activeTenpaiHints} />
      )}

      {!activeIsDealing && view.phase !== 'round_over' && (
        <AutoPlayDock
          autoTsumogiri={autoTsumogiri}
          autoWin={autoWin}
          autoPass={autoPass}
          onToggleTsumogiri={() => setAutoTsumogiri((v) => !v)}
          onToggleWin={() => setAutoWin((v) => !v)}
          onTogglePass={() => setAutoPass((v) => !v)}
        />
      )}

      {!activeIsDealing && <ActionBar view={view} onAction={activeDispatch} />}

      {!isPlayingWinAnim && (
        <CalloutBanner callout={activeCallout} characters={activeCharacters} />
      )}

      {isPlayingWinAnim && activeSettlement && winAnimKey && (
        <WinCelebrationOverlay
          view={view}
          settlement={activeSettlement}
          characters={activeCharacters}
          seatNames={activeSeatNames}
          onComplete={() => setFinishedWinAnimKey(winAnimKey)}
        />
      )}

      {isOnlinePlaying && online.reconnectExhausted && (
        <div className="table-reconnect-overlay">
          <ReconnectBanner onReconnect={online.manualReconnect} />
        </div>
      )}

      {activeSettlement && !isPlayingWinAnim && (
        <SettlementModal
          view={view}
          settlement={activeSettlement}
          scores={activeScores}
          characters={activeCharacters}
          seatNames={activeSeatNames}
          canAdvance={canAdvance}
          onOpenReplay={activeLastReplay ? () => setActiveReplay(activeLastReplay) : undefined}
          onNextRound={activeNextRound}
          onLeave={activeLeave}
        />
      )}
    </div>
  );
}
