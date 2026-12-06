importScripts('shared.js');

const BADGE_COLORS = {
  ON: '#20808D',
  OFF: '#64645F',
  TEXT: '#FFFFFF'
};

let authAttempts = new Map();
let isTesting = false;

async function getState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.ENABLED,
    STORAGE_KEYS.ACTIVE_ID,
    STORAGE_KEYS.PROXIES,
    STORAGE_KEYS.MODE,
    STORAGE_KEYS.INCLUDED_SITES,
    STORAGE_KEYS.EXCLUDED_SITES
  ]);
  return {
    enabled: Boolean(data[STORAGE_KEYS.ENABLED]),
    activeId: data[STORAGE_KEYS.ACTIVE_ID] || null,
    proxies: Array.isArray(data[STORAGE_KEYS.PROXIES]) ? data[STORAGE_KEYS.PROXIES] : [],
    mode: data[STORAGE_KEYS.MODE] === PROXY_MODES.SELECTED ? PROXY_MODES.SELECTED : PROXY_MODES.ALL,
    includedSites: Array.isArray(data[STORAGE_KEYS.INCLUDED_SITES]) ? data[STORAGE_KEYS.INCLUDED_SITES] : [],
    excludedSites: Array.isArray(data[STORAGE_KEYS.EXCLUDED_SITES]) ? data[STORAGE_KEYS.EXCLUDED_SITES] : []
  };
}

function buildPacScript(proxy, mode, sites, includeTestHost) {
  const schemeMap = {
    http: 'PROXY',
    https: 'HTTPS',
    socks4: 'SOCKS4',
    socks5: 'SOCKS5'
  };
  const directive = schemeMap[proxy.scheme] || 'PROXY';
  const host = proxy.host.includes(':') && !proxy.host.startsWith('[')
    ? `[${proxy.host}]`
    : proxy.host;
  const proxyResult = `${directive} ${host}:${Number(proxy.port)}`;

  return `function FindProxyForURL(url, host) {
  var h = (host || '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') {
    return 'DIRECT';
  }
  if (${JSON.stringify(Boolean(includeTestHost))} && h === 'api.ipify.org') {
    return ${JSON.stringify(proxyResult)};
  }
  var sites = ${JSON.stringify(sites)};
  var matched = false;
  for (var i = 0; i < sites.length; i++) {
    var rule = sites[i];
    if (h === rule || (h.length > rule.length && h.slice(-(rule.length + 1)) === '.' + rule)) {
      matched = true;
      break;
    }
  }
  if (${JSON.stringify(mode)} === 'selected') {
    return matched ? ${JSON.stringify(proxyResult)} : 'DIRECT';
  }
  return matched ? 'DIRECT' : ${JSON.stringify(proxyResult)};
}`;
}

async function applyProxySettings() {
  const state = await getState();
  const { enabled, activeId, proxies, mode, includedSites, excludedSites } = state;
  const activeProxy = proxies.find((p) => p.id === activeId) || null;

  if (!enabled || !activeProxy) {
    await chrome.proxy.settings.set({
      value: { mode: 'direct' },
      scope: 'regular'
    });
    await updateAllBadges(state);
    return;
  }

  let config;
  if (mode === PROXY_MODES.ALL && excludedSites.length === 0 && !isTesting) {
    config = {
      mode: 'fixed_servers',
      rules: {
        singleProxy: {
          scheme: activeProxy.scheme || 'http',
          host: activeProxy.host,
          port: Number(activeProxy.port)
        },
        bypassList: ['localhost', '127.0.0.1', '::1']
      }
    };
  } else {
    const sites = mode === PROXY_MODES.SELECTED ? includedSites : excludedSites;
    config = {
      mode: 'pac_script',
      pacScript: {
        data: buildPacScript(activeProxy, mode, sites, isTesting)
      }
    };
  }

  await chrome.proxy.settings.set({
    value: config,
    scope: 'regular'
  });
  await updateAllBadges(state);
}

async function updateTabBadge(tab, state) {
  if (!tab || typeof tab.id !== 'number') return;

  const activeProxy = state.proxies.find((p) => p.id === state.activeId) || null;
  const isRunning = state.enabled && Boolean(activeProxy);

  try {
    if (!isRunning) {
      await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
      return;
    }

    const host = extractTabDomain(tab.url);
    if (!host) {
      await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
      return;
    }

    const proxied = isHostProxied(host, state.mode, state.includedSites, state.excludedSites);
    if (proxied) {
      await chrome.action.setBadgeText({ tabId: tab.id, text: 'ON' });
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: BADGE_COLORS.ON });
      await chrome.action.setBadgeTextColor({ tabId: tab.id, color: BADGE_COLORS.TEXT });
    } else if (state.mode === PROXY_MODES.ALL) {
      await chrome.action.setBadgeText({ tabId: tab.id, text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: BADGE_COLORS.OFF });
      await chrome.action.setBadgeTextColor({ tabId: tab.id, color: BADGE_COLORS.TEXT });
    } else {
      await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
    }
  } catch {
    // Вкладка могла закрыться до завершения обновления
  }
}

async function updateAllBadges(state) {
  await chrome.action.setBadgeText({ text: '' });
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => updateTabBadge(tab, state)));
}

// Обработка proxy-авторизации через webRequestAuthProvider (MV3)
chrome.webRequest.onAuthRequired.addListener(
  (details, asyncCallback) => {
    if (!details.isProxy) {
      asyncCallback({});
      return;
    }

    getState()
      .then(({ enabled, activeId, proxies }) => {
        if (!enabled) {
          asyncCallback({});
          return;
        }
        const activeProxy = proxies.find((p) => p.id === activeId);
        if (!activeProxy || !activeProxy.username) {
          asyncCallback({});
          return;
        }

        // Ограничиваем число попыток для одного requestId, чтобы не уйти в бесконечный цикл при неверном пароле
        const count = authAttempts.get(details.requestId) || 0;
        if (count >= 2) {
          authAttempts.delete(details.requestId);
          asyncCallback({ cancel: true });
          return;
        }
        authAttempts.set(details.requestId, count + 1);

        asyncCallback({
          authCredentials: {
            username: activeProxy.username,
            password: activeProxy.password || ''
          }
        });
      })
      .catch(() => asyncCallback({}));
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking']
);

chrome.webRequest.onCompleted.addListener(
  (details) => authAttempts.delete(details.requestId),
  { urls: ['<all_urls>'] }
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => authAttempts.delete(details.requestId),
  { urls: ['<all_urls>'] }
);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'TEST_PROXY') return;

  (async () => {
    isTesting = true;
    await applyProxySettings();
    const startedAt = Date.now();
    try {
      const res = await fetch('https://api.ipify.org?format=json', {
        cache: 'no-store',
        signal: AbortSignal.timeout(6000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const ms = Date.now() - startedAt;
      sendResponse({ ok: true, ip: data.ip, ms });
    } catch (err) {
      sendResponse({ ok: false, isTimeout: err.name === 'TimeoutError' });
    } finally {
      isTesting = false;
      await applyProxySettings();
    }
  })();

  return true;
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const [tab, state] = await Promise.all([chrome.tabs.get(tabId), getState()]);
    await updateTabBadge(tab, state);
  } catch {
    // Вкладка уже закрыта
  }
});

chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'loading') return;
  const state = await getState();
  await updateTabBadge(tab, state);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (
    changes[STORAGE_KEYS.ENABLED] ||
    changes[STORAGE_KEYS.ACTIVE_ID] ||
    changes[STORAGE_KEYS.PROXIES] ||
    changes[STORAGE_KEYS.MODE] ||
    changes[STORAGE_KEYS.INCLUDED_SITES] ||
    changes[STORAGE_KEYS.EXCLUDED_SITES]
  ) {
    applyProxySettings();
  }
});

chrome.runtime.onInstalled.addListener(() => {
  applyProxySettings();
});

chrome.runtime.onStartup.addListener(() => {
  applyProxySettings();
});
