import React, { useEffect, useState } from 'react';
import { ArrowRight, Lock, Plus, Users } from 'lucide-react';

const AVATARS = [
  { emoji: '🎬', color: '#38bdf8' },
  { emoji: '🍿', color: '#f472b6' },
  { emoji: '🦊', color: '#fb923c' },
  { emoji: '🐱', color: '#22d3ee' },
  { emoji: '👾', color: '#818cf8' },
  { emoji: '🔥', color: '#f87171' },
  { emoji: '🌙', color: '#34d399' },
  { emoji: '⚡', color: '#facc15' },
];

export default function LobbyScreen({ onCreateRoom, onJoinRoom, error, clearError }) {
  const [name, setName] = useState(() => localStorage.getItem('rave_name') || '');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('rave_avatar') || '🎬');
  const [color, setColor] = useState(() => localStorage.getItem('rave_color') || '#38bdf8');
  const [mode, setMode] = useState('create'); // 'create' | 'join'
  const [capacity, setCapacity] = useState(2);
  const [code, setCode] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let inviteCode = params.get('room');
    if (!inviteCode && window.location.pathname.startsWith('/r/')) {
      inviteCode = window.location.pathname.split('/')[2];
    }
    if (inviteCode) {
      setCode(inviteCode.toUpperCase());
      setMode('join');
    }
  }, []);

  const getProfile = () => {
    const cleanName = name.trim() || 'Гость';
    localStorage.setItem('rave_name', cleanName);
    localStorage.setItem('rave_avatar', avatar);
    localStorage.setItem('rave_color', color);
    return { name: cleanName, avatar, color };
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const profile = getProfile();
    if (mode === 'create') {
      onCreateRoom(profile, capacity);
    } else {
      onJoinRoom(profile, code);
    }
  };

  return (
    <main className="rave-lobby">
      <div className="rave-lobby-bg" />

      <div className="rave-lobby-inner">
        {/* Rave Brand Header */}
        <div className="rave-logo-block">
          <div className="rave-logo-mark">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
              <path
                d="M6.5 4.8C6.5 3.6 7.8 2.9 8.8 3.5L19.4 10.7C20.3 11.3 20.3 12.7 19.4 13.3L8.8 20.5C7.8 21.1 6.5 20.4 6.5 19.2V4.8Z"
                fill="white"
              />
            </svg>
          </div>
          <div>
            <h1 className="rave-wordmark">rave</h1>
            <p className="rave-tagline">Смотри фильмы и YouTube вместе</p>
          </div>
        </div>

        <form className="rave-card" onSubmit={handleSubmit}>
          <div className="rave-field">
            <label className="rave-label">Твоё имя</label>
            <input
              className="rave-input"
              type="text"
              maxLength={24}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Алекс"
              autoComplete="nickname"
            />
          </div>

          <div className="rave-field">
            <label className="rave-label">Аватар</label>
            <div className="rave-avatar-grid">
              {AVATARS.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  className={`rave-avatar-btn ${avatar === item.emoji ? 'active' : ''}`}
                  style={avatar === item.emoji ? { borderColor: item.color } : undefined}
                  onClick={() => {
                    setAvatar(item.emoji);
                    setColor(item.color);
                  }}
                >
                  {item.emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Mode switcher */}
          <div className="rave-segmented">
            <button
              type="button"
              className={mode === 'create' ? 'active' : ''}
              onClick={() => {
                setMode('create');
                clearError();
              }}
            >
              <Plus size={15} /> Создать
            </button>
            <button
              type="button"
              className={mode === 'join' ? 'active' : ''}
              onClick={() => {
                setMode('join');
                clearError();
              }}
            >
              <ArrowRight size={15} /> Войти по коду
            </button>
          </div>

          {mode === 'create' ? (
            <div className="rave-field">
              <label className="rave-label">Приватность комнаты</label>
              <div className="rave-cap-grid">
                <button
                  type="button"
                  className={`rave-cap-card ${capacity === 2 ? 'active' : ''}`}
                  onClick={() => setCapacity(2)}
                >
                  <Lock size={16} />
                  <div>
                    <strong>Вдвоём (2)</strong>
                    <span>Личная комната</span>
                  </div>
                </button>
                <button
                  type="button"
                  className={`rave-cap-card ${capacity === 8 ? 'active' : ''}`}
                  onClick={() => setCapacity(8)}
                >
                  <Users size={16} />
                  <div>
                    <strong>Компания (8)</strong>
                    <span>Для друзей</span>
                  </div>
                </button>
              </div>
            </div>
          ) : (
            <div className="rave-field">
              <label className="rave-label">Код комнаты</label>
              <input
                className="rave-input rave-code-input"
                type="text"
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="A7K9P2"
                autoComplete="off"
                autoFocus
              />
            </div>
          )}

          {error && <div className="rave-error-box">{error}</div>}

          <button type="submit" className="rave-btn-primary rave-btn-full">
            {mode === 'create' ? 'Создать комнату' : 'Войти в комнату'}
          </button>
        </form>

        <div className="rave-badges-footer">
          <span>YouTube</span>
          <span>•</span>
          <span>Браузер / Сайты</span>
          <span>•</span>
          <span>MP4 / HLS</span>
          <span>•</span>
          <span>Стрим вкладки</span>
        </div>
      </div>
    </main>
  );
}
