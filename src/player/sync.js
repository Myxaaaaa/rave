// Ядро синхронизации: сравнивает плеер с состоянием комнаты и решает, что поправить.

export function expectedPosition(playback, serverNow) {
  if (!playback) return 0;
  if (!playback.isPlaying) return playback.position;
  return playback.position + Math.max(0, (serverNow - playback.updatedAt) / 1000) * playback.rate;
}

const SEEK_COOLDOWN = 3500;
const PLAY_COOLDOWN = 1200;
const BLOCKED_AFTER = 3500;

export function createSyncController() {
  let lastSeek = 0;
  let lastPlay = 0;
  let waitingSince = 0;
  let version = null;

  return function tick(player, playback, serverNow) {
    const now = serverNow;
    const state = { drift: 0, blocked: false };
    if (!player?.ready() || !playback) return state;
    if (player.inAd?.()) return state;

    // Новая команда из комнаты применяется сразу, без пауз между перемотками
    const changed = version !== playback.updatedAt;
    if (changed) {
      version = playback.updatedAt;
      lastSeek = 0;
      lastPlay = 0;
      waitingSince = 0;
    }

    const target = expectedPosition(playback, serverNow);
    const time = player.time();
    const duration = player.duration();
    if (duration > 0 && target >= duration - 0.5) return state;
    state.drift = time - target;

    const shouldPlay = playback.isPlaying && serverNow >= playback.updatedAt;

    if (!shouldPlay) {
      waitingSince = 0;
      if (player.playing()) player.pause();
      if (Math.abs(state.drift) > 0.4 && now - lastSeek > (changed ? 0 : SEEK_COOLDOWN)) {
        lastSeek = now;
        player.seek(target);
      }
      return state;
    }

    if (!player.playing()) {
      waitingSince ||= now;
      state.blocked = now - waitingSince > BLOCKED_AFTER;
      // Если запуск заблокирован, не перематываем: мешаем человеку нажать на видео
      if (now - lastPlay > (state.blocked ? 5000 : PLAY_COOLDOWN)) {
        lastPlay = now;
        if (!state.blocked && Math.abs(state.drift) > 1) {
          lastSeek = now;
          player.seek(target);
        }
        player.play();
      }
      return state;
    }
    waitingSince = 0;

    const off = Math.abs(state.drift);
    const limit = player.canNudge ? 1 : 1.2;

    if (off > limit && now - lastSeek > SEEK_COOLDOWN) {
      lastSeek = now;
      // небольшой запас на время самой перемотки
      player.seek(target + 0.3);
      player.setRate(playback.rate);
    } else if (player.canNudge) {
      // мелкое расхождение догоняем скоростью, без рывков
      const nudge = off > 0.15 ? (state.drift > 0 ? 0.95 : 1.05) : 1;
      player.setRate(playback.rate * nudge);
    } else {
      player.setRate(playback.rate);
    }
    return state;
  };
}
