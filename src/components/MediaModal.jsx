import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ClipboardPaste,
  Clock,
  ExternalLink,
  FileVideo,
  Globe,
  Loader2,
  MonitorUp,
  Search,
  X,
} from 'lucide-react';
import { parseMediaInput } from '../utils/mediaParser';
import { SERVICES } from './services';

const isLink = (value) => /^(https?:\/\/|www\.)|^[\w-]+(\.[\w-]+)+\//i.test(value.trim());

export default function MediaModal({
  open,
  initialView = 'home',
  onClose,
  history = [],
  onSelectMedia,
  onStartScreenShare,
  onSelectLocalFile,
  onToast,
}) {
  const [view, setView] = useState('home'); // home | youtube | vk | rutube | link
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');
  const [needsToken, setNeedsToken] = useState(false);
  const [found, setFound] = useState(null);
  const requestRef = useRef(0);

  const reset = (next) => {
    requestRef.current += 1;
    setView(next);
    setQuery('');
    setResults(null);
    setFound(null);
    setNote('');
    setNeedsToken(false);
    setLoading(false);
  };

  useEffect(() => {
    if (open) reset(initialView);
  }, [open]);

  if (!open) return null;

  const pick = (media) => {
    onSelectMedia(media);
    onClose();
  };

  const openLink = async (raw) => {
    const parsed = parseMediaInput(raw);
    if (!parsed) return onToast?.('Это не похоже на ссылку');
    if (parsed.type !== 'iframe') return pick(parsed);

    // Незнакомый сайт: ищем на странице плеер, который умеем синхронизировать
    const id = ++requestRef.current;
    setView('link');
    setQuery(raw);
    setLoading(true);
    setFound(null);
    let data = { sources: [], title: '' };
    try {
      data = await (await fetch(`/api/resolve?url=${encodeURIComponent(parsed.url)}`)).json();
    } catch {}
    if (id !== requestRef.current) return;
    setLoading(false);
    const sources = (data.sources || [])
      .map((url) => parseMediaInput(url, data.title))
      .filter((item) => item && item.type !== 'iframe');
    setFound({ sources, page: parsed });
  };

  const search = async (e) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (isLink(q) || q.includes('<iframe')) return openLink(q);
    if (view === 'link') return onToast?.('Вставь ссылку целиком, начиная с https://');

    const source = view === 'home' ? 'youtube' : view;
    if (view === 'home') setView('youtube');
    const id = ++requestRef.current;
    setLoading(true);
    setNote('');
    setNeedsToken(false);
    let data;
    try {
      data = await (await fetch(`/api/search?source=${source}&q=${encodeURIComponent(q)}`)).json();
    } catch {
      data = { items: [], error: 'Нет связи с сервером' };
    }
    if (id !== requestRef.current) return;
    setLoading(false);
    setResults(data.items || []);
    setNeedsToken(Boolean(data.needsToken));
    setNote(data.error || (data.items?.length || data.needsToken ? '' : 'Ничего не нашлось'));
  };

  const paste = async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (clip) openLink(clip);
    } catch {
      onToast?.('Удерживай поле ввода и нажми «Вставить»');
    }
  };

  const service = SERVICES.find((s) => s.id === view);
  const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia);

  return (
    <div className="browse">
      <header className="browse-head">
        <button
          type="button"
          className="rave-circle-btn"
          onClick={() => (view === 'home' ? onClose() : reset('home'))}
          aria-label={view === 'home' ? 'Закрыть' : 'Назад'}
        >
          {view === 'home' ? <X size={20} /> : <ChevronLeft size={20} />}
        </button>
        <form className="browse-search" onSubmit={search}>
          <Search size={17} />
          <input
            type="search"
            enterKeyHint="search"
            autoFocus={initialView !== 'home'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              view === 'link' ? 'Ссылка на видео или сайт' : service ? `Поиск в ${service.name}` : 'Поиск или ссылка'
            }
          />
        </form>
        <button type="button" className="rave-circle-btn" onClick={paste} aria-label="Вставить ссылку">
          <ClipboardPaste size={18} />
        </button>
      </header>

      <div className="browse-body">
        {view === 'home' && (
          <>
            <div className="svc-grid">
              {SERVICES.map((s) => (
                <button key={s.id} type="button" className={`svc-tile ${s.id}`} onClick={() => reset(s.id)}>
                  <span className="svc-logo">{s.logo}</span>
                  <strong>{s.name}</strong>
                  <small>{s.hint}</small>
                </button>
              ))}
              <button type="button" className="svc-tile link" onClick={() => reset('link')}>
                <span className="svc-logo">
                  <Globe size={22} />
                </span>
                <strong>Любой сайт</strong>
                <small>Ссылка, mp4, m3u8</small>
              </button>
              <label className="svc-tile file">
                <span className="svc-logo">
                  <FileVideo size={22} />
                </span>
                <strong>Файл</strong>
                <small>Один и тот же у обоих</small>
                <input
                  type="file"
                  accept="video/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    onSelectLocalFile(file);
                    onClose();
                  }}
                />
              </label>
              {canShare && (
                <button
                  type="button"
                  className="svc-tile screen"
                  onClick={async () => {
                    if (await onStartScreenShare()) onClose();
                  }}
                >
                  <span className="svc-logo">
                    <MonitorUp size={22} />
                  </span>
                  <strong>Экран</strong>
                  <small>Трансляция вкладки</small>
                </button>
              )}
            </div>

            {history.length > 0 && (
              <>
                <h4 className="browse-title">
                  <Clock size={15} /> Недавно смотрели
                </h4>
                <div className="browse-list">
                  {history.map((item) => (
                    <button key={item.url} type="button" className="history-row" onClick={() => pick(item)}>
                      <span className="history-type">{item.type}</span>
                      <span>{item.title}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {loading && (
          <div className="browse-empty">
            <Loader2 size={24} className="spin" />
          </div>
        )}

        {!loading && service && needsToken && (
          <div className="browse-empty">
            <span>
              Поиск VK внутри приложения ещё не подключён: серверу нужен ключ VK_ACCESS_TOKEN. А пока найди
              видео на сайте VK, скопируй ссылку и вставь кнопкой сверху.
            </span>
            <a
              className="rave-btn-primary"
              href={`https://vkvideo.ru/?q=${encodeURIComponent(query)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Искать на VK Видео <ExternalLink size={15} />
            </a>
          </div>
        )}

        {!loading && service && !needsToken && results === null && (
          <div className="browse-empty">Напиши название и нажми «Найти» на клавиатуре</div>
        )}

        {!loading && service && note && <div className="browse-empty">{note}</div>}

        {!loading && service && results?.length > 0 && (
          <div className="browse-list">
            {results.map((item) => (
              <button
                key={item.id}
                type="button"
                className="result-card"
                onClick={() => {
                  const parsed = parseMediaInput(item.url, item.title);
                  if (parsed) pick(parsed);
                }}
              >
                <span className="result-thumb">
                  {item.thumbnail && <img src={item.thumbnail} alt="" loading="lazy" />}
                  {item.duration && <em>{item.duration}</em>}
                </span>
                <span className="result-info">
                  <strong>{item.title}</strong>
                  <small>{item.author}</small>
                </span>
              </button>
            ))}
          </div>
        )}

        {!loading && view === 'link' && !found && (
          <div className="browse-empty">
            Вставь ссылку на YouTube, VK, Rutube, Vimeo, файл mp4 / m3u8 или страницу с плеером.
          </div>
        )}

        {!loading && view === 'link' && found && (
          <div className="browse-list">
            {found.sources.length > 0 && <h4 className="browse-title">Нашлись на странице</h4>}
            {found.sources.map((item) => (
              <button key={item.url} type="button" className="history-row" onClick={() => pick(item)}>
                <span className="history-type">{item.type}</span>
                <span>{item.url.replace(/^https?:\/\//, '')}</span>
              </button>
            ))}
            <div className="browse-empty">
              {found.sources.length === 0 &&
                'На странице не нашлось плеера, который можно синхронизировать. '}
              Можно открыть сайт целиком: пауза и перемотка тогда у каждого свои, есть только общий старт
              3-2-1.
              <button type="button" className="rave-btn-secondary" onClick={() => pick(found.page)}>
                Открыть сайт как есть
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
