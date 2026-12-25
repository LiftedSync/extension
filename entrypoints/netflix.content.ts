import {
  log,
  createContentScriptState,
  setupVideoListeners,
  setupMessageListener,
  sendReady,
  type PlayerControls,
} from '@/lib/content-shared';

// Inject the script into the page's main world using a file (to bypass CSP)
function injectNetflixControls() {
  const script = document.createElement('script');
  script.src = (browser.runtime.getURL as (path: string) => string)('netflix-inject.js');
  script.onload = () => script.remove();
  script.onerror = (e) => log('Failed to load Netflix inject script:', e);
  (document.head || document.documentElement).appendChild(script);
}

// Netflix-specific control functions that use the injected elements
function netflixPlay() {
  const elem = document.getElementById('liftedSync-play');
  if (elem) {
    elem.click();
  } else {
    log('Play control element not found');
  }
}

function netflixPause() {
  const elem = document.getElementById('liftedSync-pause');
  if (elem) {
    elem.click();
  } else {
    log('Pause control element not found');
  }
}

function netflixSeek(timeSeconds: number) {
  const elem = document.getElementById('liftedSync-seek');
  if (elem) {
    // Netflix API uses milliseconds
    elem.setAttribute('data-time', String(timeSeconds * 1000));
    elem.click();
  } else {
    log('Seek control element not found');
  }
}

const netflixControls: PlayerControls = {
  play: () => netflixPlay(),
  pause: () => netflixPause(),
  seek: (_video, time) => netflixSeek(time),
};

export default defineContentScript({
  matches: ['*://www.netflix.com/*'],
  runAt: 'document_idle',

  main() {
    log('Netflix content script loaded');

    const state = createContentScriptState();
    let player: HTMLVideoElement | null = null;
    let cleanupListeners: (() => void) | null = null;
    let cleanupMessage: (() => void) | null = null;
    let controlsInjected = false;

    function isWatchPage(): boolean {
      return window.location.pathname.startsWith('/watch');
    }

    function findPlayer(): HTMLVideoElement | null {
      return document.querySelector('video');
    }

    function ensureControlsInjected() {
      if (!controlsInjected && document.body) {
        injectNetflixControls();
        controlsInjected = true;
      }
    }

    function initPlayer() {
      if (!isWatchPage()) {
        return;
      }

      ensureControlsInjected();

      const newPlayer = findPlayer();
      if (!newPlayer || newPlayer === player) {
        return;
      }

      if (cleanupListeners) {
        cleanupListeners();
      }

      player = newPlayer;
      log('Netflix player found');

      cleanupListeners = setupVideoListeners(player, state);
      sendReady();
    }

    initPlayer();

    cleanupMessage = setupMessageListener(state, () => player, netflixControls);

    // Netflix is an SPA, watch for navigation changes
    const observer = new MutationObserver(() => {
      if (isWatchPage()) {
        initPlayer();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Periodic check for player (in case MutationObserver misses it)
    const checkInterval = setInterval(() => {
      if (!isWatchPage()) {
        if (player) {
          player = null;
          cleanupListeners?.();
          cleanupListeners = null;
        }
        return;
      }
      if (!player || !document.contains(player)) {
        player = null;
        cleanupListeners?.();
        cleanupListeners = null;
        initPlayer();
      }
    }, 500);

    // Check URL parameter for auto-join
    const urlParams = new URLSearchParams(window.location.search);
    const roomCode = urlParams.get('liftedSyncRoom');
    if (roomCode) {
      log('Found room code in URL:', roomCode);
      // Send auto-join request to background script
      browser.runtime.sendMessage({ action: 'autoJoin', roomId: roomCode }).catch((err) => {
        log('Failed to send auto-join message:', err);
      });
    }

    // Cleanup on unload
    window.addEventListener('beforeunload', () => {
      clearInterval(checkInterval);
      observer.disconnect();
      if (cleanupListeners) cleanupListeners();
      if (cleanupMessage) cleanupMessage();
    });
  },
});
