const STORAGE_KEYS = {
  ENABLED: 'proxyEnabled',
  ACTIVE_ID: 'activeProxyId',
  PROXIES: 'proxies'
};

let authAttempts = new Map();

async function getState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.ENABLED,
    STORAGE_KEYS.ACTIVE_ID,
    STORAGE_KEYS.PROXIES
  ]);
  return {
    enabled: Boolean(data[STORAGE_KEYS.ENABLED]),
    activeId: data[STORAGE_KEYS.ACTIVE_ID] || null,
    proxies: Array.isArray(data[STORAGE_KEYS.PROXIES]) ? data[STORAGE_KEYS.PROXIES] : []
  };
}

async function applyProxySettings() {
  const { enabled, activeId, proxies } = await getState();
  const activeProxy = proxies.find((p) => p.id === activeId) || null;

  if (!enabled || !activeProxy) {
    await chrome.proxy.settings.set({
      value: { mode: 'direct' },
      scope: 'regular'
    });
    await updateBadge(false);
    return;
  }

  const config = {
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

  await chrome.proxy.settings.set({
    value: config,
    scope: 'regular'
  });
  await updateBadge(true);
}

async function updateBadge(isActive) {
  if (isActive) {
    await chrome.action.setBadgeText({ text: 'ON' });
    await chrome.action.setBadgeBackgroundColor({ color: '#20808D' });
    await chrome.action.setBadgeTextColor({ color: '#FFFFFF' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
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

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (
    changes[STORAGE_KEYS.ENABLED] ||
    changes[STORAGE_KEYS.ACTIVE_ID] ||
    changes[STORAGE_KEYS.PROXIES]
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
