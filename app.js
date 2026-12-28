import { loadMasqueradeData, validateDeck } from './engine.js';

// Đổi thành false khi xuất bản cộng đồng để ẩn hoàn toàn Scene #3 Debug
const DEBUG_ENABLED = true;

const PLAYTIME_KEY = 'masquerade_playtime_v1';
const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const state = {
  data: null,
  orderedChars: [],
  selectedIds: new Set(),
  customManual: false,
  mode: 'random', // 'random' | 'explore'
  playtime: loadPlaytime(),
  lastDebugLog: null,
  currentDeckIds: [],
  isDrawing: false
};

function refundPlaytime(ids) {
  if (!ids?.length) return;
  for (const id of ids) {
    const next = Number(state.playtime[id] || 0) - 1;
    if (next > 0) state.playtime[id] = next;
    else delete state.playtime[id];
  }
  savePlaytime();
}

function recordPlaytime(deck) {
  if (state.mode !== 'explore') return;
  for (const char of deck) {
    state.playtime[char.id] = Number(state.playtime[char.id] || 0) + 1;
  }
  savePlaytime();
}

function renderMatchScene(result, { refundPrevious = false } = {}) {
  const statusEl = document.getElementById('match-status');
  const metaEl = document.getElementById('match-meta');
  const cardsEl = document.getElementById('match-cards');
  const errEl = document.getElementById('match-error');

  if (refundPrevious && state.mode === 'explore') {
    refundPlaytime(state.currentDeckIds);
  }

  const modeLabel = state.mode === 'explore' ? 'Khám phá' : 'Ngẫu nhiên';
  if (statusEl) {
    statusEl.textContent = `Pool: ${state.selectedIds.size} lá · Chế độ: ${modeLabel}`;
  }
  if (metaEl) metaEl.innerHTML = '';
  if (cardsEl) cardsEl.innerHTML = '';
  if (errEl) errEl.textContent = '';

  if (!result.success) {
    state.currentDeckIds = [];
    if (errEl) errEl.textContent = result.error;
    return;
  }

  recordPlaytime(result.deck);
  state.currentDeckIds = result.deck.map((c) => c.id);

  const hasMummy = result.deck.some((c) => c.set === 'mummy');
  const maskedCount = result.deck.filter((c) => c.tags?.includes('masked')).length;
  if (metaEl) {
    metaEl.innerHTML = `
      <span class="chip-note">${result.deck.length} nhân vật</span>
      <span class="chip-note">Masked: ${maskedCount}</span>
      ${hasMummy ? '<span class="chip-note">Bật luật Khiêu vũ</span>' : ''}
    `;
  }

  for (const char of result.deck) {
    const card = document.createElement('div');
    card.className = 'match-card';
    card.innerHTML = `
      <img src="${imagePathFor(char)}" alt="${char.name}" loading="lazy" />
      <div class="name">${char.name}</div>
      <div class="sub">${char.set} · ${char.tier}</div>
    `;
    cardsEl?.appendChild(card);
  }

  state.lastDebugLog = {
    mode: state.mode,
    refundedPrevious: refundPrevious,
    attempts: result.attempts,
    pickedIds: state.currentDeckIds,
    playtimeSnapshot: result.deck.map((c) => ({
      id: c.id,
      playtime: state.playtime[c.id] || 0,
      weight: Number(exploreWeight(c.id).toFixed(3))
    }))
  };
}

async function runMatch({ refundPrevious = false } = {}) {
  if (state.isDrawing) return;
  state.isDrawing = true;

  const loaderEl = document.getElementById('mask-loader');
  const cardsEl = document.getElementById('match-cards');
  const errEl = document.getElementById('match-error');

  showScene('scene-match');
  if (errEl) errEl.textContent = '';
  if (cardsEl) cardsEl.innerHTML = '';
  loaderEl?.classList.remove('hidden');

  await new Promise((r) => setTimeout(r, 260));
  const result = drawMatch();
  renderMatchScene(result, { refundPrevious });

  loaderEl?.classList.add('hidden');
  state.isDrawing = false;
}

function loadPlaytime() {
  try {
    return JSON.parse(localStorage.getItem(PLAYTIME_KEY) || '{}');
  } catch {
    return {};
  }
}

function savePlaytime() {
  localStorage.setItem(PLAYTIME_KEY, JSON.stringify(state.playtime));
}

/**
 * Thứ tự lưới 27 lá (3x9):
 * Dracula (base -> advance) -> Dracula promo -> Mummy promo (đảo) -> Mummy (advance -> base đảo)
 */
function orderCharactersForGrid(characters) {
  const byId = new Map(characters.map((c) => [c.id, c]));
  const draculaMain = characters.filter((c) => c.set === 'dracula' && c.tier !== 'promo');
  const draculaPromo = characters.filter((c) => c.set === 'dracula' && c.tier === 'promo');

  const mummyPromo = characters
    .filter((c) => c.set === 'mummy' && c.tier === 'promo')
    .reverse();

  // Giữ notm_mirror ở cụm promo/đầu Mummy nếu có
  const mirror = byId.get('notm_mirror');
  const mummyMain = characters
    .filter((c) => c.set === 'mummy' && c.tier !== 'promo' && c.id !== 'notm_mirror')
    .reverse();

  const ordered = [
    ...draculaMain,
    ...draculaPromo,
    ...mummyPromo,
    ...(mirror ? [mirror] : []),
    ...mummyMain
  ];

  // Fallback nếu còn sót nhân vật nào
  const seen = new Set(ordered.map((c) => c.id));
  for (const c of characters) {
    if (!seen.has(c.id)) ordered.push(c);
  }
  return ordered.slice(0, 27);
}

function imagePathFor(char) {
  return `./images/${char.id}.webp`;
}

function showScene(id) {
  document.querySelectorAll('.scene').forEach((el) => el.classList.remove('active'));
  document.getElementById(id)?.classList.add('active');
  if (id === 'scene-debug') renderDebugScene();
}

function getFilterGroupIds(key) {
  const chars = state.orderedChars;
  if (key === 'set:dracula') return chars.filter((c) => c.set === 'dracula').map((c) => c.id);
  if (key === 'set:mummy') return chars.filter((c) => c.set === 'mummy').map((c) => c.id);
  if (key === 'dracula:base') return chars.filter((c) => c.set === 'dracula' && c.tier === 'base').map((c) => c.id);
  if (key === 'dracula:advance') return chars.filter((c) => c.set === 'dracula' && c.tier === 'advance').map((c) => c.id);
  if (key === 'dracula:promo') {
    return chars
      .filter((c) => (c.set === 'dracula' && c.tier === 'promo') || c.tags?.includes('promo_dracula'))
      .map((c) => c.id);
  }
  if (key === 'mummy:base') return chars.filter((c) => c.set === 'mummy' && c.tier === 'base').map((c) => c.id);
  if (key === 'mummy:advance') return chars.filter((c) => c.set === 'mummy' && c.tier === 'advance').map((c) => c.id);
  if (key === 'mummy:promo') return chars.filter((c) => c.set === 'mummy' && c.tier === 'promo').map((c) => c.id);
  if (key === 'tier:base') return chars.filter((c) => c.tier === 'base').map((c) => c.id);
  if (key === 'tier:advance') return chars.filter((c) => c.tier === 'advance').map((c) => c.id);
  if (key === 'tier:promo') {
    return chars
      .filter((c) => c.tier === 'promo' || c.tags?.includes('promo_dracula'))
      .map((c) => c.id);
  }
  return [];
}

function toggleFilterButton(key) {
  const groupIds = getFilterGroupIds(key);
  if (!groupIds.length) return;
  const allOn = groupIds.every((id) => state.selectedIds.has(id));
  for (const id of groupIds) {
    if (allOn) state.selectedIds.delete(id);
    else state.selectedIds.add(id);
  }
  state.customManual = false;
  syncPoolUI();
}

function resetAllPool() {
  state.selectedIds.clear();
  state.customManual = false;
  syncPoolUI();
}

function syncPoolUI() {
  document.querySelectorAll('.char-tile').forEach((tile) => {
    tile.classList.toggle('on', state.selectedIds.has(tile.dataset.id));
  });

  document.querySelectorAll('.bin-btn[data-filter]').forEach((btn) => {
    const groupIds = getFilterGroupIds(btn.dataset.filter);
    const isLit = groupIds.length > 0 && groupIds.every((id) => state.selectedIds.has(id));
    btn.classList.toggle('on', isLit);
  });

  document.getElementById('btn-custom')?.classList.toggle('on', state.customManual);
}

function exploreWeight(charId) {
  const pt = Number(state.playtime[charId] || 0);
  return 1 / (1 + pt);
}

function weightedPick(candidates) {
  const weights = candidates.map((c) => exploreWeight(c.id));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function drawMatch() {
  const data = state.data;
  const byId = new Map(data.characters.map((c) => [c.id, c]));
  const pool = [...state.selectedIds].map((id) => byId.get(id)).filter(Boolean);
  const playerCount = Math.max(3, Number(document.getElementById('player-count')?.value || 7));

  if (pool.length < playerCount) {
    return { success: false, error: `Pool hiện có ${pool.length} lá, chưa đủ cho ${playerCount} người chơi.` };
  }

  const maxTries = 400;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    const deck = [];
    const used = new Set();
    let hasBoss = false;

    const canAdd = (char) => {
      if (!char || used.has(char.id)) return false;
      if (char.tags?.includes('mummy_boss') && hasBoss) return false;
      return true;
    };

    const addChar = (char) => {
      if (!canAdd(char)) return false;
      deck.push(char);
      used.add(char.id);
      if (char.tags?.includes('mummy_boss')) hasBoss = true;
      return true;
    };

    const resolveRequires = () => {
      let changed = true;
      while (changed) {
        changed = false;
        for (const rel of data.relations || []) {
          if (rel.rule_type !== 'REQUIRES' || !used.has(rel.source_id)) continue;
          if (rel.requires_any?.length) {
            if (!rel.requires_any.some((id) => used.has(id))) {
              const opts = rel.requires_any.map((id) => byId.get(id)).filter((c) => c && canAdd(c));
              if (opts.length) {
                addChar(state.mode === 'explore' ? weightedPick(opts) : pickRandom(opts));
                changed = true;
              }
            }
          } else if (rel.target_id && !used.has(rel.target_id)) {
            if (addChar(byId.get(rel.target_id))) changed = true;
          }
        }
      }
    };

    const remaining = [...pool];
    while (deck.length < playerCount && remaining.length > 0) {
      const picked = state.mode === 'explore' ? weightedPick(remaining) : pickRandom(shuffle(remaining));
      const idx = remaining.findIndex((c) => c.id === picked.id);
      if (idx >= 0) remaining.splice(idx, 1);
      if (addChar(picked)) resolveRequires();
    }

    if (deck.length === playerCount) {
      const check = validateDeck(deck, data);
      if (check.valid) {
        return { success: true, deck, attempts: attempt + 1 };
      }
    }
  }

  return { success: false, error: 'Không bốc được ván hợp lệ với pool hiện tại. Thử mở rộng thêm lá.' };
}

function renderMatchScene(result) {
  const statusEl = document.getElementById('match-status');
  const metaEl = document.getElementById('match-meta');
  const cardsEl = document.getElementById('match-cards');
  const errEl = document.getElementById('match-error');

  const modeLabel = state.mode === 'explore' ? 'Khám phá' : 'Ngẫu nhiên';
  if (statusEl) {
    statusEl.textContent = `Pool: ${state.selectedIds.size} lá · Chế độ: ${modeLabel}`;
  }
  if (metaEl) metaEl.innerHTML = '';
  if (cardsEl) cardsEl.innerHTML = '';
  if (errEl) errEl.textContent = '';

  if (!result.success) {
    if (errEl) errEl.textContent = result.error;
    return;
  }

  const hasMummy = result.deck.some((c) => c.set === 'mummy');
  const maskedCount = result.deck.filter((c) => c.tags?.includes('masked')).length;
  if (metaEl) {
    metaEl.innerHTML = `
      <span class="chip-note">${result.deck.length} nhân vật</span>
      <span class="chip-note">Masked: ${maskedCount}</span>
      ${hasMummy ? '<span class="chip-note">Bật luật Khiêu vũ</span>' : ''}
    `;
  }

  for (const char of result.deck) {
    if (state.mode === 'explore') {
      state.playtime[char.id] = Number(state.playtime[char.id] || 0) + 1;
    }
    const card = document.createElement('div');
    card.className = 'match-card';
    card.innerHTML = `
      <img src="${imagePathFor(char)}" alt="${char.name}" loading="lazy" />
      <div class="name">${char.name}</div>
      <div class="sub">${char.set} · ${char.tier}</div>
    `;
    cardsEl?.appendChild(card);
  }

  if (state.mode === 'explore') {
    savePlaytime();
  }

  state.lastDebugLog = {
    mode: state.mode,
    attempts: result.attempts,
    pickedIds: result.deck.map((c) => c.id),
    playtimeSnapshot: result.deck.map((c) => ({
      id: c.id,
      playtime: state.playtime[c.id] || 0,
      weight: Number(exploreWeight(c.id).toFixed(3))
    }))
  };
}

function renderDebugScene() {
  if (!DEBUG_ENABLED) return;
  const summaryEl = document.getElementById('debug-summary');
  const logEl = document.getElementById('debug-last-log');
  const tableEl = document.getElementById('debug-table');

  const totalPlays = Object.values(state.playtime).reduce((a, b) => a + Number(b || 0), 0);
  if (summaryEl) summaryEl.textContent = `Tổng lượt ghi nhận: ${totalPlays}`;
  if (logEl) {
    logEl.textContent = state.lastDebugLog
      ? JSON.stringify(state.lastDebugLog, null, 2)
      : 'Chưa có log ván nào.';
  }
  if (tableEl) {
    tableEl.innerHTML = state.orderedChars
      .map((c) => {
        const pt = Number(state.playtime[c.id] || 0);
        const w = exploreWeight(c.id).toFixed(2);
        return `<div class="debug-row"><span>${c.name}</span><span>pt:${pt} · w:${w}</span></div>`;
      })
      .join('');
  }
}

function startNewMatch() {
  const result = drawMatch();
  renderMatchScene(result);
  showScene('scene-match');
}

function bindEvents() {
  document.querySelectorAll('.bin-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => toggleFilterButton(btn.dataset.filter));
  });

  document.getElementById('btn-reset')?.addEventListener('click', resetAllPool);

  document.getElementById('mode-random')?.addEventListener('click', () => {
    state.mode = 'random';
    document.getElementById('mode-random')?.classList.add('active');
    document.getElementById('mode-explore')?.classList.remove('active');
  });

  document.getElementById('mode-explore')?.addEventListener('click', () => {
    state.mode = 'explore';
    document.getElementById('mode-explore')?.classList.add('active');
    document.getElementById('mode-random')?.classList.remove('active');
  });

  document.getElementById('btn-start-match')?.addEventListener('click', () => runMatch({ refundPrevious: false }));
  document.getElementById('btn-reroll')?.addEventListener('click', () => runMatch({ refundPrevious: true }));
  document.getElementById('btn-rematch')?.addEventListener('click', () => runMatch({ refundPrevious: false }));
  document.getElementById('btn-back-pool')?.addEventListener('click', () => showScene('scene-pool'));

  if (DEBUG_ENABLED) {
    document.getElementById('btn-open-debug')?.classList.remove('hidden');
    document.getElementById('btn-open-debug')?.addEventListener('click', () => showScene('scene-debug'));
    document.getElementById('btn-close-debug')?.addEventListener('click', () => showScene('scene-pool'));
    document.getElementById('btn-clear-playtime')?.addEventListener('click', () => {
      state.playtime = {};
      savePlaytime();
      renderDebugScene();
    });
  }
}

async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js')
      .then(() => {
        const el = document.getElementById('sw-status');
        if (el) el.textContent = '✅ Offline ready';
      })
      .catch(() => {
        const el = document.getElementById('sw-status');
        if (el) el.textContent = '⚠️ SW error';
      });
  }

  bindEvents();
  state.data = await loadMasqueradeData('./masquerade_data.json');
  state.orderedChars = orderCharactersForGrid(state.data.characters);

  const gridEl = document.getElementById('grid-27');
  if (gridEl) {
    gridEl.innerHTML = '';
    for (const char of state.orderedChars) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'char-tile';
      tile.dataset.id = char.id;
      tile.innerHTML = `
        <img src="${imagePathFor(char)}" alt="${char.name}" loading="lazy" />
        <span class="char-name">${char.name}</span>
      `;
      tile.addEventListener('click', () => {
        if (state.selectedIds.has(char.id)) state.selectedIds.delete(char.id);
        else state.selectedIds.add(char.id);
        state.customManual = true;
        syncPoolUI();
      });
      gridEl.appendChild(tile);
    }
  }

  // Mặc định bật toàn bộ 27 lá để mở app là dùng được ngay
  state.selectedIds = new Set(state.orderedChars.map((c) => c.id));
  syncPoolUI();
}

init();