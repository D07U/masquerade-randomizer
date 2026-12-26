// 1. Đăng ký Service Worker để chạy offline
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => {
      document.getElementById('status').textContent = '✅ Đã sẵn sàng chạy Offline!';
    })
    .catch((err) => {
      document.getElementById('status').textContent = '❌ Lỗi Service Worker: ' + err;
    });
}

// 2. Test lưu dữ liệu cục bộ bằng localStorage
let count = Number(localStorage.getItem('test_count') || 0);
const counterEl = document.getElementById('counter');
counterEl.innerHTML = `Số lần bấm: <strong>${count}</strong>`;

document.getElementById('testBtn').addEventListener('click', () => {
  count++;
  localStorage.setItem('test_count', count);
  counterEl.innerHTML = `Số lần bấm: <strong>${count}</strong>`;
});