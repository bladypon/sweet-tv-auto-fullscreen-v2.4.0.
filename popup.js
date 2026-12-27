const PRESET_CHANNELS = [
  {
    "name": "TVN24 HD",
    "url": "https://sweet.tv/pl-pl/tv/1191-tvn24-hd"
  },
  {
    "name": "TTV HD",
    "url": "https://sweet.tv/pl-pl/tv/3966-ttv-hd"
  },
  {
    "name": "Polsat HD",
    "url": "https://sweet.tv/pl-pl/tv/1554-polsat-hd"
  },
  {
    "name": "TVP 1 HD",
    "url": "https://sweet.tv/pl-pl/tv/1502-tvp-1-hd"
  },
  {
    "name": "TV4 HD",
    "url": "https://sweet.tv/pl-pl/tv/1555-tv4-hd"
  }
];

const DEFAULTS = {
  defaultChannelUrl: "https://sweet.tv/pl-pl/tv/1191-tvn24-hd",
  onlyDefaultChannel: true,
  openOnStartup: false,
  reloadDelaySeconds: 10,
  fullscreenDelaySeconds: 10,
  showToasts: true,
  autoUnmute: true
};

const presetSelect = document.getElementById('channel-preset');
const channelUrlInput = document.getElementById('channel-url');
const urlErrorEl = document.getElementById('url-error');
const openOnStartupCheckbox = document.getElementById('open-on-startup');
const onlyDefaultCheckbox = document.getElementById('only-default-channel');
const reloadInput = document.getElementById('reload-delay');
const fullscreenInput = document.getElementById('fullscreen-delay');
const autoUnmuteCheckbox = document.getElementById('auto-unmute');
const showToastsCheckbox = document.getElementById('show-toasts');
const statusEl = document.getElementById('save-status');
const openChannelLink = document.getElementById('open-default-channel');

function clampSeconds(value, fallback) {
  const num = parseInt(value, 10);
  if (Number.isNaN(num)) return fallback;
  return Math.min(300, Math.max(1, num));
}

function normalizeChannelUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim();
  if (!candidate) return null;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = 'https://' + candidate;
  }
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'sweet.tv') return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return 'https://sweet.tv' + cleanPath;
  } catch (e) {
    return null;
  }
}

function getChannelLabel(url) {
  const normalized = normalizeChannelUrl(url);
  if (!normalized) return 'Własny kanał';
  const preset = PRESET_CHANNELS.find((c) => normalizeChannelUrl(c.url)?.toLowerCase() === normalized.toLowerCase());
  if (preset) return preset.name;
  try {
    const parsed = new URL(normalized);
    const lastSeg = parsed.pathname.split('/').filter(Boolean).pop() || '';
    const cleaned = lastSeg.replace(/^\d+-/, '').replace(/-/g, ' ').trim();
    return cleaned ? cleaned.toUpperCase() : 'Sweet.tv';
  } catch (e) {
    return 'Sweet.tv';
  }
}

function syncPresetFromUrl(rawUrl) {
  const normalized = normalizeChannelUrl(rawUrl);
  const matchingPreset = normalized
    ? PRESET_CHANNELS.find((c) => normalizeChannelUrl(c.url)?.toLowerCase() === normalized.toLowerCase())
    : null;

  if (presetSelect) {
    presetSelect.value = matchingPreset ? matchingPreset.url : '__custom__';
  }

  if (openChannelLink) {
    const validUrl = normalized || DEFAULTS.defaultChannelUrl;
    openChannelLink.href = validUrl;
    openChannelLink.textContent = 'Otwórz: ' + getChannelLabel(validUrl) + ' ↗';
  }

  if (urlErrorEl) {
    urlErrorEl.classList.toggle('visible', Boolean(rawUrl && rawUrl.trim() && !normalized));
  }
}

function showStatus(msg, isError = false) {
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', isError);
  setTimeout(() => {
    if (statusEl.textContent === msg) {
      statusEl.textContent = '';
      statusEl.classList.remove('error');
    }
  }, 3500);
}

// Wczytaj zapisane ustawienia przy otwarciu okienka
document.addEventListener('DOMContentLoaded', () => {
  chrome.storage.local.get(DEFAULTS, (settings) => {
    const channelUrl = normalizeChannelUrl(settings.defaultChannelUrl) || DEFAULTS.defaultChannelUrl;
    if (channelUrlInput) channelUrlInput.value = channelUrl;
    syncPresetFromUrl(channelUrl);

    if (openOnStartupCheckbox) openOnStartupCheckbox.checked = Boolean(settings.openOnStartup);
    if (onlyDefaultCheckbox) onlyDefaultCheckbox.checked = settings.onlyDefaultChannel !== false;
    if (reloadInput) reloadInput.value = String(clampSeconds(settings.reloadDelaySeconds, DEFAULTS.reloadDelaySeconds));
    if (fullscreenInput) fullscreenInput.value = String(clampSeconds(settings.fullscreenDelaySeconds, DEFAULTS.fullscreenDelaySeconds));
    if (autoUnmuteCheckbox) autoUnmuteCheckbox.checked = settings.autoUnmute !== false;
    if (showToastsCheckbox) showToastsCheckbox.checked = settings.showToasts !== false;
  });
});

// Zmiana kanału w menu rozwijanym
presetSelect?.addEventListener('change', () => {
  const val = presetSelect.value;
  if (val && val !== '__custom__' && channelUrlInput) {
    channelUrlInput.value = val;
    syncPresetFromUrl(val);
  } else if (channelUrlInput) {
    channelUrlInput.focus();
    channelUrlInput.select();
  }
});

// Ręczne wpisywanie adresu kanału
channelUrlInput?.addEventListener('input', () => {
  syncPresetFromUrl(channelUrlInput.value);
});

// Przyciski - / + przy polach liczbowych
document.querySelectorAll('.step-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const targetId = btn.getAttribute('data-target');
    const delta = parseInt(btn.getAttribute('data-delta') || '0', 10);
    const input = targetId ? document.getElementById(targetId) : null;
    if (input) {
      input.value = String(clampSeconds(parseInt(input.value, 10) + delta, 10));
    }
  });
});

function readFormSettings() {
  const normalizedUrl = normalizeChannelUrl(channelUrlInput?.value || '');
  if (!normalizedUrl) {
    if (urlErrorEl) urlErrorEl.classList.add('visible');
    showStatus('⚠️ Podaj poprawny adres z domeny sweet.tv!', true);
    return null;
  }

  return {
    defaultChannelUrl: normalizedUrl,
    openOnStartup: openOnStartupCheckbox ? openOnStartupCheckbox.checked : false,
    onlyDefaultChannel: onlyDefaultCheckbox ? onlyDefaultCheckbox.checked : true,
    reloadDelaySeconds: clampSeconds(reloadInput?.value, DEFAULTS.reloadDelaySeconds),
    fullscreenDelaySeconds: clampSeconds(fullscreenInput?.value, DEFAULTS.fullscreenDelaySeconds),
    autoUnmute: autoUnmuteCheckbox ? autoUnmuteCheckbox.checked : true,
    showToasts: showToastsCheckbox ? showToastsCheckbox.checked : true
  };
}

function saveSettings(callback) {
  const next = readFormSettings();
  if (!next) return;

  if (channelUrlInput) channelUrlInput.value = next.defaultChannelUrl;
  syncPresetFromUrl(next.defaultChannelUrl);
  if (reloadInput) reloadInput.value = String(next.reloadDelaySeconds);
  if (fullscreenInput) fullscreenInput.value = String(next.fullscreenDelaySeconds);

  chrome.storage.local.set(next, () => {
    showStatus('✅ Zapisano: ' + getChannelLabel(next.defaultChannelUrl) + ' (' + next.reloadDelaySeconds + 's + ' + next.fullscreenDelaySeconds + 's)');
    if (callback) callback(next);
  });
}

document.getElementById('save-settings')?.addEventListener('click', () => {
  saveSettings();
});

document.getElementById('save-and-reload')?.addEventListener('click', () => {
  saveSettings(async (saved) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id && tab.url && tab.url.includes('sweet.tv')) {
      const currentNorm = normalizeChannelUrl(tab.url)?.toLowerCase();
      const targetNorm = saved.defaultChannelUrl.toLowerCase();

      // Wyczyść zapamiętany stan sesji kanałów w bieżącej karcie
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          Object.keys(sessionStorage).forEach((k) => {
            if (k.startsWith('sweet_auto_') || k.startsWith('tvn24_auto_')) {
              sessionStorage.removeItem(k);
            }
          });
        }
      });

      if (currentNorm === targetNorm) {
        chrome.tabs.reload(tab.id);
      } else {
        chrome.tabs.update(tab.id, { url: saved.defaultChannelUrl });
      }
    } else {
      chrome.tabs.create({ url: saved.defaultChannelUrl });
    }
  });
});

document.getElementById('toggle-fullscreen')?.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.windowId) return;

  chrome.windows.get(tab.windowId, (win) => {
    const enter = win.state !== 'fullscreen';
    chrome.windows.update(tab.windowId, { state: enter ? 'fullscreen' : 'normal' });

    if (tab.id && tab.url && tab.url.includes('sweet.tv')) {
      chrome.tabs.sendMessage(
        tab.id,
        { action: enter ? 'ENTER_CINEMA_FULLSCREEN' : 'EXIT_CINEMA_FULLSCREEN' },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }
  });
});
