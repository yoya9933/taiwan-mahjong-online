import { useState } from 'react';
import type { TileId } from '../engine';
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
import type { ReplayRecord } from './replay/replayStore';
import { MahjongTableCanvas } from './table/MahjongTableCanvas';
import { useOnlineRoom } from './useOnlineRoom';
import { useSinglePlayerGame } from './useSinglePlayerGame';

export function App() {
  const single = useSinglePlayerGame();
  const online = useOnlineRoom();
  const [hoveredTileId, setHoveredTileId] = useState<TileId | null>(null);
  const [showReplayList, setShowReplayList] = useState(false);
  const [activeReplay, setActiveReplay] = useState<ReplayRecord | null>(null);

  // 0. Interactive Replay Playback Mode
  if (activeReplay) {
    return <ReplayViewer record={activeReplay} onClose={() => setActiveReplay(null)} />;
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

  // 2. Active Online or Single-Player Match
  const isOnlinePlaying = Boolean(online.room && online.playerView);
  const isSinglePlaying = !isOnlinePlaying && single.inGame && Boolean(single.playerView);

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

  const activeView = isOnlinePlaying ? online.playerView! : single.playerView!;
  const activeScores = isOnlinePlaying ? online.scores : single.scores;
  const activeCharacters = isOnlinePlaying ? online.seatCharacters : single.seatCharacters;
  const activeSeatNames = isOnlinePlaying
    ? (online.room!.seats.map((s) => s.name) as [string, string, string, string])
    : undefined;
  const activeRoundNumber = isOnlinePlaying ? online.room!.roundNumber : single.roundNumber;
  const activeRoomCode = isOnlinePlaying ? online.room!.roomCode : undefined;
  const activeTurnDeadline = isOnlinePlaying ? online.room!.turnDeadline : null;
  const activeSelectedTileId = isOnlinePlaying ? online.selectedTileId : single.selectedTileId;
  const activeLastDiscard = isOnlinePlaying ? online.lastDiscard : single.lastDiscard;
  const activeIsDealing = isOnlinePlaying ? online.isDealing : single.isDealing;
  const activeDealEpoch = isOnlinePlaying ? online.dealEpoch : single.dealEpoch;
  const activeFinishDealing = isOnlinePlaying ? online.finishDealing : single.finishDealing;
  const activeTenpaiHints = isOnlinePlaying ? online.tenpaiHints : single.tenpaiHints;
  const activeCallout = isOnlinePlaying ? online.activeCallout : single.activeCallout;
  const activeSettlement = isOnlinePlaying ? online.settlement : single.settlement;
  const activeDispatch = isOnlinePlaying ? online.dispatchAction : single.dispatchAction;
  const activeLeave = isOnlinePlaying ? online.leaveRoom : single.leaveToLobby;
  const activeNextRound = isOnlinePlaying ? online.nextRound : single.nextRound;
  const canAdvance = isOnlinePlaying ? online.mySeat === online.room!.hostSeat : true;

  const setActiveSelectedTileId = isOnlinePlaying
    ? online.setSelectedTileId
    : single.setSelectedTileId;

  return (
    <div className="table-viewport">
      <MahjongTableCanvas
        view={activeView}
        selectedTileId={activeSelectedTileId}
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
            seat: activeView.viewerSeat,
            tile: id,
          });
        }}
      />

      <SeatHud
        view={activeView}
        scores={activeScores}
        characters={activeCharacters}
        seatNames={activeSeatNames}
        roundNumber={activeRoundNumber}
        roomCode={activeRoomCode}
        sfxEnabled={single.sfxEnabled}
        voiceEnabled={single.voiceEnabled}
        onToggleSfx={single.toggleSfx}
        onToggleVoice={single.toggleVoice}
        onLeave={activeLeave}
      />

      <TurnPrompt
        view={activeView}
        isDealing={activeIsDealing}
        turnDeadline={activeTurnDeadline}
      />

      {!activeIsDealing && (
        <TenpaiHintBar
          selectedTileId={hoveredTileId ?? activeSelectedTileId}
          tenpaiHints={activeTenpaiHints}
        />
      )}

      {!activeIsDealing && <ActionBar view={activeView} onAction={activeDispatch} />}

      <CalloutBanner callout={activeCallout} characters={activeCharacters} />

      {activeSettlement && (
        <SettlementModal
          view={activeView}
          settlement={activeSettlement}
          scores={activeScores}
          characters={activeCharacters}
          seatNames={activeSeatNames}
          canAdvance={canAdvance}
          onOpenReplay={
            !isOnlinePlaying && single.lastReplay
              ? () => setActiveReplay(single.lastReplay)
              : undefined
          }
          onNextRound={activeNextRound}
          onLeave={activeLeave}
        />
      )}
    </div>
  );
}
