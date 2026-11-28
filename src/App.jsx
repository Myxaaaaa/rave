import React, { useCallback, useState } from 'react';
import { useRaveRoom } from './hooks/useRaveRoom';
import LobbyScreen from './components/LobbyScreen';
import RoomScreen from './components/RoomScreen';
import MediaModal from './components/MediaModal';

export default function App() {
  const [toasts, setToasts] = useState([]);
  const [mediaModalOpen, setMediaModalOpen] = useState(false);

  const showToast = useCallback((text) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const room = useRaveRoom({ onToast: showToast });

  return (
    <>
      <div className="rave-toasts">
        {toasts.map((t) => (
          <div key={t.id} className="rave-toast">
            {t.text}
          </div>
        ))}
      </div>

      {!room.roomCode ? (
        <LobbyScreen
          onCreateRoom={room.createRoom}
          onJoinRoom={room.joinRoom}
          error={room.lobbyError}
          clearError={() => room.setLobbyError('')}
        />
      ) : (
        <>
          <RoomScreen
            selfId={room.selfId}
            roomCode={room.roomCode}
            maxUsers={room.maxUsers}
            participants={room.participants}
            media={room.media}
            playback={room.playback}
            syncSignal={room.syncSignal}
            messages={room.messages}
            typingUsers={room.typingUsers}
            floatingReactions={room.floatingReactions}
            screenSharerId={room.screenSharerId}
            screenStream={room.screenStream}
            voiceOn={room.voiceOn}
            audioBlocked={room.audioBlocked}
            localObjectUrl={room.localObjectUrl}
            countdownText={room.countdownText}
            connected={room.connected}
            onLeave={room.leaveRoom}
            onOpenMediaModal={() => setMediaModalOpen(true)}
            onSync={room.sendPlaybackSync}
            onRequestSync={room.requestSync}
            onStartCountdown={room.startCountdown}
            onSendMessage={room.sendChatMessage}
            onUploadFile={room.uploadChatFile}
            onTyping={room.sendTyping}
            onReaction={room.sendReaction}
            onStopScreenShare={room.stopScreenShare}
            onToggleVoice={room.toggleVoiceChat}
            onUnlockAudio={room.unlockRemoteAudio}
            onToast={showToast}
          />

          <MediaModal
            open={mediaModalOpen}
            onClose={() => setMediaModalOpen(false)}
            history={room.history}
            onSelectMedia={room.selectMedia}
            onStartScreenShare={room.startScreenShare}
            onSelectLocalFile={room.selectLocalFile}
            onToast={showToast}
          />
        </>
      )}
    </>
  );
}
