import { useCallback, useEffect, useRef, useState } from 'react';
import { isSameAction, tileKindOf, type PlayerAction, type PlayerView, type TileId } from '../engine';
import { DEFAULT_AUTO_PLAY, getAutoAction } from './autoPlay';
import { AutoPlayMenu } from './components/AutoPlayMenu';
import { bgmEngine } from './audio/bgmEngine';
import { ActionBar } from './components/ActionBar';
import { CalloutBanner } from './components/CalloutBanner';
import { LobbyScreen } from './components/LobbyScreen';
import { ReplayListModal } from './components/ReplayListModal';
import { ReplayViewer } from './components/ReplayViewer';
import { SeatHud } from './components/SeatHud';
import { SettlementModal } from './components/SettlementModal';
import { TenpaiHintBar } from './components/TenpaiHintBar';
import { TurnPrompt } from './components/TurnPrompt';
import { WaitingRoom } from './components/WaitingRoom';
import { WinCelebrationOverlay } from './components/WinCelebrationOverlay';
import { parseReplayJson, type ReplayRecord } from './replay/replayStore';
import { MahjongTableCanvas } from './table/MahjongTableCanvas';
import { useOnlineRoom } from './useOnlineRoom';
import { useSinglePlayerGame } from './useSinglePlayerGame';

export function App() {
  const single = useSinglePlayerGame();
  const online = useOnlineRoom();
  const [hoveredTileId, setHoveredTileId] = useState<TileId | null>(null);
  const [showReplayList, setShowReplayList] = useState(false);
  const [activeReplay, setActiveReplay] = useState<ReplayRecord | null>(null);
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('replay');
    if (!id) return;
    if (!/^[a-f0-9]{32}$/.test(id)) { setReplayNotice('牌譜網址無效'); return; }
    const controller = new AbortController();
    setReplayNotice('正在載入公開牌譜…');
    void (async () => {
      try {
        const response = await fetch(`/api/replays/${id}`, { signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 404 ? '找不到此牌譜' : '暫時無法載入公開牌譜');
        const replay = parseReplayJson(await response.text());
        if (controller.signal.aborted) return;
        setReplayNotice(null);
        setActiveReplay(replay);
      } catch (error) {
        if (!controller.signal.aborted) setReplayNotice(error instanceof Error ? error.message : '牌譜載入失敗');
      }
    })();
    return () => controller.abort();
  }, []);
  const [finishedWinAnimKey, setFinishedWinAnimKey] = useState<string | null>(null);
  const [autoPlay, setAutoPlay] = useState(DEFAULT_AUTO_PLAY);
  const submittedViewRef = useRef<PlayerView | null>(null);

  const isOnlinePlaying = Boolean(online.room && online.room.phase !== 'waiting' && online.playerView);
  const isSinglePlaying = !isOnlinePlaying && single.inGame && Boolean(single.playerView);
  const isInActiveTable = !activeReplay && (isOnlinePlaying || isSinglePlaying);

  const activeView = isOnlinePlaying ? online.playerView : single.playerView;
  const activeSelectedTileId = isOnlinePlaying ? online.selectedTileId : single.selectedTileId;
  const activeIsDealing = isOnlinePlaying ? online.isDealing : single.isDealing;
  const dispatch = isOnlinePlaying ? online.dispatchAction : single.dispatchAction;
  const activeDispatch = useCallback((action: PlayerAction) => {
    if (activeView?.spectator || (isOnlinePlaying && online.status !== 'connected') ||
        !activeView?.legalActions.some(legal => isSameAction(legal, action))) return;
    submittedViewRef.current = activeView;
    dispatch(action);
  }, [activeView, dispatch, isOnlinePlaying, online.status]);
  const setActiveSelectedTileId = isOnlinePlaying
    ? online.setSelectedTileId
    : single.setSelectedTileId;

  // Explicitly opt in per table; never carry automation into a replay or new match.
  useEffect(() => {
    if (!isInActiveTable) {
      setAutoPlay(DEFAULT_AUTO_PLAY);
      submittedViewRef.current = null;
    }
  }, [isInActiveTable]);

  useEffect(() => {
    if (!isInActiveTable || !activeView || activeIsDealing || activeSelectedTileId !== null ||
        (isOnlinePlaying && online.status !== 'connected')) return;
    const action = getAutoAction(activeView, autoPlay);
    if (!action || submittedViewRef.current === activeView) return;
    // A short delay lets the tile/claim appear and permits a manual override.
    const timer = window.setTimeout(() => {
      if (submittedViewRef.current !== activeView) activeDispatch(action);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isInActiveTable, activeView, activeIsDealing, activeSelectedTileId, autoPlay,
      isOnlinePlaying, online.status, activeDispatch]);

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
      if (target?.closest('input, textarea, button, summary, select, a, [contenteditable="true"]')) return;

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
    return <ReplayViewer record={activeReplay} onClose={() => {
      const url = new URL(window.location.href);
      if (url.searchParams.has('replay')) {
        url.searchParams.delete('replay');
        window.history.replaceState(null, '', url);
      }
      setActiveReplay(null);
    }} />;
  }

  // 1. Online Waiting Room
  if (online.room && online.room.phase === 'waiting') {
    return (
      <WaitingRoom
        room={online.room}
        mySeat={online.mySeat}
        error={online.error}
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
          replayNotice={replayNotice}
          onlineStatus={online.status}
          onStartMatch={single.startNewMatch}
          onCreateOnlineRoom={online.createRoom}
          onJoinOnlineRoom={online.joinRoom}
          onOpenReplayList={() => setShowReplayList(true)}
        />
        {showReplayList && (
          <ReplayListModal
            onSelectReplay={(rec) => {
              setShowReplayList(false);
              setActiveReplay(rec);
            }}
            onClose={() => setShowReplayList(false)}
          />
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
  const activeDealEpoch = isOnlinePlaying ? online.dealEpoch : single.dealEpoch;
  const activeFinishDealing = isOnlinePlaying ? online.finishDealing : single.finishDealing;
  const activeTenpaiHints = isOnlinePlaying ? online.tenpaiHints : single.tenpaiHints;
  const activeCallout = isOnlinePlaying ? online.activeCallout : single.activeCallout;
  const activeSettlement = isOnlinePlaying ? online.settlement : single.settlement;
  const activeMatchFormat = isOnlinePlaying ? online.room?.matchFormat ?? 'free' : single.settings.matchFormat ?? 'free';
  const activeMatchComplete = isOnlinePlaying ? online.room?.matchComplete : single.matchComplete;
  const activeMatchStats = isOnlinePlaying ? online.room?.matchStats : single.matchStats;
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
      <MahjongTableCanvas
        view={view}
        animateDiscards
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

      <SeatHud
        view={view}
        scores={activeScores}
        characters={activeCharacters}
        seatNames={activeSeatNames}
        roundNumber={activeRoundNumber}
        roomCode={activeRoomCode}
        matchFormat={activeMatchFormat}
        bgmEnabled={single.bgmEnabled}
        sfxEnabled={single.sfxEnabled}
        voiceEnabled={single.voiceEnabled}
        onToggleBgm={single.toggleBgm}
        onToggleSfx={single.toggleSfx}
        onToggleVoice={single.toggleVoice}
        autoPlayMenu={view.spectator ? undefined : <AutoPlayMenu options={autoPlay} onChange={setAutoPlay} />}
        spectatorCount={isOnlinePlaying ? online.room?.spectatorCount : undefined}
        stamps={isOnlinePlaying && online.status === 'connected' && online.room?.phase === 'playing' ? online.stamps : undefined}
        onSendStamp={isOnlinePlaying && !view.spectator && online.status === 'connected' && online.room?.phase === 'playing' ? online.sendStamp : undefined}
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

      {!activeIsDealing && !view.spectator && <ActionBar view={view} onAction={activeDispatch} />}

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

      {activeSettlement && !isPlayingWinAnim && (
        <SettlementModal
          view={view}
          settlement={activeSettlement}
          scores={activeScores}
          characters={activeCharacters}
          seatNames={activeSeatNames}
          canAdvance={canAdvance}
          matchStats={activeMatchComplete ? activeMatchStats : undefined}
          onOpenReplay={activeLastReplay ? () => setActiveReplay(activeLastReplay) : undefined}
          onShareReplay={isOnlinePlaying && !view.spectator && online.status === 'connected' ? online.shareReplay : undefined}
          onNextRound={activeNextRound}
          onLeave={activeLeave}
        />
      )}
    </div>
  );
}
