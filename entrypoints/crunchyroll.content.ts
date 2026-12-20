import {
  log,
  createContentScriptState,
  setupVideoListeners,
  setupMessageListener,
  sendReady,
  type PlayerControls,
} from '@/lib/content-shared';

// Inject the script into the page's main world (to bypass CSP and access Bitmovin's player API)
function injectCrunchyrollControls() {
  const script = document.createElement('script');
  script.src = (browser.runtime.getURL as (path: string) => string)('crunchyroll-inject.js');
  script.onload = () => script.remove();
  script.onerror = (e) => log('Failed to load Crunchyroll inject script:', e);
  (document.head || document.documentElement).appendChild(script);
}

function bitmovinPlay(video: HTMLVideoElement) {
  const elem = document.getElementById('liftedSync-cr-play');
  if (elem && document.querySelector('.bitmovinplayer-container')) {
    elem.click();
  } else {
    video.play().catch((err) => log('Failed to play:', err));
  }
}

function bitmovinPause(video: HTMLVideoElement) {
  const elem = document.getElementById('liftedSync-cr-pause');
  if (elem && document.querySelector('.bitmovinplayer-container')) {
    elem.click();
  } else {
    video.pause();
  }
}

function bitmovinSeek(video: HTMLVideoElement, timeSeconds: number) {
  const elem = document.getElementById('liftedSync-cr-seek');
  if (elem && document.querySelector('.bitmovinplayer-container')) {
    elem.setAttribute('data-time', String(timeSeconds));
    elem.click();
  } else {
    video.currentTime = timeSeconds;
  }
}

const crunchyrollControls: PlayerControls = {
  play: (video) => bitmovinPlay(video),
  pause: (video) => bitmovinPause(video),
  seek: (video, time) => bitmovinSeek(video, time),
};

export default defineContentScript({
  matches: ['*://www.crunchyroll.com/*', '*://static.crunchyroll.com/*'],
  allFrames: true,
  runAt: 'document_idle',

  main() {
    log('Crunchyroll content script loaded', window.location.href);

    const state = createContentScriptState();
    let player: HTMLVideoElement | null = null;
    let cleanupListeners: (() => void) | null = null;
    let cleanupMessage: (() => void) | null = null;
    let controlsInjected = false;

    const handleAutoplayBlocked = () => {
      state.autoplayBlocked = true;
    };
    window.addEventListener('liftedSync-cr-autoplay-blocked', handleAutoplayBlocked);

    function ensureControlsInjected() {
      if (!controlsInjected && document.body && document.querySelector('.bitmovinplayer-container')) {
        injectCrunchyrollControls();
        controlsInjected = true;
      }
    }

    function findPlayer(): HTMLVideoElement | null {
      const bitmovinVideo = document.querySelector(
        '.bitmovinplayer-container video',
      ) as HTMLVideoElement | null;
      if (bitmovinVideo) return bitmovinVideo;

      // Legacy fallback: player with id "player0"
      const playerById = document.getElementById('player0') as HTMLVideoElement | null;
      if (playerById) return playerById;

      const videos = document.querySelectorAll('video');
      if (videos.length > 0) {
        return videos[0] as HTMLVideoElement;
      }

      return null;
    }

    function initPlayer() {
      ensureControlsInjected();

      const newPlayer = findPlayer();

      if (newPlayer && newPlayer !== player) {
        // Clean up old listeners
        if (cleanupListeners) {
          cleanupListeners();
        }

        player = newPlayer;
        log('Crunchyroll player found:', player.id || 'unnamed');

        // Set up listeners
        cleanupListeners = setupVideoListeners(player, state);

        // Notify background that we're ready
        sendReady();
      }
    }

    // Initial setup with retry
    function tryInitPlayer(attempts = 0) {
      initPlayer();

      if (!player && attempts < 20) {
        // Retry for up to 10 seconds
        setTimeout(() => tryInitPlayer(attempts + 1), 500);
      }
    }

    tryInitPlayer();

    // Set up message listener
    cleanupMessage = setupMessageListener(state, () => player, crunchyrollControls);

    // Watch for dynamic content changes
    const observer = new MutationObserver(() => {
      if (!player || !document.contains(player)) {
        player = null;
        initPlayer();
      } else if (!controlsInjected) {
        ensureControlsInjected();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Periodic check for stale player
    const checkInterval = setInterval(() => {
      if (!player || !document.contains(player)) {
        player = null;
        cleanupListeners?.();
        cleanupListeners = null;
        initPlayer();
      }
    }, 2000);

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
      window.removeEventListener('liftedSync-cr-autoplay-blocked', handleAutoplayBlocked);
      if (cleanupListeners) cleanupListeners();
      if (cleanupMessage) cleanupMessage();
    });
  },
});
