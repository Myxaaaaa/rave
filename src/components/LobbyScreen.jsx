import React, { useEffect, useState } from 'react';
import { ArrowRight, Heart, Lock, Plus, Users } from 'lucide-react';

const AVATARS = [
  { emoji: '❤️', color: '#f43f5e' },
  { emoji: '🎬', color: '#38bdf8' },
  { emoji: '🍿', color: '#f472b6' },
  { emoji: '🦊', color: '#fb923c' },
  { emoji: '🐱', color: '#22d3ee' },
  { emoji: '🦋', color: '#a855f7' },
  { emoji: '🌙', color: '#34d399' },
  { emoji: '🔥', color: '#f87171' },
];

export default function LobbyScreen({ onCreateRoom, onJoinRoom, error, clearError }) {
  const [name, setName] = useState(() => localStorage.getItem('rave_name') || 'Муха');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('rave_avatar') || '❤️');
  const [color, setColor] = useState(() => localStorage.getItem('rave_color') || '#38bdf8');
  const [mode, setMode] = useState('create');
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
    const cleanName = name.trim() || 'Муха';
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
        {/* Brand Header: Only for Муха & Азеля */}
        <div className="rave-logo-block">
          <div className="rave-logo-mark love-mark">
            <Heart size={26} fill="white" color="white" />
          </div>
          <div>
            <h1 className="rave-wordmark love-title">Муха &amp; Азеля</h1>
            <p className="rave-tagline">Только для Мухи и Азели • наш кинотеатр ❤️</p>
          </div>
        </div>

        <form className="rave-card" onSubmit={handleSubmit}>
          {/* Quick 1-tap identity buttons */}
          <div className="rave-field">
            <label className="rave-label">Кто заходит?</label>
            <div className="couple-quick-row">
              <button
                type="button"
                className={`couple-btn ${name === 'Муха' ? 'active-muha' : ''}`}
                onClick={() => {
                  setName('Муха');
                  setAvatar('🦊');
                  setColor('#38bdf8');
                }}
              >
                🦊 Муха
              </button>
              <button
                type="button"
                className={`couple-btn ${name === 'Азеля' ? 'active-azelya' : ''}`}
                onClick={() => {
                  setName('Азеля');
                  setAvatar('🦋');
                  setColor('#f472b6');
                }}
              >
                🦋 Азеля
              </button>
            </div>
            <input
              className="rave-input"
              type="text"
              maxLength={24}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Или введи имя..."
              autoComplete="nickname"
              style={{ marginTop: 8 }}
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
              <Plus size={15} /> Создать комнату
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
              <label className="rave-label">Формат комнаты</label>
              <div className="rave-cap-grid">
                <button
                  type="button"
                  className={`rave-cap-card ${capacity === 2 ? 'active' : ''}`}
                  onClick={() => setCapacity(2)}
                >
                  <Lock size={16} />
                  <div>
                    <strong>Только мы (2)</strong>
                    <span>Муха и Азеля</span>
                  </div>
                </button>
                <button
                  type="button"
                  className={`rave-cap-card ${capacity === 8 ? 'active' : ''}`}
                  onClick={() => setCapacity(8)}
                >
                  <Users size={16} />
                  <div>
                    <strong>С друзьями (8)</strong>
                    <span>Если позовём</span>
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
            {mode === 'create' ? 'Открыть наш зал ❤️' : 'Войти в комнату ❤️'}
          </button>
        </form>

        <div className="rave-badges-footer">
          <span>YouTube</span>
          <span>•</span>
          <span>VK Видео</span>
          <span>•</span>
          <span>Rutube / Сайты</span>
          <span>•</span>
          <span>Фото &amp; Голос</span>
        </div>
      </div>
    </main>
  );
}
