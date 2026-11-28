import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Copy,
  Download,
  Loader2,
  Maximize2,
  MessageSquare,
  MessageSquareOff,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  PictureInPicture2,
  Plus,
  RefreshCw,
  Reply,
  Send,
  Share2,
  Smile,
  UserPlus,
  Volume2,
  X,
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
  audioBlocked,
  localObjectUrl,
  countdownText,
  connected,
  onLeave,
  onOpenMediaModal,
  onSync,
  onRequestSync,
  onStartCountdown,
  onSendMessage,
  onUploadFile,
  onTyping,
  onReaction,
  onStopScreenShare,
  onToggleVoice,
  onUnlockAudio,
  onToast,
}) {
  const [chatText, setChatText] = useState('');
  const [showReactions, setShowReactions] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fsChatVisible, setFsChatVisible] = useState(true);
  const [fsInputOpen, setFsInputOpen] = useState(false);
  const [unreadFs, setUnreadFs] = useState(0);

  const [replyTo, setReplyTo] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [lightboxImg, setLightboxImg] = useState(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [appHeight, setAppHeight] = useState(null);

  const roomRef = useRef(null);
  const playerRef = useRef(null);
  const fileInputRef = useRef(null);
  const chatInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const fsMessagesEndRef = useRef(null);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);
  const prevMsgCountRef = useRef(messages.length);
  const touchStartRef = useRef({ x: 0, y: 0 });

  // Mobile keyboard & iOS visualViewport fix — chat never collapses when typing!
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const handleViewport = () => {
      const vh = Math.round(vv.height);
      setAppHeight(vh);
      const isKb = window.innerHeight - vh > 130;
      setKeyboardOpen(isKb);
      if (isKb) {
        window.scrollTo(0, 0);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
        }, 60);
      }
    };

    handleViewport();
    vv.addEventListener('resize', handleViewport);
    vv.addEventListener('scroll', handleViewport);
    return () => {
      vv.removeEventListener('resize', handleViewport);
      vv.removeEventListener('scroll', handleViewport);
    };
  }, []);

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
        } catch {}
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
          title: 'Муха & Азеля ❤️ Заходи смотреть!',
          text: `Наш кинотеатр открыт! Код комнаты: ${roomCode}`,
          url: inviteUrl,
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(inviteUrl);
      onToast('Ссылка скопирована! Отправь половинке ❤️');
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
    onSendMessage(clean, { replyTo });
    setChatText('');
    setReplyTo(null);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTyping(false);
    }
  };

  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    const uploaded = await onUploadFile(file);
    setUploading(false);

    if (uploaded) {
      onSendMessage(chatText.trim(), { replyTo, attachment: uploaded });
      setChatText('');
      setReplyTo(null);
    }
  };

  const startReply = (msg) => {
    setReplyTo({
      id: msg.id,
      name: msg.name,
      text:
        msg.text ||
        (msg.attachment?.kind === 'video'
          ? '🎬 Видео'
          : msg.attachment?.kind === 'image'
            ? '📷 Фото'
            : ''),
      mediaKind: msg.attachment?.kind || null,
    });
    setTimeout(() => chatInputRef.current?.focus(), 40);
  };

  const scrollToMessage = (id) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(id);
      setTimeout(() => setHighlightedMsgId(null), 1500);
    }
  };

  const recentFsMessages = messages.slice(-7);

  return (
    <div
      ref={roomRef}
      className={`rave-room ${isFullscreen ? 'is-fullscreen' : ''} ${keyboardOpen ? 'kb-open' : ''}`}
      style={!isFullscreen && appHeight ? { height: `${appHeight}px` } : undefined}
    >
      {/* Top Bar */}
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

          <div className="topbar-center-brand">Муха &amp; Азеля ❤️</div>

          <div className="topbar-right">
            <button
              type="button"
              className="rave-circle-btn"
              onClick={handleShare}
              title="Позвать"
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
              ref={playerRef}
              media={media}
              playback={playback}
              syncSignal={syncSignal}
              screenStream={screenStream}
              isScreenSharer={screenSharerId === selfId}
              localObjectUrl={localObjectUrl}
              floatingReactions={floatingReactions}
              countdownText={countdownText}
              onSync={onSync}
              onStartCountdown={onStartCountdown}
              onOpenMediaModal={onOpenMediaModal}
              onStopScreenShare={onStopScreenShare}
              onToast={onToast}
            />

            {/* FULLSCREEN OVERLAY HUD */}
            {isFullscreen && (
              <>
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
                    onClick={() => playerRef.current?.enterPiP()}
                    title="В окне (PiP)"
                  >
                    <PictureInPicture2 size={15} />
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
                            <span className="fs-msg-avatar">{msg.avatar || '❤️'}</span>
                            <span className="fs-msg-author" style={{ color: msg.color || '#38bdf8' }}>
                              {msg.name}:
                            </span>
                            <span className="fs-msg-body">
                              {msg.attachment
                                ? msg.attachment.kind === 'video'
                                  ? '🎬 Видео '
                                  : '📷 Фото '
                                : ''}
                              {msg.text}
                            </span>
                          </div>
                        )
                      )}
                      {typingUsers.length > 0 && (
                        <div className="fs-msg-sys">{typingUsers.join(', ')} печатает...</div>
                      )}
                      <div ref={fsMessagesEndRef} />
                    </div>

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

          {/* Participants & actions bar */}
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
                    onClick={() => playerRef.current?.enterPiP()}
                    title="Смотреть в маленьком окне (PiP)"
                  >
                    <PictureInPicture2 size={14} />
                  </button>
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

        {/* Normal Chat Pane */}
        {!isFullscreen && (
          <section className="rave-chat-pane">
            {audioBlocked && (
              <button type="button" className="rave-audio-unlock" onClick={onUnlockAudio}>
                <Volume2 size={16} />
                <span>Нажми, чтобы включить звук микрофона собеседника</span>
              </button>
            )}

            {participants.length < 2 && (
              <button type="button" className="rave-waiting-banner" onClick={handleShare}>
                <UserPlus size={16} />
                <span>Ждём половинку — нажми, чтобы отправить ссылку ❤️</span>
              </button>
            )}

            <div className="rave-chat-list">
              {messages.length === 0 && (
                <div className="rave-chat-empty">
                  Отправь ссылку, включайте фильм и переписывайтесь или болтайте голосом ❤️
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
                  <div
                    id={`msg-${msg.id}`}
                    key={msg.id}
                    className={`rave-msg-row ${isMine ? 'mine' : ''} ${highlightedMsgId === msg.id ? 'highlighted' : ''}`}
                    onDoubleClick={() => startReply(msg)}
                    onTouchStart={(e) => {
                      const t = e.touches[0];
                      touchStartRef.current = { x: t.clientX, y: t.clientY };
                    }}
                    onTouchEnd={(e) => {
                      const t = e.changedTouches[0];
                      const dx = t.clientX - touchStartRef.current.x;
                      const dy = Math.abs(t.clientY - touchStartRef.current.y);
                      if (dx > 55 && dy < 35) {
                        startReply(msg);
                      }
                    }}
                  >
                    {!isMine && (
                      <div
                        className="rave-msg-avatar"
                        style={{ borderColor: msg.color || '#38bdf8' }}
                      >
                        {msg.avatar || '❤️'}
                      </div>
                    )}

                    <div className="rave-msg-bubble">
                      <div className="rave-msg-meta">
                        <span className="rave-msg-name" style={{ color: msg.color || '#38bdf8' }}>
                          {msg.name}
                        </span>
                        <div className="rave-msg-meta-right">
                          <span className="rave-msg-time">{formatClock(msg.timestamp)}</span>
                          <button
                            type="button"
                            className="msg-reply-icon"
                            onClick={() => startReply(msg)}
                            title="Ответить"
                          >
                            <Reply size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Reply quote block */}
                      {msg.replyTo && (
                        <button
                          type="button"
                          className="rave-reply-quote"
                          onClick={() => scrollToMessage(msg.replyTo.id)}
                        >
                          <span className="rq-author">{msg.replyTo.name}</span>
                          <span className="rq-text">{msg.replyTo.text}</span>
                        </button>
                      )}

                      {/* Photo or Video attachment with Download button */}
                      {msg.attachment && (
                        <div className="rave-attachment">
                          {msg.attachment.kind === 'image' ? (
                            <img
                              src={msg.attachment.url}
                              alt={msg.attachment.name}
                              className="rave-attach-img"
                              loading="lazy"
                              onClick={() => setLightboxImg(msg.attachment)}
                            />
                          ) : (
                            <video
                              src={msg.attachment.url}
                              className="rave-attach-video"
                              controls
                              playsInline
                              preload="metadata"
                            />
                          )}
                          <a
                            href={msg.attachment.downloadUrl || `${msg.attachment.url}?download=1`}
                            download={msg.attachment.name}
                            className="rave-download-pill"
                          >
                            <Download size={13} />
                            <span>Скачать</span>
                          </a>
                        </div>
                      )}

                      {msg.text && <div className="rave-msg-text">{renderLinkified(msg.text)}</div>}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {typingUsers.length > 0 && (
              <div className="rave-typing">{typingUsers.join(', ')} печатает...</div>
            )}

            {/* Reply Preview Bar above input */}
            {replyTo && (
              <div className="rave-reply-bar">
                <div className="rave-reply-bar-info">
                  <Reply size={14} className="c-cyan" />
                  <div className="rave-reply-bar-text">
                    <strong>Ответ: {replyTo.name}</strong>
                    <span>{replyTo.text}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="rave-reply-cancel"
                  onClick={() => setReplyTo(null)}
                  aria-label="Отменить ответ"
                >
                  <X size={16} />
                </button>
              </div>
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

              <button
                type="button"
                className="rave-attach-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                title="Отправить фото или видео"
                aria-label="Прикрепить фото или видео"
              >
                {uploading ? <Loader2 size={18} className="spin" /> : <Paperclip size={18} />}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                hidden
                onChange={handleFileSelect}
              />

              <div className="rave-pill-input-wrap">
                <input
                  ref={chatInputRef}
                  className="rave-pill-input"
                  type="text"
                  maxLength={1000}
                  value={chatText}
                  onChange={handleChatChange}
                  placeholder={uploading ? 'Загрузка файла...' : 'Сообщение...'}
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
                onMouseDown={(e) => e.preventDefault()}
              >
                <Send size={18} />
              </button>
            </form>
          </section>
        )}
      </div>

      {/* Fullscreen Photo Lightbox with Download */}
      {lightboxImg && (
        <div className="rave-lightbox" onClick={() => setLightboxImg(null)}>
          <div className="rave-lightbox-top" onClick={(e) => e.stopPropagation()}>
            <a
              href={lightboxImg.downloadUrl || `${lightboxImg.url}?download=1`}
              download={lightboxImg.name}
              className="rave-btn-primary"
            >
              <Download size={16} /> Скачать фото
            </a>
            <button
              type="button"
              className="rave-circle-btn"
              onClick={() => setLightboxImg(null)}
              aria-label="Закрыть"
            >
              <X size={20} />
            </button>
          </div>
          <img
            src={lightboxImg.url}
            alt={lightboxImg.name}
            className="rave-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
