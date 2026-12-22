import React, { useEffect, useState } from 'react';
import { AudioWaveform, ChevronRight, KeyRound, Plus, X } from 'lucide-react';
import { SERVICES } from './services';
import { recentRooms } from '../utils/recentRooms';

const AVATARS = [
  { emoji: '😎', color: '#38bdf8' },
  { emoji: '🍿', color: '#f472b6' },
  { emoji: '🦊', color: '#fb923c' },
  { emoji: '🐱', color: '#22d3ee' },
  { emoji: '🦋', color: '#a855f7' },
  { emoji: '🐼', color: '#34d399' },
  { emoji: '👻', color: '#818cf8' },
  { emoji: '🔥', color: '#f87171' },
];

function inviteFromUrl() {
  const fromQuery = new URLSearchParams(window.location.search).get('room');
  const fromPath = window.location.pathname.startsWith('/r/') ? window.location.pathname.split('/')[2] : '';
  return (fromQuery || fromPath || '').toUpperCase();
}

export default function LobbyScreen({ onCreateRoom, onJoinRoom, error, clearError }) {
  const [profile, setProfile] = useState(() => ({
    name: localStorage.getItem('rave_name') || '',
    avatar: localStorage.getItem('rave_avatar') || '😎',
    color: localStorage.getItem('rave_color') || '#38bdf8',
  }));
  const [code, setCode] = useState(inviteFromUrl);
  const [sheet, setSheet] = useState(() => (inviteFromUrl() ? 'join' : null)); // create | join | profile
  const [rooms] = useState(recentRooms);

  // Первый запуск: сначала спрашиваем имя
  useEffect(() => {
    if (!profile.name && !sheet) setSheet('profile');
  }, []);

  const ready = () => {
    const name = profile.name.trim() || 'Гость';
    localStorage.setItem('rave_name', name);
    localStorage.setItem('rave_avatar', profile.avatar);
    localStorage.setItem('rave_color', profile.color);
    return { ...profile, name };
  };

  const close = () => {
    if (sheet === 'profile') setProfile(ready());
    setSheet(null);
    clearError();
  };

  const nameField = (
    <>
      <input
        className="rave-input"
        type="text"
        maxLength={24}
        value={profile.name}
        onChange={(e) => setProfile({ ...profile, name: e.target.value })}
        placeholder="Твой ник"
        autoComplete="nickname"
      />
      <div className="rave-avatar-grid">
        {AVATARS.map((item) => (
          <button
            key={item.emoji}
            type="button"
            className="rave-avatar-btn"
            style={profile.avatar === item.emoji ? { borderColor: item.color } : undefined}
            onClick={() => setProfile({ ...profile, avatar: item.emoji, color: item.color })}
          >
            {item.emoji}
          </button>
        ))}
      </div>
    </>
  );

  return (
    <main className="home">
      <header className="home-head">
        <button
          type="button"
          className="home-avatar"
          style={{ borderColor: profile.color }}
          onClick={() => setSheet('profile')}
          aria-label="Профиль"
        >
          {profile.avatar}
        </button>
        <div className="home-logo">
          <AudioWaveform size={24} />
          <span>волна</span>
        </div>
        <button type="button" className="rave-circle-btn" onClick={() => setSheet('join')} aria-label="Войти по коду">
          <KeyRound size={18} />
        </button>
      </header>

      <div className="home-body">
        <h4 className="home-title">Начать смотреть</h4>
        <div className="home-services">
          {SERVICES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`home-service ${s.id}`}
              onClick={() => onCreateRoom(ready(), 8, s.id)}
            >
              <span className="svc-logo">{s.logo}</span>
              <span>{s.name}</span>
            </button>
          ))}
        </div>

        <h4 className="home-title">Недавние комнаты</h4>
        {rooms.length === 0 && <div className="browse-empty">Пока пусто. Нажми «+», чтобы открыть первую комнату.</div>}
        {rooms.map((room) => (
          <button
            key={room.code}
            type="button"
            className="room-card"
            onClick={() => onJoinRoom(ready(), room.code)}
          >
            <span className="room-art">
              {room.thumbnail ? <img src={room.thumbnail} alt="" /> : <AudioWaveform size={22} />}
            </span>
            <span className="room-info">
              <strong>{room.title || 'Комната'}</strong>
              <small>{room.code}</small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}

        {error && !sheet && <div className="rave-error-box">{error}</div>}
      </div>

      <button type="button" className="home-fab" onClick={() => setSheet('create')} aria-label="Создать комнату">
        <Plus size={30} />
      </button>

      {sheet && (
        <div className="sheet-backdrop" onClick={close}>
          <form
            className="sheet"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (sheet === 'join') onJoinRoom(ready(), code);
              else if (sheet === 'create') onCreateRoom(ready(), 8, 'home');
              else close();
            }}
          >
            <div className="sheet-head">
              <h3>{sheet === 'join' ? 'Войти по коду' : sheet === 'create' ? 'Новая комната' : 'Профиль'}</h3>
              <button type="button" className="rave-circle-btn" onClick={close} aria-label="Закрыть">
                <X size={18} />
              </button>
            </div>

            {sheet === 'join' && (
              <input
                className="rave-input rave-code-input"
                type="text"
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="КОД"
                autoComplete="off"
              />
            )}

            {nameField}

            {error && <div className="rave-error-box">{error}</div>}

            <button type="submit" className="rave-btn-primary rave-btn-full">
              {sheet === 'join' ? 'Войти' : sheet === 'create' ? 'Выбрать видео' : 'Готово'}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
