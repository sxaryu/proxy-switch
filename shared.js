const STORAGE_KEYS = {
  ENABLED: 'proxyEnabled',
  ACTIVE_ID: 'activeProxyId',
  PROXIES: 'proxies',
  MODE: 'proxyMode',
  INCLUDED_SITES: 'includedSites',
  EXCLUDED_SITES: 'excludedSites'
};

const PROXY_MODES = {
  ALL: 'all',
  SELECTED: 'selected'
};

function normalizeDomain(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';

  value = value.replace(/^\*\./, '');
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  const withScheme = hasScheme ? value : `http://${value}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return '';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }

  let hostname = parsed.hostname.toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!hostname) return '';

  if (/^www\.[^.]+\./.test(hostname)) {
    hostname = hostname.slice(4);
  }

  // Требуем хотя бы точку (домен/IPv4) или двоеточие (IPv6)
  if (!hostname.includes('.') && !hostname.includes(':')) {
    return '';
  }

  return hostname;
}

function extractTabDomain(url) {
  if (!url) return '';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }
  return normalizeDomain(parsed.hostname);
}

function findMatchingRule(host, rules) {
  if (!host || !Array.isArray(rules)) return null;
  const h = host.toLowerCase();
  for (const rule of rules) {
    if (h === rule || h.endsWith(`.${rule}`)) {
      return rule;
    }
  }
  return null;
}

function isHostProxied(host, mode, includedSites, excludedSites) {
  if (!host) return false;
  if (mode === PROXY_MODES.SELECTED) {
    return Boolean(findMatchingRule(host, includedSites));
  }
  return !findMatchingRule(host, excludedSites);
}
