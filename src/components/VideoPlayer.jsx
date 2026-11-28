import React, { useEffect, useRef } from 'react';
import Hls from 'hls.js';
import { ExternalLink, Play, Radio, Tv } from 'lucide-react';
import { formatTime } from '../utils/mediaParser';

let ytApiPromise = null;

function loadYouTubeApi() {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

function getTargetTime(playback) {
  if (!playback) return 0;
  if (!playback.isPlaying) return playback.currentTime || 0;
  const elapsed = Math.max(0, (Date.now() - (playback.updatedAt || Date.now())) / 1000);
  return (playback.currentTime || 0) + elapsed * (playback.playbackRate || 1);
}

export default function VideoPlayer({
  media,
  playback,
  syncSignal,
  screenStream,
  isScreenSharer,
  localObjectUrl,
  floatingReactions,
  onSync,
  onOpenMediaModal,
  onStopScreenShare,
  onToast,
}) {
  const ytHostRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const html5Ref = useRef(null);
  const hlsRef = useRef(null);
  const screenVideoRef = useRef(null);
  const suppressUntilRef = useRef(0);
  const mediaRef = useRef(media);
  const onSyncRef = useRef(onSync);

  mediaRef.current = media;
  onSyncRef.current = onSync;

  const suppressSync = (ms = 1300) => {
    suppressUntilRef.current = Date.now() + ms;
  };
  const isSuppressed = () => Date.now() < suppressUntilRef.current;

  // 1. YouTube player lifecycle
  useEffect(() => {
    if (!media || media.type !== 'youtube') {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    loadYouTubeApi().then((YT) => {
      if (cancelled || !ytHostRef.current) return;
      const startSec = Math.floor(getTargetTime(playback));
      suppressSync(1800);

      if (ytPlayerRef.current && typeof ytPlayerRef.current.loadVideoById === 'function') {
        ytPlayerRef.current.loadVideoById({ videoId: media.videoId, startSeconds: startSec });
        if (playback && !playback.isPlaying) {
          setTimeout(() => {
            try {
              ytPlayerRef.current?.pauseVideo();
            } catch {}
          }, 500);
        }
        return;
      }

      ytHostRef.current.innerHTML = '';
      const mount = document.createElement('div');
      ytHostRef.current.appendChild(mount);

      ytPlayerRef.current = new YT.Player(mount, {
        videoId: media.videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: playback && playback.isPlaying ? 1 : 0,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          start: startSec,
        },
        events: {
          onReady: (e) => {
            suppressSync(1500);
            if (playback) {
              e.target.seekTo(getTargetTime(playback), true);
              if (playback.isPlaying) e.target.playVideo();
              else e.target.pauseVideo();
            }
          },
          onStateChange: (e) => {
            if (isSuppressed()) return;
            if (!mediaRef.current || mediaRef.current.type !== 'youtube') return;
            const YTState = window.YT.PlayerState;
            const t = e.target.getCurrentTime ? e.target.getCurrentTime() : 0;
            const rate = e.target.getPlaybackRate ? e.target.getPlaybackRate() : 1;

            if (e.data === YTState.PLAYING) {
              onSyncRef.current(true, t, rate, 'play', `включил(а) на ${formatTime(t)}`);
            } else if (e.data === YTState.PAUSED) {
              onSyncRef.current(false, t, rate, 'pause', `поставил(а) на паузу (${formatTime(t)})`);
            }
          },
          onPlaybackRateChange: (e) => {
            if (isSuppressed()) return;
            const t = e.target.getCurrentTime ? e.target.getCurrentTime() : 0;
            const playing = e.target.getPlayerState() === window.YT.PlayerState.PLAYING;
            onSyncRef.current(playing, t, e.data, 'rate');
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
  }, [media?.type, media?.videoId]);

  // 2. HTML5 / HLS / Local video lifecycle
  useEffect(() => {
    const video = html5Ref.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!media || (media.type !== 'video' && media.type !== 'hls' && media.type !== 'local')) {
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      return;
    }

    if (!video) return;

    const srcUrl = media.type === 'local' ? localObjectUrl : media.url;
    if (!srcUrl) {
      if (media.type === 'local') {
        onToast?.('Выбери такой же файл с устройства в меню «+ Видео»');
      }
      return;
    }

    suppressSync(1600);

    const applyInitial = () => {
      if (!playback) return;
      suppressSync(1400);
      const target = getTargetTime(playback);
      if (Math.abs((video.currentTime || 0) - target) > 0.8) {
        try {
          video.currentTime = target;
        } catch {}
      }
      video.playbackRate = playback.playbackRate || 1;
      if (playback.isPlaying) {
        video.play().catch(() => {
          onToast?.('Нажми Play на плеере (браузер заблокировал автозапуск)');
        });
      } else {
        video.pause();
      }
    };

    if (media.type === 'hls' && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(srcUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, applyInitial);
    } else {
      video.src = srcUrl;
      video.addEventListener('loadedmetadata', applyInitial, { once: true });
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [media?.type, media?.url, localObjectUrl]);

  // 3. Apply incoming playback sync updates
  useEffect(() => {
    if (!playback || !media) return;
    const target = getTargetTime(playback);

    if (media.type === 'youtube' && ytPlayerRef.current?.getCurrentTime) {
      suppressSync(1400);
      const cur = ytPlayerRef.current.getCurrentTime() || 0;
      if (Math.abs(cur - target) > 1.3) {
        ytPlayerRef.current.seekTo(target, true);
      }
      if (playback.playbackRate && ytPlayerRef.current.setPlaybackRate) {
        ytPlayerRef.current.setPlaybackRate(playback.playbackRate);
      }
      if (playback.isPlaying) ytPlayerRef.current.playVideo();
      else ytPlayerRef.current.pauseVideo();
    } else if (
      (media.type === 'video' || media.type === 'hls' || media.type === 'local') &&
      html5Ref.current
    ) {
      const video = html5Ref.current;
      suppressSync(1400);
      if (Math.abs((video.currentTime || 0) - target) > 1.0) {
        try {
          video.currentTime = target;
        } catch {}
      }
      video.playbackRate = playback.playbackRate || 1;
      if (playback.isPlaying) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    }
  }, [syncSignal]);

  // 4. WebRTC screen stream binding
  useEffect(() => {
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = screenStream || null;
      screenVideoRef.current.muted = isScreenSharer;
      if (screenStream) {
        screenVideoRef.current.play().catch(() => {});
      }
    }
  }, [screenStream, isScreenSharer]);

  // HTML5 user events
  const handleHtml5Play = () => {
    if (isSuppressed() || !html5Ref.current) return;
    const v = html5Ref.current;
    onSync(true, v.currentTime, v.playbackRate, 'play', `включил(а) на ${formatTime(v.currentTime)}`);
  };

  const handleHtml5Pause = () => {
    if (isSuppressed() || !html5Ref.current) return;
    const v = html5Ref.current;
    onSync(false, v.currentTime, v.playbackRate, 'pause', `поставил(а) на паузу (${formatTime(v.currentTime)})`);
  };

  const handleHtml5Seeked = () => {
    if (isSuppressed() || !html5Ref.current) return;
    const v = html5Ref.current;
    onSync(!v.paused, v.currentTime, v.playbackRate, 'seek');
  };

  const handleHtml5RateChange = () => {
    if (isSuppressed() || !html5Ref.current) return;
    const v = html5Ref.current;
    onSync(!v.paused, v.currentTime, v.playbackRate, 'rate');
  };

  return (
    <div className="rave-stage">
      {!media && (
        <div className="rave-empty-stage">
          <div className="rave-empty-ring">
            <Play size={28} fill="currentColor" />
          </div>
          <h2>Поставь фильм или видео</h2>
          <p>YouTube, любой сайт из браузера, прямая ссылка MP4 / HLS или стрим вкладки</p>
          <button type="button" className="rave-btn-primary" onClick={onOpenMediaModal}>
            <Tv size={17} />
            Выбрать источник
          </button>
        </div>
      )}

      {media?.type === 'youtube' && (
        <div className="rave-media-layer">
          <div ref={ytHostRef} className="yt-host" />
        </div>
      )}

      {(media?.type === 'video' || media?.type === 'hls' || media?.type === 'local') && (
        <div className="rave-media-layer">
          <video
            ref={html5Ref}
            playsInline
            controls
            preload="auto"
            onPlay={handleHtml5Play}
            onPause={handleHtml5Pause}
            onSeeked={handleHtml5Seeked}
            onRateChange={handleHtml5RateChange}
          />
        </div>
      )}

      {media?.type === 'iframe' && (
        <div className="rave-media-layer">
          <iframe
            src={media.url}
            title={media.title || 'Встроенный плеер'}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
          />
          <div className="rave-iframe-pill">
            <span>🌐 Встроенный плеер</span>
            <a href={media.url} target="_blank" rel="noopener noreferrer">
              Открыть <ExternalLink size={12} />
            </a>
          </div>
        </div>
      )}

      {media?.type === 'screen' && (
        <div className="rave-media-layer">
          <video ref={screenVideoRef} autoPlay playsInline controls />
          <div className="rave-live-pill">
            <Radio size={13} />
            <span>{isScreenSharer ? 'Ты стримишь экран' : 'Прямой эфир экрана'}</span>
            {isScreenSharer && (
              <button type="button" className="rave-stop-pill" onClick={() => onStopScreenShare(true)}>
                Стоп
              </button>
            )}
          </div>
        </div>
      )}

      {/* Floating emoji reactions overlay */}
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
