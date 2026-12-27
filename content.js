/**
 * Sweet.tv Auto-Refresh & Fullscreen Chrome Extension v2.4.0
 * KROK 1: Sprawdzenie, czy otwarta strona odpowiada wybranemu domyślnemu kanałowi (lub dowolnemu kanałowi /tv/).
 * KROK 2: Odczekanie skonfigurowanego czasu i odświeżenie (usunięcie banerów reklamowych).
 * KROK 3: Odczekanie skonfigurowanego czasu, odciszenie odtwarzacza, dwuklik w centrum i pełny ekran.
 * Wszystkie ustawienia (kanał domyślny, czasy, opcje) są pobierane dynamicznie z chrome.storage.local.
 */
(function() {
  'use strict';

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

  const DEFAULT_SETTINGS = {
    defaultChannelUrl: "https://sweet.tv/pl-pl/tv/1191-tvn24-hd",
    onlyDefaultChannel: true,
    reloadDelaySeconds: 10,
    fullscreenDelaySeconds: 10,
    showToasts: true,
    autoUnmute: true
  };

  const ENABLE_PLAYER_BUTTON_FALLBACK = true;
  const FULLSCREEN_MODE = "HYBRID"; // 'HYBRID', 'WINDOW_CINEMA', 'DEEP_SYNTHETIC'

  function normalizeSweetChannelUrl(rawUrl) {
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
      const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
      return {
        host,
        pathname,
        normalized: 'https://sweet.tv' + pathname
      };
    } catch (e) {
      return null;
    }
  }

  function getChannelLabel(url) {
    const norm = normalizeSweetChannelUrl(url);
    if (!norm) return 'Sweet.tv';
    const preset = PRESET_CHANNELS.find((c) => {
      const pNorm = normalizeSweetChannelUrl(c.url);
      return pNorm && pNorm.pathname === norm.pathname;
    });
    if (preset) return preset.name;
    const lastSeg = norm.pathname.split('/').filter(Boolean).pop() || '';
    const cleaned = lastSeg.replace(/^\d+-/, '').replace(/-/g, ' ').trim();
    return cleaned ? cleaned.toUpperCase() : 'Sweet.tv';
  }

  // Stan i funkcje pełnego ekranu (bez listy kanałów i bocznych paneli Sweet.tv)
  const STYLE_ID = 'sweet-auto-cinema-style';
  let isCinemaActive = false;
  let exitListenersBound = false;
  let playbackTimers = [];
  let cinemaEnteredAt = 0;
  let lastUserPauseIntentAt = 0;
  let pauseListenerVideo = null;
  let pauseListenerHandler = null;

  function clearPlaybackTimers() {
    while (playbackTimers.length > 0) {
      clearTimeout(playbackTimers.pop());
    }
    if (pauseListenerVideo && pauseListenerHandler) {
      pauseListenerVideo.removeEventListener('pause', pauseListenerHandler);
    }
    pauseListenerVideo = null;
    pauseListenerHandler = null;
  }

  function dispatchLeftClickOnVideo(video) {
    if (!video) return;
    const rect = video.getBoundingClientRect();
    const cx = rect.width > 50 ? Math.floor(rect.left + rect.width / 2) : Math.floor(window.innerWidth / 2);
    const cy = rect.height > 50 ? Math.floor(rect.top + rect.height / 2) : Math.floor(window.innerHeight / 2);
    const target = document.elementFromPoint(cx, cy) || video;

    const baseOpts = (buttons) => ({
      bubbles: true,
      cancelable: true,
      view: window,
      detail: 1,
      clientX: cx,
      clientY: cy,
      screenX: (window.screenX || 0) + cx,
      screenY: (window.screenY || 0) + cy,
      button: 0,
      buttons
    });

    if (window.PointerEvent) {
      try {
        target.dispatchEvent(new PointerEvent('pointerdown', { ...baseOpts(1), isPrimary: true }));
      } catch (e) {}
    }
    target.dispatchEvent(new MouseEvent('mousedown', baseOpts(1)));
    if (window.PointerEvent) {
      try {
        target.dispatchEvent(new PointerEvent('pointerup', { ...baseOpts(0), isPrimary: true }));
      } catch (e) {}
    }
    target.dispatchEvent(new MouseEvent('mouseup', baseOpts(0)));
    target.dispatchEvent(new MouseEvent('click', baseOpts(0)));
  }

  function tryClickPlayButton() {
    const selectors = [
      'button[aria-label*="odtwórz" i]',
      'button[aria-label*="odtworz" i]',
      'button[aria-label*="wznów" i]',
      'button[aria-label*="wznow" i]',
      'button[aria-label*="play" i]',
      'button[title*="odtwórz" i]',
      'button[title*="play" i]',
      '.vjs-play-control.vjs-paused',
      'button[class*="play-btn" i]',
      'button[class*="play_btn" i]'
    ];
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      if (!btn || typeof btn.click !== 'function') continue;
      const meta = [
        btn.getAttribute('aria-label') || '',
        btn.getAttribute('title') || '',
        btn.className || ''
      ].join(' ').toLowerCase();
      if (/replay|playlist|player|autoplay|display|pause|pauz|stop|mute|volume|sound|audio|wycisz|fullscreen|list|channel|kana|sidebar|menu/.test(meta)) {
        continue;
      }
      try {
        btn.click();
        return true;
      } catch (e) {}
    }
    return false;
  }

  function ensureVideoPlaying(reason) {
    if (!isCinemaActive) return;
    const video = findMainVideo();
    if (!video) return;
    if (!video.paused && !video.ended) return;
    if (Date.now() - lastUserPauseIntentAt < 1500) return;

    console.info(`[Sweet.tv Auto] ▶ Odtwarzanie wstrzymane (${reason}) — kliknięcie LPM i wznowienie...`);
    dispatchLeftClickOnVideo(video);

    const fallbackId = setTimeout(() => {
      if (!isCinemaActive) return;
      const currentVideo = findMainVideo();
      if (!currentVideo || (!currentVideo.paused && !currentVideo.ended)) return;
      if (Date.now() - lastUserPauseIntentAt < 1500) return;

      tryClickPlayButton();
      const playPromise = currentVideo.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          console.warn('[Sweet.tv Auto] Odtwarzanie z dźwiękiem zablokowane po pełnym ekranie:', err.message);
          currentVideo.muted = true;
          currentVideo.play().catch(() => {});
        });
      }
    }, 220);
    playbackTimers.push(fallbackId);
  }

  function schedulePlaybackResume(video) {
    clearPlaybackTimers();
    cinemaEnteredAt = Date.now();

    pauseListenerVideo = video;
    pauseListenerHandler = () => {
      if (!isCinemaActive) return;
      if (Date.now() - cinemaEnteredAt > 4000) return;
      if (Date.now() - lastUserPauseIntentAt < 1000) return;
      const resumeId = setTimeout(() => ensureVideoPlaying('auto-pause'), 200);
      playbackTimers.push(resumeId);
    };
    video.addEventListener('pause', pauseListenerHandler);

    [180, 600, 1200, 2200, 3200].forEach((delay) => {
      const id = setTimeout(() => ensureVideoPlaying(`check-${delay}ms`), delay);
      playbackTimers.push(id);
    });
  }

  function findMainVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;
    let best = videos[0];
    let bestArea = 0;
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  function ensureCinemaStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html.sweet-auto-html-fullscreen,
      body.sweet-auto-body-fullscreen {
        overflow: hidden !important;
        background: #000000 !important;
        margin: 0 !important;
        padding: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
      }
      .sweet-auto-fs-hidden {
        display: none !important;
        visibility: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
      .sweet-auto-fs-ancestor {
        position: static !important;
        transform: none !important;
        filter: none !important;
        perspective: none !important;
        clip-path: none !important;
        contain: none !important;
        backdrop-filter: none !important;
        overflow: visible !important;
        width: auto !important;
        height: auto !important;
        max-width: none !important;
        max-height: none !important;
        min-width: 0 !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        background: transparent !important;
        z-index: auto !important;
      }
      video.sweet-auto-fs-video {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        inset: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        min-width: 100vw !important;
        min-height: 100vh !important;
        max-width: 100vw !important;
        max-height: 100vh !important;
        object-fit: contain !important;
        background: #000000 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        z-index: 2147483645 !important;
        transform: none !important;
        visibility: visible !important;
        opacity: 1 !important;
        display: block !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function isolateVideoOnly(video) {
    if (!video) return;
    const skipTags = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TITLE']);

    // Wyczyść poprzednie znaczniki przed ponownym zastosowaniem
    document.querySelectorAll('.sweet-auto-fs-hidden').forEach((el) => el.classList.remove('sweet-auto-fs-hidden'));
    document.querySelectorAll('.sweet-auto-fs-ancestor').forEach((el) => el.classList.remove('sweet-auto-fs-ancestor'));
    document.querySelectorAll('video.sweet-auto-fs-video').forEach((el) => el.classList.remove('sweet-auto-fs-video'));

    // Przejdź od <video> w górę do <body> i ukryj wszystkie elementy obok (lista kanałów, menu, EPG, banery)
    let node = video;
    while (node && node !== document.body && node !== document.documentElement) {
      const parent = node.parentElement;
      if (!parent) break;

      if (parent !== document.body && parent !== document.documentElement) {
        parent.classList.add('sweet-auto-fs-ancestor');
      }

      for (const sibling of Array.from(parent.children)) {
        if (sibling === node) continue;
        if (sibling.id === 'sweet-auto-ext-toast') continue;
        if (skipTags.has(sibling.tagName)) continue;
        sibling.classList.add('sweet-auto-fs-hidden');
      }

      node = parent;
    }

    video.classList.add('sweet-auto-fs-video');
    document.documentElement.classList.add('sweet-auto-html-fullscreen');
    document.body.classList.add('sweet-auto-body-fullscreen');
  }

  function bindExitListeners() {
    if (exitListenersBound) return;
    exitListenersBound = true;

    window.addEventListener('keydown', (e) => {
      if (e.isTrusted && isCinemaActive && (e.key === ' ' || e.key === 'k' || e.key === 'K' || e.key === 'MediaPlayPause')) {
        lastUserPauseIntentAt = Date.now();
      }
      if (e.key === 'Escape' && isCinemaActive) {
        exitCinemaMode();
        try {
          chrome.runtime.sendMessage({ action: 'EXIT_FULLSCREEN' });
        } catch (err) {}
      }
    });

    // Zapamiętaj świadome kliknięcie użytkownika, żeby nie wznawiać ręcznej pauzy
    document.addEventListener('click', (e) => {
      if (e.isTrusted && isCinemaActive) {
        lastUserPauseIntentAt = Date.now();
      }
    }, true);

    // Fizyczny dwuklik na pełnym ekranie przywraca normalny widok z listą kanałów
    document.addEventListener('dblclick', (e) => {
      if (!e.isTrusted || !isCinemaActive) return;
      exitCinemaMode();
      try {
        chrome.runtime.sendMessage({ action: 'EXIT_FULLSCREEN' });
      } catch (err) {}
    });
  }

  function enableCinemaModeOnSweetPlayer(attempt = 0) {
    ensureCinemaStyles();
    const video = findMainVideo();

    if (!video) {
      if (attempt < 10) {
        setTimeout(() => enableCinemaModeOnSweetPlayer(attempt + 1), 300);
      }
      return;
    }

    isCinemaActive = true;
    isolateVideoOnly(video);
    bindExitListeners();
    schedulePlaybackResume(video);

    // Ponów ukrycie ewentualnych późno ładowanych paneli listy kanałów
    [400, 1200, 2500].forEach((delay) => {
      const id = setTimeout(() => {
        if (!isCinemaActive) return;
        const currentVideo = findMainVideo();
        if (currentVideo) {
          isolateVideoOnly(currentVideo);
          if (currentVideo !== pauseListenerVideo) {
            schedulePlaybackResume(currentVideo);
          }
        }
      }, delay);
      playbackTimers.push(id);
    });
  }

  function exitCinemaMode() {
    isCinemaActive = false;
    clearPlaybackTimers();
    document.querySelectorAll('.sweet-auto-fs-hidden').forEach((el) => el.classList.remove('sweet-auto-fs-hidden'));
    document.querySelectorAll('.sweet-auto-fs-ancestor').forEach((el) => el.classList.remove('sweet-auto-fs-ancestor'));
    document.querySelectorAll('video.sweet-auto-fs-video').forEach((el) => el.classList.remove('sweet-auto-fs-video'));
    document.documentElement.classList.remove('sweet-auto-html-fullscreen');
    document.body.classList.remove('sweet-auto-body-fullscreen');

    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      document.exitFullscreen().catch(() => {});
    }
  }

  // Obsługa ręcznego przycisku „Włącz/Wyłącz pełny ekran teraz” z panelu wtyczki
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.action === 'TOGGLE_CINEMA_FULLSCREEN') {
          if (isCinemaActive || document.fullscreenElement) {
            exitCinemaMode();
            sendResponse({ active: false });
          } else {
            enableCinemaModeOnSweetPlayer();
            sendResponse({ active: true });
          }
          return true;
        }
        if (message.action === 'ENTER_CINEMA_FULLSCREEN') {
          enableCinemaModeOnSweetPlayer();
          sendResponse({ active: true });
          return true;
        }
        if (message.action === 'EXIT_CINEMA_FULLSCREEN') {
          exitCinemaMode();
          sendResponse({ active: false });
          return true;
        }
      });
    }
  } catch (e) {}

  // Pobierz aktualne ustawienia z pamięci wtyczki (ustawiane w panelu po kliknięciu ikony)
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(DEFAULT_SETTINGS, (storedSettings) => {
        if (chrome.runtime.lastError) {
          initWithSettings(DEFAULT_SETTINGS);
        } else {
          initWithSettings({
            defaultChannelUrl: storedSettings.defaultChannelUrl || DEFAULT_SETTINGS.defaultChannelUrl,
            onlyDefaultChannel: storedSettings.onlyDefaultChannel !== false,
            reloadDelaySeconds: Number(storedSettings.reloadDelaySeconds) || DEFAULT_SETTINGS.reloadDelaySeconds,
            fullscreenDelaySeconds: Number(storedSettings.fullscreenDelaySeconds) || DEFAULT_SETTINGS.fullscreenDelaySeconds,
            showToasts: storedSettings.showToasts !== false,
            autoUnmute: storedSettings.autoUnmute !== false
          });
        }
      });
    } else {
      initWithSettings(DEFAULT_SETTINGS);
    }
  } catch (err) {
    initWithSettings(DEFAULT_SETTINGS);
  }

  function initWithSettings(settings) {
    const currentNorm = normalizeSweetChannelUrl(window.location.href);
    const targetNorm = normalizeSweetChannelUrl(settings.defaultChannelUrl);

    if (!currentNorm) return;

    // Sprawdź dopasowanie do wybranego domyślnego kanału
    if (settings.onlyDefaultChannel) {
      if (!targetNorm || currentNorm.pathname !== targetNorm.pathname) {
        console.info(
          '[Sweet.tv Auto] Pominięto — aktywny jest tylko kanał domyślny:',
          targetNorm ? targetNorm.normalized : settings.defaultChannelUrl
        );
        return;
      }
    } else {
      // Gdy tryb "tylko domyślny kanał" jest wyłączony, działaj wyłącznie na stronach kanałów (/tv/)
      if (!currentNorm.pathname.includes('/tv/')) {
        return;
      }
    }

    const channelLabel = getChannelLabel(window.location.href);
    const channelSlug = currentNorm.pathname.replace(/[^a-z0-9]/gi, '_');

    // Klucze sesji przypisane do konkretnego kanału (zmiana kanału w tej samej karcie zadziała poprawnie)
    const KEY_REFRESHED = 'sweet_auto_refreshed_v2_' + channelSlug;
    const KEY_FULLSCREEN = 'sweet_auto_fullscreen_done_v2_' + channelSlug;

    if (sessionStorage.getItem(KEY_FULLSCREEN) === 'true') {
      console.info(`[Sweet.tv Auto] ✅ Skrypt zakończył już zadanie dla kanału ${channelLabel} w tej karcie.`);
      return;
    }

    const RELOAD_DELAY_MS = Math.max(1, settings.reloadDelaySeconds) * 1000;
    const FULLSCREEN_DELAY_MS = Math.max(1, settings.fullscreenDelaySeconds) * 1000;
    const SHOW_NOTIFICATIONS = settings.showToasts;
    const AUTO_UNMUTE = settings.autoUnmute;

    let unmuteIntervalId = null;
    let autoplayWarningShown = false;

    function showBanner(text, duration = 4000) {
      if (!SHOW_NOTIFICATIONS) return;
      try {
        const existing = document.getElementById('sweet-auto-ext-toast');
        if (existing) existing.remove();

        const banner = document.createElement('div');
        banner.id = 'sweet-auto-ext-toast';
        banner.style.cssText = [
          'position: fixed',
          'bottom: 24px',
          'right: 24px',
          'z-index: 2147483647',
          'background: rgba(15, 23, 42, 0.95)',
          'color: #ffffff',
          'padding: 12px 20px',
          'border-radius: 12px',
          'font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          'font-size: 13px',
          'font-weight: 500',
          'box-shadow: 0 10px 35px -5px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.15)',
          'backdrop-filter: blur(10px)',
          'display: flex',
          'align-items: center',
          'gap: 10px',
          'max-width: 360px',
          'transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          'pointer-events: none'
        ].join(';');

        banner.innerHTML = '<span style="flex-shrink:0;display:inline-block;width:8px;height:8px;background:#38bdf8;border-radius:50%;box-shadow:0 0 8px #38bdf8;"></span>' +
                           '<span></span>';
        const span = banner.querySelectorAll('span')[1];
        if (span) span.textContent = text;

        document.body.appendChild(banner);

        setTimeout(() => {
          banner.style.opacity = '0';
          banner.style.transform = 'translateY(12px)';
          setTimeout(() => banner.remove(), 400);
        }, duration);
      } catch (e) {
        console.warn('[Sweet.tv Auto] Nie udało się dodać powiadomienia:', e);
      }
    }

    function ensurePlayerUnmuted() {
      if (!AUTO_UNMUTE) return;

      try {
        chrome.runtime.sendMessage({ action: 'ENSURE_TAB_UNMUTED' });
      } catch (e) {}

      const videos = document.querySelectorAll('video');
      videos.forEach((video) => {
        if (video.muted || video.volume === 0) {
          const wasPlaying = !video.paused;
          console.info(`[Sweet.tv Auto] 🔊 Wykryto wyciszenie (${channelLabel}) — przywracanie dźwięku...`);
          video.muted = false;
          if (video.volume === 0) {
            video.volume = 1;
          }

          if (wasPlaying) {
            setTimeout(() => {
              if (video.paused) {
                const playPromise = video.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                  playPromise.catch((err) => {
                    console.warn('[Sweet.tv Auto] Chrome zablokował odtwarzanie z dźwiękiem po reloadzie:', err.message);
                    video.muted = true;
                    video.play().catch(() => {});
                    if (!autoplayWarningShown) {
                      autoplayWarningShown = true;
                      showBanner('🔇 Chrome zablokował dźwięk po odświeżeniu. Kliknij ikonę obok adresu → Ustawienia witryny → Dźwięk: Zezwalaj.', 8000);
                    }
                  });
                }
              }
            }, 150);
          }
        }
      });

      const anyMuted = Array.from(videos).some((v) => v.muted || v.volume === 0);
      if (anyMuted) {
        const unmuteSelectors = [
          'button[aria-label*="włącz dźwięk" i]',
          'button[aria-label*="odcisz" i]',
          'button[aria-label*="unmute" i]',
          'button[title*="włącz dźwięk" i]',
          'button[title*="odcisz" i]',
          'button[title*="unmute" i]',
          '[class*="unmute" i]',
          'button[class*="muted" i]'
        ];
        for (const sel of unmuteSelectors) {
          const btn = document.querySelector(sel);
          if (btn && typeof btn.click === 'function') {
            btn.click();
            console.info('[Sweet.tv Auto] 🔊 Kliknięto przycisk włączania dźwięku w odtwarzaczu:', btn);
            break;
          }
        }
      }
    }

    function stopUnmuteWatchers() {
      if (unmuteIntervalId) {
        clearInterval(unmuteIntervalId);
        unmuteIntervalId = null;
      }
    }

    const isRefreshed = sessionStorage.getItem(KEY_REFRESHED) === 'true';

    // =========================================================================
    // KROK 1: Pierwsze wejście -> odczekaj i odśwież stronę (usunięcie reklam)
    // =========================================================================
    if (!isRefreshed) {
      console.info(`[Sweet.tv Auto] ⏳ Krok 1/2 (${channelLabel}): Oczekiwanie ${settings.reloadDelaySeconds}s na odświeżenie...`);
      showBanner(`Sweet.tv Auto: Odświeżenie ${channelLabel} za ${settings.reloadDelaySeconds}s...`, 4000);

      setTimeout(() => {
        sessionStorage.setItem(KEY_REFRESHED, 'true');
        console.info(`[Sweet.tv Auto] 🔄 Odświeżanie kanału ${channelLabel}...`);
        window.location.reload();
      }, RELOAD_DELAY_MS);

      return;
    }

    // =========================================================================
    // KROK 2: Po odświeżeniu -> odciszenie + odczekanie + pełny ekran
    // =========================================================================
    console.info(`[Sweet.tv Auto] ⏳ Krok 2/2 (${channelLabel}): Oczekiwanie ${settings.fullscreenDelaySeconds}s na pełny ekran...`);
    showBanner(`Sweet.tv Auto: Pełny ekran (${channelLabel}) za ${settings.fullscreenDelaySeconds}s...`, 4000);

    if (AUTO_UNMUTE) {
      ensurePlayerUnmuted();
      unmuteIntervalId = setInterval(ensurePlayerUnmuted, 800);
    }

    setTimeout(() => {
      executeFullFullscreenWorkflow();

      if (AUTO_UNMUTE) {
        setTimeout(() => {
          ensurePlayerUnmuted();
          stopUnmuteWatchers();
        }, 1500);
      } else {
        stopUnmuteWatchers();
      }

      sessionStorage.setItem(KEY_FULLSCREEN, 'true');
      console.info(`[Sweet.tv Auto] ✨ Pełny ekran aktywowany (${channelLabel}). Skrypt uśpiony do kolejnego otwarcia.`);
      showBanner(`✅ ${channelLabel}: pełny ekran włączony. Zadanie ukończone.`, 4000);
    }, FULLSCREEN_DELAY_MS);

    function executeFullFullscreenWorkflow() {
      const video = findMainVideo();
      let cx = Math.floor(window.innerWidth / 2);
      let cy = Math.floor(window.innerHeight / 2);

      if (video) {
        const rect = video.getBoundingClientRect();
        if (rect.width > 50 && rect.height > 50) {
          cx = Math.floor(rect.left + rect.width / 2);
          cy = Math.floor(rect.top + rect.height / 2);
        }
      }

      console.info(`[Sweet.tv Auto] 🎯 Punkt centralny odtwarzacza: (${cx}px, ${cy}px). Tryb: ${FULLSCREEN_MODE}`);

      const enterFullscreenPhase = () => {
        if (ENABLE_PLAYER_BUTTON_FALLBACK && FULLSCREEN_MODE !== 'WINDOW_CINEMA') {
          clickPlayerFullscreenButton();
        }

        if (FULLSCREEN_MODE === 'HYBRID' || FULLSCREEN_MODE === 'WINDOW_CINEMA') {
          enableCinemaModeOnSweetPlayer();

          try {
            chrome.runtime.sendMessage({ action: 'ENTER_FULLSCREEN' }, (response) => {
              if (chrome.runtime.lastError) {
                console.warn('[Sweet.tv Auto] Komunikat do background worker:', chrome.runtime.lastError.message);
              } else {
                console.info('[Sweet.tv Auto] Odpowiedź z background:', response);
              }
            });
          } catch (e) {
            console.warn('[Sweet.tv Auto] Błąd podczas wysyłania do background:', e);
          }
        } else {
          // Tryb DEEP_SYNTHETIC: upewnij się, że po dwukliku obraz nie został zatrzymany
          setTimeout(() => {
            const currentVideo = findMainVideo();
            if (currentVideo && (currentVideo.paused || currentVideo.ended)) {
              dispatchLeftClickOnVideo(currentVideo);
              setTimeout(() => {
                if (currentVideo.paused || currentVideo.ended) {
                  tryClickPlayButton();
                  currentVideo.play().catch(() => {});
                }
              }, 220);
            }
          }, 200);
        }

        tryNativeVideoFullscreen();
      };

      if (FULLSCREEN_MODE === 'HYBRID' || FULLSCREEN_MODE === 'DEEP_SYNTHETIC') {
        dispatchCenterDoubleClick(cx, cy, video);
        // Poczekaj na zakończenie obu kliknięć dwukliku zanim odizolujesz <video>
        setTimeout(enterFullscreenPhase, 120);
      } else {
        enterFullscreenPhase();
      }
    }

    function dispatchCenterDoubleClick(cx, cy, videoEl) {
      const centerEl = document.elementFromPoint(cx, cy) || videoEl || document.body;
      if (!centerEl) return;

      sendMouseSequence(centerEl, cx, cy, 1);

      setTimeout(() => {
        sendMouseSequence(centerEl, cx, cy, 2);
        const dblEvent = new MouseEvent('dblclick', {
          bubbles: true,
          cancelable: true,
          view: window,
          detail: 2,
          clientX: cx,
          clientY: cy,
          screenX: (window.screenX || 0) + cx,
          screenY: (window.screenY || 0) + cy,
          button: 0,
          buttons: 0
        });
        centerEl.dispatchEvent(dblEvent);
      }, 50);
    }

    function sendMouseSequence(target, cx, cy, clickCount) {
      const opts = (buttons) => ({
        bubbles: true,
        cancelable: true,
        view: window,
        detail: clickCount,
        clientX: cx,
        clientY: cy,
        screenX: (window.screenX || 0) + cx,
        screenY: (window.screenY || 0) + cy,
        button: 0,
        buttons
      });

      target.dispatchEvent(new MouseEvent('mousedown', opts(1)));
      target.dispatchEvent(new MouseEvent('mouseup', opts(0)));
      target.dispatchEvent(new MouseEvent('click', opts(0)));

      if (window.PointerEvent) {
        try {
          target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons: 1, isPrimary: true }));
          target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons: 0, isPrimary: true }));
        } catch (e) {}
      }
    }

    function clickPlayerFullscreenButton() {
      const selectors = [
        'button[aria-label*="pełny" i]',
        'button[aria-label*="fullscreen" i]',
        'button[title*="pełny" i]',
        'button[title*="fullscreen" i]',
        'button[class*="fullscreen" i]',
        'button[class*="full-screen" i]',
        '.vjs-fullscreen-control',
        'button.player__fullscreen',
        'button[data-testid*="fullscreen" i]'
      ];

      for (const sel of selectors) {
        const btn = document.querySelector(sel);
        if (!btn || typeof btn.click !== 'function') continue;

        const meta = [
          btn.getAttribute('aria-label') || '',
          btn.getAttribute('title') || '',
          btn.className || ''
        ].join(' ').toLowerCase();

        if (/mute|volume|sound|audio|wycisz|dźwięk|dzwiek|głośn|glosn|exit|close|zamknij|list|channel|kana|sidebar|menu/.test(meta)) {
          continue;
        }

        try {
          btn.click();
          console.info('[Sweet.tv Auto] Kliknięto przycisk fullscreen odtwarzacza:', btn);
          break;
        } catch (e) {}
      }
    }

    function tryNativeVideoFullscreen() {
      const video = findMainVideo();
      if (!video || document.fullscreenElement) return;

      try {
        const promise = video.requestFullscreen();
        if (promise && typeof promise.catch === 'function') {
          promise.catch((err) => {
            console.info('[Sweet.tv Auto] Blokada transient user activation w Chrome:', err.message);
          });
        }
      } catch (e) {}
    }
  }
})();
