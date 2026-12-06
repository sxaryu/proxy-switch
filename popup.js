const masterToggle = document.getElementById('masterToggle');
const testBtn = document.getElementById('testBtn');
const statusDot = document.getElementById('statusDot');
const statusLabel = document.getElementById('statusLabel');

const modeAllBtn = document.getElementById('modeAllBtn');
const modeSelectedBtn = document.getElementById('modeSelectedBtn');
const currentSiteHost = document.getElementById('currentSiteHost');
const currentSiteStatus = document.getElementById('currentSiteStatus');
const siteToggleWrap = document.getElementById('siteToggleWrap');
const siteToggle = document.getElementById('siteToggle');
const sitesSectionTitle = document.getElementById('sitesSectionTitle');
const toggleAddSiteBtn = document.getElementById('toggleAddSiteBtn');
const addSiteForm = document.getElementById('addSiteForm');
const siteInput = document.getElementById('siteInput');
const cancelAddSiteBtn = document.getElementById('cancelAddSiteBtn');
const siteFormError = document.getElementById('siteFormError');
const siteList = document.getElementById('siteList');
const siteEmpty = document.getElementById('siteEmpty');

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
  proxies: [],
  mode: PROXY_MODES.ALL,
  includedSites: [],
  excludedSites: []
};
let currentHost = '';
let editingId = null;
let testStatus = null; // { ok: boolean, text: string } | null

function getActiveListKey() {
  return state.mode === PROXY_MODES.SELECTED ? 'includedSites' : 'excludedSites';
}

async function loadState() {
  const [data, tabs] = await Promise.all([
    chrome.storage.local.get([
      STORAGE_KEYS.ENABLED,
      STORAGE_KEYS.ACTIVE_ID,
      STORAGE_KEYS.PROXIES,
      STORAGE_KEYS.MODE,
      STORAGE_KEYS.INCLUDED_SITES,
      STORAGE_KEYS.EXCLUDED_SITES
    ]),
    chrome.tabs.query({ active: true, currentWindow: true })
  ]);

  currentHost = extractTabDomain(tabs[0]?.url);
  state = {
    enabled: Boolean(data[STORAGE_KEYS.ENABLED]),
    activeId: data[STORAGE_KEYS.ACTIVE_ID] || null,
    proxies: Array.isArray(data[STORAGE_KEYS.PROXIES]) ? data[STORAGE_KEYS.PROXIES] : [],
    mode: data[STORAGE_KEYS.MODE] === PROXY_MODES.SELECTED ? PROXY_MODES.SELECTED : PROXY_MODES.ALL,
    includedSites: Array.isArray(data[STORAGE_KEYS.INCLUDED_SITES]) ? data[STORAGE_KEYS.INCLUDED_SITES] : [],
    excludedSites: Array.isArray(data[STORAGE_KEYS.EXCLUDED_SITES]) ? data[STORAGE_KEYS.EXCLUDED_SITES] : []
  };
  render();
}

async function saveState(patch) {
  state = { ...state, ...patch };
  await chrome.storage.local.set({
    [STORAGE_KEYS.ENABLED]: state.enabled,
    [STORAGE_KEYS.ACTIVE_ID]: state.activeId,
    [STORAGE_KEYS.PROXIES]: state.proxies,
    [STORAGE_KEYS.MODE]: state.mode,
    [STORAGE_KEYS.INCLUDED_SITES]: state.includedSites,
    [STORAGE_KEYS.EXCLUDED_SITES]: state.excludedSites
  });
  render();
}

function renderSiteSection(isRunning) {
  const isSelectedMode = state.mode === PROXY_MODES.SELECTED;
  modeAllBtn.classList.toggle('active', !isSelectedMode);
  modeAllBtn.setAttribute('aria-selected', String(!isSelectedMode));
  modeSelectedBtn.classList.toggle('active', isSelectedMode);
  modeSelectedBtn.setAttribute('aria-selected', String(isSelectedMode));

  const listKey = getActiveListKey();
  const sites = state[listKey];

  if (!currentHost) {
    currentSiteHost.textContent = 'Системная страница';
    currentSiteStatus.textContent = 'Прокси не применяется';
    currentSiteStatus.classList.remove('proxied');
    siteToggleWrap.classList.add('hidden');
  } else {
    const proxied = isHostProxied(currentHost, state.mode, state.includedSites, state.excludedSites);
    const matchedRule = findMatchingRule(currentHost, sites);

    currentSiteHost.textContent = currentHost;
    siteToggleWrap.classList.remove('hidden');
    siteToggle.checked = proxied;

    let statusText;
    if (isRunning) {
      statusText = proxied ? 'Через прокси' : 'Напрямую';
    } else {
      statusText = proxied ? 'Включён (прокси на паузе)' : 'Напрямую';
    }
    if (matchedRule && matchedRule !== currentHost) {
      statusText += ` · ${matchedRule}`;
    }

    currentSiteStatus.textContent = statusText;
    currentSiteStatus.classList.toggle('proxied', isRunning && proxied);
  }

  const countSuffix = sites.length > 0 ? ` (${sites.length})` : '';
  sitesSectionTitle.textContent = isSelectedMode
    ? `Сайты через прокси${countSuffix}`
    : `Исключения (напрямую)${countSuffix}`;

  siteList.innerHTML = '';
  const hasSites = sites.length > 0;
  siteEmpty.classList.toggle('hidden', hasSites);
  if (!hasSites) {
    siteEmpty.textContent = isSelectedMode
      ? 'Список пуст — включи текущий сайт или добавь домен'
      : 'Нет исключений — прокси работает на всех сайтах';
  }

  const currentMatch = findMatchingRule(currentHost, sites);
  for (const domain of sites) {
    const li = document.createElement('li');
    li.className = 'site-chip' + (domain === currentMatch ? ' current' : '');

    const text = document.createElement('span');
    text.className = 'site-chip-text';
    text.textContent = domain;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'site-chip-del';
    delBtn.title = `Удалить ${domain}`;
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => removeSite(domain));

    li.append(text, delBtn);
    siteList.appendChild(li);
  }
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

  renderSiteSection(isRunning);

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

function setMode(mode) {
  if (state.mode === mode) return;
  toggleAddSiteForm(false);
  saveState({ mode });
}

function removeSite(domain) {
  const listKey = getActiveListKey();
  const nextList = state[listKey].filter((item) => item !== domain);
  saveState({ [listKey]: nextList });
}

function showSiteFormError(msg) {
  siteFormError.textContent = msg;
  siteFormError.classList.remove('hidden');
}

function clearSiteFormError() {
  siteFormError.textContent = '';
  siteFormError.classList.add('hidden');
}

function toggleAddSiteForm(show) {
  addSiteForm.classList.toggle('hidden', !show);
  toggleAddSiteBtn.classList.toggle('hidden', show);
  clearSiteFormError();
  if (show) {
    addSiteForm.reset();
    siteInput.focus();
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

modeAllBtn.addEventListener('click', () => setMode(PROXY_MODES.ALL));
modeSelectedBtn.addEventListener('click', () => setMode(PROXY_MODES.SELECTED));

siteToggle.addEventListener('change', () => {
  if (!currentHost) return;
  const listKey = getActiveListKey();
  const currentList = state[listKey];
  const matchedRule = findMatchingRule(currentHost, currentList);
  const wantProxy = siteToggle.checked;
  const shouldBeInList = state.mode === PROXY_MODES.SELECTED ? wantProxy : !wantProxy;

  let nextList;
  if (shouldBeInList) {
    nextList = matchedRule ? currentList : [currentHost, ...currentList];
  } else {
    const target = matchedRule || currentHost;
    nextList = currentList.filter((item) => item !== target);
  }
  saveState({ [listKey]: nextList });
});

toggleAddSiteBtn.addEventListener('click', () => toggleAddSiteForm(true));
cancelAddSiteBtn.addEventListener('click', () => toggleAddSiteForm(false));

addSiteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  clearSiteFormError();

  const domain = normalizeDomain(siteInput.value);
  if (!domain) {
    showSiteFormError('Укажи корректный домен (напр. example.com)');
    return;
  }

  const listKey = getActiveListKey();
  if (state[listKey].includes(domain)) {
    showSiteFormError('Этот сайт уже в списке');
    return;
  }

  saveState({ [listKey]: [domain, ...state[listKey]] });
  toggleAddSiteForm(false);
});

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

  try {
    const res = await chrome.runtime.sendMessage({ type: 'TEST_PROXY' });
    if (res && res.ok) {
      testStatus = { ok: true, text: `${res.ip} · ${res.ms} мс` };
    } else {
      const activeProxy = state.proxies.find((p) => p.id === state.activeId);
      let text = res && res.isTimeout ? 'Таймаут' : 'Нет ответа';
      if (activeProxy && activeProxy.scheme.startsWith('socks') && activeProxy.username) {
        text = 'SOCKS auth не подд. в Chrome';
      }
      testStatus = { ok: false, text };
    }
  } catch {
    testStatus = { ok: false, text: 'Нет ответа' };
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
