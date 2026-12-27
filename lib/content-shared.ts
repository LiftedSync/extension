import {config} from '@/lib/config';
import type {VideoState} from '@/lib/types';
import type {BackgroundToContentMessage, ContentToBackgroundMessage} from '@/lib/messages';
import {createPlayerToast, formatTimestamp, type PlayerToastManager} from '@/lib/player-toast';

const RECONCILE_INTERVAL_MS = 1500;
const PAUSED_DRIFT_TOLERANCE = 0.5;
const SNAPBACK_WINDOW_MS = 1500;
const SEEK_COOLDOWN_MS = 1000;

export function log(...args: unknown[]) {
    console.log('[LiftedSync Content]', ...args);
}

export interface RoomClock {
    state: VideoState;
    position: number;
    anchorMs: number;
    version: number;
}

export interface RemoteSeekRecord {
    from: number;
    target: number;
    state: VideoState;
    appliedAt: number;
}

export interface PlayerControls {
    play?: (player: HTMLVideoElement) => void;
    pause?: (player: HTMLVideoElement) => void;
    seek?: (player: HTMLVideoElement, time: number) => void;
}

export interface ContentScriptState {
    isConnected: boolean;
    roomId: string | null;
    roomClock: RoomClock | null;
    lastRemoteSeek: RemoteSeekRecord | null;
    autoplayBlocked: boolean;
    reconcileTimer: ReturnType<typeof setInterval> | null;
    toast: PlayerToastManager;
}

export function createContentScriptState(): ContentScriptState {
    return {
        isConnected: false,
        roomId: null,
        roomClock: null,
        lastRemoteSeek: null,
        autoplayBlocked: false,
        reconcileTimer: null,
        toast: createPlayerToast(),
    };
}

export function getExpectedTime(
    clock: RoomClock,
    player?: HTMLVideoElement | null,
    now = Date.now(),
): number {
    let expected =
        clock.state === 'playing'
            ? clock.position + Math.max(0, now - clock.anchorMs) / 1000
            : clock.position;
    if (player && Number.isFinite(player.duration) && player.duration > 0) {
        expected = Math.min(expected, player.duration);
    }
    return Math.max(0, expected);
}

function getDriftTolerance(state: VideoState): number {
    return state === 'paused' ? PAUSED_DRIFT_TOLERANCE : config.DRIFT_TOLERANCE;
}

function resetSyncState(state: ContentScriptState) {
    state.roomClock = null;
    state.lastRemoteSeek = null;
    state.autoplayBlocked = false;
}

function stopReconcileLoop(state: ContentScriptState) {
    if (state.reconcileTimer) {
        clearInterval(state.reconcileTimer);
        state.reconcileTimer = null;
    }
}

export function sendVideoUpdate(state: VideoState, currentTime: number) {
    const message: ContentToBackgroundMessage = {
        action: 'videoUpdate',
        state,
        currentTime,
    };
    browser.runtime.sendMessage(message).catch((err) => {
        log('Failed to send video update:', err);
    });
}

export function sendReady() {
    const message: ContentToBackgroundMessage = {action: 'ready'};
    browser.runtime.sendMessage(message).catch((err) => {
        log('Failed to send ready:', err);
    });
}

function applyPlay(player: HTMLVideoElement, state: ContentScriptState, controls?: PlayerControls) {
    if (controls?.play) {
        controls.play(player);
        return;
    }
    if (!player.paused) return;
    player.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
            state.autoplayBlocked = true;
        }
        log('Failed to play:', err);
    });
}

function applyPause(player: HTMLVideoElement, controls?: PlayerControls) {
    if (controls?.pause) {
        controls.pause(player);
        return;
    }
    player.pause();
}

function applySeek(
    player: HTMLVideoElement,
    state: ContentScriptState,
    targetTime: number,
    targetState: VideoState,
    controls?: PlayerControls,
) {
    state.lastRemoteSeek = {
        from: player.currentTime,
        target: targetTime,
        state: targetState,
        appliedAt: Date.now(),
    };
    if (controls?.seek) {
        controls.seek(player, targetTime);
    } else {
        player.currentTime = targetTime;
    }
}

export function handleRemoteUpdate(
    player: HTMLVideoElement,
    state: ContentScriptState,
    remoteState: VideoState,
    remoteTime: number,
    controls?: PlayerControls,
    metadata?: {updatedAt?: number; serverTime?: number; version?: number; fromUserName?: string},
) {
    if (!player) return;

    const now = Date.now();
    const version = metadata?.version;
    if (typeof version === 'number' && state.roomClock && version < state.roomClock.version) {
        log('Ignoring stale remote update version:', version, 'current:', state.roomClock.version);
        return;
    }

    const serverAgeMs =
        typeof metadata?.updatedAt === 'number' && typeof metadata?.serverTime === 'number'
            ? Math.max(0, metadata.serverTime - metadata.updatedAt)
            : 0;

    state.roomClock = {
        state: remoteState,
        position: remoteTime,
        anchorMs: now - serverAgeMs,
        version: typeof version === 'number' ? version : (state.roomClock?.version ?? 0),
    };
    state.autoplayBlocked = false;

    const currentState: VideoState = player.paused ? 'paused' : 'playing';
    const currentTime = player.currentTime;
    const targetTime = getExpectedTime(state.roomClock, player, now);
    const tolerance = getDriftTolerance(remoteState);

    log('Remote update:', {
        remoteState,
        remoteTime,
        targetTime,
        currentState,
        currentTime,
        version: state.roomClock.version,
    });

    // Pause before seeking when transitioning playing -> paused
    if (currentState !== remoteState && remoteState === 'paused') {
        applyPause(player, controls);
    }

    // Apply seek if drift exceeds tolerance and we didn't just seek to the same target
    const alreadySeekingSameTarget =
        state.lastRemoteSeek !== null &&
        now - state.lastRemoteSeek.appliedAt < SEEK_COOLDOWN_MS &&
        Math.abs(state.lastRemoteSeek.target - targetTime) <= tolerance;

    let didSeek = false;
    if (alreadySeekingSameTarget && state.lastRemoteSeek) {
        state.lastRemoteSeek.state = remoteState;
    } else if (Math.abs(targetTime - currentTime) > tolerance) {
        applySeek(player, state, targetTime, remoteState, controls);
        didSeek = true;
        log('Synced time to:', targetTime);
    }

    // Play after seeking when transitioning paused -> playing
    if (currentState !== remoteState && remoteState === 'playing') {
        applyPlay(player, state, controls);
    }

    if (metadata?.fromUserName) {
        const actor = metadata.fromUserName;
        if (didSeek) {
            state.toast.show(player, `${actor} jumped to ${formatTimestamp(targetTime)}`, 'seek');
        } else if (currentState !== remoteState) {
            state.toast.show(
                player,
                `${actor} ${remoteState === 'paused' ? 'paused' : 'resumed'}`,
                remoteState === 'paused' ? 'pause' : 'play',
            );
        }
    }
}

function reconcilePlayer(
    player: HTMLVideoElement,
    state: ContentScriptState,
    controls?: PlayerControls,
) {
    if (!state.isConnected || !state.roomClock) return;
    if (player.seeking || player.ended) return;

    const now = Date.now();
    if (state.lastRemoteSeek && now - state.lastRemoteSeek.appliedAt < SEEK_COOLDOWN_MS) {
        return;
    }

    const clock = state.roomClock;
    if (clock.state === 'playing' && state.autoplayBlocked) {
        return;
    }

    const expectedTime = getExpectedTime(clock, player, now);
    const currentState: VideoState = player.paused ? 'paused' : 'playing';
    const tolerance = getDriftTolerance(clock.state);

    // Pause before seeking when transitioning playing -> paused
    if (currentState !== clock.state && clock.state === 'paused') {
        log('Reconciling state -> paused');
        applyPause(player, controls);
    }

    if (Math.abs(player.currentTime - expectedTime) > tolerance) {
        log(
            `Reconciling drift: at ${player.currentTime.toFixed(2)}, expected ${expectedTime.toFixed(2)}`,
        );
        applySeek(player, state, expectedTime, clock.state, controls);
    }

    // Play after seeking when transitioning paused -> playing
    if (currentState !== clock.state && clock.state === 'playing' && !state.autoplayBlocked) {
        log('Reconciling state -> playing');
        applyPlay(player, state, controls);
    }
}

function commitLocalAction(
    state: ContentScriptState,
    videoState: VideoState,
    currentTime: number,
) {
    state.roomClock = {
        state: videoState,
        position: currentTime,
        anchorMs: Date.now(),
        version: state.roomClock?.version ?? 0,
    };
    state.lastRemoteSeek = null;
    state.autoplayBlocked = false;
    sendVideoUpdate(videoState, currentTime);
}

export function setupVideoListeners(
    player: HTMLVideoElement,
    state: ContentScriptState,
) {
    const handlePlay = () => {
        if (!state.isConnected) return;
        const now = Date.now();

        const currentTime = player.currentTime;
        if (state.roomClock?.state === 'playing') {
            const expectedTime = getExpectedTime(state.roomClock, player, now);
            const matchesExpected = Math.abs(currentTime - expectedTime) <= config.DRIFT_TOLERANCE;
            const matchesRemoteSeek =
                state.lastRemoteSeek !== null &&
                Math.abs(currentTime - state.lastRemoteSeek.target) <= config.DRIFT_TOLERANCE;
            const matchesSnapback =
                state.lastRemoteSeek !== null &&
                now - state.lastRemoteSeek.appliedAt < SNAPBACK_WINDOW_MS &&
                Math.abs(currentTime - state.lastRemoteSeek.from) <= config.DRIFT_TOLERANCE;
            if (matchesExpected || matchesRemoteSeek || matchesSnapback) {
                return;
            }
        }

        log('Local play event');
        commitLocalAction(state, 'playing', currentTime);
    };

    const handlePause = () => {
        if (!state.isConnected) return;
        if (state.roomClock?.state === 'paused') return;

        // Ignore internal pauses triggered by players (e.g. Bitmovin) while seeking/buffering
        if (player.seeking) return;
        if (state.lastRemoteSeek?.state === 'playing' && player.readyState < 3) return;

        log('Local pause event');
        commitLocalAction(state, 'paused', player.currentTime);
    };

    const handleSeeked = () => {
        if (!state.isConnected) return;

        const now = Date.now();
        const currentTime = player.currentTime;
        const currentState: VideoState = player.paused ? 'paused' : 'playing';
        const tolerance = getDriftTolerance(currentState);

        if (state.lastRemoteSeek) {
            const remoteSeek = state.lastRemoteSeek;
            // Remote seek finished (works even after multi-second DRM/Bitmovin buffering)
            if (Math.abs(currentTime - remoteSeek.target) <= config.DRIFT_TOLERANCE) {
                state.lastRemoteSeek = null;
                return;
            }
            // Player snapped back to its pre-seek position (e.g. YouTube MSE revert) — let reconcile heal it
            if (
                now - remoteSeek.appliedAt < SNAPBACK_WINDOW_MS &&
                Math.abs(currentTime - remoteSeek.from) <= config.DRIFT_TOLERANCE
            ) {
                log('Detected seek snap-back to', currentTime, '— waiting for reconcile');
                return;
            }
        }

        if (state.roomClock) {
            const expectedTime = getExpectedTime(state.roomClock, player, now);
            if (
                state.roomClock.state === currentState &&
                Math.abs(currentTime - expectedTime) <= tolerance
            ) {
                return;
            }
        }

        log('Local seeked event');
        commitLocalAction(state, currentState, currentTime);
    };

    player.addEventListener('play', handlePlay);
    player.addEventListener('pause', handlePause);
    player.addEventListener('seeked', handleSeeked);

    return () => {
        player.removeEventListener('play', handlePlay);
        player.removeEventListener('pause', handlePause);
        player.removeEventListener('seeked', handleSeeked);
    };
}

export function setupMessageListener(
    state: ContentScriptState,
    getPlayer: () => HTMLVideoElement | null,
    controls?: PlayerControls,
) {
    const startReconcileLoop = () => {
        stopReconcileLoop(state);
        state.reconcileTimer = setInterval(() => {
            const currentPlayer = getPlayer();
            if (currentPlayer && state.isConnected) {
                reconcilePlayer(currentPlayer, state, controls);
            }
        }, RECONCILE_INTERVAL_MS);
    };

    const handleMessage = (
        message: BackgroundToContentMessage | { action: 'getCurrentTime' },
        _sender: unknown,
        sendResponse: (response: unknown) => void,
    ): boolean | void => {
        if (message.action === 'getCurrentTime') {
            const currentPlayer = getPlayer();
            if (currentPlayer && document.contains(currentPlayer)) {
                sendResponse({currentTime: currentPlayer.currentTime});
            }
            return;
        }

        log('Received message:', message);

        switch (message.action) {
            case 'connect':
                resetSyncState(state);
                state.isConnected = true;
                state.roomId = message.roomId;
                startReconcileLoop();
                log('Connected to room:', message.roomId);
                break;

            case 'disconnect':
                stopReconcileLoop(state);
                resetSyncState(state);
                state.toast.hide();
                state.isConnected = false;
                state.roomId = null;
                log('Disconnected from room');
                break;

            case 'syncUpdate': {
                const currentPlayer = getPlayer();
                if (currentPlayer && state.isConnected) {
                    handleRemoteUpdate(currentPlayer, state, message.state, message.currentTime, controls, {
                        updatedAt: message.updatedAt,
                        serverTime: message.serverTime,
                        version: message.version,
                        fromUserName: message.fromUserName,
                    });
                }
                break;
            }

            case 'navigate':
                log('Navigating to:', message.url);
                window.location.href = message.url;
                break;
        }
    };

    browser.runtime.onMessage.addListener(handleMessage);

    return () => {
        stopReconcileLoop(state);
        state.toast.destroy();
        browser.runtime.onMessage.removeListener(handleMessage);
    };
}
