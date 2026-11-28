const http = require('http');
const path = require('path');
const os = require('os');
const fs = require('fs');
const express = require('express');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.join(__dirname, 'dist');
const UPLOAD_DIR = path.join(os.tmpdir(), 'rave-muha-azelya-uploads');
const MAX_UPLOAD_BYTES = 45 * 1024 * 1024; // 45 MB

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();

// Required behind Railway / reverse proxies for accurate protocol & IPs
app.set('trust proxy', 1);

// In-memory metadata for uploaded chat media
const uploadedMedia = new Map();

function generateId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// Healthcheck endpoint for Railway
app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    rooms: rooms.size,
    uptime: Math.floor(process.uptime()),
  });
});

// Upload photo or video for chat (raw binary body, zero extra dependencies)
app.post('/api/upload', (req, res) => {
  const mime = String(req.headers['content-type'] || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (!mime.startsWith('image/') && !mime.startsWith('video/')) {
    return res.status(400).json({ error: 'Можно отправлять только фото и видео' });
  }

  const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'media')).slice(0, 120);
  const safeName = rawName.replace(/[^a-zA-Z0-9а-яА-ЯёЁ._ -]/g, '_') || 'media';
  const id = generateId();
  const ext = path.extname(safeName) || (mime.startsWith('video/') ? '.mp4' : '.jpg');
  const filePath = path.join(UPLOAD_DIR, `${id}${ext}`);

  let totalBytes = 0;
  let aborted = false;
  const writeStream = fs.createWriteStream(filePath);

  req.on('data', (chunk) => {
    totalBytes += chunk.length;
    if (totalBytes > MAX_UPLOAD_BYTES) {
      aborted = true;
      writeStream.destroy();
      fs.unlink(filePath, () => {});
      if (!res.headersSent) {
        res.status(413).json({ error: 'Файл слишком большой (максимум 45 МБ)' });
      }
      req.destroy();
      return;
    }
    writeStream.write(chunk);
  });

  req.on('end', () => {
    if (aborted) return;
    writeStream.end(() => {
      const kind = mime.startsWith('video/') ? 'video' : 'image';
      const meta = {
        id,
        filePath,
        mime,
        kind,
        name: safeName,
        size: totalBytes,
        createdAt: Date.now(),
      };
      uploadedMedia.set(id, meta);

      res.json({
        id,
        url: `/api/media/${id}`,
        downloadUrl: `/api/media/${id}?download=1`,
        mime,
        kind,
        name: safeName,
        size: totalBytes,
      });
    });
  });

  req.on('error', () => {
    aborted = true;
    writeStream.destroy();
    fs.unlink(filePath, () => {});
  });
});

// Serve & download uploaded chat media with Range support for mobile video playback
app.get('/api/media/:id', (req, res) => {
  const meta = uploadedMedia.get(req.params.id);
  if (!meta || !fs.existsSync(meta.filePath)) {
    return res.status(404).send('Файл не найден или срок хранения истёк');
  }

  const stat = fs.statSync(meta.filePath);
  const fileSize = stat.size;
  const isDownload = req.query.download === '1';

  res.setHeader('Content-Type', meta.mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (isDownload) {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`
    );
    res.setHeader('Content-Length', fileSize);
    return fs.createReadStream(meta.filePath).pipe(res);
  }

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (Number.isNaN(start) || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', chunkSize);
    return fs.createReadStream(meta.filePath, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', fileSize);
  return fs.createReadStream(meta.filePath).pipe(res);
});

// Clean up uploaded media older than 3 hours
setInterval(() => {
  const cutoff = Date.now() - 3 * 60 * 60 * 1000;
  for (const [id, meta] of uploadedMedia.entries()) {
    if (meta.createdAt < cutoff) {
      fs.unlink(meta.filePath, () => {});
      uploadedMedia.delete(id);
    }
  }
}, 20 * 60 * 1000);

// In-memory room storage
const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function getEffectiveTime(playback) {
  if (!playback) return 0;
  if (!playback.isPlaying) return playback.currentTime || 0;
  const elapsed = (Date.now() - (playback.updatedAt || Date.now())) / 1000;
  return Math.max(0, (playback.currentTime || 0) + elapsed * (playback.playbackRate || 1));
}

function serializeRoom(room) {
  const participants = Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    name: c.name,
    avatar: c.avatar,
    color: c.color,
    isHost: c.id === room.hostId,
    voiceOn: !!c.voiceOn,
  }));

  return {
    code: room.code,
    maxUsers: room.maxUsers,
    hostId: room.hostId,
    participants,
    media: room.media,
    playback: {
      isPlaying: room.playback.isPlaying,
      currentTime: getEffectiveTime(room.playback),
      playbackRate: room.playback.playbackRate,
      updatedAt: Date.now(),
    },
    screenSharerId: room.screenSharerId,
    history: room.history || [],
    messages: room.messages.slice(-100),
  };
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room, payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const [clientId, client] of room.clients.entries()) {
    if (excludeId && clientId === excludeId) continue;
    if (client.ws.readyState === 1) {
      client.ws.send(raw);
    }
  }
}

function pushSystemMessage(room, text) {
  const msg = {
    id: generateId(),
    type: 'system',
    text,
    timestamp: Date.now(),
  };
  room.messages.push(msg);
  if (room.messages.length > 150) room.messages.shift();
  broadcast(room, { type: 'chat_message', message: msg });
}

// REST endpoint to check room availability
app.get('/api/room/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) {
    return res.json({ exists: false });
  }
  return res.json({
    exists: true,
    count: room.clients.size,
    maxUsers: room.maxUsers,
    full: room.clients.size >= room.maxUsers,
  });
});

// YouTube search proxy (no API key required)
app.get('/api/yt-search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  if (!q) return res.json({ items: [] });

  try {
    const ytRes = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=ru`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        },
      }
    );
    const html = await ytRes.text();
    const match = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s);
    if (!match) return res.json({ items: [] });

    const data = JSON.parse(match[1]);
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents || [];

    const items = [];
    for (const sec of sections) {
      const contents = sec?.itemSectionRenderer?.contents || [];
      for (const entry of contents) {
        const v = entry?.videoRenderer;
        if (!v || !v.videoId) continue;
        const title =
          v.title?.runs?.map((r) => r.text).join('') || v.title?.simpleText || 'YouTube видео';
        const channel =
          v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || '';
        const duration = v.lengthText?.simpleText || (v.badges ? 'LIVE' : '');
        const thumb =
          v.thumbnail?.thumbnails?.[v.thumbnail.thumbnails.length - 1]?.url ||
          `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

        items.push({
          videoId: v.videoId,
          title,
          channel,
          duration,
          thumbnail: thumb,
          url: `https://www.youtube.com/watch?v=${v.videoId}`,
        });
        if (items.length >= 12) break;
      }
      if (items.length >= 12) break;
    }

    res.json({ items });
  } catch {
    res.json({ items: [] });
  }
});

// Serve Vite production build
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('Frontend is not built yet. Run "npm run build" or use Vite dev server.');
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  let currentRoom = null;
  const clientId = generateId();

  function leaveCurrentRoom() {
    if (!currentRoom) return;
    const room = currentRoom;
    const leavingClient = room.clients.get(clientId);
    room.clients.delete(clientId);
    currentRoom = null;

    if (leavingClient) {
      if (room.screenSharerId === clientId) {
        room.screenSharerId = null;
        if (room.media && room.media.type === 'screen') {
          room.media = null;
        }
        broadcast(room, { type: 'screen_share_stopped', userId: clientId });
      }

      if (room.hostId === clientId) {
        const nextClient = room.clients.values().next().value;
        room.hostId = nextClient ? nextClient.id : null;
      }

      broadcast(room, {
        type: 'participant_left',
        userId: clientId,
        hostId: room.hostId,
        participants: serializeRoom(room).participants,
      });

      pushSystemMessage(room, `${leavingClient.name} вышел из комнаты`);
    }

    if (room.clients.size === 0) {
      room.emptyTimeout = setTimeout(() => {
        if (room.clients.size === 0) {
          rooms.delete(room.code);
        }
      }, 10 * 60 * 1000);
    }
  }

  ws.on('message', (rawData) => {
    let data;
    try {
      data = JSON.parse(rawData.toString());
    } catch {
      return;
    }

    const { type } = data;

    if (type === 'ping') {
      sendJson(ws, { type: 'pong', serverTime: Date.now() });
      return;
    }

    if (type === 'join_room' || type === 'create_room') {
      leaveCurrentRoom();

      const name = String(data.name || 'Гость').trim().slice(0, 24) || 'Гость';
      const avatar = String(data.avatar || '❤️').slice(0, 4);
      const color = String(data.color || '#38bdf8').slice(0, 20);
      const requestedCode = String(data.code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 12);

      let room;
      if (type === 'create_room') {
        const code =
          requestedCode && !rooms.has(requestedCode) ? requestedCode : generateRoomCode();
        const maxUsers = Math.min(8, Math.max(2, Number(data.maxUsers) || 2));
        room = {
          code,
          maxUsers,
          hostId: clientId,
          clients: new Map(),
          media: null,
          playback: {
            isPlaying: false,
            currentTime: 0,
            playbackRate: 1,
            updatedAt: Date.now(),
          },
          screenSharerId: null,
          history: [],
          messages: [],
          emptyTimeout: null,
        };
        rooms.set(code, room);
      } else {
        room = rooms.get(requestedCode);
        if (!room) {
          sendJson(ws, {
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `Комната «${requestedCode}» не найдена. Проверь код или создай новую.`,
          });
          return;
        }
        if (room.clients.size >= room.maxUsers) {
          sendJson(ws, {
            type: 'error',
            code: 'ROOM_FULL',
            message: `В комнате уже максимум участников (${room.maxUsers}/${room.maxUsers}).`,
          });
          return;
        }
      }

      if (room.emptyTimeout) {
        clearTimeout(room.emptyTimeout);
        room.emptyTimeout = null;
      }

      const clientObj = {
        id: clientId,
        name,
        avatar,
        color,
        voiceOn: false,
        ws,
      };
      room.clients.set(clientId, clientObj);
      if (!room.hostId) room.hostId = clientId;
      currentRoom = room;

      sendJson(ws, {
        type: 'room_joined',
        selfId: clientId,
        room: serializeRoom(room),
      });

      broadcast(
        room,
        {
          type: 'participant_joined',
          participant: {
            id: clientObj.id,
            name: clientObj.name,
            avatar: clientObj.avatar,
            color: clientObj.color,
            isHost: clientObj.id === room.hostId,
            voiceOn: false,
          },
          participants: serializeRoom(room).participants,
        },
        clientId
      );

      pushSystemMessage(room, `${name} вошёл в комнату`);
      return;
    }

    if (!currentRoom) return;
    const room = currentRoom;
    const sender = room.clients.get(clientId);
    if (!sender) return;

    if (type === 'set_media') {
      const media = data.media;
      if (!media || !media.type) return;

      if (media.type !== 'screen' && room.screenSharerId) {
        room.screenSharerId = null;
      }

      room.media = {
        type: String(media.type),
        url: String(media.url || ''),
        videoId: media.videoId ? String(media.videoId) : undefined,
        title: String(media.title || 'Видео').slice(0, 120),
        setBy: sender.name,
      };

      if (room.media.type !== 'screen' && room.media.type !== 'local') {
        room.history = [
          room.media,
          ...(room.history || []).filter((h) => h.url !== room.media.url),
        ].slice(0, 15);
      }

      room.playback = {
        isPlaying: media.type !== 'iframe',
        currentTime: 0,
        playbackRate: 1,
        updatedAt: Date.now(),
      };

      broadcast(room, {
        type: 'media_changed',
        media: room.media,
        playback: room.playback,
        history: room.history || [],
        byUserId: clientId,
        byName: sender.name,
      });

      pushSystemMessage(room, `${sender.name} поставил(а): ${room.media.title}`);
      return;
    }

    if (type === 'sync_state') {
      const isPlaying = Boolean(data.isPlaying);
      const currentTime = Math.max(0, Number(data.currentTime) || 0);
      const playbackRate = Math.min(2, Math.max(0.25, Number(data.playbackRate) || 1));

      room.playback = {
        isPlaying,
        currentTime,
        playbackRate,
        updatedAt: Date.now(),
      };

      broadcast(
        room,
        {
          type: 'sync_state',
          playback: room.playback,
          action: data.action || 'sync',
          byUserId: clientId,
          byName: sender.name,
        },
        clientId
      );

      if (data.notify && data.notifyText) {
        pushSystemMessage(room, `${sender.name} ${String(data.notifyText).slice(0, 80)}`);
      }
      return;
    }

    if (type === 'countdown_sync') {
      broadcast(room, {
        type: 'countdown_sync',
        byName: sender.name,
        startAt: Date.now() + 3000,
      });
      pushSystemMessage(room, `${sender.name} запустил(а) общий старт 3-2-1 🎬`);
      return;
    }

    if (type === 'request_sync') {
      sendJson(ws, {
        type: 'sync_state',
        playback: {
          isPlaying: room.playback.isPlaying,
          currentTime: getEffectiveTime(room.playback),
          playbackRate: room.playback.playbackRate,
          updatedAt: Date.now(),
        },
        action: 'force_sync',
        byUserId: 'server',
      });
      return;
    }

    if (type === 'chat_message') {
      const text = String(data.text || '').trim().slice(0, 1000);
      const attachment =
        data.attachment && data.attachment.url
          ? {
              id: String(data.attachment.id || ''),
              url: String(data.attachment.url),
              downloadUrl: String(data.attachment.downloadUrl || data.attachment.url),
              name: String(data.attachment.name || 'media').slice(0, 120),
              mime: String(data.attachment.mime || ''),
              kind: data.attachment.kind === 'video' ? 'video' : 'image',
              size: Number(data.attachment.size) || 0,
            }
          : null;

      if (!text && !attachment) return;

      const replyTo =
        data.replyTo && data.replyTo.id
          ? {
              id: String(data.replyTo.id),
              name: String(data.replyTo.name || '').slice(0, 32),
              text: String(data.replyTo.text || '').slice(0, 140),
              mediaKind: data.replyTo.mediaKind || null,
            }
          : null;

      const msg = {
        id: generateId(),
        type: 'user',
        userId: clientId,
        name: sender.name,
        avatar: sender.avatar,
        color: sender.color,
        text,
        attachment,
        replyTo,
        timestamp: Date.now(),
      };

      room.messages.push(msg);
      if (room.messages.length > 150) room.messages.shift();
      broadcast(room, { type: 'chat_message', message: msg });
      return;
    }

    if (type === 'typing') {
      broadcast(
        room,
        {
          type: 'typing',
          userId: clientId,
          name: sender.name,
          isTyping: Boolean(data.isTyping),
        },
        clientId
      );
      return;
    }

    if (type === 'reaction') {
      const emoji = String(data.emoji || '❤️').slice(0, 8);
      broadcast(room, {
        type: 'reaction',
        emoji,
        userId: clientId,
        name: sender.name,
      });
      return;
    }

    if (type === 'screen_share_start') {
      room.screenSharerId = clientId;
      room.media = {
        type: 'screen',
        url: '',
        title: `Экран / вкладка (${sender.name})`,
        setBy: sender.name,
      };
      broadcast(room, {
        type: 'screen_share_started',
        sharerId: clientId,
        sharerName: sender.name,
        media: room.media,
      });
      pushSystemMessage(room, `${sender.name} запустил(а) трансляцию экрана`);
      return;
    }

    if (type === 'screen_share_stop') {
      if (room.screenSharerId === clientId) {
        room.screenSharerId = null;
        if (room.media && room.media.type === 'screen') {
          room.media = null;
        }
        broadcast(room, {
          type: 'screen_share_stopped',
          userId: clientId,
        });
        pushSystemMessage(room, `${sender.name} завершил(а) трансляцию экрана`);
      }
      return;
    }

    if (type === 'voice_state') {
      sender.voiceOn = Boolean(data.voiceOn);
      broadcast(room, {
        type: 'voice_state',
        userId: clientId,
        voiceOn: sender.voiceOn,
        participants: serializeRoom(room).participants,
      });
      return;
    }

    if (type === 'webrtc_signal') {
      const target = room.clients.get(data.targetId);
      if (target && target.ws.readyState === 1) {
        sendJson(target.ws, {
          type: 'webrtc_signal',
          fromId: clientId,
          channel: data.channel || 'screen',
          signal: data.signal,
        });
      }
    }
  });

  ws.on('close', leaveCurrentRoom);
  ws.on('error', leaveCurrentRoom);
});

// Heartbeat to keep Railway & mobile WebSocket connections alive
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 25000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n❤️ Муха & Азеля (Rave) запущен на порту ${PORT}`);
  if (!process.env.RAILWAY_ENVIRONMENT) {
    console.log(`   Local:  http://localhost:${PORT}`);
    getLocalIPs().forEach((ip) => {
      console.log(`   Mobile: http://${ip}:${PORT}`);
    });
  }
});

function shutdown() {
  clearInterval(heartbeatInterval);
  wss.clients.forEach((ws) => ws.close());
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
