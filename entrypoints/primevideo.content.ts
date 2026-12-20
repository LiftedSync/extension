import {
    log,
    createContentScriptState,
    setupVideoListeners,
    setupMessageListener,
    sendReady,
    type PlayerControls,
} from '@/lib/content-shared';

// Inject the script into the page's main world (to bypass CSP and access Prime Video's DraperPlayer API)
function injectPrimeVideoControls() {
    const script = document.createElement('script');
    script.src = (browser.runtime.getURL as (path: string) => string)('primevideo-inject.js');
    script.onload = () => script.remove();
    script.onerror = (e) => log('Failed to load Prime Video inject script:', e);
    (document.head || document.documentElement).appendChild(script);
}

function primeVideoPlay(video: HTMLVideoElement) {
    const elem = document.getElementById('liftedSync-pv-play');
    if (elem && document.querySelector('#dv-web-player')) {
        elem.click();
    } else {
        video.play().catch((err) => log('Failed to play:', err));
    }
}

function primeVideoPause(video: HTMLVideoElement) {
    const elem = document.getElementById('liftedSync-pv-pause');
    if (elem && document.querySelector('#dv-web-player')) {
        elem.click();
    } else {
        video.pause();
    }
}

function primeVideoSeek(video: HTMLVideoElement, timeSeconds: number) {
    const elem = document.getElementById('liftedSync-pv-seek');
    if (elem && document.querySelector('#dv-web-player')) {
        elem.setAttribute('data-time', String(timeSeconds * 1000));
        elem.click();
    } else {
        video.currentTime = timeSeconds;
    }
}

const primeVideoControls: PlayerControls = {
    play: (video) => primeVideoPlay(video),
    pause: (video) => primeVideoPause(video),
    seek: (video, time) => primeVideoSeek(video, time),
};

export default defineContentScript({
    matches: [
        '*://www.primevideo.com/*',
        '*://www.amazon.com/gp/video/*',
        '*://www.amazon.de/gp/video/*',
    ],
    runAt: 'document_idle',

    main() {
        log('Prime Video content script loaded');

        const state = createContentScriptState();
        let player: HTMLVideoElement | null = null;
        let cleanupListeners: (() => void) | null = null;
        let cleanupMessage: (() => void) | null = null;
        let controlsInjected = false;

        const handleAutoplayBlocked = () => {
            state.autoplayBlocked = true;
        };
        window.addEventListener('liftedSync-pv-autoplay-blocked', handleAutoplayBlocked);

        function ensureControlsInjected() {
            if (!controlsInjected && document.body && document.querySelector('#dv-web-player')) {
                injectPrimeVideoControls();
                controlsInjected = true;
            }
        }

        function findActiveVideo(): HTMLVideoElement | null {
            const playerVideos = Array.from(
                document.querySelectorAll<HTMLVideoElement>('#dv-web-player video'),
            );
            const allVideos =
                playerVideos.length > 0
                    ? playerVideos
                    : Array.from(document.querySelectorAll<HTMLVideoElement>('video'));

            const candidates = allVideos.filter((v) => {
                if (!v.src) return false;
                const rect = v.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
            });

            if (candidates.length === 0) return null;

            candidates.sort((a, b) => {
                const rectA = a.getBoundingClientRect();
                const rectB = b.getBoundingClientRect();
                const areaA = rectA.width * rectA.height;
                const areaB = rectB.width * rectB.height;

                if (areaB !== areaA) {
                    return areaB - areaA;
                }
                return allVideos.indexOf(b) - allVideos.indexOf(a);
            });

            return candidates[0] as HTMLVideoElement;
        }

        function initPlayer() {
            ensureControlsInjected();

            const newPlayer = findActiveVideo();

            if (!newPlayer || !newPlayer.src) {
                return;
            }

            if (newPlayer === player) {
                return;
            }

            if (cleanupListeners) {
                cleanupListeners();
            }

            player = newPlayer;
            log('Prime Video active player found');

            cleanupListeners = setupVideoListeners(player, state);
            sendReady();
        }

        // Initial setup
        initPlayer();

        // Set up message listener with Prime Video's native DraperPlayer controls
        cleanupMessage = setupMessageListener(state, () => player, primeVideoControls);

        // Prime Video is a SPA, watch for navigation changes
        const observer = new MutationObserver(() => {
            initPlayer();
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
        });

        const checkInterval = setInterval(() => {
            if (
                !player ||
                !document.contains(player) ||
                !player.src ||
                player.getBoundingClientRect().width === 0
            ) {
                player = null;
                cleanupListeners?.();
                cleanupListeners = null;
                initPlayer();
            } else if (!controlsInjected) {
                ensureControlsInjected();
            }
        }, 1000);

        // Check URL parameter for auto-join
        const urlParams = new URLSearchParams(window.location.search);
        const roomCode = urlParams.get('liftedSyncRoom');
        if (roomCode) {
            log('Found room code in URL:', roomCode);
            browser.runtime.sendMessage({action: 'autoJoin', roomId: roomCode}).catch(() => {
                // Silently fail - background script may not be ready
            });
        }

        // Cleanup on unload
        window.addEventListener('beforeunload', () => {
            clearInterval(checkInterval);
            observer.disconnect();
            window.removeEventListener('liftedSync-pv-autoplay-blocked', handleAutoplayBlocked);
            if (cleanupListeners) cleanupListeners();
            if (cleanupMessage) cleanupMessage();
        });
    },
});
