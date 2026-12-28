import { loadMasqueradeData, validateDeck } from './engine.js';

// Đổi thành false khi xuất bản cộng đồng để ẩn hoàn toàn Scene #3 Debug
const DEBUG_ENABLED = true;

const PLAYTIME_KEY = 'masquerade_playtime_v2';
const SETTINGS_KEY = 'masquerade_settings_v2';

// Từ điển dịch thủ công theo văn phong của bạn — sửa trực tiếp tại đây
const I18N = {
  vi: {
    app_title: 'Masquerade Randomizer',
    brand: '🎭 Masquerade',
    offline_check: 'Offline check...',
    offline_ready: '✅ Offline ready',
    sw_error: '⚠️ SW error',
    data_error: '❌ Lỗi tải dữ liệu',
    mode_random: 'NGẪU NHIÊN',
    mode_explore: 'KHÁM PHÁ',
    debug_btn: 'DEBUG',
    set_dracula: 'DRACULA',
    set_mummy: 'MUMMY',
    btn_reset: 'RESET',
    tier_basic: 'BASIC',
    tier_advance: 'ADVANCE',
    tier_promo: 'PROMO',
    btn_custom: 'CUSTOM',
    btn_new_match: 'VÁN MỚI!',
    btn_reroll: 'CHỌN LẠI',
    loading_match: 'Đang chọn dàn khách...',
    debug_title: '🛠️ Debug Playtime',
    btn_close: '← ĐÓNG',
    btn_clear_pt: 'Xóa playtime',
    settings_title: '⚙ TÙY CHỈNH',
    opt_music: 'NHẠC',
    opt_sfx: 'TIẾNG',
    opt_tips: 'TIPS',
    opt_lang: 'NGÔN NGỮ',
    state_on: 'BẬT',
    state_off: 'TẮT',
    tip_random: 'Chọn nhân vật một cách ngẫu nhiên.',
    tip_explore: 'Ưu tiên chọn nhân vật mới.',
    err_pool_short: 'Pool hiện có {pool} lá, cần {guests} khách cho {players} người chơi.',
    err_no_deck: 'Không bốc được ván hợp lệ với pool hiện tại.',
    err_data_not_ready: 'Dữ liệu nhân vật chưa tải xong.'
  },
  en: {
    app_title: 'Masquerade Randomizer',
    brand: '🎭 Masquerade',
    offline_check: 'Offline check...',
    offline_ready: '✅ Offline ready',
    sw_error: '⚠️ SW error',
    data_error: '❌ Data load failed',
    mode_random: 'RANDOM',
    mode_explore: 'EXPLORE',
    debug_btn: 'DEBUG',
    set_dracula: 'DRACULA',
    set_mummy: 'MUMMY',
    btn_reset: 'RESET',
    tier_basic: 'BASIC',
    tier_advance: 'ADVANCE',
    tier_promo: 'PROMO',
    btn_custom: 'CUSTOM',
    btn_new_match: 'NEW MATCH!',
    btn_reroll: 'REROLL',
    loading_match: 'Picking the guest list...',
    debug_title: '🛠️ Debug Playtime',
    btn_close: '← CLOSE',
    btn_clear_pt: 'Clear playtime',
    settings_title: '⚙ SETTINGS',
    opt_music: 'MUSIC',
    opt_sfx: 'SOUND',
    opt_tips: 'TIPS',
    opt_lang: 'LANGUAGE',
    state_on: 'ON',
    state_off: 'OFF',
    tip_random: 'Pick characters purely at random.',
    tip_explore: 'Favor characters with less playtime.',
    err_pool_short: 'Pool has {pool} cards, need {guests} guests for {players} players.',
    err_no_deck: 'Could not draw a valid deck from current pool.',
    err_data_not_ready: 'Character data is not ready yet.'
  }
};

const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Quy đổi số người chơi (4-8) -> số khách: 4-5: 6, 6: 7, 7: 8, 8: 9
function guestCountForPlayers(playerCount) {
  const clamped = Math.max(4, Math.min(8, Number(playerCount) || 7));
  if (clamped <= 5) return 6;
  return clamped + 2;
}

const state = {
  data: null,
  orderedChars: [],
  selectedIds: new Set(),
  manualThumbOverrideIds: new Set(),
  customManual: false,
  mode: 'random',
  playerCount: 7,
  playtime: loadPlaytime(),
  settings: loadSettings(),
  lastSummaryLog: null,
  currentDeckEntries: [],
  isDrawing: false,
  swStatusKey: 'offline_check'
};

function t(key, vars = {}) {
  const lang = state.settings.lang || 'vi';
  let str = I18N[lang]?.[key] ?? I18N.vi[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

function applyLanguage() {
  document.documentElement.lang = state.settings.lang || 'vi';
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    el.textContent = t(key);
  });
  const swEl = document.getElementById('sw-status');
  if (swEl) swEl.textContent = t(state.swStatusKey);
}

function loadSettings() {
  try {
    return {
      bgmVolume: 0,
      sfxVolume: 60,
      tips: 'on',
      lang: 'vi',
      ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    };
  } catch {
    return { bgmVolume: 0, sfxVolume: 60, tips: 'on', lang: 'vi' };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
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

function playtimeKeyFor(charId) {
  return charId === 'notm_mirror' ? 'shared_magic_mirror' : charId;
}

const audioCtxRef = { ctx: null, timer: null };
function ensureAudioCtx() {
  if (!audioCtxRef.ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtxRef.ctx = new Ctx();
  }
  if (audioCtxRef.ctx?.state === 'suspended') {
    audioCtxRef.ctx.resume().catch(() => {});
  }
  return audioCtxRef.ctx;
}

function playTapSound() {
  const vol = Number(state.settings.sfxVolume || 0) / 100;
  if (vol <= 0) return;
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 540;
  gain.gain.value = 0.08 * vol;
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.045);
}

function syncBgmLoop() {
  if (audioCtxRef.timer) {
    clearInterval(audioCtxRef.timer);
    audioCtxRef.timer = null;
  }
  const vol = Number(state.settings.bgmVolume || 0) / 100;
  if (vol <= 0) return;
  const notes = [220, 277.18, 329.63, 277.18];
  let idx = 0;

  audioCtxRef.timer = setInterval(() => {
    const ctx = audioCtxRef.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = notes[idx % notes.length];
    idx++;
    const peak = 0.09 * vol;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), ctx.currentTime + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 1.15);
  }, 1300);
}

let toastTimer = null;
function showCenterToast(message, { force = false, isError = false } = {}) {
  if (!force && state.settings.tips !== 'on') return;
  const el = document.getElementById('center-toast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, isError ? 1300 : 1000);
}

function applySettingsUI() {
  const sfxVol = Number(state.settings.sfxVolume || 0);
  const bgmVol = Number(state.settings.bgmVolume || 0);
  document.getElementById('app')?.classList.toggle('fx-enabled', sfxVol > 0);

  const bgmSlider = document.getElementById('bgm-slider');
  const fxSlider = document.getElementById('fx-slider');
  if (bgmSlider) bgmSlider.value = String(bgmVol);
  if (fxSlider) fxSlider.value = String(sfxVol);

  const bgmVal = document.getElementById('bgm-val');
  const fxVal = document.getElementById('fx-val');
  if (bgmVal) bgmVal.textContent = `${bgmVol}%`;
  if (fxVal) fxVal.textContent = `${sfxVol}%`;

  document.querySelectorAll('#tips-group .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.tips === state.settings.tips));
  document.querySelectorAll('#lang-group .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.lang === state.settings.lang));

  applyLanguage();
  syncBgmLoop();
}

function refundPlaytime(entries) {
  if (!entries?.length) return;
  for (const item of entries) {
    if (!item.counted) continue;
    const next = Number(state.playtime[item.key] || 0) - 1;
    if (next > 0) state.playtime[item.key] = next;
    else delete state.playtime[item.key];
  }
  savePlaytime();
}

function recordPlaytime(deckEntries) {
  if (state.mode !== 'explore') return;
  for (const item of deckEntries) {
    if (!item.counted) continue;
    state.playtime[item.key] = Number(state.playtime[item.key] || 0) + 1;
  }
  savePlaytime();
}

function orderCharactersForGrid(characters) {
  const byId = new Map(characters.map((c) => [c.id, c]));
  const draculaMain = characters.filter((c) => c.set === 'dracula' && c.tier !== 'promo');
  const draculaPromo = characters.filter((c) => c.set === 'dracula' && c.tier === 'promo');
  const mummyPromo = characters.filter((c) => c.set === 'mummy' && c.tier === 'promo').reverse();
  const mirror = byId.get('notm_mirror');
  const mummyMain = characters
    .filter((c) => c.set === 'mummy' && c.tier !== 'promo' && c.id !== 'notm_mirror')
    .reverse();

  const ordered = [...draculaMain, ...draculaPromo, ...mummyPromo, ...(mirror ? [mirror] : []), ...mummyMain];
  const seen = new Set(ordered.map((c) => c.id));
  for (const c of characters) if (!seen.has(c.id)) ordered.push(c);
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
    return chars.filter((c) => (c.set === 'dracula' && c.tier === 'promo') || c.tags?.includes('promo_dracula')).map((c) => c.id);
  }
  if (key === 'mummy:base') return chars.filter((c) => c.set === 'mummy' && c.tier === 'base').map((c) => c.id);
  if (key === 'mummy:advance') return chars.filter((c) => c.set === 'mummy' && c.tier === 'advance').map((c) => c.id);
  if (key === 'mummy:promo') return chars.filter((c) => c.set === 'mummy' && c.tier === 'promo').map((c) => c.id);
  if (key === 'tier:base') return chars.filter((c) => c.tier === 'base').map((c) => c.id);
  if (key === 'tier:advance') return chars.filter((c) => c.tier === 'advance').map((c) => c.id);
  if (key === 'tier:promo') {
    return chars.filter((c) => c.tier === 'promo' || c.tags?.includes('promo_dracula')).map((c) => c.id);
  }
  return [];
}

function toggleFilterButton(key) {
  const groupIds = getFilterGroupIds(key);
  if (!groupIds.length) return;

  const mirrorKeys = ['dracula:promo', 'mummy:advance', 'tier:promo'];
  const isMirrorSharedKey = mirrorKeys.includes(key);
  const otherMirrorKeys = mirrorKeys.filter((k) => k !== key);

  const allOn = groupIds.every((id) => state.selectedIds.has(id));
  if (allOn) {
    for (const id of groupIds) {
      if (id === 'notm_mirror' && isMirrorSharedKey) {
        const anotherGroupActive = otherMirrorKeys.some((otherKey) => {
          const ids = getFilterGroupIds(otherKey);
          return ids.length > 0 && ids.every((oid) => state.selectedIds.has(oid));
        });
        if (anotherGroupActive && !state.manualThumbOverrideIds.has('notm_mirror')) {
          continue;
        }
      }
      state.selectedIds.delete(id);
      state.manualThumbOverrideIds.delete(id);
    }
  } else {
    for (const id of groupIds) {
      state.selectedIds.add(id);
      state.manualThumbOverrideIds.delete(id);
    }
  }

  state.customManual = false;
  syncPoolUI();
}

function resetAllPool() {
  state.selectedIds.clear();
  state.manualThumbOverrideIds.clear();
  state.customManual = false;
  syncPoolUI();
}

function isGroupLit(key) {
  const groupIds = getFilterGroupIds(key);
  if (!groupIds.length) return false;
  return groupIds.every((id) => state.selectedIds.has(id) || !state.manualThumbOverrideIds.has(id));
}

function syncPoolUI() {
  document.querySelectorAll('.char-tile').forEach((tile) => {
    tile.classList.toggle('on', state.selectedIds.has(tile.dataset.id));
  });
  document.querySelectorAll('.bin-btn[data-filter]').forEach((btn) => {
    btn.classList.toggle('on', isGroupLit(btn.dataset.filter));
  });
  document.getElementById('btn-custom')?.classList.toggle('on', state.customManual);
  const disp = document.getElementById('player-count-display');
  if (disp) disp.textContent = String(state.playerCount);
}

function exploreWeight(charId) {
  const pt = Number(state.playtime[playtimeKeyFor(charId)] || 0);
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
  if (!data) return { success: false, error: t('err_data_not_ready') };
  const byId = new Map(data.characters.map((c) => [c.id, c]));
  const pool = [...state.selectedIds].map((id) => byId.get(id)).filter(Boolean);
  const playerCount = state.playerCount;
  const guestCount = guestCountForPlayers(playerCount);

  if (pool.length < guestCount) {
    return {
      success: false,
      error: t('err_pool_short', { pool: pool.length, guests: guestCount, players: playerCount })
    };
  }

  for (let attempt = 0; attempt < 400; attempt++) {
    const deck = [];
    const pulledByRequires = new Set();
    const used = new Set();
    let hasBoss = false;

    const canAdd = (char) => Boolean(char && !used.has(char.id) && !(char.tags?.includes('mummy_boss') && hasBoss));
    const addChar = (char, fromRequires = false) => {
      if (!canAdd(char)) return false;
      deck.push(char);
      used.add(char.id);
      if (fromRequires) pulledByRequires.add(char.id);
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
                addChar(state.mode === 'explore' ? weightedPick(opts) : pickRandom(opts), true);
                changed = true;
              }
            }
          } else if (rel.target_id && !used.has(rel.target_id)) {
            if (addChar(byId.get(rel.target_id), true)) changed = true;
          }
        }
      }
    };

    const remaining = [...pool];
    while (deck.length < guestCount && remaining.length > 0) {
      const picked = state.mode === 'explore' ? weightedPick(remaining) : pickRandom(shuffle(remaining));
      const idx = remaining.findIndex((c) => c.id === picked.id);
      if (idx >= 0) remaining.splice(idx, 1);
      if (addChar(picked, false)) resolveRequires();
    }

    if (deck.length === guestCount && validateDeck(deck, data).valid) {
      const entries = deck.map((c) => ({
        id: c.id,
        key: playtimeKeyFor(c.id),
        counted: !pulledByRequires.has(c.id)
      }));
      return { success: true, deck, entries, playerCount, guestCount, attempts: attempt + 1 };
    }
  }
  return { success: false, error: t('err_no_deck') };
}

function renderMatchScene(result, { refundPrevious = false } = {}) {
  const statusEl = document.getElementById('match-status');
  const metaEl = document.getElementById('match-meta');
  const cardsEl = document.getElementById('match-cards');
  const errEl = document.getElementById('match-error');

  if (refundPrevious && state.mode === 'explore') {
    refundPlaytime(state.currentDeckEntries);
  }

  const modeLabel = state.mode === 'explore' ? t('mode_explore') : t('mode_random');
  const guestCount = guestCountForPlayers(state.playerCount);
  if (statusEl) statusEl.textContent = `Pool: ${state.selectedIds.size} · ${state.playerCount}P → ${guestCount} khách · ${modeLabel}`;
  if (metaEl) metaEl.innerHTML = '';
  if (cardsEl) cardsEl.innerHTML = '';
  if (errEl) errEl.textContent = '';

  if (!result.success) {
    state.currentDeckEntries = [];
    if (errEl) errEl.textContent = result.error;
    return;
  }

  recordPlaytime(result.entries);
  state.currentDeckEntries = result.entries;

  const hasMummy = result.deck.some((c) => c.set === 'mummy');
  const maskedCount = result.deck.filter((c) => c.tags?.includes('masked')).length;
  if (metaEl) {
    metaEl.innerHTML = `
      <span class="chip-note">${result.deck.length} khách</span>
      <span class="chip-note">Masked: ${maskedCount}</span>
      ${hasMummy ? '<span class="chip-note">Dance</span>' : ''}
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

  const skippedNames = result.entries.filter((e) => !e.counted).map((e) => e.id);
  state.lastSummaryLog = `(${state.playerCount}P→${result.guestCount}G, ${modeLabel}, ${result.attempts} tries): ${result.deck.map((c) => c.name).join(', ')}${skippedNames.length ? ` · Skip REQUIRES: ${skippedNames.join(', ')}` : ''}`;
}

async function runMatch({ refundPrevious = false, fromPool = false } = {}) {
  if (state.isDrawing) return;

  const guestCount = guestCountForPlayers(state.playerCount);
  if (fromPool) {
    if (!state.data) {
      showCenterToast(t('err_data_not_ready'), { force: true, isError: true });
      return;
    }
    if (state.selectedIds.size < guestCount) {
      showCenterToast(
        t('err_pool_short', { pool: state.selectedIds.size, guests: guestCount, players: state.playerCount }),
        { force: true, isError: true }
      );
      return;
    }
  }

  state.isDrawing = true;
  const loaderEl = document.getElementById('mask-loader');
  const cardsEl = document.getElementById('match-cards');
  const errEl = document.getElementById('match-error');

  showScene('scene-match');
  if (errEl) errEl.textContent = '';
  if (cardsEl) cardsEl.innerHTML = '';
  loaderEl?.classList.remove('hidden');

  await new Promise((r) => setTimeout(r, 240));
  const result = drawMatch();
  renderMatchScene(result, { refundPrevious });

  loaderEl?.classList.add('hidden');
  state.isDrawing = false;
}

function renderDebugScene() {
  if (!DEBUG_ENABLED) return;
  const summaryEl = document.getElementById('debug-summary');
  const logEl = document.getElementById('debug-last-log');
  const tableEl = document.getElementById('debug-table');

  const totalPlays = Object.values(state.playtime).reduce((a, b) => a + Number(b || 0), 0);
  if (summaryEl) summaryEl.textContent = `Total: ${totalPlays}`;
  if (logEl) logEl.textContent = state.lastSummaryLog || '-';
  if (tableEl) {
    tableEl.innerHTML = state.orderedChars
      .map((c) => {
        const key = playtimeKeyFor(c.id);
        const pt = Number(state.playtime[key] || 0);
        const w = exploreWeight(c.id).toFixed(2);
        return `<div class="debug-row"><span>${c.name}</span><span>pt:${pt} · w:${w}</span></div>`;
      })
      .join('');
  }
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    playTapSound();
    btn.classList.remove('tap-fx');
    void btn.offsetWidth;
    btn.classList.add('tap-fx');
  });

  document.querySelectorAll('.bin-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => toggleFilterButton(btn.dataset.filter));
  });

  document.getElementById('btn-reset')?.addEventListener('click', resetAllPool);
  document.getElementById('btn-player-plus')?.addEventListener('click', () => {
    state.playerCount = Math.min(8, state.playerCount + 1);
    syncPoolUI();
  });
  document.getElementById('btn-player-minus')?.addEventListener('click', () => {
    state.playerCount = Math.max(4, state.playerCount - 1);
    syncPoolUI();
  });

  document.getElementById('mode-random')?.addEventListener('click', () => {
    state.mode = 'random';
    document.getElementById('mode-random')?.classList.add('active');
    document.getElementById('mode-explore')?.classList.remove('active');
    showCenterToast(t('tip_random'));
  });

  document.getElementById('mode-explore')?.addEventListener('click', () => {
    state.mode = 'explore';
    document.getElementById('mode-explore')?.classList.add('active');
    document.getElementById('mode-random')?.classList.remove('active');
    showCenterToast(t('tip_explore'));
  });

  document.getElementById('btn-start-match')?.addEventListener('click', () => runMatch({ refundPrevious: false, fromPool: true }));
  document.getElementById('btn-reroll')?.addEventListener('click', () => runMatch({ refundPrevious: true }));
  document.getElementById('btn-rematch')?.addEventListener('click', () => runMatch({ refundPrevious: false }));
  document.getElementById('btn-back-pool')?.addEventListener('click', () => showScene('scene-pool'));

  document.getElementById('btn-open-settings')?.addEventListener('click', () => showScene('scene-settings'));
  document.getElementById('btn-close-settings')?.addEventListener('click', () => showScene('scene-pool'));

  document.getElementById('bgm-slider')?.addEventListener('input', (e) => {
    state.settings.bgmVolume = Number(e.target.value);
    saveSettings();
    applySettingsUI();
  });
  document.getElementById('fx-slider')?.addEventListener('input', (e) => {
    state.settings.sfxVolume = Number(e.target.value);
    saveSettings();
    applySettingsUI();
  });
  document.querySelectorAll('#tips-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.tips = btn.dataset.tips;
      saveSettings();
      applySettingsUI();
    });
  });
  document.querySelectorAll('#lang-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.lang = btn.dataset.lang;
      saveSettings();
      applySettingsUI();
    });
  });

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
        state.swStatusKey = 'offline_ready';
        applyLanguage();
      })
      .catch(() => {
        state.swStatusKey = 'sw_error';
        applyLanguage();
      });
  }

  applySettingsUI();
  bindEvents();

  try {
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
        const img = tile.querySelector('img');
        img?.addEventListener('error', () => {
          img.dataset.failed = '1';
          tile.title = `Missing: ${imagePathFor(char)}`;
        }, { once: true });

        tile.addEventListener('click', () => {
          if (state.selectedIds.has(char.id)) state.selectedIds.delete(char.id);
          else state.selectedIds.add(char.id);
          state.manualThumbOverrideIds.add(char.id);
          state.customManual = true;
          syncPoolUI();
        });
        gridEl.appendChild(tile);
      }
    }

    state.selectedIds = new Set(state.orderedChars.map((c) => c.id));
    syncPoolUI();
  } catch (err) {
    state.swStatusKey = 'data_error';
    applyLanguage();
    console.error(err);
  }
}

init();