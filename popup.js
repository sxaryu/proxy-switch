const STORAGE_KEYS = {
  ENABLED: 'proxyEnabled',
  ACTIVE_ID: 'activeProxyId',
  PROXIES: 'proxies'
};

const masterToggle = document.getElementById('masterToggle');
const testBtn = document.getElementById('testBtn');
const statusDot = document.getElementById('statusDot');
const statusLabel = document.getElementById('statusLabel');
const toggleAddBtn = document.getElementById('toggleAddBtn');
const cancelAddBtn = document.getElementById('cancelAddBtn');
const addForm = document.getElementById('addForm');
const schemeInput = document.getElementById('schemeInput');
const nameInput = document.getElementById('nameInput');
const hostInput = document.getElementById('hostInput');
const portInput = document.getElementById('portInput');
const userInput = document.getElementById('userInput');
const passInput = document.getElementById('passInput');
const formError = document.getElementById('formError');
const proxyList = document.getElementById('proxyList');
const emptyState = document.getElementById('emptyState');

let state = {
  enabled: false,
  activeId: null,
  proxies: []
};
let editingId = null;
let testStatus = null; // { ok: boolean, text: string } | null

async function loadState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.ENABLED,
    STORAGE_KEYS.ACTIVE_ID,
    STORAGE_KEYS.PROXIES
  ]);
  state = {
    enabled: Boolean(data[STORAGE_KEYS.ENABLED]),
    activeId: data[STORAGE_KEYS.ACTIVE_ID] || null,
    proxies: Array.isArray(data[STORAGE_KEYS.PROXIES]) ? data[STORAGE_KEYS.PROXIES] : []
  };
  render();
}

async function saveState(patch) {
  state = { ...state, ...patch };
  await chrome.storage.local.set({
    [STORAGE_KEYS.ENABLED]: state.enabled,
    [STORAGE_KEYS.ACTIVE_ID]: state.activeId,
    [STORAGE_KEYS.PROXIES]: state.proxies
  });
  render();
}

function render() {
  const activeProxy = state.proxies.find((p) => p.id === state.activeId) || null;
  const isRunning = state.enabled && Boolean(activeProxy);

  masterToggle.disabled = state.proxies.length === 0;
  masterToggle.checked = isRunning;
  testBtn.disabled = !isRunning;

  statusDot.classList.toggle('active', isRunning);
  statusLabel.classList.remove('ok', 'err');

  if (testStatus) {
    statusLabel.textContent = testStatus.text;
    statusLabel.classList.add(testStatus.ok ? 'ok' : 'err');
  } else if (isRunning) {
    statusLabel.textContent = `${activeProxy.scheme.toUpperCase()} · ${activeProxy.host}:${activeProxy.port}`;
  } else if (state.proxies.length === 0) {
    statusLabel.textContent = 'Добавьте прокси';
  } else {
    statusLabel.textContent = 'Отключено';
  }

  proxyList.innerHTML = '';
  emptyState.classList.toggle('hidden', state.proxies.length > 0);

  for (const proxy of state.proxies) {
    const li = document.createElement('li');
    li.className = 'proxy-item' + (proxy.id === state.activeId ? ' selected' : '');

    const info = document.createElement('div');
    info.className = 'proxy-info';

    const nameRow = document.createElement('div');
    nameRow.className = 'proxy-name-row';

    const name = document.createElement('span');
    name.className = 'proxy-name';
    name.textContent = proxy.name || `${proxy.host}:${proxy.port}`;

    const badge = document.createElement('span');
    badge.className = 'proxy-badge';
    badge.textContent = proxy.scheme;

    nameRow.append(name, badge);

    const addr = document.createElement('span');
    addr.className = 'proxy-addr';
    addr.textContent = `${proxy.host}:${proxy.port}${proxy.username ? ' · auth' : ''}`;

    info.append(nameRow, addr);

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn-icon';
    editBtn.title = 'Редактировать';
    editBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      startEditProxy(proxy);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-icon delete';
    delBtn.title = 'Удалить';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteProxy(proxy.id);
    });

    actions.append(editBtn, delBtn);
    li.append(info, actions);
    li.addEventListener('click', () => selectProxy(proxy.id));
    proxyList.appendChild(li);
  }
}

function selectProxy(id) {
  testStatus = null;
  saveState({ activeId: id });
}

function startEditProxy(proxy) {
  editingId = proxy.id;
  schemeInput.value = proxy.scheme || 'http';
  nameInput.value = proxy.name || '';
  hostInput.value = proxy.host || '';
  portInput.value = proxy.port || '';
  userInput.value = proxy.username || '';
  passInput.value = proxy.password || '';
  toggleAddForm(true, true);
}

function deleteProxy(id) {
  testStatus = null;
  if (editingId === id) toggleAddForm(false);

  const nextProxies = state.proxies.filter((p) => p.id !== id);
  let nextActiveId = state.activeId;
  let nextEnabled = state.enabled;

  if (state.activeId === id) {
    nextActiveId = nextProxies[0]?.id || null;
    if (!nextActiveId) nextEnabled = false;
  }

  saveState({
    proxies: nextProxies,
    activeId: nextActiveId,
    enabled: nextEnabled
  });
}

function showFormError(msg) {
  formError.textContent = msg;
  formError.classList.remove('hidden');
}

function clearFormError() {
  formError.textContent = '';
  formError.classList.add('hidden');
}

function toggleAddForm(show, keepValues = false) {
  addForm.classList.toggle('hidden', !show);
  toggleAddBtn.classList.toggle('hidden', show);
  clearFormError();
  if (show) {
    if (!keepValues) {
      editingId = null;
      addForm.reset();
    }
    hostInput.focus();
  } else {
    editingId = null;
    addForm.reset();
  }
}

// Автоподстановка host:port при вставке в поле хоста
hostInput.addEventListener('input', () => {
  const raw = hostInput.value.trim();
  const match = raw.match(/^(?:(https?|socks[45]):\/\/)?([^:\s]+):(\d{1,5})$/i);
  if (match) {
    if (match[1]) schemeInput.value = match[1].toLowerCase();
    hostInput.value = match[2];
    portInput.value = match[3];
  }
});

masterToggle.addEventListener('change', () => {
  testStatus = null;
  const nextActiveId = state.activeId || state.proxies[0]?.id || null;
  if (!nextActiveId) {
    masterToggle.checked = false;
    return;
  }
  saveState({
    enabled: masterToggle.checked,
    activeId: nextActiveId
  });
});

testBtn.addEventListener('click', async () => {
  if (testBtn.disabled) return;
  testBtn.disabled = true;
  testBtn.textContent = '...';
  testStatus = null;
  statusLabel.classList.remove('ok', 'err');
  statusLabel.textContent = 'Проверка...';

  const startedAt = performance.now();
  try {
    const res = await fetch('https://api.ipify.org?format=json', {
      cache: 'no-store',
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const ms = Math.round(performance.now() - startedAt);
    testStatus = { ok: true, text: `${data.ip} · ${ms} мс` };
  } catch (err) {
    const activeProxy = state.proxies.find((p) => p.id === state.activeId);
    let text = err.name === 'TimeoutError' ? 'Таймаут' : 'Нет ответа';
    if (activeProxy && activeProxy.scheme.startsWith('socks') && activeProxy.username) {
      text = 'SOCKS auth не подд. в Chrome';
    }
    testStatus = { ok: false, text };
  } finally {
    testBtn.textContent = 'Тест';
    render();
  }
});

toggleAddBtn.addEventListener('click', () => toggleAddForm(true));
cancelAddBtn.addEventListener('click', () => toggleAddForm(false));

addForm.addEventListener('submit', (e) => {
  e.preventDefault();
  clearFormError();

  const host = hostInput.value.trim();
  const port = Number(portInput.value.trim());

  if (!host) {
    showFormError('Укажи хост или IP');
    return;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    showFormError('Порт должен быть от 1 до 65535');
    return;
  }

  const proxyData = {
    scheme: schemeInput.value,
    name: nameInput.value.trim(),
    host,
    port,
    username: userInput.value.trim(),
    password: passInput.value
  };

  if (editingId) {
    const nextProxies = state.proxies.map((p) =>
      p.id === editingId ? { ...p, ...proxyData } : p
    );
    if (editingId === state.activeId) testStatus = null;
    saveState({ proxies: nextProxies });
  } else {
    const newProxy = { id: crypto.randomUUID(), ...proxyData };
    testStatus = null;
    saveState({
      proxies: [...state.proxies, newProxy],
      activeId: newProxy.id
    });
  }
  toggleAddForm(false);
});

loadState();
