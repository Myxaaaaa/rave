import React, { useCallback, useEffect, useState } from 'react';
import { rememberRoom } from './utils/recentRooms';
import { useRaveRoom } from './hooks/useRaveRoom';
import LobbyScreen from './components/LobbyScreen';
import RoomScreen from './components/RoomScreen';
import MediaModal from './components/MediaModal';

export default function App() {
  const [toasts, setToasts] = useState([]);
  // Какой раздел выбора видео открыт (null — закрыт)
  const [browser, setBrowser] = useState(null);

  const showToast = useCallback((text) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const room = useRaveRoom({ onToast: showToast });

  useEffect(() => {
    if (room.roomCode) rememberRoom(room.roomCode, room.media);
  }, [room.roomCode, room.media]);

  const createRoom = (profile, capacity, view) => {
    setBrowser(view);
    room.createRoom(profile, capacity);
  };

  const joinRoom = (profile, code) => {
    setBrowser(null);
    room.joinRoom(profile, code);
  };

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
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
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
            serverNow={room.serverNow}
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
            onOpenMediaModal={() => setBrowser('home')}
            onControl={room.control}
            onSelectLocalFile={room.selectLocalFile}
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
            open={browser !== null}
            initialView={browser || 'home'}
            onClose={() => setBrowser(null)}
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
