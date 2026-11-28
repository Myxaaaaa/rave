export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
}

export function formatClock(ts) {
  const d = new Date(ts || Date.now());
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function parseMediaInput(rawInput, customTitle = '') {
  let input = String(rawInput || '').trim();
  if (!input) return null;

  // Extract src if user pasted raw <iframe ...>
  if (input.toLowerCase().includes('<iframe')) {
    const match = input.match(/src=["']([^"']+)["']/i);
    if (match && match[1]) {
      input = match[1].trim();
    }
  }

  if (!/^https?:\/\//i.test(input)) {
    if (input.startsWith('//')) {
      input = 'https:' + input;
    } else {
      input = 'https://' + input;
    }
  }

  let urlObj;
  try {
    urlObj = new URL(input);
  } catch {
    return null;
  }

  const host = urlObj.hostname.replace(/^www\./, '').toLowerCase();
  const pathname = urlObj.pathname;

  // 1. YouTube
  let ytId = null;
  if (host === 'youtu.be') {
    ytId = pathname.slice(1).split('/')[0];
  } else if (host.endsWith('youtube.com') || host === 'youtube-nocookie.com') {
    if (pathname === '/watch') {
      ytId = urlObj.searchParams.get('v');
    } else if (
      pathname.startsWith('/shorts/') ||
      pathname.startsWith('/live/') ||
      pathname.startsWith('/embed/')
    ) {
      ytId = pathname.split('/')[2];
    }
  }
  if (ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId)) {
    return {
      type: 'youtube',
      videoId: ytId,
      url: `https://www.youtube.com/watch?v=${ytId}`,
      title: customTitle || 'YouTube видео',
      badge: 'YouTube • полная синхронизация',
    };
  }

  // 2. VK Video / VK Clips (with js_api=1 for full Play/Pause/Seek sync!)
  if (
    host === 'vk.com' ||
    host === 'vkvideo.ru' ||
    host === 'm.vk.com' ||
    host === 'm.vkvideo.ru' ||
    host === 'vk.ru'
  ) {
    // Already video_ext.php
    if (pathname.includes('video_ext.php')) {
      urlObj.searchParams.set('js_api', '1');
      if (!urlObj.searchParams.get('hd')) urlObj.searchParams.set('hd', '2');
      return {
        type: 'vk',
        url: urlObj.toString(),
        title: customTitle || 'VK Видео',
        badge: 'VK Видео • полная синхронизация',
      };
    }

    const m = input.match(/(?:video|clip)(-?\d+)_(\d+)/);
    if (m) {
      const hashParam = urlObj.searchParams.get('hash')
        ? `&hash=${encodeURIComponent(urlObj.searchParams.get('hash'))}`
        : '';
      return {
        type: 'vk',
        url: `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}&hd=2&js_api=1${hashParam}`,
        title: customTitle || 'VK Видео',
        badge: 'VK Видео • полная синхронизация',
      };
    }
  }

  // 3. Rutube (with postMessage API sync!)
  if (host === 'rutube.ru' || host === 'm.rutube.ru') {
    const m = pathname.match(/\/(?:video|play\/embed)\/([a-zA-Z0-9]+)/);
    if (m) {
      return {
        type: 'rutube',
        url: `https://rutube.ru/play/embed/${m[1]}/`,
        title: customTitle || 'Rutube видео',
        badge: 'Rutube • полная синхронизация',
      };
    }
  }

  // 4. Vimeo (with postMessage API sync!)
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = pathname.match(/\/(?:video\/)?(\d+)/);
    if (m) {
      return {
        type: 'vimeo',
        url: `https://player.vimeo.com/video/${m[1]}?api=1`,
        title: customTitle || 'Vimeo видео',
        badge: 'Vimeo • полная синхронизация',
      };
    }
  }

  // 5. HLS (.m3u8)
  if (/\.m3u8(\?|$)/i.test(input)) {
    return {
      type: 'hls',
      url: input,
      title: customTitle || 'Видеопоток (HLS)',
      badge: 'HLS поток (.m3u8) • полная синхронизация',
    };
  }

  // 6. Direct video (.mp4, .webm, .ogg, .mov)
  if (/\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(input)) {
    return {
      type: 'video',
      url: input,
      title: customTitle || decodeURIComponent(pathname.split('/').pop() || 'Видео'),
      badge: 'Прямое видео • полная синхронизация',
    };
  }

  // 7. Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const m =
      host === 'dai.ly'
        ? pathname.match(/\/([a-zA-Z0-9]+)/)
        : pathname.match(/\/video\/([a-zA-Z0-9]+)/);
    if (m) {
      return {
        type: 'iframe',
        url: `https://www.dailymotion.com/embed/video/${m[1]}`,
        title: customTitle || 'Dailymotion видео',
        badge: 'Dailymotion • встроенный плеер + общий старт',
      };
    }
  }

  // 8. Twitch
  if (host === 'twitch.tv') {
    const channel = pathname.split('/').filter(Boolean)[0];
    if (channel && channel !== 'videos') {
      return {
        type: 'iframe',
        url: `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=${encodeURIComponent(window.location.hostname)}`,
        title: customTitle || `Twitch: ${channel}`,
        badge: 'Twitch • прямой эфир',
      };
    }
  }

  // 9. Any other browser site / embed player
  return {
    type: 'iframe',
    url: input,
    title: customTitle || host,
    badge: `Сайт (${host}) • плеер + синхронный старт 3-2-1`,
  };
}

export const PRESET_VIDEOS = [
  {
    tag: 'YT',
    tagClass: 'yt',
    title: 'Lofi Girl — Радио 24/7',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  },
  {
    tag: 'YT',
    tagClass: 'yt',
    title: 'Коста-Рика 4K HDR (Тест)',
    url: 'https://www.youtube.com/watch?v=LXb3EKWsInQ',
  },
  {
    tag: 'MP4',
    tagClass: 'mp4',
    title: 'Big Buck Bunny (Фильм MP4)',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  },
  {
    tag: 'HLS',
    tagClass: 'hls',
    title: 'Поток .m3u8 (как на киносайтах)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  },
];
