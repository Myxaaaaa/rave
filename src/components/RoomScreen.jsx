import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Copy,
  Maximize2,
  MessageSquare,
  MessageSquareOff,
  Mic,
  MicOff,
  Minimize2,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Smile,
  UserPlus,
} from 'lucide-react';
import VideoPlayer from './VideoPlayer';
import { formatClock } from '../utils/mediaParser';

const REACTIONS = ['❤️', '😂', '🔥', '😱', '👏', '😭'];

function renderLinkified(text) {
  const parts = String(text || '').split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <a key={idx} href={part} target="_blank" rel="noopener noreferrer" className="chat-link">
        {part}
      </a>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function RoomScreen({
  selfId,
  roomCode,
  maxUsers,
  participants,
  media,
  playback,
  syncSignal,
  messages,
  typingUsers,
  floatingReactions,
  screenSharerId,
  screenStream,
  voiceOn,
  localObjectUrl,
  connected,
  onLeave,
  onOpenMediaModal,
  onSync,
  onRequestSync,
  onSendMessage,
  onTyping,
  onReaction,
  onStopScreenShare,
  onToggleVoice,
  onToast,
}) {
  const [chatText, setChatText] = useState('');
  const [showReactions, setShowReactions] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fsChatVisible, setFsChatVisible] = useState(true);
  const [fsInputOpen, setFsInputOpen] = useState(false);
  const [unreadFs, setUnreadFs] = useState(0);

  const roomRef = useRef(null);
  const messagesEndRef = useRef(null);
  const fsMessagesEndRef = useRef(null);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);
  const prevMsgCountRef = useRef(messages.length);

  // Auto-scroll normal & fullscreen chats
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    fsMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });

    if (messages.length > prevMsgCountRef.current) {
      if (isFullscreen && !fsChatVisible) {
        setUnreadFs((n) => n + (messages.length - prevMsgCountRef.current));
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages, isFullscreen, fsChatVisible]);

  // Sync browser native Fullscreen API with React state
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        setIsFullscreen(false);
        setFsInputOpen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      setFsChatVisible(true);
      setUnreadFs(0);
      const el = roomRef.current;
      if (el) {
        try {
          if (el.requestFullscreen) await el.requestFullscreen();
          else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
        } catch {
          // iOS Safari fallback: CSS fullscreen overlay works automatically
        }
      }
    } else {
      setIsFullscreen(false);
      setFsInputOpen(false);
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      } catch {}
    }
  };

  const toggleFsChat = () => {
    setFsChatVisible((v) => {
      const next = !v;
      if (next) setUnreadFs(0);
      else setFsInputOpen(false);
      return next;
    });
  };

  const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      onToast(`Код ${roomCode} скопирован`);
    } catch {
      onToast(`Код: ${roomCode}`);
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Заходи в Rave 🎬',
          text: `Смотрим вместе! Код комнаты: ${roomCode}`,
          url: inviteUrl,
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(inviteUrl);
      onToast('Ссылка-приглашение скопирована! Отправь собеседнику');
    } catch {
      onToast(inviteUrl);
    }
  };

  const handleChatChange = (e) => {
    setChatText(e.target.value);
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      onTyping(true);
    }
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      isTypingRef.current = false;
      onTyping(false);
    }, 2000);
  };

  const handleSend = (e) => {
    e.preventDefault();
    const clean = chatText.trim();
    if (!clean) return;
    onSendMessage(clean);
    setChatText('');
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTyping(false);
    }
  };

  const recentFsMessages = messages.slice(-7);

  return (
    <div ref={roomRef} className={`rave-room ${isFullscreen ? 'is-fullscreen' : ''}`}>
      {/* Top Bar (hidden in fullscreen) */}
      {!isFullscreen && (
        <header className="rave-topbar">
          <div className="topbar-left">
            <button type="button" className="rave-circle-btn" onClick={onLeave} aria-label="Выйти">
              <ChevronLeft size={20} />
            </button>
            <button type="button" className="rave-code-chip" onClick={handleCopyCode}>
              <span className={`status-dot ${connected ? 'online' : 'reconnecting'}`} />
              <span>{roomCode}</span>
              <Copy size={12} className="muted-icon" />
            </button>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="rave-circle-btn"
              onClick={handleShare}
              title="Позвать собеседника"
            >
              <Share2 size={17} />
            </button>
            <button type="button" className="rave-add-video-btn" onClick={onOpenMediaModal}>
              <Plus size={16} />
              <span>Видео</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Split */}
      <div className="rave-room-layout">
        <section className="rave-video-pane">
          <div className="rave-stage-wrap">
            <VideoPlayer
              media={media}
              playback={playback}
              syncSignal={syncSignal}
              screenStream={screenStream}
              isScreenSharer={screenSharerId === selfId}
              localObjectUrl={localObjectUrl}
              floatingReactions={floatingReactions}
              onSync={onSync}
              onOpenMediaModal={onOpenMediaModal}
              onStopScreenShare={onStopScreenShare}
              onToast={onToast}
            />

            {/* FULLSCREEN OVERLAY HUD (RAVE STYLE — transparent, non-intrusive) */}
            {isFullscreen && (
              <>
                {/* Top-right floating controls */}
                <div className="fs-hud-top">
                  <button
                    type="button"
                    className={`fs-pill-btn ${fsChatVisible ? 'active' : ''}`}
                    onClick={toggleFsChat}
                    title={fsChatVisible ? 'Скрыть чат' : 'Показать чат'}
                  >
                    {fsChatVisible ? <MessageSquare size={16} /> : <MessageSquareOff size={16} />}
                    {unreadFs > 0 && <span className="fs-badge">{unreadFs}</span>}
                  </button>

                  <button
                    type="button"
                    className={`fs-pill-btn ${voiceOn ? 'voice-on' : ''}`}
                    onClick={onToggleVoice}
                    title={voiceOn ? 'Выключить микрофон' : 'Микрофон'}
                  >
                    {voiceOn ? <Mic size={16} /> : <MicOff size={16} />}
                  </button>

                  <button
                    type="button"
                    className="fs-pill-btn"
                    onClick={onRequestSync}
                    title="Синхронизировать"
                  >
                    <RefreshCw size={15} />
                  </button>

                  <button
                    type="button"
                    className="fs-pill-btn"
                    onClick={toggleFullscreen}
                    title="Выйти из полного экрана"
                  >
                    <Minimize2 size={16} />
                  </button>
                </div>

                {/* Transparent floating chat messages (pointer-events: none so video clicks work!) */}
                {fsChatVisible && (
                  <div className="fs-chat-overlay">
                    <div className="fs-chat-stream">
                      {recentFsMessages.map((msg) =>
                        msg.type === 'system' ? (
                          <div key={msg.id} className="fs-msg-sys">
                            {msg.text}
                          </div>
                        ) : (
                          <div key={msg.id} className="fs-msg-item">
                            <span className="fs-msg-avatar">{msg.avatar || '🎬'}</span>
                            <span className="fs-msg-author" style={{ color: msg.color || '#38bdf8' }}>
                              {msg.name}:
                            </span>
                            <span className="fs-msg-body">{msg.text}</span>
                          </div>
                        )
                      )}
                      {typingUsers.length > 0 && (
                        <div className="fs-msg-sys">{typingUsers.join(', ')} печатает...</div>
                      )}
                      <div ref={fsMessagesEndRef} />
                    </div>

                    {/* Compact floating input trigger / input bar */}
                    <div className="fs-chat-controls">
                      {!fsInputOpen ? (
                        <div className="fs-mini-bar">
                          <button
                            type="button"
                            className="fs-write-trigger"
                            onClick={() => setFsInputOpen(true)}
                          >
                            Написать в чат...
                          </button>
                          <div className="fs-mini-reacts">
                            {['❤️', '😂', '🔥'].map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                className="fs-mini-emoji"
                                onClick={() => onReaction(emoji)}
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <form className="fs-input-form" onSubmit={handleSend}>
                          <input
                            className="fs-input"
                            type="text"
                            maxLength={1000}
                            value={chatText}
                            onChange={handleChatChange}
                            placeholder="Сообщение..."
                            autoFocus
                            onBlur={() => {
                              if (!chatText.trim()) setFsInputOpen(false);
                            }}
                          />
                          <button type="submit" className="fs-send-btn" disabled={!chatText.trim()}>
                            <Send size={15} />
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Participants & actions bar (hidden in fullscreen) */}
          {!isFullscreen && (
            <>
              <div className="rave-participants-bar">
                <div className="rave-avatars-row">
                  {participants.map((p) => (
                    <div
                      key={p.id}
                      className={`rave-user-chip ${p.voiceOn ? 'speaking' : ''}`}
                      title={p.name}
                    >
                      <span
                        className="rave-user-avatar"
                        style={{ borderColor: p.color || '#38bdf8' }}
                      >
                        {p.avatar}
                      </span>
                      <span className="rave-user-name">
                        {p.name}
                        {p.id === selfId ? ' (ты)' : ''}
                      </span>
                    </div>
                  ))}

                  {participants.length < maxUsers && (
                    <button type="button" className="rave-invite-pill" onClick={handleShare}>
                      <UserPlus size={14} />
                      <span>Позвать</span>
                    </button>
                  )}
                </div>

                <div className="rave-bar-actions">
                  <button
                    type="button"
                    className="rave-sync-btn"
                    onClick={toggleFullscreen}
                    title="Полный экран с чатом Rave"
                  >
                    <Maximize2 size={14} />
                    <span>Экран</span>
                  </button>
                  <button
                    type="button"
                    className="rave-sync-btn"
                    onClick={onRequestSync}
                    title="Синхронизировать время"
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>

              {media && (
                <div className="rave-now-playing">
                  <span className="np-dot" />
                  <span className="np-title">{media.title}</span>
                </div>
              )}
            </>
          )}
        </section>

        {/* Normal Chat Pane (hidden in fullscreen because floating overlay chat takes over) */}
        {!isFullscreen && (
          <section className="rave-chat-pane">
            {participants.length < 2 && (
              <button type="button" className="rave-waiting-banner" onClick={handleShare}>
                <UserPlus size={16} />
                <span>Ждём собеседника — нажми, чтобы отправить ссылку</span>
              </button>
            )}

            <div className="rave-chat-list">
              {messages.length === 0 && (
                <div className="rave-chat-empty">
                  Отправь ссылку собеседнику и общайтесь прямо здесь во время просмотра 🍿
                </div>
              )}

              {messages.map((msg) => {
                if (msg.type === 'system') {
                  return (
                    <div key={msg.id} className="rave-sys-msg">
                      {msg.text}
                    </div>
                  );
                }
                const isMine = msg.userId === selfId;
                return (
                  <div key={msg.id} className={`rave-msg-row ${isMine ? 'mine' : ''}`}>
                    {!isMine && (
                      <div
                        className="rave-msg-avatar"
                        style={{ borderColor: msg.color || '#38bdf8' }}
                      >
                        {msg.avatar || '🎬'}
                      </div>
                    )}
                    <div className="rave-msg-bubble">
                      <div className="rave-msg-meta">
                        <span className="rave-msg-name" style={{ color: msg.color || '#38bdf8' }}>
                          {msg.name}
                        </span>
                        <span className="rave-msg-time">{formatClock(msg.timestamp)}</span>
                      </div>
                      <div className="rave-msg-text">{renderLinkified(msg.text)}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {typingUsers.length > 0 && (
              <div className="rave-typing">{typingUsers.join(', ')} печатает...</div>
            )}

            {showReactions && (
              <div className="rave-quick-reactions">
                {REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="rave-emoji-btn"
                    onClick={() => onReaction(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            <form className="rave-input-dock" onSubmit={handleSend}>
              <button
                type="button"
                className={`rave-mic-btn ${voiceOn ? 'active' : ''}`}
                onClick={onToggleVoice}
                aria-label={voiceOn ? 'Выключить микрофон' : 'Включить микрофон'}
                title={voiceOn ? 'Выключить микрофон' : 'Голосовой чат'}
              >
                {voiceOn ? <Mic size={19} /> : <MicOff size={19} />}
              </button>

              <div className="rave-pill-input-wrap">
                <input
                  className="rave-pill-input"
                  type="text"
                  maxLength={1000}
                  value={chatText}
                  onChange={handleChatChange}
                  placeholder="Сообщение..."
                  enterKeyHint="send"
                />
                <button
                  type="button"
                  className={`rave-smile-btn ${showReactions ? 'active' : ''}`}
                  onClick={() => setShowReactions((s) => !s)}
                  aria-label="Реакции"
                >
                  <Smile size={19} />
                </button>
              </div>

              <button
                type="submit"
                className="rave-send-btn"
                disabled={!chatText.trim()}
                aria-label="Отправить"
              >
                <Send size={18} />
              </button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
