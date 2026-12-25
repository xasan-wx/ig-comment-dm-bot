const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
let settings = null;
let media = [];
let dirty = false;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Xato'), { status: res.status });
  return data;
}

function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 4500);
}

function radio(name, value) {
  $$(`input[name="${name}"]`).forEach((r) => (r.checked = r.value === value));
}
const radioVal = (name) => $(`input[name="${name}"]:checked`)?.value;

function fill(s) {
  $('#enabled').checked = s.enabled;
  $('#keywords').value = s.keywords.join(', ');
  radio('matchMode', s.matchMode);
  radio('flow', s.flow);
  radio('mediaMode', s.mediaMode);
  $$('.reply').forEach((el) => (el.value = s.replies[el.dataset.i] || ''));
  ['openingText', 'openingButton', 'linkText', 'linkButton', 'link'].forEach((k) => ($('#' + k).value = s[k] || ''));
  $('#notify').checked = s.notify;
}

function collect() {
  return {
    enabled: $('#enabled').checked,
    keywords: $('#keywords').value.split(','),
    matchMode: radioVal('matchMode'),
    flow: radioVal('flow'),
    mediaMode: radioVal('mediaMode'),
    mediaIds: settings.mediaIds,
    replies: $$('.reply').map((el) => el.value),
    openingText: $('#openingText').value,
    openingButton: $('#openingButton').value,
    linkText: $('#linkText').value,
    linkButton: $('#linkButton').value,
    link: $('#link').value.trim(),
    notify: $('#notify').checked,
  };
}

let previewReplyIdx = 0;
function renderPreview() {
  const s = collect();
  $('#enabledLabel').textContent = s.enabled ? 'Yoqilgan' : "O'chiq";
  $('#pvKeyword').textContent = (s.keywords.find((k) => k.trim()) || '+').trim();
  const replies = s.replies.filter((r) => r.trim());
  $('#pvReply').textContent = replies.length ? replies[previewReplyIdx % replies.length] : '(javob yozilmaydi)';
  const two = s.flow === 'two_step';
  $('#openingBlock').classList.toggle('hidden', !two);
  $('#pvOpening').classList.toggle('hidden', !two);
  $('#pvOpeningBtnWrap').classList.toggle('hidden', !two);
  $('#pvTap').classList.toggle('hidden', !two);
  $('#pvOpening').textContent = s.openingText;
  $('#pvOpeningBtn').textContent = s.openingButton;
  $('#pvLinkText').textContent = s.linkText;
  $('#pvLinkBtn').textContent = s.linkButton;
  $('#pvLink').textContent = '→ ' + s.link;
  $('#mediaGrid').classList.toggle('hidden', s.mediaMode !== 'selected');
  const first = media.find((m) => s.mediaMode === 'all' || settings.mediaIds.includes(m.id));
  const img = first && (first.thumbnail_url || (first.media_type === 'IMAGE' || first.media_type === 'CAROUSEL_ALBUM' ? first.media_url : null));
  $('#pvPostImg').style.backgroundImage = img ? `url("${img}")` : '';
  $('#pvPostImg').textContent = img ? '' : 'Post';
}

function renderMedia() {
  const grid = $('#mediaGrid');
  grid.innerHTML = '';
  if (!media.length) {
    grid.innerHTML = '<p class="muted small">Postlar yuklanmadi (IG_TOKEN tekshiring).</p>';
    return;
  }
  for (const m of media) {
    const d = document.createElement('div');
    d.className = 'media' + (settings.mediaIds.includes(m.id) ? ' on' : '');
    const img = m.thumbnail_url || m.media_url;
    if (img && m.media_type !== 'VIDEO') d.innerHTML = `<img loading="lazy" alt="">`;
    else if (m.thumbnail_url) d.innerHTML = `<img loading="lazy" alt="">`;
    const imgEl = d.querySelector('img');
    if (imgEl) imgEl.src = m.thumbnail_url || m.media_url;
    const cap = document.createElement('div');
    cap.className = 'cap';
    cap.textContent = (m.caption || m.media_product_type || m.media_type || '').slice(0, 40);
    const tick = document.createElement('div');
    tick.className = 'tick';
    tick.textContent = '✓';
    d.append(cap, tick);
    d.onclick = () => {
      const ids = new Set(settings.mediaIds);
      ids.has(m.id) ? ids.delete(m.id) : ids.add(m.id);
      settings.mediaIds = [...ids];
      d.classList.toggle('on');
      markDirty();
    };
    grid.append(d);
  }
}

async function loadStatus() {
  try {
    const st = await api('/api/status');
    const pill = (ok, t) => `<span class="pill ${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${t}</span>`;
    const acc = st.account ? `@${st.account.username}` : st.accountError ? 'token xato' : 'akkaunt';
    $('#statusBar').innerHTML = [
      pill(Boolean(st.account), 'Instagram: ' + acc),
      pill(st.verifyToken, 'Webhook token'),
      pill(st.telegram && st.owner, 'Telegram bot'),
      pill(st.appSecret, 'App secret'),
      pill(!st.serverless || st.database, 'Baza: ' + (st.database ? 'Postgres' : 'JSON fayl')),
    ].join('');
    const s = st.stats || {};
    const box = (n, t) => `<div class="stat"><b>${n || 0}</b><span>${t}</span></div>`;
    $('#stats').innerHTML =
      box(s.comments, 'izoh') + box(s.replies, 'javob') + box(s.dms, '1-xabar') + box(s.links, 'havola') + box(s.errors, 'xato');
  } catch {}
}

async function loadLogs() {
  try {
    const logs = await api('/api/logs');
    const el = $('#logs');
    el.innerHTML = '';
    if (!logs.length) el.innerHTML = '<p class="muted">Hali voqea yo\'q.</p>';
    for (const l of logs) {
      const row = document.createElement('div');
      row.className = 'log';
      const t = new Date(l.at).toLocaleString();
      const steps = (l.steps || []).map((x) => `${x.ok ? '✅' : '❌'} ${x.step}${x.error ? ' (' + x.error + ')' : ''}`).join(' · ');
      row.textContent = `${t} — ${l.user || ''} ${l.text ? '«' + l.text + '»' : ''}: ${steps}`;
      el.append(row);
    }
  } catch {}
}

function markDirty() {
  dirty = true;
  $('#saveBtn').textContent = 'Saqlash •';
  renderPreview();
}

async function save() {
  try {
    settings = await api('/api/settings', { method: 'PUT', body: collect() });
    fill(settings);
    dirty = false;
    $('#saveBtn').textContent = 'Saqlash';
    renderPreview();
    toast('✅ Saqlandi');
  } catch (e) {
    toast('❌ ' + e.message);
  }
}

async function start() {
  const me = await api('/api/me');
  if (!me.loggedIn) {
    $('#login').classList.remove('hidden');
    return;
  }
  $('#app').classList.remove('hidden');
  settings = await api('/api/settings');
  fill(settings);
  renderPreview();
  loadStatus();
  loadLogs();
  setInterval(() => {
    loadStatus();
    loadLogs();
  }, 20000);
  api('/api/media')
    .then((m) => {
      media = m;
      renderMedia();
      renderPreview();
    })
    .catch(() => renderMedia());
}

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/api/login', { method: 'POST', body: { password: $('#password').value } });
    location.reload();
  } catch (err) {
    $('#loginError').textContent = err.message;
  }
};
$('#logoutBtn').onclick = async () => {
  await api('/api/logout', { method: 'POST' });
  location.reload();
};
$('#saveBtn').onclick = save;
$('#setupBtn').onclick = async () => {
  try {
    const r = await api('/api/setup', { method: 'POST' });
    const parts = [];
    parts.push(r.instagram?.ok ? '✅ Instagram obuna' : '❌ Instagram: ' + (r.instagram?.error || ''));
    if (r.telegram) parts.push(r.telegram.ok ? '✅ Telegram @' + r.telegram.username : '❌ Telegram: ' + r.telegram.error);
    toast(parts.join(' · '));
    loadStatus();
  } catch (e) {
    toast('❌ ' + e.message);
  }
};
document.addEventListener('input', (e) => {
  if (e.target.closest('#app') && e.target.id !== 'password') markDirty();
});
document.addEventListener('change', (e) => {
  if (e.target.closest('#app')) markDirty();
});
$$('.tab').forEach(
  (t) =>
    (t.onclick = () => {
      $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
      $('#pvComments').classList.toggle('hidden', t.dataset.tab !== 'comments');
      $('#pvDm').classList.toggle('hidden', t.dataset.tab !== 'dm');
    }),
);
$$('.reply').forEach((el) => el.addEventListener('focus', () => {
  previewReplyIdx = Number(el.dataset.i);
  renderPreview();
}));
window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
});

start();
