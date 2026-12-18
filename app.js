import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove,
  onValue,
  onDisconnect,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";
import { QUESTIONS } from "./questions.js";

// =========================================================================
// CONSTANTS & STATE
// =========================================================================
const STORAGE_SESSION = "chao_pescao_session_v1";
const STORAGE_THEME = "chao_pescao_theme_v1";
const STORAGE_SOUND = "chao_pescao_sound_v1";

const TEAM_COLORS = [
  "#0ea5e9", "#f43f5e", "#10b981", "#f59e0b", "#8b5cf6",
  "#ec4899", "#06b6d4", "#84cc16", "#f97316", "#6366f1"
];

let db = null;
let roomUnsubscribe = null;
let connectedUnsubscribe = null;
let confirmCallback = null;
let lastOutcomeCelebrated = null;
let lastNoticeSeen = 0;

const state = {
  playerId: null,
  nickname: "",
  roomCode: null,
  room: null,
  soundEnabled: localStorage.getItem(STORAGE_SOUND) !== "off",
  audioCtx: null
};

// =========================================================================
// SVG ILLUSTRATIONS (Blue Fish, Red Fish, Covered Scales, Trophy)
// =========================================================================
function svgBlueFish(size = 86) {
  return `
    <svg viewBox="0 0 120 84" width="${size}" height="${Math.round(size * 0.7)}">
      <path d="M22 42 L4 22 Q10 42 4 62 Z" fill="#0369a1"/>
      <path d="M52 14 Q68 2 76 18 Z" fill="#7dd3fc"/>
      <path d="M56 70 Q68 80 74 66 Z" fill="#0369a1"/>
      <ellipse cx="66" cy="42" rx="44" ry="28" fill="#38bdf8"/>
      <path d="M36 22 Q48 42 36 62" fill="none" stroke="#e0f2fe" stroke-width="3.5" stroke-linecap="round" opacity="0.65"/>
      <path d="M50 18 Q62 42 50 66" fill="none" stroke="#e0f2fe" stroke-width="3.5" stroke-linecap="round" opacity="0.5"/>
      <circle cx="88" cy="34" r="8.5" fill="#ffffff"/>
      <circle cx="90" cy="34" r="4.5" fill="#0f172a"/>
      <circle cx="91.8" cy="32.2" r="1.7" fill="#ffffff"/>
      <path d="M87 49 Q96 55 103 48" fill="none" stroke="#0c4a6e" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="78" cy="44" r="4" fill="#bae6fd" opacity="0.7"/>
    </svg>`;
}

function svgRedFish(size = 86) {
  return `
    <svg viewBox="0 0 120 84" width="${size}" height="${Math.round(size * 0.7)}">
      <path d="M22 42 L4 22 Q10 42 4 62 Z" fill="#b91c1c"/>
      <path d="M52 14 Q68 2 76 18 Z" fill="#fca5a5"/>
      <path d="M56 70 Q68 80 74 66 Z" fill="#b91c1c"/>
      <ellipse cx="66" cy="42" rx="44" ry="28" fill="#fb7185"/>
      <path d="M36 22 Q48 42 36 62" fill="none" stroke="#ffe4e6" stroke-width="3.5" stroke-linecap="round" opacity="0.6"/>
      <path d="M50 18 Q62 42 50 66" fill="none" stroke="#ffe4e6" stroke-width="3.5" stroke-linecap="round" opacity="0.45"/>
      <circle cx="88" cy="34" r="8" fill="#ffffff"/>
      <circle cx="90" cy="34" r="4.2" fill="#0f172a"/>
      <circle cx="91.5" cy="32.5" r="1.5" fill="#ffffff"/>
      <path d="M84 48 Q95 53 105 46" fill="none" stroke="#7f1d1d" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M80 25 L94 28" stroke="#7f1d1d" stroke-width="3" stroke-linecap="round"/>
    </svg>`;
}

function svgHiddenFish(size = 56) {
  return `
    <svg viewBox="0 0 110 72" width="${size}" height="${Math.round(size * 0.66)}">
      <path d="M22 36 L6 18 Q12 36 6 54 Z" fill="var(--blue)" opacity="0.55"/>
      <ellipse cx="62" cy="36" rx="38" ry="24" fill="var(--blue)" opacity="0.88"/>
      <text x="64" y="45" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="27" font-weight="700" fill="#ffffff">?</text>
    </svg>`;
}

function svgTrophy(size = 70) {
  return `
    <svg viewBox="0 0 80 80" width="${size}" height="${size}">
      <path d="M24 18 H56 V36 C56 46 49 52 40 52 C31 52 24 46 24 36 Z" fill="#fde047" stroke="#ffffff" stroke-width="3"/>
      <path d="M24 24 H15 C15 34 19 40 25 40" fill="none" stroke="#fde047" stroke-width="4" stroke-linecap="round"/>
      <path d="M56 24 H65 C65 34 61 40 55 40" fill="none" stroke="#fde047" stroke-width="4" stroke-linecap="round"/>
      <rect x="36" y="52" width="8" height="10" fill="#facc15"/>
      <rect x="26" y="61" width="28" height="7" rx="3.5" fill="#ffffff"/>
    </svg>`;
}

// =========================================================================
// DOM HELPERS
// =========================================================================
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg, type = "default") {
  const container = $("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type === "danger" ? "toast-danger" : type === "success" ? "toast-success" : ""}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3300);
}

function playSound(kind) {
  if (!state.soundEnabled) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!state.audioCtx) state.audioCtx = new AudioContext();
    if (state.audioCtx.state === "suspended") state.audioCtx.resume();
    const ctx = state.audioCtx;
    const now = ctx.currentTime;

    const tone = (freq, start, dur, type = "sine", vol = 0.12) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(vol, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    if (kind === "red") {
      tone(520, now, 0.11, "triangle", 0.14);
      tone(740, now + 0.08, 0.14, "triangle", 0.13);
    } else if (kind === "blue") {
      tone(380, now, 0.14, "sawtooth", 0.1);
      tone(270, now + 0.12, 0.18, "sawtooth", 0.1);
      tone(190, now + 0.25, 0.28, "sawtooth", 0.09);
    } else if (kind === "win") {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, now + i * 0.09, 0.2, "triangle", 0.13));
    } else if (kind === "click") {
      tone(460, now, 0.06, "sine", 0.08);
    }
  } catch {
    // Audio blocked silently
  }
}

function launchConfetti() {
  const canvas = $("confetti-canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#0ea5e9", "#ef4444", "#f59e0b", "#14b8a6", "#a855f7", "#fde047"];
  const pieces = Array.from({ length: 85 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 140,
    w: 7 + Math.random() * 6,
    h: 5 + Math.random() * 5,
    vy: 2.6 + Math.random() * 4.2,
    vx: (Math.random() - 0.5) * 3,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    color: colors[Math.floor(Math.random() * colors.length)]
  }));

  let frame = 0;
  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    frame++;
    if (frame < 130) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(tick);
}

// =========================================================================
// THEME & SOUND
// =========================================================================
function applyTheme() {
  const saved = localStorage.getItem(STORAGE_THEME);
  const root = document.documentElement;
  if (saved === "light" || saved === "dark") {
    root.setAttribute("data-theme", saved);
  } else {
    root.removeAttribute("data-theme");
  }
  const isDark =
    root.getAttribute("data-theme") === "dark" ||
    (!root.getAttribute("data-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);

  $("icon-theme-sun").classList.toggle("hidden", !isDark);
  $("icon-theme-moon").classList.toggle("hidden", isDark);
}

function toggleTheme() {
  const root = document.documentElement;
  const currentlyDark =
    root.getAttribute("data-theme") === "dark" ||
    (!root.getAttribute("data-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  localStorage.setItem(STORAGE_THEME, currentlyDark ? "light" : "dark");
  applyTheme();
}

function updateSoundIcons() {
  $("icon-sound-on").classList.toggle("hidden", !state.soundEnabled);
  $("icon-sound-off").classList.toggle("hidden", state.soundEnabled);
}

// =========================================================================
// UTILITIES: IDs, SHUFFLE, QUESTIONS, TEAMS, SCORING
// =========================================================================
function generateId(prefix = "p") {
  const rnd = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  return `${prefix}_${rnd}`;
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function toArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : Object.values(val);
}

function pickNextQuestion(usedMap = {}) {
  const available = QUESTIONS.filter((q) => !usedMap[String(q.id)]);
  if (available.length > 0) {
    const q = available[Math.floor(Math.random() * available.length)];
    return { question: q, deckReset: false };
  }
  // All 102 questions exhausted in this room -> fresh reshuffle
  const q = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
  return { question: q, deckReset: true };
}

function buildTeams(playersObj) {
  const players = shuffle(Object.values(playersObj || {}));
  const teams = {};
  const teamIds = [];

  if (players.length <= 10) {
    players.forEach((p, idx) => {
      const id = `t_${idx + 1}`;
      teams[id] = {
        id,
        name: p.nickname,
        memberIds: [p.id],
        memberNames: [p.nickname],
        isPair: false,
        colorIndex: idx % TEAM_COLORS.length,
        score: 0
      };
      teamIds.push(id);
    });
  } else {
    // 11 to 20 players: fixed random pairs (and 1 solo team if odd count)
    let idx = 0;
    for (let i = 0; i < players.length; i += 2) {
      const id = `t_${idx + 1}`;
      const p1 = players[i];
      const p2 = players[i + 1];
      if (p2) {
        teams[id] = {
          id,
          name: `${p1.nickname} & ${p2.nickname}`,
          memberIds: [p1.id, p2.id],
          memberNames: [p1.nickname, p2.nickname],
          isPair: true,
          colorIndex: idx % TEAM_COLORS.length,
          score: 0
        };
      } else {
        teams[id] = {
          id,
          name: p1.nickname,
          memberIds: [p1.id],
          memberNames: [p1.nickname],
          isPair: false,
          colorIndex: idx % TEAM_COLORS.length,
          score: 0
        };
      }
      teamIds.push(id);
      idx++;
    }
  }

  return { teams, teamIds };
}

function createRoundObject(teams, fisherTeamId, usedMap) {
  const nonFisherIds = Object.keys(teams).filter((tid) => tid !== fisherTeamId);
  const blueTeamId = nonFisherIds[Math.floor(Math.random() * nonFisherIds.length)];
  const { question, deckReset } = pickNextQuestion(usedMap);

  return {
    deckReset,
    round: {
      status: "active",
      fisherTeamId,
      blueTeamId,
      questionId: question.id,
      question: question.q,
      answer: question.a,
      revealedTeams: null,
      outcome: null,
      pointsAwarded: null,
      reasons: null
    }
  };
}

/**
 * Exact Chao Pescao scoring engine (Normal & Profesional + Pleno Bonus)
 */
function calculateRoundScores(teams, round, scoringMode, outcome) {
  const fisherId = round.fisherTeamId;
  const blueId = round.blueTeamId;
  const revealed = round.revealedTeams || {};
  const allTeamIds = Object.keys(teams);
  const redIds = allTeamIds.filter((tid) => tid !== fisherId && tid !== blueId);

  const revealedRedCount = redIds.filter((tid) => Boolean(revealed[tid])).length;
  const unrevealedRedCount = redIds.length - revealedRedCount;
  const blueRevealed = Boolean(revealed[blueId]);
  const totalFlipped = revealedRedCount + (blueRevealed ? 1 : 0);

  const pointsAwarded = {};
  const reasons = {};

  // 1. Fisher
  if (outcome === "busted") {
    pointsAwarded[fisherId] = 0;
    reasons[fisherId] = "Pescó al Pescado Azul antes de tiempo";
  } else if (outcome === "pleno") {
    pointsAwarded[fisherId] = redIds.length + 1;
    reasons[fisherId] = `¡Pleno! ${redIds.length} rojos + 1 punto bonus`;
  } else if (outcome === "planted") {
    pointsAwarded[fisherId] = revealedRedCount;
    reasons[fisherId] = `Se plantó con ${revealedRedCount} rojo${revealedRedCount === 1 ? "" : "s"}`;
  } else {
    pointsAwarded[fisherId] = 0;
    reasons[fisherId] = "Turno saltado";
  }

  // 2. Blue Fish
  if (outcome === "busted") {
    if (scoringMode === "pro") {
      pointsAwarded[blueId] = unrevealedRedCount;
      reasons[blueId] = `Salió con ${unrevealedRedCount} rojo${unrevealedRedCount === 1 ? "" : "s"} boca abajo`;
    } else {
      pointsAwarded[blueId] = 1;
      reasons[blueId] = "Logró que lo descubrieran antes que a todos los rojos";
    }
  } else {
    pointsAwarded[blueId] = 0;
    reasons[blueId] = "No fue descubierto antes de terminar el turno";
  }

  // 3. Red Fishes
  redIds.forEach((tid) => {
    const wasRevealed = Boolean(revealed[tid]);
    if (wasRevealed) {
      pointsAwarded[tid] = 0;
      reasons[tid] = "Mentira descubierta";
    } else if (outcome === "skipped") {
      pointsAwarded[tid] = 0;
      reasons[tid] = "Turno saltado";
    } else if (scoringMode === "pro") {
      pointsAwarded[tid] = totalFlipped;
      reasons[tid] = `Sin descubrir (${totalFlipped} pescado${totalFlipped === 1 ? "" : "s"} volteado${totalFlipped === 1 ? "" : "s"})`;
    } else {
      pointsAwarded[tid] = 1;
      reasons[tid] = "Mentira sin descubrir";
    }
  });

  return { pointsAwarded, reasons };
}

function getMyTeam(room) {
  if (!room || !room.teams || !state.playerId) return null;
  return Object.values(room.teams).find((t) => toArray(t.memberIds).includes(state.playerId)) || null;
}

function isHost(room) {
  return Boolean(room && state.playerId && room.hostId === state.playerId);
}

// =========================================================================
// SESSION PERSISTENCE & PRESENCE
// =========================================================================
function saveSession(roomCode, playerId, nickname) {
  localStorage.setItem(STORAGE_SESSION, JSON.stringify({ roomCode, playerId, nickname }));
}

function clearSession() {
  localStorage.removeItem(STORAGE_SESSION);
}

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_SESSION) || "null");
  } catch {
    return null;
  }
}

function attachPresence(roomCode, playerId) {
  if (connectedUnsubscribe) {
    connectedUnsubscribe();
    connectedUnsubscribe = null;
  }
  const connectedRef = ref(db, ".info/connected");
  const onlineRef = ref(db, `rooms/${roomCode}/players/${playerId}/online`);

  connectedUnsubscribe = onValue(connectedRef, (snap) => {
    if (snap.val() === true) {
      onDisconnect(onlineRef).set(false).catch(() => {});
      set(onlineRef, true).catch(() => {});
    }
  });
}

function detachRoomListeners() {
  if (roomUnsubscribe) {
    roomUnsubscribe();
    roomUnsubscribe = null;
  }
  if (connectedUnsubscribe) {
    connectedUnsubscribe();
    connectedUnsubscribe = null;
  }
}

// =========================================================================
// MODALS
// =========================================================================
function openConfirm({ icon = "🐟", title, body, okText = "Confirmar", okClass = "btn-primary", onConfirm }) {
  $("confirm-icon").textContent = icon;
  $("confirm-title").textContent = title;
  $("confirm-body").textContent = body;
  const okBtn = $("btn-confirm-ok");
  okBtn.textContent = okText;
  okBtn.className = `btn ${okClass}`;
  confirmCallback = onConfirm;
  $("confirm-modal").classList.remove("hidden");
}

function closeConfirm() {
  $("confirm-modal").classList.add("hidden");
  confirmCallback = null;
}

// =========================================================================
// ROOM ACTIONS (FIREBASE)
// =========================================================================
async function createRoom() {
  const nickname = $("input-nickname").value.trim();
  if (!nickname) {
    showToast("Escribe tu apodo para crear una sala.", "danger");
    $("input-nickname").focus();
    return;
  }
  if (!db) return;

  playSound("click");
  let roomCode = generateRoomCode();
  for (let tries = 0; tries < 5; tries++) {
    const existsSnap = await get(ref(db, `rooms/${roomCode}`));
    if (!existsSnap.exists()) break;
    roomCode = generateRoomCode();
  }

  const playerId = generateId("p");
  const roomData = {
    code: roomCode,
    hostId: playerId,
    phase: "lobby",
    createdAt: Date.now(),
    settings: {
      laps: 1,
      scoringMode: "normal"
    },
    usedQuestions: null,
    players: {
      [playerId]: {
        id: playerId,
        nickname,
        online: true,
        joinedAt: Date.now()
      }
    }
  };

  await set(ref(db, `rooms/${roomCode}`), roomData);
  enterRoom(roomCode, playerId, nickname);
}

async function joinRoom() {
  const nickname = $("input-nickname").value.trim();
  const roomCode = $("input-room-code").value.trim().toUpperCase();

  if (!nickname) {
    showToast("Escribe tu apodo primero.", "danger");
    $("input-nickname").focus();
    return;
  }
  if (roomCode.length < 4) {
    showToast("Ingresa el código de 4 letras de la sala.", "danger");
    $("input-room-code").focus();
    return;
  }
  if (!db) return;

  playSound("click");
  const roomSnap = await get(ref(db, `rooms/${roomCode}`));
  if (!roomSnap.exists()) {
    showToast("No se encontró ninguna sala con ese código.", "danger");
    return;
  }

  const room = roomSnap.val();
  const existingPlayers = Object.values(room.players || {});

  // Allow reconnect if same saved playerId is already inside this room
  const saved = loadSession();
  if (saved && saved.roomCode === roomCode && room.players && room.players[saved.playerId]) {
    await update(ref(db, `rooms/${roomCode}/players/${saved.playerId}`), {
      nickname,
      online: true
    });
    enterRoom(roomCode, saved.playerId, nickname);
    return;
  }

  if (room.phase !== "lobby") {
    showToast("La partida ya comenzó. Espera al siguiente juego en esta sala.", "danger");
    return;
  }
  if (existingPlayers.length >= 20) {
    showToast("La sala ya alcanzó el máximo de 20 jugadores.", "danger");
    return;
  }
  const duplicate = existingPlayers.some(
    (p) => p.nickname.toLowerCase() === nickname.toLowerCase()
  );
  if (duplicate) {
    showToast("Ya hay alguien con ese apodo en la sala. Elige otro.", "danger");
    return;
  }

  const playerId = generateId("p");
  await set(ref(db, `rooms/${roomCode}/players/${playerId}`), {
    id: playerId,
    nickname,
    online: true,
    joinedAt: Date.now()
  });

  enterRoom(roomCode, playerId, nickname);
}

function enterRoom(roomCode, playerId, nickname) {
  state.roomCode = roomCode;
  state.playerId = playerId;
  state.nickname = nickname;
  lastOutcomeCelebrated = null;
  lastNoticeSeen = Date.now();
  saveSession(roomCode, playerId, nickname);

  detachRoomListeners();
  attachPresence(roomCode, playerId);

  const roomRef = ref(db, `rooms/${roomCode}`);
  roomUnsubscribe = onValue(roomRef, (snap) => {
    if (!snap.exists()) {
      detachRoomListeners();
      clearSession();
      state.roomCode = null;
      state.room = null;
      hideSecretCard();
      closeConfirm();
      $("admin-modal").classList.add("hidden");
      showToast("La partida terminó y la sala fue eliminada.");
      render();
      return;
    }

    const room = snap.val();
    // Check if I was kicked by host
    if (!room.players || !room.players[state.playerId]) {
      detachRoomListeners();
      clearSession();
      state.roomCode = null;
      state.room = null;
      hideSecretCard();
      showToast("Fuiste retirado de la sala.", "danger");
      render();
      return;
    }

    // Show room-wide toast notices (e.g., skipped question or skipped turn)
    if (room.lastNotice && room.lastNotice.ts > lastNoticeSeen) {
      lastNoticeSeen = room.lastNotice.ts;
      showToast(room.lastNotice.text);
    }

    state.room = room;
    render();
  });
}

async function leaveRoom() {
  if (!state.roomCode || !state.playerId) return;
  const code = state.roomCode;
  const pid = state.playerId;
  detachRoomListeners();
  clearSession();
  state.roomCode = null;
  state.room = null;
  hideSecretCard();
  try {
    await remove(ref(db, `rooms/${code}/players/${pid}`));
  } catch {
    // Ignore if room already gone
  }
  render();
}

async function deleteRoomForever() {
  if (!state.roomCode) return;
  const code = state.roomCode;
  $("admin-modal").classList.add("hidden");
  closeConfirm();
  await remove(ref(db, `rooms/${code}`));
}

async function updateSetting(patch) {
  if (!state.roomCode || !isHost(state.room)) return;
  await update(ref(db, `rooms/${state.roomCode}/settings`), patch);
}

async function kickPlayer(targetId) {
  if (!state.roomCode || !isHost(state.room) || targetId === state.playerId) return;
  await remove(ref(db, `rooms/${state.roomCode}/players/${targetId}`));
}

async function startGame() {
  const room = state.room;
  if (!room || !isHost(room)) return;
  const playerCount = Object.keys(room.players || {}).length;
  if (playerCount < 4 || playerCount > 20) {
    showToast("Se necesitan entre 4 y 20 jugadores para iniciar.", "danger");
    return;
  }

  playSound("click");
  const { teams, teamIds } = buildTeams(room.players);
  const laps = (room.settings && room.settings.laps) || 1;
  const turnOrder = [];
  for (let l = 0; l < laps; l++) {
    turnOrder.push(...teamIds);
  }

  const existingUsed = { ...(room.usedQuestions || {}) };
  const { round, deckReset } = createRoundObject(teams, turnOrder[0], existingUsed);
  const nextUsed = deckReset ? {} : existingUsed;
  nextUsed[String(round.questionId)] = "played";

  await update(ref(db, `rooms/${state.roomCode}`), {
    phase: "playing",
    teams,
    turnOrder,
    currentTurnIndex: 0,
    round,
    usedQuestions: nextUsed,
    lastNotice: deckReset
      ? { text: "🃏 Se usaron todas las preguntas: mazo mezclado de nuevo.", ts: Date.now() }
      : playerCount > 10
        ? { text: "👥 ¡Parejas fijas formadas al azar para toda la partida!", ts: Date.now() }
        : null
  });
}

async function revealFishTeam(targetTeamId) {
  if (!state.roomCode) return;
  const roomRef = ref(db, `rooms/${state.roomCode}`);

  const result = await runTransaction(roomRef, (room) => {
    if (!room || room.phase !== "playing" || !room.round || room.round.status !== "active") {
      return; // Abort transaction
    }
    const revealed = room.round.revealedTeams || {};
    if (revealed[targetTeamId] || targetTeamId === room.round.fisherTeamId) {
      return; // Already flipped
    }

    const isBlue = targetTeamId === room.round.blueTeamId;
    const nextOrder = Object.keys(revealed).length + 1;
    revealed[targetTeamId] = { role: isBlue ? "blue" : "red", order: nextOrder };
    room.round.revealedTeams = revealed;

    const allTeamIds = Object.keys(room.teams || {});
    const redIds = allTeamIds.filter(
      (tid) => tid !== room.round.fisherTeamId && tid !== room.round.blueTeamId
    );
    const revealedReds = redIds.filter((tid) => Boolean(revealed[tid])).length;

    let outcome = null;
    if (isBlue && revealedReds < redIds.length) {
      outcome = "busted";
    } else if (!isBlue && revealedReds === redIds.length) {
      outcome = "pleno";
    }

    if (outcome) {
      const scoringMode = (room.settings && room.settings.scoringMode) || "normal";
      const { pointsAwarded, reasons } = calculateRoundScores(room.teams, room.round, scoringMode, outcome);
      Object.entries(pointsAwarded).forEach(([tid, pts]) => {
        if (room.teams[tid]) {
          room.teams[tid].score = (room.teams[tid].score || 0) + pts;
        }
      });
      room.round.status = "done";
      room.round.outcome = outcome;
      room.round.pointsAwarded = pointsAwarded;
      room.round.reasons = reasons;
      room.phase = "round_result";
    }

    return room;
  });

  if (result.committed) {
    const after = result.snapshot.val();
    const flipped = after?.round?.revealedTeams?.[targetTeamId];
    if (flipped?.role === "blue") playSound("blue");
    else if (after?.round?.outcome === "pleno") playSound("win");
    else playSound("red");
  }
}

async function plantFisher() {
  if (!state.roomCode) return;
  const roomRef = ref(db, `rooms/${state.roomCode}`);

  const result = await runTransaction(roomRef, (room) => {
    if (!room || room.phase !== "playing" || !room.round || room.round.status !== "active") {
      return;
    }
    const revealed = room.round.revealedTeams || {};
    if (Object.keys(revealed).length < 1) return;

    const scoringMode = (room.settings && room.settings.scoringMode) || "normal";
    const { pointsAwarded, reasons } = calculateRoundScores(room.teams, room.round, scoringMode, "planted");
    Object.entries(pointsAwarded).forEach(([tid, pts]) => {
      if (room.teams[tid]) {
        room.teams[tid].score = (room.teams[tid].score || 0) + pts;
      }
    });
    room.round.status = "done";
    room.round.outcome = "planted";
    room.round.pointsAwarded = pointsAwarded;
    room.round.reasons = reasons;
    room.phase = "round_result";
    return room;
  });

  if (result.committed) playSound("win");
}

async function advanceNextRound() {
  if (!state.roomCode || !isHost(state.room)) return;
  const roomRef = ref(db, `rooms/${state.roomCode}`);

  await runTransaction(roomRef, (room) => {
    if (!room || room.phase !== "round_result") return;
    const turnOrder = toArray(room.turnOrder);
    const nextIdx = (room.currentTurnIndex || 0) + 1;

    if (nextIdx >= turnOrder.length) {
      room.phase = "finished";
      room.finishedAt = Date.now();
      return room;
    }

    const usedMap = { ...(room.usedQuestions || {}) };
    const { round, deckReset } = createRoundObject(room.teams, turnOrder[nextIdx], usedMap);
    const nextUsed = deckReset ? {} : usedMap;
    nextUsed[String(round.questionId)] = "played";

    room.currentTurnIndex = nextIdx;
    room.round = round;
    room.usedQuestions = nextUsed;
    room.phase = "playing";
    if (deckReset) {
      room.lastNotice = { text: "🃏 Mazo completado: se mezclaron de nuevo todas las preguntas.", ts: Date.now() };
    }
    return room;
  });
  playSound("click");
}

async function adminSkipQuestion() {
  if (!state.roomCode || !isHost(state.room)) return;
  $("admin-modal").classList.add("hidden");
  const roomRef = ref(db, `rooms/${state.roomCode}`);

  await runTransaction(roomRef, (room) => {
    if (!room || room.phase !== "playing" || !room.round) return;

    const usedMap = { ...(room.usedQuestions || {}) };
    if (room.round.questionId) {
      usedMap[String(room.round.questionId)] = "skipped";
    }

    const { question, deckReset } = pickNextQuestion(usedMap);
    const nextUsed = deckReset ? {} : usedMap;
    nextUsed[String(question.id)] = "played";

    const hadRevealed = Object.keys(room.round.revealedTeams || {}).length > 0;
    let nextBlue = room.round.blueTeamId;
    if (hadRevealed) {
      const candidates = Object.keys(room.teams || {}).filter((tid) => tid !== room.round.fisherTeamId);
      nextBlue = candidates[Math.floor(Math.random() * candidates.length)];
    }

    room.usedQuestions = nextUsed;
    room.round.questionId = question.id;
    room.round.question = question.q;
    room.round.answer = question.a;
    room.round.blueTeamId = nextBlue;
    room.round.revealedTeams = null;
    room.lastNotice = {
      text: hadRevealed
        ? "🔀 Pregunta saltada y pescados repartidos de nuevo."
        : "🔀 Pregunta saltada: nueva pregunta cargada.",
      ts: Date.now()
    };
    return room;
  });
  playSound("click");
}

async function adminSkipTurn() {
  if (!state.roomCode || !isHost(state.room)) return;
  $("admin-modal").classList.add("hidden");
  const roomRef = ref(db, `rooms/${state.roomCode}`);

  await runTransaction(roomRef, (room) => {
    if (!room || (room.phase !== "playing" && room.phase !== "round_result")) return;

    const usedMap = { ...(room.usedQuestions || {}) };
    if (room.round && room.round.questionId) {
      usedMap[String(room.round.questionId)] = "skipped";
    }

    const turnOrder = toArray(room.turnOrder);
    const nextIdx = (room.currentTurnIndex || 0) + 1;

    if (nextIdx >= turnOrder.length) {
      room.usedQuestions = usedMap;
      room.phase = "finished";
      room.lastNotice = { text: "⏭️ Último turno saltado. ¡Fin de la partida!", ts: Date.now() };
      return room;
    }

    const { round, deckReset } = createRoundObject(room.teams, turnOrder[nextIdx], usedMap);
    const nextUsed = deckReset ? {} : usedMap;
    nextUsed[String(round.questionId)] = "played";

    room.usedQuestions = nextUsed;
    room.currentTurnIndex = nextIdx;
    room.round = round;
    room.phase = "playing";
    room.lastNotice = {
      text: `⏭️ Turno saltado. Nuevo pescador: ${room.teams[turnOrder[nextIdx]].name}`,
      ts: Date.now()
    };
    return room;
  });
  playSound("click");
}

async function startNewGameSameRoom() {
  if (!state.roomCode || !isHost(state.room)) return;
  playSound("click");
  // Preserves players, settings, and ALL usedQuestions (played + skipped)!
  await update(ref(db, `rooms/${state.roomCode}`), {
    phase: "lobby",
    teams: null,
    turnOrder: null,
    round: null,
    currentTurnIndex: 0,
    finishedAt: null,
    lastNotice: {
      text: "🔄 ¡Nuevo juego en la misma sala! No se repetirán las preguntas anteriores.",
      ts: Date.now()
    }
  });
}

// =========================================================================
// HOLD-TO-REVEAL INTERACTION (Touch & Mouse Safe)
// =========================================================================
function showSecretCard() {
  const card = $("hold-card");
  if (!card) return;
  card.classList.add("revealing");
}

function hideSecretCard() {
  const card = $("hold-card");
  if (!card) return;
  card.classList.remove("revealing");
}

function setupHoldCard() {
  const card = $("hold-card");

  card.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (card.setPointerCapture) {
      try { card.setPointerCapture(e.pointerId); } catch {}
    }
    showSecretCard();
  });

  ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"].forEach((ev) => {
    card.addEventListener(ev, hideSecretCard);
  });

  card.addEventListener("contextmenu", (e) => e.preventDefault());

  // Keyboard accessibility (hold Space/Enter)
  card.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      showSecretCard();
    }
  });
  card.addEventListener("keyup", hideSecretCard);

  window.addEventListener("blur", hideSecretCard);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hideSecretCard();
  });
}

// =========================================================================
// RENDERERS
// =========================================================================
function setActiveView(viewId) {
  ["view-home", "view-lobby", "view-playing", "view-round-result", "view-finished"].forEach((id) => {
    $(id).classList.toggle("hidden", id !== viewId);
  });
}

function render() {
  const room = state.room;
  const inRoom = Boolean(room && state.roomCode);

  $("topbar-room-pill").classList.toggle("hidden", !inRoom);
  if (inRoom) $("topbar-room-code").textContent = state.roomCode;

  const showAdminGear = inRoom && isHost(room) && (room.phase === "playing" || room.phase === "round_result");
  $("btn-admin-panel").classList.toggle("hidden", !showAdminGear);

  if (!inRoom) {
    setActiveView("view-home");
    return;
  }

  if (room.phase === "lobby") {
    setActiveView("view-lobby");
    renderLobby(room);
  } else if (room.phase === "playing") {
    setActiveView("view-playing");
    renderPlaying(room);
  } else if (room.phase === "round_result") {
    hideSecretCard();
    setActiveView("view-round-result");
    renderRoundResult(room);
  } else if (room.phase === "finished") {
    hideSecretCard();
    setActiveView("view-finished");
    renderFinished(room);
  }
}

function renderLobby(room) {
  const players = Object.values(room.players || {}).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  const count = players.length;
  const host = isHost(room);
  const usedCount = Object.keys(room.usedQuestions || {}).length;
  const remaining = Math.max(0, QUESTIONS.length - usedCount);

  $("lobby-room-code").textContent = state.roomCode;
  $("lobby-deck-pill").textContent = `🃏 ${remaining} / ${QUESTIONS.length} preguntas`;
  $("lobby-player-count").textContent = `${count} / 20`;

  const banner = $("lobby-mode-banner");
  if (count < 4) {
    banner.className = "info-pill";
    banner.textContent = `Faltan ${4 - count} jugador${4 - count === 1 ? "" : "es"} para llegar al mínimo de 4.`;
  } else if (count <= 10) {
    banner.className = "info-pill";
    banner.textContent =
      count <= 5
        ? `✅ ${count} jugadores (individual). Consejo: con 4–5 jugadores suele quedar genial a 2 vueltas.`
        : `✅ ${count} jugadores en modo individual (1 pescador y ${count - 1} pescados).`;
  } else {
    const pairs = Math.floor(count / 2);
    const solo = count % 2;
    banner.className = "info-pill pairs-active";
    banner.textContent = `👥 ¡Modo parejas activo! Se formarán ${pairs} parejas fijas${solo ? " + 1 jugador individual" : ""} (${pairs + solo} equipos).`;
  }

  const list = $("lobby-players-list");
  list.innerHTML = players
    .map((p) => {
      const isMe = p.id === state.playerId;
      const isRoomHost = p.id === room.hostId;
      const kickHtml =
        host && !isMe
          ? `<button type="button" class="kick-btn" data-kick="${p.id}" title="Expulsar">✕</button>`
          : "";
      return `
        <li class="player-chip ${isMe ? "is-me" : ""}">
          <div class="player-chip-left">
            <span class="status-dot ${p.online === false ? "offline" : ""}"></span>
            <span class="player-name">${isRoomHost ? "👑 " : ""}${escapeHtml(p.nickname)}</span>
          </div>
          ${kickHtml}
        </li>`;
    })
    .join("");

  list.querySelectorAll("[data-kick]").forEach((btn) => {
    btn.addEventListener("click", () => kickPlayer(btn.dataset.kick));
  });

  // Settings
  const laps = (room.settings && room.settings.laps) || 1;
  const scoringMode = (room.settings && room.settings.scoringMode) || "normal";

  $("lobby-laps-hint").textContent = `Todos serán pescador ${laps} ${laps === 1 ? "vez" : "veces"}`;
  $("seg-laps").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.laps) === laps);
    btn.disabled = !host;
  });

  $("seg-scoring").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === scoringMode);
    btn.disabled = !host;
  });

  $("scoring-mode-desc").textContent =
    scoringMode === "pro"
      ? "Profesional: Rojos sin descubrir ganan +1 por cada pescado volteado. Azul (si sale antes) gana +1 por cada Rojo oculto."
      : "Normal: Pescado Azul gana +1 si sale antes que todos los Rojos. Rojos sin descubrir ganan +1.";

  $("lobby-admin-actions").classList.toggle("hidden", !host);
  $("lobby-guest-actions").classList.toggle("hidden", host);

  if (host) {
    $("btn-start-game").disabled = count < 4 || count > 20;
  } else {
    const hostPlayer = room.players && room.players[room.hostId];
    $("lobby-waiting-text").textContent = `Esperando a que ${hostPlayer ? hostPlayer.nickname : "el administrador"} inicie la partida...`;
  }
}

function renderPlaying(room) {
  const round = room.round;
  const teams = room.teams || {};
  const turnOrder = toArray(room.turnOrder);
  const teamCount = Object.keys(teams).length;
  const laps = (room.settings && room.settings.laps) || 1;
  const scoringMode = (room.settings && room.settings.scoringMode) || "normal";
  const currentLap = Math.floor((room.currentTurnIndex || 0) / Math.max(1, teamCount)) + 1;

  const fisherTeam = teams[round.fisherTeamId];
  const myTeam = getMyTeam(room);
  const amFisher = Boolean(myTeam && myTeam.id === round.fisherTeamId);
  const amBlue = Boolean(myTeam && myTeam.id === round.blueTeamId);

  // Top Question Panel
  $("play-round-badge").textContent = `Vuelta ${currentLap}/${laps} · Ronda ${(room.currentTurnIndex || 0) + 1}/${turnOrder.length}`;
  $("play-scoring-badge").textContent = scoringMode === "pro" ? "Profesional" : "Normal";
  $("play-fisher-name").textContent = fisherTeam ? fisherTeam.name : "---";
  $("play-question-text").textContent = round.question;

  // Show Team Partner Bar when playing in pairs (>10 players)
  const hasAnyPairs = Object.values(teams).some((t) => t.isPair);
  const teamBar = $("play-my-team-bar");
  if (hasAnyPairs && myTeam) {
    teamBar.classList.remove("hidden");
    $("play-my-team-dot").style.background = TEAM_COLORS[myTeam.colorIndex % TEAM_COLORS.length];
    $("play-my-team-label").textContent = myTeam.isPair
      ? `Tu pareja fija: ${myTeam.name}`
      : `Juegas individual: ${myTeam.name}`;
  } else {
    teamBar.classList.add("hidden");
  }

  const revealed = round.revealedTeams || {};
  const otherTeams = Object.values(teams).filter((t) => t.id !== round.fisherTeamId);
  const totalReds = otherTeams.length - 1;
  const revealedReds = otherTeams.filter((t) => t.id !== round.blueTeamId && revealed[t.id]).length;
  const redsLeft = Math.max(0, totalReds - revealedReds);

  $("fisher-zone").classList.toggle("hidden", !amFisher);
  $("fish-zone").classList.toggle("hidden", amFisher);

  if (amFisher) {
    hideSecretCard();
    $("fisher-points-live").textContent = String(revealedReds);
    $("fisher-reds-left").textContent = String(redsLeft);

    const plantBtn = $("btn-plant");
    plantBtn.disabled = revealedReds < 1;
    plantBtn.textContent =
      revealedReds < 1
        ? "🛑 Plantarse (voltea al menos 1 rojo)"
        : `🛑 Plantarse y asegurar +${revealedReds} pt${revealedReds === 1 ? "" : "s"}`;

    const grid = $("fisher-fish-grid");
    grid.innerHTML = otherTeams
      .map((team) => {
        const rev = revealed[team.id];
        const isFlipped = Boolean(rev);
        const roleClass = rev?.role === "blue" ? "is-blue" : "is-red";
        const backSvg = rev?.role === "blue" ? svgBlueFish(66) : svgRedFish(66);
        const backTag = rev?.role === "blue" ? "¡CHAO PESCAO!" : "MENTIRA +1";

        return `
          <button
            type="button"
            class="fish-card ${isFlipped ? "flipped" : ""}"
            data-team-id="${team.id}"
            ${isFlipped ? "disabled" : ""}
          >
            <div class="fish-card-inner">
              <div class="fish-face fish-face-front">
                ${svgHiddenFish(56)}
                <div class="fish-card-name">${escapeHtml(team.name)}</div>
                <span class="fish-card-tap-hint">Toca para voltear</span>
              </div>
              <div class="fish-face fish-face-back ${roleClass}">
                ${backSvg}
                <div class="fish-card-name">${escapeHtml(team.name)}</div>
                <span class="fish-card-tag">${backTag}</span>
              </div>
            </div>
          </button>`;
      })
      .join("");

    grid.querySelectorAll(".fish-card:not([disabled])").forEach((cardBtn) => {
      cardBtn.addEventListener("click", () => {
        const tid = cardBtn.dataset.teamId;
        const target = teams[tid];
        if (!target) return;
        playSound("click");
        openConfirm({
          icon: "🎣",
          title: `¿Voltear a ${target.name}?`,
          body: "Si es Pescado Rojo sumas +1 punto. Si es el Pescado Azul pierdes los puntos de este turno.",
          okText: "¡Voltear pescado!",
          okClass: "btn-primary",
          onConfirm: () => revealFishTeam(tid)
        });
      });
    });
  } else {
    // Update Hold-to-Reveal Card IN PLACE so active finger hold is NEVER interrupted!
    const holdCard = $("hold-card");
    holdCard.classList.toggle("role-blue", amBlue);
    holdCard.classList.toggle("role-red", !amBlue);

    $("secret-fish-svg").innerHTML = amBlue ? svgBlueFish(92) : svgRedFish(92);
    $("secret-role-badge").textContent = amBlue ? "PESCADO AZUL" : "PESCADO ROJO";
    $("secret-role-instruction").textContent = amBlue
      ? "¡Di la RESPUESTA REAL exacta e intenta sonar sospechoso!"
      : "¡Inventa una mentira convincente! (No digas la respuesta real)";
    $("secret-answer-text").textContent = round.answer;

    const myRevealed = myTeam && revealed[myTeam.id];
    const statusPill = $("fish-my-status-pill");
    if (myRevealed) {
      statusPill.className = amBlue ? "chip chip-blue" : "chip chip-red";
      statusPill.textContent = "👀 ¡El pescador te volteó!";
    } else {
      statusPill.className = "chip chip-teal";
      statusPill.textContent = "🔒 Tu pescado sigue oculto";
    }

    $("fish-live-streak").textContent = `🎣 Pescador: ${revealedReds} pt${revealedReds === 1 ? "" : "s"}`;
    $("fish-mesa-counter").textContent = `${Object.keys(revealed).length} / ${otherTeams.length} volteados`;

    $("fish-table-status").innerHTML = otherTeams
      .map((t) => {
        const rev = revealed[t.id];
        const cls = rev ? (rev.role === "blue" ? "rev-blue" : "rev-red") : "";
        const ico = rev ? (rev.role === "blue" ? "💙" : "❤️") : "🐟";
        return `<span class="mini-fish-chip ${cls}">${ico} ${escapeHtml(t.name)}</span>`;
      })
      .join("");
  }

  // Update Admin Modal Deck Info
  const usedCount = Object.keys(room.usedQuestions || {}).length;
  $("admin-deck-info").textContent = `Preguntas usadas/saltadas en esta sala: ${usedCount} / ${QUESTIONS.length}`;
}

function renderRoundResult(room) {
  const round = room.round;
  const teams = room.teams || {};
  const outcome = round.outcome || "planted";
  const fisherTeam = teams[round.fisherTeamId];
  const blueTeam = teams[round.blueTeamId];
  const turnOrder = toArray(room.turnOrder);
  const isLastTurn = (room.currentTurnIndex || 0) + 1 >= turnOrder.length;

  const celebrateKey = `${room.currentTurnIndex}_${outcome}`;
  if (lastOutcomeCelebrated !== celebrateKey) {
    lastOutcomeCelebrated = celebrateKey;
    if (outcome === "pleno") launchConfetti();
  }

  const hero = $("result-hero");
  hero.className = `result-hero outcome-${outcome}`;

  if (outcome === "pleno") {
    $("result-hero-svg").innerHTML = svgTrophy(72);
    $("result-hero-title").textContent = "¡PLENO PERFECTO! +1 Bonus";
    $("result-hero-subtitle").textContent = `${fisherTeam.name} descubrió todos los pescados rojos sin tocar al azul.`;
  } else if (outcome === "busted") {
    $("result-hero-svg").innerHTML = svgBlueFish(90);
    $("result-hero-title").textContent = "¡CHAO PESCAO!";
    $("result-hero-subtitle").textContent = `${fisherTeam.name} volteó al Pescado Azul y perdió sus puntos del turno.`;
  } else if (outcome === "planted") {
    $("result-hero-svg").innerHTML = svgRedFish(84);
    $("result-hero-title").textContent = "¡El Pescador se plantó!";
    $("result-hero-subtitle").textContent = `${fisherTeam.name} aseguró sus puntos antes de arriesgarse de más.`;
  } else {
    $("result-hero-svg").innerHTML = "";
    $("result-hero-title").textContent = "Turno saltado";
    $("result-hero-subtitle").textContent = "El administrador saltó este turno.";
  }

  $("result-question").textContent = round.question;
  $("result-answer").textContent = round.answer;
  $("result-blue-team").textContent = blueTeam ? blueTeam.name : "---";

  // Points breakdown
  const ptsMap = round.pointsAwarded || {};
  const reasonsMap = round.reasons || {};
  const orderedIds = [
    round.fisherTeamId,
    round.blueTeamId,
    ...Object.keys(teams).filter((id) => id !== round.fisherTeamId && id !== round.blueTeamId)
  ];

  $("result-points-list").innerHTML = orderedIds
    .filter((tid) => teams[tid])
    .map((tid) => {
      const t = teams[tid];
      const delta = ptsMap[tid] || 0;
      const reason = reasonsMap[tid] || "";
      const icon = tid === round.fisherTeamId ? "🎣" : tid === round.blueTeamId ? "💙" : "❤️";
      return `
        <li class="point-row">
          <div class="point-left">
            <span class="point-role-icon">${icon}</span>
            <div>
              <div class="point-name">${escapeHtml(t.name)}</div>
              <div class="point-reason">${escapeHtml(reason)}</div>
            </div>
          </div>
          <span class="point-delta ${delta > 0 ? "pos" : "zero"}">${delta > 0 ? `+${delta}` : "0"}</span>
        </li>`;
    })
    .join("");

  renderScoreboardList($("result-scoreboard"), teams);

  const host = isHost(room);
  $("result-admin-actions").classList.toggle("hidden", !host);
  $("result-guest-wait").classList.toggle("hidden", host);

  if (host) {
    $("btn-next-round").textContent = isLastTurn ? "🏆 Ver Podio Final" : "➡️ Siguiente ronda";
  } else {
    const hostPlayer = room.players && room.players[room.hostId];
    $("result-waiting-text").textContent = `Esperando a ${hostPlayer ? hostPlayer.nickname : "el administrador"} para continuar...`;
  }
}

function renderScoreboardList(containerEl, teams) {
  const sorted = Object.values(teams || {}).sort((a, b) => (b.score || 0) - (a.score || 0));
  containerEl.innerHTML = sorted
    .map((t, idx) => {
      const rankClass = idx < 3 ? `rank-${idx + 1}` : "";
      const myTeam = getMyTeam(state.room);
      const isMine = myTeam && myTeam.id === t.id;
      return `
        <li class="score-row" ${isMine ? 'style="border-color: var(--blue);"' : ""}>
          <div class="score-left">
            <span class="rank-badge ${rankClass}">${idx + 1}</span>
            <div class="score-name">${escapeHtml(t.name)}${isMine ? " (Tú)" : ""}</div>
          </div>
          <span class="score-total">${t.score || 0} pts</span>
        </li>`;
    })
    .join("");
}

function renderFinished(room) {
  const teams = room.teams || {};
  const sorted = Object.values(teams).sort((a, b) => (b.score || 0) - (a.score || 0));
  const usedCount = Object.keys(room.usedQuestions || {}).length;

  if (lastOutcomeCelebrated !== "finished_" + (room.finishedAt || 0)) {
    lastOutcomeCelebrated = "finished_" + (room.finishedAt || 0);
    launchConfetti();
    playSound("win");
  }

  // Visual 2nd - 1st - 3rd podium order
  const podiumOrder = [
    sorted[1] ? { team: sorted[1], place: 2, medal: "🥈" } : null,
    sorted[0] ? { team: sorted[0], place: 1, medal: "🥇" } : null,
    sorted[2] ? { team: sorted[2], place: 3, medal: "🥉" } : null
  ].filter(Boolean);

  $("podium-stage").innerHTML = podiumOrder
    .map(
      ({ team, place, medal }) => `
        <div class="podium-col">
          <div class="podium-medal">${medal}</div>
          <div class="podium-name">${escapeHtml(team.name)}</div>
          <div class="podium-bar place-${place}">
            <span>${team.score || 0}</span>
            <span style="font-size: 0.72rem; opacity: 0.9;">pts</span>
          </div>
        </div>`
    )
    .join("");

  $("finished-deck-pill").textContent = `🃏 ${usedCount} / ${QUESTIONS.length} usadas`;
  renderScoreboardList($("final-scoreboard"), teams);

  const host = isHost(room);
  $("finished-admin-actions").classList.toggle("hidden", !host);
  $("finished-guest-actions").classList.toggle("hidden", host);

  if (!host) {
    const hostPlayer = room.players && room.players[room.hostId];
    $("finished-waiting-text").textContent = `Esperando a que ${hostPlayer ? hostPlayer.nickname : "el administrador"} inicie un nuevo juego o cierre la sala...`;
  }
}

// =========================================================================
// BOOTSTRAP & EVENT WIRING
// =========================================================================
async function tryAutoReconnect() {
  const saved = loadSession();
  if (!saved || !saved.roomCode || !saved.playerId || !db) return;

  $("reconnect-banner").classList.remove("hidden");
  try {
    const snap = await get(ref(db, `rooms/${saved.roomCode}`));
    if (snap.exists()) {
      const room = snap.val();
      if (room.players && room.players[saved.playerId]) {
        $("input-nickname").value = saved.nickname || "";
        enterRoom(saved.roomCode, saved.playerId, saved.nickname || room.players[saved.playerId].nickname);
        showToast(`Reconectado a la sala ${saved.roomCode}`, "success");
        $("reconnect-banner").classList.add("hidden");
        return;
      }
    }
    clearSession();
  } catch {
    // Ignore network glitch
  }
  $("reconnect-banner").classList.add("hidden");
}

function wireEvents() {
  // Theme & Sound & Rules
  $("btn-theme").addEventListener("click", toggleTheme);
  $("btn-sound").addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    localStorage.setItem(STORAGE_SOUND, state.soundEnabled ? "on" : "off");
    updateSoundIcons();
    if (state.soundEnabled) playSound("click");
  });

  $("btn-rules").addEventListener("click", () => $("rules-modal").classList.remove("hidden"));
  $("btn-close-rules").addEventListener("click", () => $("rules-modal").classList.add("hidden"));
  $("rules-modal").addEventListener("click", (e) => {
    if (e.target === $("rules-modal")) $("rules-modal").classList.add("hidden");
  });

  // Confirm modal
  $("btn-confirm-cancel").addEventListener("click", closeConfirm);
  $("btn-confirm-ok").addEventListener("click", () => {
    const fn = confirmCallback;
    closeConfirm();
    if (fn) fn();
  });

  // Admin modal
  $("btn-admin-panel").addEventListener("click", () => $("admin-modal").classList.remove("hidden"));
  $("btn-close-admin").addEventListener("click", () => $("admin-modal").classList.add("hidden"));
  $("admin-modal").addEventListener("click", (e) => {
    if (e.target === $("admin-modal")) $("admin-modal").classList.add("hidden");
  });

  $("btn-admin-skip-question").addEventListener("click", () => {
    openConfirm({
      icon: "🔀",
      title: "¿Saltar pregunta actual?",
      body: "La pregunta quedará marcada como usada/saltada y se cargará una nueva. Si ya había pescados volteados, se volverán a repartir los roles.",
      okText: "Sí, cambiar pregunta",
      okClass: "btn-secondary",
      onConfirm: adminSkipQuestion
    });
  });

  $("btn-admin-skip-turn").addEventListener("click", () => {
    openConfirm({
      icon: "⏭️",
      title: "¿Saltar turno actual?",
      body: "No se sumarán puntos en esta ronda y pasará al siguiente pescador.",
      okText: "Saltar turno",
      okClass: "btn-amber",
      onConfirm: adminSkipTurn
    });
  });

  const confirmDeleteRoom = () =>
    openConfirm({
      icon: "🗑️",
      title: "¿Terminar partida y borrar sala?",
      body: "Se cerrará la sala para todos y se eliminarán todos sus datos de Firebase para no ocupar memoria.",
      okText: "Sí, borrar sala",
      okClass: "btn-danger",
      onConfirm: deleteRoomForever
    });

  $("btn-admin-delete-room").addEventListener("click", confirmDeleteRoom);
  $("btn-lobby-delete-room").addEventListener("click", confirmDeleteRoom);
  $("btn-end-delete-room").addEventListener("click", confirmDeleteRoom);

  // Home actions
  $("btn-create-room").addEventListener("click", createRoom);
  $("btn-join-room").addEventListener("click", joinRoom);
  $("input-room-code").addEventListener("input", (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  });
  $("input-room-code").addEventListener("keydown", (e) => {
    if (e.key === "Enter") joinRoom();
  });

  // Copy room code & share link
  const copyCode = async () => {
    if (!state.roomCode) return;
    try {
      await navigator.clipboard.writeText(state.roomCode);
      showToast(`Código ${state.roomCode} copiado`, "success");
    } catch {
      showToast(`Código de sala: ${state.roomCode}`);
    }
  };
  $("topbar-room-pill").addEventListener("click", copyCode);
  $("btn-copy-code").addEventListener("click", copyCode);
  $("btn-copy-link").addEventListener("click", async () => {
    if (!state.roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?sala=${state.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Enlace de invitación copiado", "success");
    } catch {
      showToast(url);
    }
  });

  // Lobby settings & start
  $("seg-laps").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => updateSetting({ laps: Number(btn.dataset.laps) }));
  });
  $("seg-scoring").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => updateSetting({ scoringMode: btn.dataset.mode }));
  });
  $("btn-start-game").addEventListener("click", startGame);
  $("btn-leave-room").addEventListener("click", leaveRoom);
  $("btn-finished-leave").addEventListener("click", leaveRoom);

  // Playing & Round Result & Finished
  $("btn-plant").addEventListener("click", () => {
    openConfirm({
      icon: "🛑",
      title: "¿Plantarte ahora?",
      body: "Guardarás los puntos de los pescados rojos que ya descubriste y terminará tu turno.",
      okText: "¡Me planto!",
      okClass: "btn-amber",
      onConfirm: plantFisher
    });
  });
  $("btn-next-round").addEventListener("click", advanceNextRound);
  $("btn-new-game-same-room").addEventListener("click", startNewGameSameRoom);

  // Hold card
  setupHoldCard();
}

function init() {
  applyTheme();
  updateSoundIcons();
  wireEvents();

  // Auto-fill room code if opened via ?sala=XXXX link
  const params = new URLSearchParams(window.location.search);
  const invitedRoom = (params.get("sala") || "").trim().toUpperCase();
  if (invitedRoom) {
    $("input-room-code").value = invitedRoom;
  }

  if (!isFirebaseConfigured()) {
    $("firebase-warning").classList.remove("hidden");
    $("btn-create-room").disabled = true;
    $("btn-join-room").disabled = true;
    return;
  }

  const app = initializeApp(firebaseConfig);
  db = getDatabase(app);
  tryAutoReconnect();
}

init();