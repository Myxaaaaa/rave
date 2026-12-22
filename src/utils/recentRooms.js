const KEY = 'recent_rooms';

export function recentRooms() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function rememberRoom(code, media) {
  const previous = recentRooms();
  const old = previous.find((r) => r.code === code);
  const room = {
    code,
    title: media?.title || old?.title || '',
    thumbnail:
      media?.type === 'youtube' ? `https://i.ytimg.com/vi/${media.videoId}/mqdefault.jpg` : media ? '' : old?.thumbnail || '',
  };
  localStorage.setItem(KEY, JSON.stringify([room, ...previous.filter((r) => r.code !== code)].slice(0, 6)));
}
