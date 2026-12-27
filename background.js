/**
 * Background Service Worker dla wtyczki Sweet.tv Auto-Fullscreen v2.4.0
 * Obsługuje:
 * - przełączanie okna przeglądarki Chrome w stan pełnoekranowy (F11 / OS Fullscreen)
 * - upewnianie się, że sama karta nie jest wyciszona w przeglądarce
 * - automatyczne otwieranie domyślnego kanału po uruchomieniu Chrome (jeśli włączone)
 */

const DEFAULT_CHANNEL_SETTINGS = {
  defaultChannelUrl: "https://sweet.tv/pl-pl/tv/1191-tvn24-hd",
  openOnStartup: false
};

function sanitizeSweetUrl(rawUrl, fallback) {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  let candidate = rawUrl.trim();
  if (!candidate) return fallback;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = 'https://' + candidate;
  }
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (host === 'sweet.tv' || host === 'www.sweet.tv') {
      return parsed.href;
    }
  } catch (e) {
    // nieprawidłowy adres URL
  }
  return fallback;
}

// Po uruchomieniu Google Chrome otwórz domyślny kanał (jeśli opcja jest włączona)
chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(DEFAULT_CHANNEL_SETTINGS, (settings) => {
    if (chrome.runtime.lastError) return;
    if (!settings.openOnStartup) return;

    const targetUrl = sanitizeSweetUrl(
      settings.defaultChannelUrl,
      DEFAULT_CHANNEL_SETTINGS.defaultChannelUrl
    );
    chrome.tabs.create({ url: targetUrl });
    console.log('[Background] Otwarto domyślny kanał przy starcie Chrome:', targetUrl);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'ENTER_FULLSCREEN' && sender.tab?.windowId) {
    if (sender.tab.id && sender.tab.mutedInfo?.muted) {
      chrome.tabs.update(sender.tab.id, { muted: false });
    }

    chrome.windows.update(sender.tab.windowId, { state: 'fullscreen' }, (win) => {
      console.log('[Background] Okno Chrome przełączone w pełny ekran:', win);
      sendResponse({ status: 'fullscreen_activated' });
    });
    return true;
  }

  if (message.action === 'EXIT_FULLSCREEN' && sender.tab?.windowId) {
    chrome.windows.update(sender.tab.windowId, { state: 'normal' }, (win) => {
      console.log('[Background] Okno Chrome przywrócone do normalnego stanu:', win);
      sendResponse({ status: 'fullscreen_exited' });
    });
    return true;
  }

  if (message.action === 'ENSURE_TAB_UNMUTED' && sender.tab?.id) {
    chrome.tabs.update(sender.tab.id, { muted: false }, () => {
      sendResponse({ status: 'tab_unmuted' });
    });
    return true;
  }

  if (message.action === 'OPEN_DEFAULT_CHANNEL') {
    chrome.storage.local.get(DEFAULT_CHANNEL_SETTINGS, (settings) => {
      const targetUrl = sanitizeSweetUrl(
        settings.defaultChannelUrl,
        DEFAULT_CHANNEL_SETTINGS.defaultChannelUrl
      );
      chrome.tabs.create({ url: targetUrl }, (tab) => {
        sendResponse({ status: 'opened', tabId: tab?.id, url: targetUrl });
      });
    });
    return true;
  }
});
