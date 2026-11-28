import React, { useMemo, useState } from 'react';
import {
  ClipboardPaste,
  Clock,
  Film,
  Globe,
  Link2,
  Loader2,
  MonitorUp,
  Search,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import { PRESET_VIDEOS, parseMediaInput } from '../utils/mediaParser';

export default function MediaModal({
  open,
  onClose,
  history = [],
  onSelectMedia,
  onStartScreenShare,
  onSelectLocalFile,
  onToast,
}) {
  const [tab, setTab] = useState('youtube'); // 'youtube' | 'link' | 'screen' | 'history'
  const [ytQuery, setYtQuery] = useState('');
  const [ytResults, setYtResults] = useState([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytSearched, setYtSearched] = useState(false);

  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');

  const detected = useMemo(() => parseMediaInput(urlInput, titleInput.trim()), [urlInput, titleInput]);

  if (!open) return null;

  const handleYtSearch = async (e) => {
    e.preventDefault();
    const q = ytQuery.trim();
    if (!q) return;

    // If user pasted a direct link into search box — open it immediately!
    if (/^https?:\/\//i.test(q) || q.includes('youtu.be/') || q.includes('youtube.com/')) {
      const parsed = parseMediaInput(q);
      if (parsed) {
        onSelectMedia(parsed);
        setYtQuery('');
        onClose();
        return;
      }
    }

    setYtLoading(true);
    setYtSearched(true);
    try {
      const res = await fetch(`/api/yt-search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      setYtResults(Array.isArray(data.items) ? data.items : []);
    } catch {
      setYtResults([]);
      onToast?.('Не удалось выполнить поиск YouTube');
    } finally {
      setYtLoading(false);
    }
  };

  const handlePasteLink = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        setUrlInput(clip.trim());
        onToast?.('Ссылка вставлена');
      }
    } catch {
      onToast?.('Вставь ссылку вручную (удерживай поле ввода)');
    }
  };

  const handleSubmitLink = (e) => {
    e.preventDefault();
    if (!detected) return;
    onSelectMedia(detected);
    setUrlInput('');
    setTitleInput('');
    onClose();
  };

  const handleScreenClick = async () => {
    const ok = await onStartScreenShare();
    if (ok) onClose();
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onSelectLocalFile(file);
    onClose();
  };

  return (
    <div className="rave-sheet-backdrop" onClick={onClose}>
      <div className="rave-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="rave-sheet-handle" />
        <div className="rave-sheet-header">
          <h3>Что смотрим?</h3>
          <button type="button" className="rave-circle-btn" onClick={onClose} aria-label="Закрыть">
            <X size={18} />
          </button>
        </div>

        {/* Rave-style 4-tile source switcher */}
        <div className="rave-source-grid cols-4">
          <button
            type="button"
            className={`rave-source-tile ${tab === 'youtube' ? 'active' : ''}`}
            onClick={() => setTab('youtube')}
          >
            <span className="tile-icon yt">
              <Youtube size={19} />
            </span>
            <span>YouTube</span>
          </button>

          <button
            type="button"
            className={`rave-source-tile ${tab === 'link' ? 'active' : ''}`}
            onClick={() => setTab('link')}
          >
            <span className="tile-icon link">
              <Globe size={19} />
            </span>
            <span>Ссылка</span>
          </button>

          <button
            type="button"
            className={`rave-source-tile ${tab === 'screen' ? 'active' : ''}`}
            onClick={() => setTab('screen')}
          >
            <span className="tile-icon screen">
              <MonitorUp size={19} />
            </span>
            <span>Экран</span>
          </button>

          <button
            type="button"
            className={`rave-source-tile ${tab === 'history' ? 'active' : ''}`}
            onClick={() => setTab('history')}
          >
            <span className="tile-icon presets">
              <Clock size={19} />
            </span>
            <span>История</span>
          </button>
        </div>

        <div className="rave-sheet-body">
          {/* TAB 1: YOUTUBE IN-APP SEARCH */}
          {tab === 'youtube' && (
            <div className="rave-yt-tab">
              <form className="rave-search-bar" onSubmit={handleYtSearch}>
                <Search size={17} className="search-ico" />
                <input
                  className="rave-search-input"
                  type="text"
                  value={ytQuery}
                  onChange={(e) => setYtQuery(e.target.value)}
                  placeholder="Поиск YouTube или вставь ссылку..."
                  autoFocus
                />
                <button type="submit" className="rave-search-btn" disabled={ytLoading}>
                  {ytLoading ? <Loader2 size={16} className="spin" /> : 'Найти'}
                </button>
              </form>

              {!ytSearched && ytResults.length === 0 && (
                <div className="rave-quick-queries">
                  <span className="rave-label">Быстрый поиск:</span>
                  <div className="quick-chips">
                    {['фильмы онлайн бесплатно', 'lofi hip hop', 'stand up', 'трейлеры 2026', 'мультфильмы'].map(
                      (q) => (
                        <button
                          key={q}
                          type="button"
                          className="quick-chip"
                          onClick={() => {
                            setYtQuery(q);
                            setYtLoading(true);
                            setYtSearched(true);
                            fetch(`/api/yt-search?q=${encodeURIComponent(q)}`)
                              .then((r) => r.json())
                              .then((d) => setYtResults(Array.isArray(d.items) ? d.items : []))
                              .catch(() => setYtResults([]))
                              .finally(() => setYtLoading(false));
                          }}
                        >
                          {q}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}

              {ytLoading && (
                <div className="rave-search-empty">
                  <Loader2 size={22} className="spin" />
                  <span>Ищем на YouTube...</span>
                </div>
              )}

              {!ytLoading && ytSearched && ytResults.length === 0 && (
                <div className="rave-search-empty">
                  Ничего не найдено. Попробуй другой запрос или вставь ссылку во вкладке «Ссылка».
                </div>
              )}

              {!ytLoading && ytResults.length > 0 && (
                <div className="rave-yt-results">
                  {ytResults.map((item) => (
                    <button
                      key={item.videoId}
                      type="button"
                      className="rave-yt-card"
                      onClick={() => {
                        onSelectMedia({
                          type: 'youtube',
                          videoId: item.videoId,
                          url: item.url,
                          title: item.title,
                        });
                        onClose();
                      }}
                    >
                      <div className="yt-thumb-wrap">
                        <img src={item.thumbnail} alt="" loading="lazy" />
                        {item.duration && <span className="yt-dur">{item.duration}</span>}
                      </div>
                      <div className="yt-info">
                        <div className="yt-title">{item.title}</div>
                        {item.channel && <div className="yt-chan">{item.channel}</div>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ANY LINK / BROWSER / MP4 / HLS / IFRAME */}
          {tab === 'link' && (
            <form onSubmit={handleSubmitLink}>
              <div className="rave-label-row">
                <label className="rave-label" style={{ marginBottom: 0 }}>
                  Ссылка на видео, сайт или &lt;iframe&gt;
                </label>
                <button type="button" className="rave-paste-btn" onClick={handlePasteLink}>
                  <ClipboardPaste size={13} /> Вставить
                </button>
              </div>

              <textarea
                className="rave-input rave-textarea"
                rows={3}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://... (YouTube, VK, Rutube, Vimeo, .mp4, .m3u8 или сайт с фильмом)"
              />

              {detected && (
                <div className="rave-detect-chip">
                  <Link2 size={14} />
                  <span>{detected.badge}</span>
                </div>
              )}

              <label className="rave-label" style={{ marginTop: 12 }}>
                Название (необязательно)
              </label>
              <input
                className="rave-input"
                type="text"
                maxLength={100}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Например: Интерстеллар"
              />

              <button
                type="submit"
                className="rave-btn-primary rave-btn-full"
                style={{ marginTop: 14 }}
                disabled={!detected}
              >
                Включить для всех
              </button>

              <div className="rave-hint-card">
                <div className="hint-row">
                  <Youtube size={15} className="c-red" />
                  <span>
                    <b>YouTube</b> — видео, Shorts, стримы (полная синхронизация).
                  </span>
                </div>
                <div className="hint-row">
                  <Film size={15} className="c-cyan" />
                  <span>
                    <b>Потоки с сайтов</b> — <code>.mp4</code>, <code>.webm</code>, <code>.m3u8</code> (HLS).
                  </span>
                </div>
                <div className="hint-row">
                  <Globe size={15} className="c-purple" />
                  <span>
                    <b>Сайты / Плееры</b> — VK, Rutube, Vimeo, Twitch или любой <code>&lt;iframe&gt;</code>.
                  </span>
                </div>
              </div>
            </form>
          )}

          {/* TAB 3: SCREEN SHARE & LOCAL FILE */}
          {tab === 'screen' && (
            <div className="rave-screen-options">
              <div className="rave-option-card">
                <div className="opt-badge blue">
                  <MonitorUp size={22} />
                </div>
                <div className="opt-content">
                  <h4>Транслировать вкладку с фильмом</h4>
                  <p>
                    Открой фильм на любом сайте (Кинопоиск, Netflix, HDRezka и т.д.) в соседней вкладке и
                    покажи собеседнику со звуком.
                  </p>
                  <button type="button" className="rave-btn-primary" onClick={handleScreenClick}>
                    Выбрать вкладку / экран
                  </button>
                </div>
              </div>

              <div className="rave-option-card">
                <div className="opt-badge purple">
                  <Upload size={22} />
                </div>
                <div className="opt-content">
                  <h4>Локальный видеофайл</h4>
                  <p>Если у вас обоих скачан один и тот же фильм — откройте его здесь для синхронизации.</p>
                  <label className="rave-btn-secondary">
                    Выбрать файл (.mp4 / .mkv / .webm)
                    <input type="file" accept="video/*" hidden onChange={handleFileChange} />
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ROOM HISTORY & PRESETS */}
          {tab === 'history' && (
            <div className="rave-presets-list">
              {history.length > 0 && (
                <>
                  <div className="rave-label">Недавно в этой комнате</div>
                  {history.map((item, idx) => (
                    <button
                      key={`${item.url}-${idx}`}
                      type="button"
                      className="rave-preset-row"
                      onClick={() => {
                        onSelectMedia(item);
                        onClose();
                      }}
                    >
                      <span className={`preset-pill ${item.type === 'youtube' ? 'yt' : item.type === 'hls' ? 'hls' : 'mp4'}`}>
                        {item.type.toUpperCase()}
                      </span>
                      <span className="preset-title">{item.title}</span>
                    </button>
                  ))}
                  <div className="rave-label" style={{ marginTop: 10 }}>
                    Готовые примеры
                  </div>
                </>
              )}

              {PRESET_VIDEOS.map((item) => (
                <button
                  key={item.url}
                  type="button"
                  className="rave-preset-row"
                  onClick={() => {
                    const parsed = parseMediaInput(item.url, item.title);
                    onSelectMedia(parsed);
                    onClose();
                  }}
                >
                  <span className={`preset-pill ${item.tagClass}`}>{item.tag}</span>
                  <span className="preset-title">{item.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
