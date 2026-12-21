const form = document.querySelector('#form');
const username = document.querySelector('#username');
const message = document.querySelector('#message');
const buttons = document.querySelectorAll('button');
const account = document.querySelector('#account');
function showMessage(text, success = false) { message.textContent = text; message.classList.toggle('success', success); }
function setBusy(busy) { buttons.forEach(button => button.disabled = busy); }
async function post(path, data = {}) {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Permintaan gagal.');
  return result;
}
function showAccount(user) {
  form.hidden = !!user;
  account.hidden = !user;
  document.querySelector('#account-name').textContent = user?.username || '';
}
async function run(kind) {
  if (!form.reportValidity()) return;
  if (!window.PublicKeyCredential || !window.SimpleWebAuthnBrowser) { showMessage('Browser ini tidak mendukung passkey. Gunakan browser modern pada localhost atau HTTPS.'); return; }
  setBusy(true); showMessage('');
  try {
    const optionsJSON = await post(`/api/passkey/${kind}Start`, { username: username.value });
    const credential = kind === 'register'
      ? await SimpleWebAuthnBrowser.startRegistration({ optionsJSON })
      : await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON });
    const result = await post(`/api/passkey/${kind}Finish`, credential);
    if (kind === 'register') showMessage('Passkey berhasil dibuat. Sekarang silakan masuk.', true);
    else { showAccount({ username: result.username }); showMessage('Berhasil masuk.', true); }
  } catch (error) {
    showMessage(error.name === 'NotAllowedError' ? 'Permintaan dibatalkan atau waktu habis. Silakan coba lagi.' : error.message);
  } finally { setBusy(false); }
}
form.addEventListener('submit', event => { event.preventDefault(); run('login'); });
document.querySelector('#register').addEventListener('click', () => run('register'));
document.querySelector('#logout').addEventListener('click', async () => {
  try { await post('/api/logout'); showAccount(null); showMessage('Anda sudah keluar.', true); }
  catch (error) { showMessage(error.message); }
});
fetch('/api/session').then(response => response.json()).then(data => showAccount(data.user)).catch(() => showMessage('Tidak dapat terhubung ke server.'));
