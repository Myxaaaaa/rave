// Единый интерфейс поверх разных плееров:
// ready, play, pause, seek, time, duration, playing, setRate, setMuted, destroy
import Hls from 'hls.js';

const scripts = new Map();

function loadScript(src, isReady) {
  if (isReady()) return Promise.resolve();
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onerror = () => {
          scripts.delete(src);
          reject(new Error(`Не загрузился ${src}`));
        };
        document.head.appendChild(el);
        const timer = setInterval(() => {
          if (isReady()) {
            clearInterval(timer);
            resolve();
          }
        }, 100);
        setTimeout(() => clearInterval(timer), 20000);
      })
    );
  }
  return scripts.get(src);
}

function youtubeAdapter({ container, videoId, onError }) {
  let player = null;
  let ready = false;
  let dead = false;

  loadScript('https://www.youtube.com/iframe_api', () => Boolean(window.YT?.Player))
    .then(() => {
      if (dead) return;
      const mount = document.createElement('div');
      container.replaceChildren(mount);
      player = new window.YT.Player(mount, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, fs: 0 },
        events: {
          onReady: () => {
            ready = true;
          },
          onError: () => onError('YouTube не даёт встроить это видео'),
        },
      });
    })
    .catch(() => onError('YouTube не загрузился'));

  return {
    ready: () => ready,
    play: () => player.playVideo(),
    pause: () => player.pauseVideo(),
    seek: (t) => player.seekTo(t, true),
    time: () => player.getCurrentTime() || 0,
    duration: () => player.getDuration() || 0,
    // 3 = буферизация: не дёргаем плеер, пока он грузится
    playing: () => [1, 3].includes(player.getPlayerState()),
    setRate: (r) => {
      const rate = Math.round(r * 4) / 4;
      if (player.getPlaybackRate() !== rate) player.setPlaybackRate(rate);
    },
    setMuted: (m) => (m ? player?.mute?.() : player?.unMute?.()),
    destroy: () => {
      dead = true;
      player?.destroy?.();
      container.replaceChildren();
    },
  };
}

function vkAdapter({ iframe, onError }) {
  let player = null;
  let ready = false;
  let dead = false;
  let ad = false;
  const last = { time: 0, duration: 0, playing: false, at: 0 };

  const remember = (s = {}) => {
    if (Number.isFinite(s.time)) {
      last.time = s.time;
      last.at = Date.now();
    }
    if (s.duration > 0) last.duration = s.duration;
  };

  loadScript('https://vk.com/js/api/videoplayer.js', () => Boolean(window.VK?.VideoPlayer))
    .then(() => {
      if (dead) return;
      player = window.VK.VideoPlayer(iframe);
      setTimeout(() => {
        ready = true;
      }, 5000);
      player.on('inited', (s) => {
        ready = true;
        remember(s);
      });
      for (const event of ['started', 'resumed']) {
        player.on(event, (s) => {
          ready = true;
          remember(s);
          last.playing = true;
        });
      }
      for (const event of ['paused', 'ended']) {
        player.on(event, (s) => {
          remember(s);
          last.playing = false;
        });
      }
      player.on('timeupdate', remember);
      player.on('adStarted', () => {
        ad = true;
      });
      player.on('adCompleted', () => {
        ad = false;
      });
      player.on('error', () => onError('VK не даёт встроить это видео (приватное или удалено)'));
    })
    .catch(() => onError('Плеер VK не загрузился'));

  return {
    ready: () => ready,
    inAd: () => ad,
    play: () => player.play(),
    pause: () => player.pause(),
    seek: (t) => {
      player.seek(t);
      last.time = t;
      last.at = Date.now();
    },
    // timeupdate приходит редко, поэтому досчитываем время между событиями
    time: () =>
      last.playing ? last.time + Math.min(1.5, (Date.now() - last.at) / 1000) : last.time,
    duration: () => last.duration,
    playing: () => last.playing,
    setRate: () => {},
    setMuted: (m) => (m ? player?.mute?.() : player?.unmute?.()),
    destroy: () => {
      dead = true;
      player?.destroy?.();
    },
  };
}

// Rutube и Vimeo управляются сообщениями postMessage
function messageAdapter({ iframe, origin, handle, commands }) {
  const last = { ready: false, time: 0, duration: 0, playing: false, at: 0 };
  const send = (msg) => iframe.contentWindow?.postMessage(JSON.stringify(msg), origin);

  const onMessage = (event) => {
    if (event.source !== iframe.contentWindow) return;
    let msg = event.data;
    if (typeof msg === 'string') {
      try {
        msg = JSON.parse(msg);
      } catch {
        return;
      }
    }
    if (msg) handle(msg, last, send);
  };
  window.addEventListener('message', onMessage);
  const fallback = setTimeout(() => {
    last.ready = true;
  }, 6000);

  return {
    send,
    ready: () => last.ready,
    play: () => send(commands.play()),
    pause: () => send(commands.pause()),
    seek: (t) => {
      send(commands.seek(t));
      last.time = t;
      last.at = Date.now();
    },
    time: () =>
      last.playing ? last.time + Math.min(1.5, (Date.now() - last.at) / 1000) : last.time,
    duration: () => last.duration,
    playing: () => last.playing,
    setRate: () => {},
    setMuted: (m) => send(commands.mute(m)),
    destroy: () => {
      clearTimeout(fallback);
      window.removeEventListener('message', onMessage);
    },
  };
}

const setTime = (last, t) => {
  last.time = Number(t) || 0;
  last.at = Date.now();
};

function rutubeAdapter({ iframe }) {
  return messageAdapter({
    iframe,
    origin: 'https://rutube.ru',
    commands: {
      play: () => ({ type: 'player:play', data: {} }),
      pause: () => ({ type: 'player:pause', data: {} }),
      seek: (t) => ({ type: 'player:setCurrentTime', data: { time: t } }),
      mute: (m) => ({ type: m ? 'player:mute' : 'player:unMute', data: {} }),
    },
    handle: (msg, last) => {
      if (msg.type === 'player:ready') last.ready = true;
      if (msg.type === 'player:durationChange') last.duration = Number(msg.data?.duration) || 0;
      if (msg.type === 'player:currentTime') {
        last.ready = true;
        setTime(last, msg.data?.time);
      }
      if (msg.type === 'player:changeState') {
        // после перемотки приходит state: 'seeked', поэтому смотрим на isPlaying
        const { state, isPlaying } = msg.data || {};
        if (typeof isPlaying === 'boolean') last.playing = isPlaying;
        else if (['playing', 'paused', 'stopped'].includes(state)) last.playing = state === 'playing';
      }
    },
  });
}

function vimeoAdapter({ iframe }) {
  return messageAdapter({
    iframe,
    origin: 'https://player.vimeo.com',
    commands: {
      play: () => ({ method: 'play' }),
      pause: () => ({ method: 'pause' }),
      seek: (t) => ({ method: 'setCurrentTime', value: t }),
      mute: (m) => ({ method: 'setMuted', value: m }),
    },
    handle: (msg, last, send) => {
      if (msg.event === 'ready') {
        last.ready = true;
        for (const value of ['play', 'pause', 'timeupdate']) {
          send({ method: 'addEventListener', value });
        }
        send({ method: 'getDuration' });
      }
      if (msg.method === 'getDuration') last.duration = Number(msg.value) || 0;
      if (msg.event === 'timeupdate') setTime(last, msg.data?.seconds);
      if (msg.event === 'play') last.playing = true;
      if (msg.event === 'pause') last.playing = false;
    },
  });
}

function html5Adapter({ video, url, hls, onError }) {
  let stream = null;
  if (hls && Hls.isSupported()) {
    stream = new Hls();
    stream.loadSource(url);
    stream.attachMedia(video);
    stream.on(Hls.Events.ERROR, (_e, data) => {
      if (data.fatal) onError('Поток не открывается: сайт запрещает смотреть его вне себя');
    });
  } else {
    video.src = url;
  }
  const onVideoError = () => onError('Не получилось открыть это видео');
  video.addEventListener('error', onVideoError);

  return {
    canNudge: true,
    ready: () => video.readyState >= 1,
    play: () => video.play().catch(() => {}),
    pause: () => video.pause(),
    seek: (t) => {
      video.currentTime = t;
    },
    time: () => video.currentTime || 0,
    duration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    playing: () => !video.paused,
    setRate: (r) => {
      if (Math.abs(video.playbackRate - r) > 0.001) video.playbackRate = r;
    },
    setMuted: (m) => {
      video.muted = m;
    },
    destroy: () => {
      video.removeEventListener('error', onVideoError);
      stream?.destroy();
      video.removeAttribute('src');
      video.load();
    },
  };
}

export const SYNCED_TYPES = ['youtube', 'vk', 'rutube', 'vimeo', 'video', 'hls', 'local'];

export function createAdapter(type, options) {
  if (type === 'youtube') return youtubeAdapter(options);
  if (type === 'vk') return vkAdapter(options);
  if (type === 'rutube') return rutubeAdapter(options);
  if (type === 'vimeo') return vimeoAdapter(options);
  return html5Adapter({ ...options, hls: type === 'hls' });
}
