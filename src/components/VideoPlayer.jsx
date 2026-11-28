import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import Hls from 'hls.js';
import { ExternalLink, Play, Radio, Timer, Tv } from 'lucide-react';
import { formatTime } from '../utils/mediaParser';

let ytApiPromise = null;
let vkApiPromise = null;

function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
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

function loadVkApi() {
  if (window.VK && window.VK.VideoPlayer) return Promise.resolve(window.VK);
  if (vkApiPromise) return vkApiPromise;

  vkApiPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://vk.com/js/api/videoplayer.js';
    script.onload = () => {
      if (window.VK && window.VK.VideoPlayer) resolve(window.VK);
      else reject(new Error('VK API missing'));
    };
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return vkApiPromise;
}

function getTargetTime(playback) {
  if (!playback) return 0;
  if (!playback.isPlaying) return playback.currentTime || 0;
  const elapsed = Math.max(0, (Date.now() - (playback.updatedAt || Date.now())) / 1000);
  return (playback.currentTime || 0) + elapsed * (playback.playbackRate || 1);
}

const VideoPlayer = forwardRef(function VideoPlayer(
  {
    media,
    playback,
    syncSignal,
    screenStream,
    isScreenSharer,
    localObjectUrl,
    floatingReactions,
    countdownText,
    onSync,
    onStartCountdown,
    onOpenMediaModal,
    onStopScreenShare,
    onToast,
  },
  ref
) {
  const ytHostRef = useRef(null);
  const ytPlayerRef = useRef(null);

  const vkIframeRef = useRef(null);
  const vkPlayerRef = useRef(null);
  const vkLastTimeRef = useRef(0);

  const embedIframeRef = useRef(null);
  const embedLastTimeRef = useRef(0);
  const embedPlayingRef = useRef(false);

  const html5Ref = useRef(null);
  const hlsRef = useRef(null);
  const screenVideoRef = useRef(null);

  const suppressUntilRef = useRef(0);
  const mediaRef = useRef(media);
  const onSyncRef = useRef(onSync);

  mediaRef.current = media;
  onSyncRef.current = onSync;

  const suppressSync = (ms = 1400) => {
    suppressUntilRef.current = Date.now() + ms;
  };
  const isSuppressed = () => Date.now() < suppressUntilRef.current;

  // Picture-in-Picture helper for HTML5 / HLS / Local / Screen Share
  const enterPiP = async (silent = false) => {
    const videoEl =
      mediaRef.current?.type === 'screen' ? screenVideoRef.current : html5Ref.current;

    if (
      videoEl &&
      (mediaRef.current?.type === 'video' ||
        mediaRef.current?.type === 'hls' ||
        mediaRef.current?.type === 'local' ||
        mediaRef.current?.type === 'screen')
    ) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          return;
        }
        if (document.pictureInPictureEnabled && videoEl.requestPictureInPicture) {
          await videoEl.requestPictureInPicture();
          return;
        }
        if (typeof videoEl.webkitSetPresentationMode === 'function') {
          videoEl.webkitSetPresentationMode('picture-in-picture');
          return;
        }
      } catch {
        if (!silent) onToast?.('Сначала нажми Play, затем кнопку «В окне»');
        return;
      }
    }

    if (!silent) {
      onToast?.(
        'Для YouTube/VK используй кнопку PiP в самом плеере или сверни браузер — Media Session удержит воспроизведение!'
      );
    }
  };

  useImperativeHandle(ref, () => ({
    enterPiP: () => enterPiP(false),
  }));

  // Auto Picture-in-Picture when user minimizes app / switches tab + Media Session API
  useEffect(() => {
    if ('mediaSession' in navigator && media) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: media.title || 'Фильм',
          artist: 'Муха & Азеля ❤️',
          album: 'Наш кинотеатр',
        });
      } catch {}
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        const videoEl =
          mediaRef.current?.type === 'screen' ? screenVideoRef.current : html5Ref.current;
        if (videoEl && !videoEl.paused && !document.pictureInPictureElement) {
          enterPiP(true);
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [media?.title, media?.type]);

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
              onSyncRef.current(
                false,
                t,
                rate,
                'pause',
                `поставил(а) на паузу (${formatTime(t)})`
              );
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

  // 2. VK Video Player JS API (full Play / Pause / Seek sync!)
  useEffect(() => {
    vkPlayerRef.current = null;
    vkLastTimeRef.current = 0;

    if (!media || media.type !== 'vk') return;
    let cancelled = false;

    const initVk = () => {
      if (cancelled || !vkIframeRef.current) return;
      loadVkApi()
        .then((VK) => {
          if (cancelled || !vkIframeRef.current) return;
          const player = VK.VideoPlayer(vkIframeRef.current);
          vkPlayerRef.current = player;

          const onPlayEvt = (state) => {
            const t = Number(state?.time ?? player.getCurrentTime?.() ?? 0);
            vkLastTimeRef.current = t;
            if (isSuppressed()) return;
            onSyncRef.current(true, t, 1, 'play', `включил(а) VK на ${formatTime(t)}`);
          };

          const onPauseEvt = (state) => {
            const t = Number(state?.time ?? player.getCurrentTime?.() ?? 0);
            vkLastTimeRef.current = t;
            if (isSuppressed()) return;
            onSyncRef.current(false, t, 1, 'pause', `поставил(а) VK на паузу (${formatTime(t)})`);
          };

          const onTimeUpdate = (state) => {
            const t = Number(state?.time ?? 0);
            const prev = vkLastTimeRef.current;
            vkLastTimeRef.current = t;
            if (isSuppressed()) return;
            // Detect manual seek jump (> 2.6 seconds)
            if (Math.abs(t - prev) > 2.6) {
              const isPlaying = player.getState?.() === 'playing';
              onSyncRef.current(isPlaying, t, 1, 'seek');
            }
          };

          player.on('started', onPlayEvt);
          player.on('resumed', onPlayEvt);
          player.on('paused', onPauseEvt);
          player.on('timeupdate', onTimeUpdate);

          player.on('inited', () => {
            if (!playback) return;
            suppressSync(1800);
            const target = getTargetTime(playback);
            if (target > 1) player.seek(target);
            if (playback.isPlaying) player.play();
            else player.pause();
          });
        })
        .catch(() => {});
    };

    const timer = setTimeout(initVk, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      vkPlayerRef.current = null;
    };
  }, [media?.type, media?.url]);

  // 3. Rutube & Vimeo postMessage API listener
  useEffect(() => {
    if (!media || (media.type !== 'rutube' && media.type !== 'vimeo')) return;
    embedLastTimeRef.current = 0;
    embedPlayingRef.current = false;

    const onMessage = (event) => {
      if (!event.data) return;
      let msg = event.data;
      if (typeof msg === 'string') {
        try {
          msg = JSON.parse(msg);
        } catch {
          return;
        }
      }
      if (!msg || typeof msg !== 'object') return;

      // Rutube events
      if (media.type === 'rutube') {
        if (msg.type === 'player:currentTime' && msg.data?.time != null) {
          const t = Number(msg.data.time);
          const prev = embedLastTimeRef.current;
          embedLastTimeRef.current = t;
          if (!isSuppressed() && Math.abs(t - prev) > 2.6) {
            onSyncRef.current(embedPlayingRef.current, t, 1, 'seek');
          }
        } else if (msg.type === 'player:changeState' && msg.data?.state) {
          const st = msg.data.state;
          if (st === 'playing') {
            embedPlayingRef.current = true;
            if (!isSuppressed()) {
              onSyncRef.current(
                true,
                embedLastTimeRef.current,
                1,
                'play',
                `включил(а) на ${formatTime(embedLastTimeRef.current)}`
              );
            }
          } else if (st === 'paused') {
            embedPlayingRef.current = false;
            if (!isSuppressed()) {
              onSyncRef.current(
                false,
                embedLastTimeRef.current,
                1,
                'pause',
                `поставил(а) на паузу (${formatTime(embedLastTimeRef.current)})`
              );
            }
          }
        }
      }

      // Vimeo events
      if (media.type === 'vimeo') {
        if (msg.event === 'ready') {
          const win = embedIframeRef.current?.contentWindow;
          ['play', 'pause', 'seeked', 'playProgress'].forEach((ev) => {
            win?.postMessage(JSON.stringify({ method: 'addEventListener', value: ev }), '*');
          });
        } else if (msg.event === 'playProgress' && msg.data?.seconds != null) {
          embedLastTimeRef.current = Number(msg.data.seconds);
        } else if (msg.event === 'play') {
          embedPlayingRef.current = true;
          const t = Number(msg.data?.seconds ?? embedLastTimeRef.current);
          if (!isSuppressed()) onSyncRef.current(true, t, 1, 'play', `включил(а) на ${formatTime(t)}`);
        } else if (msg.event === 'pause') {
          embedPlayingRef.current = false;
          const t = Number(msg.data?.seconds ?? embedLastTimeRef.current);
          if (!isSuppressed())
            onSyncRef.current(false, t, 1, 'pause', `поставил(а) на паузу (${formatTime(t)})`);
        } else if (msg.event === 'seeked') {
          const t = Number(msg.data?.seconds ?? embedLastTimeRef.current);
          embedLastTimeRef.current = t;
          if (!isSuppressed()) onSyncRef.current(embedPlayingRef.current, t, 1, 'seek');
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [media?.type, media?.url]);

  // 4. HTML5 / HLS / Local video lifecycle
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

  // 5. Apply incoming playback sync updates to ALL supported players
  useEffect(() => {
    if (!playback || !media) return;
    const target = getTargetTime(playback);

    if (media.type === 'youtube' && ytPlayerRef.current?.getCurrentTime) {
      suppressSync(1500);
      const cur = ytPlayerRef.current.getCurrentTime() || 0;
      if (Math.abs(cur - target) > 1.3) {
        ytPlayerRef.current.seekTo(target, true);
      }
      if (playback.playbackRate && ytPlayerRef.current.setPlaybackRate) {
        ytPlayerRef.current.setPlaybackRate(playback.playbackRate);
      }
      if (playback.isPlaying) ytPlayerRef.current.playVideo();
      else ytPlayerRef.current.pauseVideo();
    } else if (media.type === 'vk' && vkPlayerRef.current) {
      suppressSync(1800);
      const cur = vkPlayerRef.current.getCurrentTime?.() ?? vkLastTimeRef.current ?? 0;
      if (Math.abs(cur - target) > 1.5) {
        try {
          vkPlayerRef.current.seek(target);
        } catch {}
      }
      try {
        if (playback.isPlaying) vkPlayerRef.current.play();
        else vkPlayerRef.current.pause();
      } catch {}
    } else if (media.type === 'rutube' && embedIframeRef.current?.contentWindow) {
      suppressSync(1800);
      const win = embedIframeRef.current.contentWindow;
      if (Math.abs(embedLastTimeRef.current - target) > 1.6) {
        win.postMessage(JSON.stringify({ type: 'player:setCurrentTime', data: { time: target } }), '*');
      }
      win.postMessage(
        JSON.stringify({ type: playback.isPlaying ? 'player:play' : 'player:pause', data: {} }),
        '*'
      );
    } else if (media.type === 'vimeo' && embedIframeRef.current?.contentWindow) {
      suppressSync(1800);
      const win = embedIframeRef.current.contentWindow;
      if (Math.abs(embedLastTimeRef.current - target) > 1.6) {
        win.postMessage(JSON.stringify({ method: 'setCurrentTime', value: target }), '*');
      }
      win.postMessage(JSON.stringify({ method: playback.isPlaying ? 'play' : 'pause' }), '*');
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
      if (playback.isPlaying) video.play().catch(() => {});
      else video.pause();
    }
  }, [syncSignal]);

  // 6. WebRTC screen stream binding
  useEffect(() => {
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = screenStream || null;
      screenVideoRef.current.muted = isScreenSharer;
      if (screenStream) {
        screenVideoRef.current.play().catch(() => {});
      }
    }
  }, [screenStream, isScreenSharer]);

  const handleHtml5Play = () => {
    if (isSuppressed() || !html5Ref.current) return;
    const v = html5Ref.current;
    onSync(true, v.currentTime, v.playbackRate, 'play', `включил(а) на ${formatTime(v.currentTime)}`);
  };

  const handleHtml5Pause = () => {
    if (isSuppressed() || !html5Ref.current) return;
    const v = html5Ref.current;
    onSync(
      false,
      v.currentTime,
      v.playbackRate,
      'pause',
      `поставил(а) на паузу (${formatTime(v.currentTime)})`
    );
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
          <p>YouTube, VK Видео, Rutube, Vimeo, MP4 / HLS или любой сайт из браузера</p>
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

      {media?.type === 'vk' && (
        <div className="rave-media-layer">
          <iframe
            ref={vkIframeRef}
            src={media.url}
            title={media.title || 'VK Видео'}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture; screen-wake-lock"
            allowFullScreen
          />
        </div>
      )}

      {(media?.type === 'rutube' || media?.type === 'vimeo') && (
        <div className="rave-media-layer">
          <iframe
            ref={embedIframeRef}
            src={media.url}
            title={media.title || 'Видео'}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
          />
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
            <button type="button" className="rave-countdown-btn" onClick={onStartCountdown}>
              <Timer size={13} /> Старт 3-2-1 вместе
            </button>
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
              <button
                type="button"
                className="rave-stop-pill"
                onClick={() => onStopScreenShare(true)}
              >
                Стоп
              </button>
            )}
          </div>
        </div>
      )}

      {/* Synchronized 3-2-1 Countdown Overlay for arbitrary sites */}
      {countdownText && (
        <div className="rave-countdown-overlay">
          <div className="rave-countdown-num">{countdownText}</div>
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
});

export default VideoPlayer;
