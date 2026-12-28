import {
  loadMasqueradeData,
  buildPoolConfig,
  inspectSelectionWarnings,
  buildDeck
} from './engine.js';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => {
      const statusEl = document.getElementById('status');
      if (statusEl) statusEl.textContent = '✅ Đã sẵn sàng chạy Offline!';
    })
    .catch((err) => {
      const statusEl = document.getElementById('status');
      if (statusEl) statusEl.textContent = '❌ Lỗi Service Worker: ' + err;
    });
}

let count = Number(localStorage.getItem('test_count') || 0);
const counterEl = document.getElementById('counter');
if (counterEl) counterEl.innerHTML = `Số lần bấm: <strong>${count}</strong>`;

let masqueradeData = null;
loadMasqueradeData('./masquerade_data.json')
  .then((data) => {
    masqueradeData = data;
  })
  .catch((err) => console.error(err));

document.getElementById('testBtn')?.addEventListener('click', () => {
  count++;
  localStorage.setItem('test_count', count);
  if (counterEl) counterEl.innerHTML = `Số lần bấm: <strong>${count}</strong>`;

  if (!masqueradeData) return;
  const poolCfg = buildPoolConfig(masqueradeData, {
    sets: ['dracula', 'mummy'],
    tiers: ['base', 'advance', 'promo']
  });
  const warnings = inspectSelectionWarnings(masqueradeData, {
    allowedPoolIds: poolCfg.allowedPoolIds,
    playerCount: 7
  });
  const result = buildDeck(masqueradeData, {
    playerCount: 7,
    allowedPoolIds: poolCfg.allowedPoolIds
  });
  console.log({ warnings, result });
});
