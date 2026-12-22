import { useCallback, useEffect, useRef, useState } from 'react';

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 4,
};

function getWsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function useRaveRoom({ onToast }) {
  const [connected, setConnected] = useState(false);
  const [selfId, setSelfId] = useState(null);
  const [roomCode, setRoomCode] = useState(null);
  const [maxUsers, setMaxUsers] = useState(2);
  const [participants, setParticipants] = useState([]);
  const [media, setMedia] = useState(null);
  const [history, setHistory] = useState([]);
  const [playback, setPlayback] = useState(null);
  const [messages, setMessages] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [lobbyError, setLobbyError] = useState('');
  const [screenSharerId, setScreenSharerId] = useState(null);
  const [screenStream, setScreenStream] = useState(null);
  const [voiceOn, setVoiceOn] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [localObjectUrl, setLocalObjectUrl] = useState(null);
  const [countdownText, setCountdownText] = useState(null);

  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const pendingActionRef = useRef(null);
  const profileRef = useRef({ name: 'Гость', avatar: '😎', color: '#38bdf8' });
  const roomCodeRef = useRef(null);
  const selfIdRef = useRef(null);
  const participantsRef = useRef([]);

  // WebRTC refs
  const localScreenStreamRef = useRef(null);
  const screenPeersRef = useRef(new Map());
  const screenCandidatesRef = useRef(new Map());

  const localVoiceStreamRef = useRef(null);
  const voicePeersRef = useRef(new Map());
  const voiceCandidatesRef = useRef(new Map());
  const voiceAudiosRef = useRef(new Map());
  const typingMapRef = useRef(new Map());
  const countdownTimersRef = useRef([]);
  // Разница между часами сервера и телефона: без неё у всех своё «сейчас»
  const clockRef = useRef({ offset: 0, samples: [] });

  roomCodeRef.current = roomCode;
  selfIdRef.current = selfId;
  participantsRef.current = participants;

  const sendWs = useCallback((payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const serverNow = useCallback(() => Date.now() + clockRef.current.offset, []);

  const pingClock = useCallback(() => {
    sendWs({ type: 'ping', t0: Date.now() });
  }, [sendWs]);

  const closePeer = (map, candMap, peerId) => {
    const pc = map.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch {}
      map.delete(peerId);
    }
    if (candMap) candMap.delete(peerId);
  };

  const closeAllPeers = (map, candMap) => {
    for (const pc of map.values()) {
      try {
        pc.close();
      } catch {}
    }
    map.clear();
    if (candMap) candMap.clear();
  };

  const attachRemoteVoiceAudio = useCallback((peerId, stream) => {
    let audio = voiceAudiosRef.current.get(peerId);
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.playsInline = true;
      audio.setAttribute('playsinline', '');
      audio.volume = 1.0;
      document.body.appendChild(audio);
      voiceAudiosRef.current.set(peerId, audio);
    }
    audio.srcObject = stream;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
  }, []);

  const unlockRemoteAudio = useCallback(() => {
    let anyFailed = false;
    for (const audio of voiceAudiosRef.current.values()) {
      audio.muted = false;
      audio.play().catch(() => {
        anyFailed = true;
      });
    }
    setAudioBlocked(anyFailed);
    if (!anyFailed) onToast?.('Звук голоса включён 🔊');
  }, [onToast]);

  const removeRemoteVoiceAudio = useCallback((peerId) => {
    const audio = voiceAudiosRef.current.get(peerId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      voiceAudiosRef.current.delete(peerId);
    }
  }, []);

  const flushCandidates = async (pc, candMap, peerId) => {
    const list = candMap.get(peerId);
    if (!list || list.length === 0) return;
    candMap.delete(peerId);
    for (const c of list) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {}
    }
  };

  // --- Screen Share WebRTC ---
  const startScreenPeerConnection = useCallback(
    async (targetId) => {
      const stream = localScreenStreamRef.current;
      if (!stream) return;
      closePeer(screenPeersRef.current, screenCandidatesRef.current, targetId);

      const pc = new RTCPeerConnection(ICE_CONFIG);
      screenPeersRef.current.set(targetId, pc);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendWs({
            type: 'webrtc_signal',
            targetId,
            channel: 'screen',
            signal: { type: 'candidate', candidate: e.candidate },
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendWs({
        type: 'webrtc_signal',
        targetId,
        channel: 'screen',
        signal: { type: 'offer', sdp: offer },
      });
    },
    [sendWs]
  );

  // --- Voice Chat WebRTC (Bi-directional, renegotiation-safe) ---
  const getOrCreateVoicePeer = useCallback(
    (peerId) => {
      let pc = voicePeersRef.current.get(peerId);
      if (pc && pc.signalingState !== 'closed' && pc.connectionState !== 'failed') {
        return pc;
      }

      closePeer(voicePeersRef.current, voiceCandidatesRef.current, peerId);
      pc = new RTCPeerConnection(ICE_CONFIG);
      voicePeersRef.current.set(peerId, pc);

      pc.ontrack = (e) => {
        const remoteStream = e.streams?.[0] || new MediaStream([e.track]);
        attachRemoteVoiceAudio(peerId, remoteStream);
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendWs({
            type: 'webrtc_signal',
            targetId: peerId,
            channel: 'voice',
            signal: { type: 'candidate', candidate: e.candidate },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          if (localVoiceStreamRef.current) {
            pc.restartIce?.();
          }
        }
      };

      return pc;
    },
    [attachRemoteVoiceAudio, sendWs]
  );

  const negotiateVoiceWithPeer = useCallback(
    async (targetId) => {
      const stream = localVoiceStreamRef.current;
      if (!stream) return;

      const pc = getOrCreateVoicePeer(targetId);
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        const existingSender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (existingSender) {
          await existingSender.replaceTrack(audioTrack);
        } else {
          pc.addTrack(audioTrack, stream);
        }
      }

      try {
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'webrtc_signal',
          targetId,
          channel: 'voice',
          signal: { type: 'offer', sdp: offer },
        });
      } catch {}
    },
    [getOrCreateVoicePeer, sendWs]
  );

  const handleWebRTCSignal = useCallback(
    async (fromId, channel, signal) => {
      if (channel === 'screen') {
        let pc = screenPeersRef.current.get(fromId);
        if (signal.type === 'offer') {
          closePeer(screenPeersRef.current, screenCandidatesRef.current, fromId);
          pc = new RTCPeerConnection(ICE_CONFIG);
          screenPeersRef.current.set(fromId, pc);

          pc.ontrack = (e) => setScreenStream(e.streams[0]);
          pc.onicecandidate = (e) => {
            if (e.candidate) {
              sendWs({
                type: 'webrtc_signal',
                targetId: fromId,
                channel: 'screen',
                signal: { type: 'candidate', candidate: e.candidate },
              });
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushCandidates(pc, screenCandidatesRef.current, fromId);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs({
            type: 'webrtc_signal',
            targetId: fromId,
            channel: 'screen',
            signal: { type: 'answer', sdp: answer },
          });
        } else if (signal.type === 'answer' && pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushCandidates(pc, screenCandidatesRef.current, fromId);
        } else if (signal.type === 'candidate') {
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } catch {}
          } else {
            const list = screenCandidatesRef.current.get(fromId) || [];
            list.push(signal.candidate);
            screenCandidatesRef.current.set(fromId, list);
          }
        }
        return;
      }

      // Voice channel — keeps existing tracks intact during renegotiation!
      const pc = getOrCreateVoicePeer(fromId);

      if (signal.type === 'offer') {
        // Polite collision handling
        if (pc.signalingState !== 'stable') {
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch {}
        }

        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        await flushCandidates(pc, voiceCandidatesRef.current, fromId);

        // Ensure our local voice track (if active) is attached to the answer
        if (localVoiceStreamRef.current) {
          const audioTrack = localVoiceStreamRef.current.getAudioTracks()[0];
          if (audioTrack) {
            const existingSender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
            if (existingSender) {
              await existingSender.replaceTrack(audioTrack);
            } else {
              pc.addTrack(audioTrack, localVoiceStreamRef.current);
            }
          }
        }

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWs({
          type: 'webrtc_signal',
          targetId: fromId,
          channel: 'voice',
          signal: { type: 'answer', sdp: answer },
        });
      } else if (signal.type === 'answer') {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushCandidates(pc, voiceCandidatesRef.current, fromId);
        }
      } else if (signal.type === 'candidate') {
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } catch {}
        } else {
          const list = voiceCandidatesRef.current.get(fromId) || [];
          list.push(signal.candidate);
          voiceCandidatesRef.current.set(fromId, list);
        }
      }
    },
    [getOrCreateVoicePeer, sendWs]
  );

  const runCountdown = useCallback(() => {
    countdownTimersRef.current.forEach(clearTimeout);
    countdownTimersRef.current = [];
    setCountdownText('3');
    countdownTimersRef.current.push(setTimeout(() => setCountdownText('2'), 950));
    countdownTimersRef.current.push(setTimeout(() => setCountdownText('1'), 1900));
    countdownTimersRef.current.push(setTimeout(() => setCountdownText('ЖМИ PLAY! ▶'), 2850));
    countdownTimersRef.current.push(setTimeout(() => setCountdownText(null), 4100));
  }, []);

  const spawnReaction = useCallback((emoji) => {
    const id = Math.random().toString(36).slice(2);
    const left = 12 + Math.random() * 76;
    setFloatingReactions((prev) => [...prev, { id, emoji, left }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2200);
  }, []);

  const refreshTypingUsers = useCallback(() => {
    const now = Date.now();
    const active = [];
    for (const [uid, info] of typingMapRef.current.entries()) {
      if (info.expires < now) {
        typingMapRef.current.delete(uid);
      } else {
        active.push(info.name);
      }
    }
    setTypingUsers(active);
  }, []);

  useEffect(() => {
    const timer = setInterval(refreshTypingUsers, 1400);
    return () => clearInterval(timer);
  }, [refreshTypingUsers]);

  const handleServerMessage = useCallback(
    (data) => {
      switch (data.type) {
        case 'pong': {
          if (!data.t0) break;
          const now = Date.now();
          const rtt = now - data.t0;
          const clock = clockRef.current;
          clock.samples = [
            ...clock.samples.slice(-7),
            { rtt, offset: data.serverTime + rtt / 2 - now },
          ];
          // Самый быстрый обмен даёт самую точную оценку
          clock.offset = clock.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
          break;
        }

        case 'error':
          setLobbyError(data.message || 'Ошибка подключения');
          onToast?.(data.message || 'Ошибка');
          break;

        case 'room_joined': {
          setLobbyError('');
          setSelfId(data.selfId);
          setRoomCode(data.room.code);
          setMaxUsers(data.room.maxUsers);
          setParticipants(data.room.participants || []);
          setMessages(data.room.messages || []);
          setScreenSharerId(data.room.screenSharerId || null);
          setMedia(data.room.media || null);
          setHistory(data.room.history || []);
          setPlayback(data.room.playback || null);

          const url = new URL(window.location.href);
          url.searchParams.set('room', data.room.code);
          window.history.replaceState({}, '', url.toString());
          break;
        }

        case 'participant_joined':
          setParticipants(data.participants || []);
          if (
            localScreenStreamRef.current &&
            data.participant &&
            data.participant.id !== selfIdRef.current
          ) {
            startScreenPeerConnection(data.participant.id);
          }
          if (
            localVoiceStreamRef.current &&
            data.participant &&
            data.participant.id !== selfIdRef.current
          ) {
            negotiateVoiceWithPeer(data.participant.id);
          }
          break;

        case 'participant_left':
          setParticipants(data.participants || []);
          closePeer(screenPeersRef.current, screenCandidatesRef.current, data.userId);
          closePeer(voicePeersRef.current, voiceCandidatesRef.current, data.userId);
          removeRemoteVoiceAudio(data.userId);
          break;

        case 'media_changed':
          setMedia(data.media);
          setPlayback(data.playback);
          if (Array.isArray(data.history)) setHistory(data.history);
          if (data.byUserId !== selfIdRef.current) {
            onToast?.(`${data.byName} поставил(а): ${data.media.title}`);
          }
          break;

        case 'playback':
          setPlayback(data.playback);
          break;

        case 'countdown_sync':
          runCountdown();
          break;

        case 'chat_message':
          setMessages((prev) => [...prev.slice(-149), data.message]);
          break;

        case 'typing':
          if (data.isTyping) {
            typingMapRef.current.set(data.userId, {
              name: data.name,
              expires: Date.now() + 3800,
            });
          } else {
            typingMapRef.current.delete(data.userId);
          }
          refreshTypingUsers();
          break;

        case 'reaction':
          spawnReaction(data.emoji);
          break;

        case 'screen_share_started':
          setScreenSharerId(data.sharerId);
          setMedia(data.media);
          if (data.sharerId !== selfIdRef.current) {
            onToast?.(`${data.sharerName} начал(а) трансляцию экрана`);
          }
          break;

        case 'screen_share_stopped':
          setScreenSharerId(null);
          closeAllPeers(screenPeersRef.current, screenCandidatesRef.current);
          setScreenStream(null);
          setMedia((prev) => (prev && prev.type === 'screen' ? null : prev));
          break;

        case 'voice_state':
          setParticipants(data.participants || []);
          break;

        case 'webrtc_signal':
          handleWebRTCSignal(data.fromId, data.channel, data.signal);
          break;
      }
    },
    [
      handleWebRTCSignal,
      negotiateVoiceWithPeer,
      onToast,
      refreshTypingUsers,
      removeRemoteVoiceAudio,
      runCountdown,
      spawnReaction,
      startScreenPeerConnection,
    ]
  );

  const connectWs = useCallback(
    (onOpenAction) => {
      if (onOpenAction) pendingActionRef.current = onOpenAction;

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        if (pendingActionRef.current) {
          const fn = pendingActionRef.current;
          pendingActionRef.current = null;
          fn();
        }
        return;
      }

      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        clockRef.current.samples = [];
        for (let i = 0; i < 5; i++) setTimeout(pingClock, i * 250);
        clearTimeout(reconnectTimerRef.current);
        if (pendingActionRef.current) {
          const fn = pendingActionRef.current;
          pendingActionRef.current = null;
          fn();
        } else if (roomCodeRef.current) {
          sendWs({
            type: 'join_room',
            code: roomCodeRef.current,
            ...profileRef.current,
          });
        }
      };

      ws.onmessage = (event) => {
        try {
          handleServerMessage(JSON.parse(event.data));
        } catch {}
      };

      ws.onclose = () => {
        setConnected(false);
        if (roomCodeRef.current) {
          reconnectTimerRef.current = setTimeout(() => connectWs(), 2000);
        }
      };
    },
    [handleServerMessage, pingClock, sendWs]
  );

  const createRoom = useCallback(
    (profile, capacity = 2) => {
      profileRef.current = profile;
      setLobbyError('');
      connectWs(() => {
        sendWs({ type: 'create_room', ...profile, maxUsers: capacity });
      });
    },
    [connectWs, sendWs]
  );

  const joinRoom = useCallback(
    (profile, code) => {
      const cleanCode = String(code || '').trim().toUpperCase();
      if (!cleanCode) {
        setLobbyError('Введи код комнаты');
        return;
      }
      profileRef.current = profile;
      setLobbyError('');
      connectWs(() => {
        sendWs({ type: 'join_room', code: cleanCode, ...profile });
      });
    },
    [connectWs, sendWs]
  );

  const stopScreenShare = useCallback(
    (notifyServer = true) => {
      if (localScreenStreamRef.current) {
        localScreenStreamRef.current.getTracks().forEach((t) => t.stop());
        localScreenStreamRef.current = null;
      }
      closeAllPeers(screenPeersRef.current, screenCandidatesRef.current);
      setScreenStream(null);
      if (notifyServer && screenSharerId === selfIdRef.current) {
        setScreenSharerId(null);
        sendWs({ type: 'screen_share_stop' });
        setMedia((prev) => (prev && prev.type === 'screen' ? null : prev));
      }
    },
    [screenSharerId, sendWs]
  );

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      onToast?.('Стрим экрана недоступен в этом браузере. Используй ссылку или ПК.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: true,
      });

      stopScreenShare(false);
      localScreenStreamRef.current = stream;
      setScreenStream(stream);
      setScreenSharerId(selfIdRef.current);
      setMedia({
        type: 'screen',
        url: '',
        title: `Экран / вкладка (${profileRef.current.name})`,
      });

      sendWs({ type: 'screen_share_start' });

      participantsRef.current.forEach((p) => {
        if (p.id !== selfIdRef.current) {
          startScreenPeerConnection(p.id);
        }
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => stopScreenShare(true);
      }
      return true;
    } catch (err) {
      if (err && err.name !== 'NotAllowedError') {
        onToast?.('Не удалось запустить трансляцию экрана');
      }
      return false;
    }
  }, [onToast, sendWs, startScreenPeerConnection, stopScreenShare]);

  const stopVoiceChat = useCallback(
    (notifyServer = true) => {
      if (localVoiceStreamRef.current) {
        localVoiceStreamRef.current.getTracks().forEach((t) => t.stop());
        localVoiceStreamRef.current = null;
      }
      setVoiceOn(false);
      closeAllPeers(voicePeersRef.current, voiceCandidatesRef.current);
      for (const peerId of Array.from(voiceAudiosRef.current.keys())) {
        removeRemoteVoiceAudio(peerId);
      }
      if (notifyServer) {
        sendWs({ type: 'voice_state', voiceOn: false });
      }
    },
    [removeRemoteVoiceAudio, sendWs]
  );

  const toggleVoiceChat = useCallback(async () => {
    // Also unlock any blocked remote audio on user gesture
    for (const audio of voiceAudiosRef.current.values()) {
      audio.play().catch(() => {});
    }
    setAudioBlocked(false);

    // If we already acquired mic stream, just toggle mute smoothly without dropping connection!
    if (localVoiceStreamRef.current) {
      const track = localVoiceStreamRef.current.getAudioTracks()[0];
      if (track) {
        const nextEnabled = !track.enabled;
        track.enabled = nextEnabled;
        setVoiceOn(nextEnabled);
        sendWs({ type: 'voice_state', voiceOn: nextEnabled });
        onToast?.(nextEnabled ? 'Микрофон включён 🎙️' : 'Микрофон выключен 🔇');
        return;
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onToast?.('Микрофон работает только по HTTPS (открой сайт через Railway)');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localVoiceStreamRef.current = stream;
      setVoiceOn(true);
      sendWs({ type: 'voice_state', voiceOn: true });
      onToast?.('Микрофон включён 🎙️');

      for (const p of participantsRef.current) {
        if (p.id !== selfIdRef.current) {
          await negotiateVoiceWithPeer(p.id);
        }
      }
    } catch (err) {
      if (err && err.name === 'NotAllowedError') {
        onToast?.('Разреши доступ к микрофону в настройках браузера');
      } else {
        onToast?.('Не удалось включить микрофон');
      }
    }
  }, [negotiateVoiceWithPeer, onToast, sendWs]);

  const leaveRoom = useCallback(() => {
    stopScreenShare(false);
    stopVoiceChat(false);
    setRoomCode(null);
    setMedia(null);
    setHistory([]);
    setPlayback(null);
    setMessages([]);
    setParticipants([]);
    setTypingUsers([]);
    setCountdownText(null);
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  }, [stopScreenShare, stopVoiceChat]);

  const selectMedia = useCallback(
    (parsed) => {
      if (!parsed) return;
      sendWs({
        type: 'set_media',
        media: {
          type: parsed.type,
          url: parsed.url,
          videoId: parsed.videoId,
          title: parsed.title,
        },
      });
    },
    [sendWs]
  );

  const selectLocalFile = useCallback(
    (file) => {
      if (!file) return;
      setLocalObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      // Если комната уже смотрит файл, второй участник просто подключает свой,
      // не сбрасывая всех на начало
      if (media?.type !== 'local') {
        sendWs({
          type: 'set_media',
          media: { type: 'local', url: '', title: `📁 ${file.name}` },
        });
      }
      onToast?.('Файл открыт! Собеседник может выбрать этот же файл для синхронизации.');
    },
    [media?.type, onToast, sendWs]
  );

  const control = useCallback(
    (action, position, rate) => {
      sendWs({ type: 'control', action, position, rate });
    },
    [sendWs]
  );

  const requestSync = useCallback(() => {
    pingClock();
    sendWs({ type: 'request_sync' });
    onToast?.('Синхронизирую…');
  }, [onToast, pingClock, sendWs]);

  // Держим часы точными и переподключаемся после сворачивания приложения
  useEffect(() => {
    const timer = setInterval(pingClock, 10000);
    const onVisible = () => {
      if (document.hidden || !roomCodeRef.current) return;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        pingClock();
        sendWs({ type: 'request_sync' });
      } else if (wsRef.current?.readyState !== WebSocket.CONNECTING) {
        clearTimeout(reconnectTimerRef.current);
        connectWs();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connectWs, pingClock, sendWs]);

  const startCountdown = useCallback(() => {
    sendWs({ type: 'countdown_sync' });
  }, [sendWs]);

  const sendChatMessage = useCallback(
    (text, { replyTo = null, attachment = null } = {}) => {
      const clean = String(text || '').trim();
      if (!clean && !attachment) return;
      sendWs({ type: 'chat_message', text: clean, replyTo, attachment });
    },
    [sendWs]
  );

  const uploadChatFile = useCallback(
    async (file) => {
      if (!file) return null;
      if (file.size > 45 * 1024 * 1024) {
        onToast?.('Файл больше 45 МБ — выбери файл поменьше');
        return null;
      }
      try {
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name || 'media'),
          },
          body: file,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          onToast?.(err.error || 'Не удалось загрузить файл');
          return null;
        }
        return await res.json();
      } catch {
        onToast?.('Ошибка сети при загрузке файла');
        return null;
      }
    },
    [onToast]
  );

  const sendTyping = useCallback(
    (isTyping) => {
      sendWs({ type: 'typing', isTyping: Boolean(isTyping) });
    },
    [sendWs]
  );

  const sendReaction = useCallback(
    (emoji) => {
      sendWs({ type: 'reaction', emoji });
    },
    [sendWs]
  );

  useEffect(() => {
    return () => {
      clearTimeout(reconnectTimerRef.current);
      countdownTimersRef.current.forEach(clearTimeout);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  return {
    connected,
    selfId,
    roomCode,
    maxUsers,
    participants,
    media,
    history,
    playback,
    serverNow,
    messages,
    typingUsers,
    floatingReactions,
    lobbyError,
    setLobbyError,
    screenSharerId,
    screenStream,
    voiceOn,
    audioBlocked,
    localObjectUrl,
    countdownText,
    createRoom,
    joinRoom,
    leaveRoom,
    selectMedia,
    selectLocalFile,
    control,
    requestSync,
    startCountdown,
    sendChatMessage,
    uploadChatFile,
    sendTyping,
    sendReaction,
    startScreenShare,
    stopScreenShare,
    toggleVoiceChat,
    unlockRemoteAudio,
  };
}
