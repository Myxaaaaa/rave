import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  Settings2,
  Timer,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { createAdapter, SYNCED_TYPES } from '../player/adapters';
import { createSyncController, expectedPosition } from '../player/sync';
import { formatTime } from '../utils/mediaParser';

const HIDE_AFTER = 3200;

export default function VideoPlayer({
  media,
  playback,
  serverNow,
  screenStream,
  isScreenSharer,
  localObjectUrl,
  floatingReactions,
  countdownText,
  isFullscreen,
  onControl,
  onToggleFullscreen,
  onSelectLocalFile,
  onRequestSync,
  onStartCountdown,
  onOpenMediaModal,
  onStopScreenShare,
  onToast,
}) {
  const ytRef = useRef(null);
  const frameRef = useRef(null);
  const videoRef = useRef(null);
  const screenRef = useRef(null);
  const adapterRef = useRef(null);
  const playbackRef = useRef(playback);
  playbackRef.current = playback;

  const [status, setStatus] = useState({ time: 0, duration: 0, drift: 0, blocked: false, ready: false });
  const [error, setError] = useState('');
  const [controls, setControls] = useState(true);
  const [native, setNative] = useState(false);
  const [muted, setMuted] = useState(false);
  const [scrub, setScrub] = useState(null);
  const [touched, setTouched] = useState(0);

  const type = media?.type;
  const synced = SYNCED_TYPES.includes(type);
  const isFrame = type === 'vk' || type === 'rutube' || type === 'vimeo';
  const isHtml5 = type === 'video' || type === 'hls' || type === 'local';
  const sourceUrl = type === 'local' ? localObjectUrl : media?.url;
  const sourceKey = `${type}|${media?.videoId || ''}|${sourceUrl || ''}`;

  // Создание плеера под текущий источник и цикл синхронизации
  useEffect(() => {
    setError('');
    setNative(false);
    setMuted(false);
    setScrub(null);
    setStatus({ time: 0, duration: 0, drift: 0, blocked: false, ready: false });
    if (!synced || (type === 'local' && !sourceUrl)) return;

    const adapter = createAdapter(type, {
      container: ytRef.current,
      videoId: media.videoId,
      iframe: frameRef.current,
      video: videoRef.current,
      url: sourceUrl,
      onError: setError,
    });
    adapterRef.current = adapter;
    const sync = createSyncController();

    const step = () => {
      if (document.hidden) return;
      try {
        const result = sync(adapter, playbackRef.current, serverNow());
        const ready = adapter.ready();
        setStatus({
          ...result,
          ready,
          time: ready ? adapter.time() : 0,
          duration: ready ? adapter.duration() : 0,
        });
      } catch {
        // плеер ещё инициализируется
      }
    };
    adapterRef.current.step = step;
    const timer = setInterval(step, 400);

    return () => {
      clearInterval(timer);
      adapterRef.current = null;
      try {
        adapter.destroy();
      } catch {}
    };
  }, [sourceKey, serverNow]);

  // Команду из комнаты применяем сразу и ещё раз в момент общего старта
  useEffect(() => {
    if (!playback) return;
    adapterRef.current?.step?.();
    const wait = playback.updatedAt - serverNow();
    const timer = setTimeout(() => adapterRef.current?.step?.(), Math.max(0, wait) + 20);
    return () => clearTimeout(timer);
  }, [playback, serverNow]);

  useEffect(() => {
    if (!controls || !playback?.isPlaying || scrub !== null) return;
    const timer = setTimeout(() => setControls(false), HIDE_AFTER);
    return () => clearTimeout(timer);
  }, [controls, playback?.isPlaying, scrub, touched]);

  useEffect(() => {
    const video = screenRef.current;
    if (!video) return;
    video.srcObject = screenStream || null;
    video.muted = isScreenSharer;
    if (screenStream) video.play().catch(() => {});
  }, [screenStream, isScreenSharer, type]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !media) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: media.title || 'Видео',
        artist: 'Волна',
      });
    } catch {}
  }, [media?.title]);

  const position = () => expectedPosition(playback, serverNow());
  const roomTime = scrub ?? (status.ready ? status.time : position());

  const act = (action, value) => {
    setTouched((n) => n + 1);
    onControl(action, value);
  };

  const togglePlay = () => {
    const player = adapterRef.current;
    // Браузер разрешает запуск только прямо из нажатия
    if (player?.ready() && !playback?.isPlaying) player.play();
    act(playback?.isPlaying ? 'pause' : 'play', position());
  };

  const skip = (delta) => {
    const max = status.duration || Infinity;
    act('seek', Math.min(max, Math.max(0, position() + delta)));
  };

  const commitScrub = () => {
    if (scrub === null) return;
    act('seek', scrub);
    setScrub(null);
  };

  const toggleMute = () => {
    adapterRef.current?.setMuted(!muted);
    setMuted(!muted);
  };

  const enterPiP = async () => {
    const video = videoRef.current || screenRef.current;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      onToast?.('Окно поверх других приложений здесь недоступно');
    }
  };

  const passthrough = native || status.blocked;
  const drift = Math.abs(status.drift);
  const synchronized = status.ready && !status.blocked && drift < 1.3;
  const badge = !status.ready
    ? 'загрузка…'
    : status.blocked
      ? 'ждёт нажатия'
      : synchronized
        ? 'синхронно'
        : `догоняю ${drift.toFixed(0)} с`;

  return (
    <div className="rave-stage">
      {!media && (
        <div className="rave-empty-stage">
          <div className="rave-empty-ring">
            <Play size={28} fill="currentColor" />
          </div>
          <h2>Что будем смотреть?</h2>
          <button type="button" className="rave-btn-primary" onClick={onOpenMediaModal}>
            <Tv size={17} />
            Выбрать видео
          </button>
        </div>
      )}

      {type === 'youtube' && <div key={sourceKey} ref={ytRef} className="rave-media-layer yt-host" />}

      {isFrame && (
        <div className="rave-media-layer">
          <iframe
            key={sourceKey}
            ref={frameRef}
            src={media.url}
            title={media.title || 'Видео'}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture; screen-wake-lock"
          />
        </div>
      )}

      {isHtml5 && (
        <div className="rave-media-layer">
          <video key={sourceKey} ref={videoRef} playsInline preload="auto" />
        </div>
      )}

      {type === 'iframe' && (
        <div className="rave-media-layer">
          <iframe
            src={media.url}
            title={media.title || 'Сайт'}
            sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="no-referrer"
          />
          <div className="rave-iframe-pill">
            <button type="button" className="rave-countdown-btn" onClick={onStartCountdown}>
              <Timer size={13} /> Старт 3-2-1
            </button>
            <a href={media.url} target="_blank" rel="noopener noreferrer">
              Открыть <ExternalLink size={12} />
            </a>
            <button type="button" className="rave-countdown-btn" onClick={onToggleFullscreen}>
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
          </div>
        </div>
      )}

      {type === 'screen' && (
        <div className="rave-media-layer">
          <video ref={screenRef} autoPlay playsInline controls />
          <div className="rave-live-pill">
            <Radio size={13} />
            <span>{isScreenSharer ? 'Ты показываешь экран' : 'Прямой эфир'}</span>
            {isScreenSharer && (
              <button type="button" className="rave-stop-pill" onClick={() => onStopScreenShare(true)}>
                Стоп
              </button>
            )}
          </div>
        </div>
      )}

      {synced && (
        <>
          {!passthrough && (
            <div
              className="rp-shield"
              onClick={() => {
                setControls((v) => !v);
                setTouched((n) => n + 1);
              }}
            />
          )}

          <div className={`rp-controls ${controls || passthrough ? 'show' : ''} ${passthrough ? 'compact' : ''}`}>
            <div className="rp-top">
              <button
                type="button"
                className={`rp-sync ${synchronized ? 'ok' : ''}`}
                onClick={onRequestSync}
                aria-label="Синхронизировать"
              >
                ⟳ {badge}
              </button>
              <div className="rp-top-actions">
                {(isFrame || type === 'youtube') && (
                  <button
                    type="button"
                    className={`rp-btn ${native ? 'active' : ''}`}
                    onClick={() => setNative((v) => !v)}
                    aria-label="Кнопки самого сайта (качество, реклама)"
                  >
                    <Settings2 size={16} />
                  </button>
                )}
                {isHtml5 && (
                  <button type="button" className="rp-btn" onClick={enterPiP} aria-label="В маленьком окне">
                    <PictureInPicture2 size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="rp-btn"
                  onClick={toggleMute}
                  aria-label={muted ? 'Включить звук' : 'Выключить звук у себя'}
                >
                  {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              </div>
            </div>

            {!passthrough && (
              <div className="rp-center">
                <button type="button" className="rp-btn rp-skip" onClick={() => skip(-10)} aria-label="Назад на 10 секунд">
                  <RotateCcw size={22} />
                </button>
                <button
                  type="button"
                  className="rp-btn rp-play"
                  onClick={togglePlay}
                  aria-label={playback?.isPlaying ? 'Пауза' : 'Играть'}
                >
                  {playback?.isPlaying ? (
                    <Pause size={28} fill="currentColor" />
                  ) : (
                    <Play size={28} fill="currentColor" />
                  )}
                </button>
                <button type="button" className="rp-btn rp-skip" onClick={() => skip(10)} aria-label="Вперёд на 10 секунд">
                  <RotateCw size={22} />
                </button>
              </div>
            )}

            <div className="rp-bottom">
              {passthrough && (
                <button type="button" className="rp-btn" onClick={togglePlay} aria-label="Играть или пауза для всех">
                  {playback?.isPlaying ? <Pause size={16} /> : <Play size={16} />}
                </button>
              )}
              <span className="rp-time">{formatTime(roomTime)}</span>
              <input
                className="rp-seek"
                type="range"
                min={0}
                max={Math.max(1, status.duration)}
                step={1}
                value={Math.min(roomTime, Math.max(1, status.duration))}
                disabled={!status.duration}
                style={{ '--progress': `${status.duration ? (roomTime / status.duration) * 100 : 0}%` }}
                onChange={(e) => setScrub(Number(e.target.value))}
                onPointerUp={commitScrub}
                onKeyUp={commitScrub}
                onTouchEnd={commitScrub}
                aria-label="Перемотка"
              />
              <span className="rp-time">{status.duration ? formatTime(status.duration) : '–:––'}</span>
              <button
                type="button"
                className="rp-btn"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? 'Свернуть' : 'На весь экран'}
              >
                {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            </div>
          </div>

          {status.blocked && !error && (
            <div className="rp-hint">Телефон не дал запустить само — нажми ▶ прямо на видео</div>
          )}

          {type === 'local' && !sourceUrl && (
            <div className="rp-message">
              <span>Выбери тот же файл на своём телефоне</span>
              <label className="rave-btn-primary">
                Выбрать файл
                <input type="file" accept="video/*" hidden onChange={(e) => onSelectLocalFile(e.target.files?.[0])} />
              </label>
            </div>
          )}

          {error && (
            <div className="rp-message">
              <span>{error}</span>
              <button type="button" className="rave-btn-primary" onClick={onOpenMediaModal}>
                Выбрать другое
              </button>
            </div>
          )}
        </>
      )}

      {countdownText && (
        <div className="rave-countdown-overlay">
          <div className="rave-countdown-num">{countdownText}</div>
        </div>
      )}

      <div className="rave-reactions-layer">
        {floatingReactions.map((r) => (
          <span key={r.id} className="rave-float-emoji" style={{ left: `${r.left}%` }}>
            {r.emoji}
          </span>
        ))}
      </div>
    </div>
  );
}
