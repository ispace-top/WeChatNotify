/** Web 配置页（单文件 HTML，无前端构建依赖） */
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WeChatNotify 控制台</title>
<style>
  :root { color-scheme: light dark; --green:#07C160; --bg:#f6f8fa; --card:#fff; --text:#1f2328; --muted:#656d76; --border:#d0d7de; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0d1117; --card:#161b22; --text:#e6edf3; --muted:#8b949e; --border:#30363d; } }
  * { box-sizing: border-box; }
  body { margin:0; font-family: -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; background:var(--bg); color:var(--text); }
  header { padding:20px 28px; background:linear-gradient(135deg,#06101C,#0C2A22); color:#fff; }
  header h1 { margin:0 0 4px; font-size:20px; }
  header p { margin:0; color:#7FE0AE; font-size:13px; }
  main { max-width: 960px; margin: 0 auto; padding: 24px 16px 80px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:16px 18px; margin-bottom:16px; }
  .card h2 { margin:0 0 12px; font-size:16px; display:flex; align-items:center; gap:8px; }
  .badge { font-size:12px; padding:2px 8px; border-radius:999px; background:rgba(7,193,96,.14); color:var(--green); font-weight:600; }
  .channel { border:1px solid var(--border); border-radius:8px; padding:12px 14px; margin-bottom:12px; }
  .channel-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .channel-head label { font-weight:600; display:flex; align-items:center; gap:8px; cursor:pointer; }
  .grid { display:grid; grid-template-columns: repeat(auto-fit,minmax(240px,1fr)); gap:10px; margin-top:12px; }
  .field label { display:block; font-size:12px; color:var(--muted); margin-bottom:4px; }
  input[type=text], input[type=password], textarea, select { width:100%; padding:8px 10px; border:1px solid var(--border); border-radius:6px; background:transparent; color:var(--text); font-size:13px; }
  textarea { min-height:88px; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
  button { padding:9px 18px; border-radius:6px; border:1px solid transparent; background:var(--green); color:#06120c; font-weight:700; cursor:pointer; font-size:13px; }
  button.secondary { background:transparent; color:var(--text); border-color:var(--border); }
  button:disabled { opacity:.6; cursor:not-allowed; }
  .row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:12px; }
  .hint { font-size:12px; color:var(--muted); margin-top:6px; }
  table { width:100%; border-collapse:collapse; font-size:12.5px; }
  th,td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--border); vertical-align:top; }
  th { color:var(--muted); font-weight:600; }
  .ok { color:#0a7d32; font-weight:600; } .fail { color:#cf222e; font-weight:600; }
  #toast { position:fixed; left:50%; transform:translateX(-50%); bottom:24px; background:#1f2328; color:#fff; padding:10px 16px; border-radius:8px; font-size:13px; opacity:0; transition:opacity .2s; pointer-events:none; }
  #toast.show { opacity:1; }
  code { background:rgba(127,127,127,.15); padding:1px 5px; border-radius:4px; }
</style>
</head>
<body>
<header>
  <h1>🌿 WeChatNotify 控制台</h1>
  <p>可视化配置通知渠道 · 发送测试消息 · 查看发送日志</p>
</header>
<main>
  <div class="card">
    <h2>当前状态 <span class="badge" id="status-badge">加载中…</span></h2>
    <div class="hint" id="status-line"></div>
  </div>

  <form id="config-form" class="card">
    <h2>通知渠道</h2>
    <div class="hint">勾选需要启用的渠道并填写参数。保存后立即生效，并写入配置文件（重启后依然有效）。</div>
    <div id="channels" style="margin-top:14px"></div>
    <div class="field" style="margin-top:16px">
      <label>消息模板（可选）：支持 <code>{{title}}</code> <code>{{info}}</code> <code>{{time}}</code> <code>{{host}}</code> <code>{{type}}</code></label>
      <textarea id="template" placeholder="例如：🏠 {{host}} | {{time}}&#10;{{title}}&#10;&#10;{{info}}"></textarea>
    </div>
    <div class="row"><button type="submit" id="save-btn">保存配置</button></div>
  </form>

  <div class="card">
    <h2>发送测试消息</h2>
    <div class="grid">
      <div class="field"><label>标题</label><input type="text" id="test-title" placeholder="NAS 测试" value="NAS 测试"></div>
      <div class="field"><label>正文</label><input type="text" id="test-info" placeholder="来自 WeChatNotify 的测试消息" value="来自 WeChatNotify 的测试消息"></div>
      <div class="field"><label>类型</label><select id="test-type"><option value="text">text</option><option value="markdown">markdown</option><option value="textcard">textCard</option><option value="html">html</option></select></div>
      <div class="field"><label>渠道</label><select id="test-channel"><option value="">全部已启用渠道</option></select></div>
    </div>
    <div class="row"><button type="button" id="test-btn">发送测试</button></div>
    <div id="test-result" class="hint"></div>
  </div>

  <div class="card">
    <h2>最近发送日志 <button type="button" class="secondary" id="refresh-logs" style="margin-left:auto;padding:4px 10px;font-size:12px">刷新</button></h2>
    <div style="overflow-x:auto"><table id="logs"><thead><tr><th>时间</th><th>标题</th><th>状态</th><th>渠道结果</th></tr></thead><tbody></tbody></table></div>
  </div>
</main>
<div id="toast"></div>
<script>
const FALLBACK_SCHEMA = [];
let schema = FALLBACK_SCHEMA;
let globalTemplate = '';

function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2200);
}

async function api(path, options) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...(options || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || ('请求失败：HTTP ' + response.status));
  return data;
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') node.className = value; else if (key === 'text') node.textContent = value; else node.setAttribute(key, value);
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

function renderChannels(channels) {
  const container = document.getElementById('channels');
  container.textContent = '';
  for (const channel of schema) {
    const key = channel.settingsKey;
    const current = channels[key] || null;
    const enabled = current !== null;
    const card = el('div', { class: 'channel' });
    const head = el('div', { class: 'channel-head' });
    const checkbox = el('input', { type: 'checkbox' });
    checkbox.checked = enabled;
    checkbox.dataset.channel = key;
    const label = el('label', {}, checkbox, document.createTextNode(' ' + channel.label), el('span', { class: 'hint', text: ' ' + channel.name }));
    head.append(label);
    card.append(head);
    const grid = el('div', { class: 'grid' });
    for (const field of channel.fields) {
      const value = current && typeof current[field.key] === 'string' ? current[field.key] : '';
      const input = el(field.type === 'password' ? 'input' : 'input', { type: field.type === 'password' ? 'password' : 'text', placeholder: field.placeholder || '' });
      input.value = value;
      input.dataset.channel = key;
      input.dataset.field = field.key;
      const wrap = el('div', { class: 'field' }, el('label', { text: field.label + (field.required ? ' *' : '') }), input);
      grid.append(wrap);
    }
    card.append(grid);
    container.append(card);
  }
}

function collectConfig() {
  const channels = {};
  const checkboxes = document.querySelectorAll('#channels input[type=checkbox]');
  for (const checkbox of checkboxes) {
    const key = checkbox.dataset.channel;
    if (!checkbox.checked) continue;
    const config = {};
    const inputs = document.querySelectorAll('#channels input[data-channel="' + key + '"][data-field]');
    for (const input of inputs) {
      const value = input.value.trim();
      if (value !== '') config[input.dataset.field] = value;
    }
    channels[key] = config;
  }
  return { channels, template: document.getElementById('template').value };
}

async function loadConfig() {
  const data = await api('/admin/api/config');
  schema = data.schema;
  globalTemplate = data.template || '';
  document.getElementById('template').value = globalTemplate;
  renderChannels(data.channels || {});
  refreshStatus(data.enabled || []);
  const select = document.getElementById('test-channel');
  select.textContent = '';
  select.append(el('option', { value: '', text: '全部已启用渠道' }));
  for (const channel of schema) {
    if (!(channel.settingsKey in (data.channels || {}))) continue;
    select.append(el('option', { value: channel.name, text: channel.label }));
  }
}

function refreshStatus(enabled) {
  const badge = document.getElementById('status-badge');
  badge.textContent = enabled.length ? enabled.length + ' 个渠道已启用' : '未配置渠道';
  document.getElementById('status-line').textContent = enabled.length ? '已启用：' + enabled.join(' / ') : '尚未配置任何渠道，请勾选并填写下方配置后保存。';
}

async function refreshStatusApi() {
  try {
    const data = await api('/admin/api/status');
    refreshStatus(data.enabled || []);
  } catch (error) { /* ignore */ }
}

async function saveConfig(event) {
  event.preventDefault();
  const button = document.getElementById('save-btn');
  button.disabled = true;
  try {
    const payload = collectConfig();
    const data = await api('/admin/api/config', { method: 'POST', body: JSON.stringify(payload) });
    refreshStatus(data.enabled || []);
    toast('配置已保存并生效');
    await loadConfig();
  } catch (error) {
    toast('保存失败：' + error.message);
  } finally {
    button.disabled = false;
  }
}

async function sendTest() {
  const button = document.getElementById('test-btn');
  button.disabled = true;
  const resultBox = document.getElementById('test-result');
  resultBox.textContent = '发送中…';
  try {
    const payload = {
      title: document.getElementById('test-title').value,
      info: document.getElementById('test-info').value,
      type: document.getElementById('test-type').value,
      channel: document.getElementById('test-channel').value,
    };
    const data = await api('/admin/api/test', { method: 'POST', body: JSON.stringify(payload) });
    const rows = data.results || [];
    resultBox.textContent = '';
    for (const row of rows) {
      const span = el('div', {}, el('span', { class: row.success ? 'ok' : 'fail', text: (row.success ? '✓ ' : '✗ ') + row.label + ' ' }), document.createTextNode(row.success ? row.durationMs + 'ms' : (row.error || '失败')));
      resultBox.append(span);
    }
  } catch (error) {
    resultBox.textContent = '发送失败：' + error.message;
  } finally {
    button.disabled = false;
  }
}

async function loadLogs() {
  try {
    const data = await api('/admin/api/logs?limit=20');
    const tbody = document.querySelector('#logs tbody');
    tbody.textContent = '';
    for (const entry of data.logs || []) {
      const row = el('tr', {});
      row.append(el('td', { text: new Date(entry.time).toLocaleString('zh-CN', { hour12: false }) }));
      row.append(el('td', { text: entry.title || '(无标题)' }));
      const statusText = entry.deduped ? '去重忽略' : (entry.success ? '成功' : (entry.queued ? '失败(已入重试队列)' : '失败'));
      row.append(el('td', {}, el('span', { class: entry.success || entry.deduped ? 'ok' : 'fail', text: statusText })));
      const channelsText = (entry.results || []).map((item) => (item.success ? '✓' : '✗') + item.channel).join(' ');
      row.append(el('td', { text: channelsText || '-' }));
      tbody.append(row);
    }
  } catch (error) { /* ignore */ }
}

document.getElementById('config-form').addEventListener('submit', saveConfig);
document.getElementById('test-btn').addEventListener('click', sendTest);
document.getElementById('refresh-logs').addEventListener('click', loadLogs);
loadConfig().catch((error) => toast('加载配置失败：' + error.message));
loadLogs();
setInterval(refreshStatusApi, 15000);
setInterval(loadLogs, 15000);
</script>
<footer style="text-align:center;padding:18px 12px;font-size:12px;color:var(--muted)">
  ⭐ 喜欢 WeChatNotify？<a href="https://github.com/ispace-top/WeChatNotify" target="_blank" rel="noopener" style="color:var(--green);text-decoration:underline">在 GitHub 点个 Star</a>
</footer>
</body>
</html>`;
