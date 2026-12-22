const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');
const express = require('express');

const router = express.Router();

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function formatDuration(sec) {
  const s = Math.floor(Number(sec) || 0);
  if (!s) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function searchYouTube(q) {
  const res = await fetch(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=ru`,
    {
      headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9' },
      signal: AbortSignal.timeout(9000),
    }
  );
  const html = await res.text();
  const match = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s);
  if (!match) throw new Error('no data');

  const sections =
    JSON.parse(match[1])?.contents?.twoColumnSearchResultsRenderer?.primaryContents
      ?.sectionListRenderer?.contents || [];

  return sections
    .flatMap((s) => s?.itemSectionRenderer?.contents || [])
    .map((entry) => entry.videoRenderer)
    .filter((v) => v?.videoId)
    .slice(0, 20)
    .map((v) => ({
      id: v.videoId,
      title: v.title?.runs?.map((r) => r.text).join('') || 'YouTube видео',
      author: v.ownerText?.runs?.[0]?.text || '',
      duration: v.lengthText?.simpleText || 'LIVE',
      thumbnail: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
    }));
}

async function searchRutube(q) {
  const data = await getJson(
    `https://rutube.ru/api/search/video/?query=${encodeURIComponent(q)}&format=json`
  );
  return (data.results || []).slice(0, 20).map((v) => ({
    id: v.id,
    title: v.title,
    author: v.author?.name || '',
    duration: formatDuration(v.duration),
    thumbnail: v.thumbnail_url,
    url: `https://rutube.ru/video/${v.id}/`,
  }));
}

// Официальный VK API. Нужен свой токен в переменной окружения VK_ACCESS_TOKEN.
async function searchVk(q) {
  const params = new URLSearchParams({
    q,
    count: '20',
    adult: '0',
    access_token: process.env.VK_ACCESS_TOKEN,
    v: '5.199',
  });
  const data = await getJson(`https://api.vk.com/method/video.search?${params}`);
  if (data.error) throw new Error(data.error.error_msg);
  return (data.response?.items || []).map((v) => ({
    id: `${v.owner_id}_${v.id}`,
    title: v.title,
    author: '',
    duration: formatDuration(v.duration),
    thumbnail: v.image?.[Math.min(3, v.image.length - 1)]?.url || '',
    // player содержит hash, без него часть видео не встраивается
    url: v.player || `https://vk.com/video${v.owner_id}_${v.id}`,
  }));
}

const SOURCES = { youtube: searchYouTube, rutube: searchRutube, vk: searchVk };

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  const source = String(req.query.source || 'youtube');
  if (!q || !Object.hasOwn(SOURCES, source)) return res.json({ items: [] });
  if (source === 'vk' && !process.env.VK_ACCESS_TOKEN) {
    return res.json({ items: [], needsToken: true });
  }
  try {
    res.json({ items: await SOURCES[source](q) });
  } catch (err) {
    console.warn(`search ${source}:`, err.message);
    res.json({ items: [], error: 'Поиск сейчас не отвечает. Вставь ссылку вручную.' });
  }
});

// --- Разбор страницы произвольного сайта ---

// Запрещаем ходить во внутреннюю сеть сервера (SSRF)
const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3],
]) {
  blocked.addSubnet(addr, prefix, 'ipv4');
}
// В IPv6 разрешаем только глобальные адреса 2000::/3
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

function isPublicIp(ip) {
  return net.isIPv4(ip) ? !blocked.check(ip, 'ipv4') : globalV6.check(ip, 'ipv6');
}

// Проверка выполняется на том же адресе, к которому идёт подключение
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return callback(err);
    if (!list.length || !list.every((a) => isPublicIp(a.address))) {
      return callback(new Error('private address'));
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

function fetchPage(rawUrl, redirects = 0) {
  return new Promise((resolve, reject) => {
    const url = new URL(rawUrl);
    const lib = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : null;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!lib || (net.isIP(host) && !isPublicIp(host))) return reject(new Error('bad url'));

    const req = lib.get(
      url,
      { lookup: safeLookup, headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirects >= 4) return reject(new Error('too many redirects'));
          return resolve(fetchPage(new URL(res.headers.location, url).href, redirects + 1));
        }
        if (!String(res.headers['content-type']).includes('text/html')) {
          res.destroy();
          return reject(new Error('not html'));
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 2_000_000) {
            res.destroy();
            resolve({ html: body, url: url.href });
          }
        });
        res.on('end', () => resolve({ html: body, url: url.href }));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
  });
}

const PLAYER_RE =
  /(youtube(-nocookie)?\.com\/(embed|watch)|youtu\.be\/|vk(video)?\.(com|ru)\/video|rutube\.ru\/(play\/embed|video)\/|player\.vimeo\.com\/video\/|\.(m3u8|mp4|webm)(\?|$))/i;

function extractSources(html, baseUrl) {
  const text = html.replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const found = [];
  const add = (value) => {
    try {
      const url = new URL(value, baseUrl).href;
      if (/^https?:/.test(url) && PLAYER_RE.test(url) && !found.includes(url)) found.push(url);
    } catch {}
  };

  for (const m of text.matchAll(/<(?:iframe|video|source)\b[^>]*?\s(?:data-)?src=["']([^"']+)["']/gi)) {
    add(m[1]);
  }
  for (const m of text.matchAll(/<meta\b[^>]*og:video[^>]*content=["']([^"']+)["']/gi)) add(m[1]);
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>\\]+\.(?:m3u8|mp4|webm)(?:\?[^\s"'<>\\]*)?/gi)) {
    add(m[0]);
  }
  return found.slice(0, 8);
}

router.get('/resolve', async (req, res) => {
  try {
    const page = await fetchPage(String(req.query.url || '').slice(0, 2000));
    const title = page.html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim().slice(0, 100);
    res.json({ title: title || '', sources: extractSources(page.html, page.url) });
  } catch {
    res.json({ title: '', sources: [] });
  }
});

module.exports = router;
module.exports.isPublicIp = isPublicIp;
module.exports.extractSources = extractSources;
