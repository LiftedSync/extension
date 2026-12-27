import {config} from '@/lib/config';
import type {Platform, UserInfo, VideoState} from '@/lib/types';
import {detectPlatformFromUrl, isSupportedUrl, isValidUrlForPlatform} from '@/lib/platforms';
import {stripRoomParam} from '@/lib/utils';
import type {
    BackgroundToContentMessage,
    BackgroundToPopupMessage,
    ClientMessage,
    ContentToBackgroundMessage,
    PopupToBackgroundMessage,
    ServerMessage,
} from '@/lib/messages';

interface RoomState {
    roomId: string;
    platform: Platform;
    state: VideoState;
    currentTime: number;
    anchorMs: number;
    version: number;
    users: UserInfo[];
}

function computeAnchorMs(updatedAt?: number, serverTime?: number): number {
    const now = Date.now();
    if (typeof updatedAt === 'number' && typeof serverTime === 'number') {
        return now - Math.max(0, serverTime - updatedAt);
    }
    return now;
}

function buildSyncMessage(room: RoomState): BackgroundToContentMessage {
    const now = Date.now();
    const liveTime =
        room.state === 'playing'
            ? room.currentTime + Math.max(0, now - room.anchorMs) / 1000
            : room.currentTime;
    return {
        action: 'syncUpdate',
        state: room.state,
        currentTime: liveTime,
        updatedAt: now,
        serverTime: now,
        version: room.version,
    };
}

// Use browserAction for MV2 (Firefox) or action for MV3 (Chrome)
const actionApi = browser.action ?? (browser as any).browserAction;

let ws: WebSocket | null = null;
let roomState: RoomState | null = null;
let currentUserName: string | null = null;
let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;

// Track tabs with active content scripts
const activeTabs = new Set<number>();

// Track tabs that are opted-in to sync
const syncedTabs = new Set<number>();

// Connection status
type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
let connectionStatus: ConnectionStatus = 'disconnected';

// Pending message to send once WebSocket connects
let pendingMessage: ClientMessage | null = null;

// Pending platform switch initiated by this client (to avoid async tab lookups on platform_changed)
let pendingPlatformSwitch: { tabId: number; platform: Platform } | null = null;

// Pending same-platform "move room here" initiated by this client
let pendingNavigateHere: { tabId: number } | null = null;

function clearReconnectTimeout() {
    if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
        reconnectTimeout = null;
    }
}

function log(...args: unknown[]) {
    console.log('[LiftedSync Background]', ...args);
}

async function getOrGenerateUserName(providedName?: string): Promise<string> {
    // If a name was explicitly submitted from the popup
    if (providedName !== undefined) {
        const trimmed = providedName.trim();
        if (trimmed) {
            await browser.storage.local.set({userName: trimmed});
            return trimmed;
        }
        // User cleared the pre-filled field: clear stored name and fall back to a random one
        await browser.storage.local.remove('userName');
        return `User${Math.floor(Math.random() * 1000)}`;
    }

    // Otherwise (e.g. auto-join), check storage for a stored username
    const result = await browser.storage.local.get('userName');
    if (result.userName && typeof result.userName === 'string') {
        return result.userName;
    }

    // Generate a new username without storing it
    return `User${Math.floor(Math.random() * 1000)}`;
}

function sendToPopup(message: BackgroundToPopupMessage) {
    browser.runtime.sendMessage(message).catch(() => {
        // Popup might be closed, ignore
    });
}

function sendToContentScript(tabId: number, message: BackgroundToContentMessage) {
    browser.tabs.sendMessage(tabId, message).catch((err) => {
        log('Failed to send to content script:', err);
    });
}

async function broadcastToContentScripts(message: BackgroundToContentMessage) {
    if (!roomState) return;

    for (const tabId of syncedTabs) {
        sendToContentScript(tabId, message);
    }
}

function startHeartbeat() {
    stopHeartbeat();
    heartbeatInterval = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN) {
            sendMessage({type: 'heartbeat'});
        }
    }, config.HEARTBEAT_INTERVAL);
}

function stopHeartbeat() {
    if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
    }
}

function sendMessage(message: ClientMessage) {
    if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
        log('Sent:', message);
    } else {
        log('WebSocket not open, cannot send:', message);
    }
}

function handleServerMessage(message: ServerMessage) {
    log('Received:', message);

    switch (message.type) {
        case 'room_created':
            // Room created, waiting for room_joined
            sendToPopup({action: 'roomCreated', roomId: message.roomId});
            break;

        case 'room_joined':
            roomState = {
                roomId: message.roomId,
                platform: message.platform,
                state: message.state,
                currentTime: message.currentTime,
                anchorMs: computeAnchorMs(message.updatedAt, message.serverTime),
                version: message.version ?? 0,
                users: message.users,
            };
            connectionStatus = 'connected';
            reconnectAttempts = 0;
            pendingMessage = null;

            sendToPopup({
                action: 'statusUpdate',
                status: 'connected',
                roomId: message.roomId,
                platform: message.platform,
                users: message.users,
            });

            // Notify content scripts to connect
            broadcastToContentScripts({
                action: 'connect',
                roomId: message.roomId,
                platform: message.platform,
            });

            // Send initial sync state to content scripts
            broadcastToContentScripts({
                action: 'syncUpdate',
                state: message.state,
                currentTime: message.currentTime,
                updatedAt: message.updatedAt,
                serverTime: message.serverTime,
                version: message.version,
            });
            break;

        case 'sync_update':
            if (roomState) {
                if (typeof message.version === 'number' && message.version < roomState.version) {
                    log('Ignoring stale sync_update version:', message.version, 'current:', roomState.version);
                    break;
                }
                roomState.state = message.state;
                roomState.currentTime = message.currentTime;
                roomState.anchorMs = computeAnchorMs(message.updatedAt, message.serverTime);
                if (typeof message.version === 'number') {
                    roomState.version = message.version;
                }

                // Forward to content scripts
                broadcastToContentScripts({
                    action: 'syncUpdate',
                    state: message.state,
                    currentTime: message.currentTime,
                    updatedAt: message.updatedAt,
                    serverTime: message.serverTime,
                    version: message.version,
                });
            }
            break;

        case 'user_joined':
            if (roomState) {
                log('User joined:', message.userName, 'Total:', message.userCount);
                roomState.users = message.users;
                sendToPopup({
                    action: 'userUpdate',
                    users: message.users,
                });
            }
            break;

        case 'user_left':
            if (roomState) {
                log('User left:', message.userName, 'Total:', message.userCount);
                roomState.users = message.users;
                sendToPopup({
                    action: 'userUpdate',
                    users: message.users,
                });
            }
            break;

        case 'platform_changed':
            if (roomState) {
                log('Platform changed:', message.platform, 'time:', message.currentTime);
                roomState.platform = message.platform;
                roomState.state = message.state;
                roomState.currentTime = message.currentTime;
                roomState.anchorMs = computeAnchorMs(message.updatedAt, message.serverTime);
                if (typeof message.version === 'number') {
                    roomState.version = message.version;
                }

                sendToPopup({
                    action: 'statusUpdate',
                    status: connectionStatus,
                    roomId: roomState.roomId,
                    platform: roomState.platform,
                    users: roomState.users,
                });

                // Reconcile synced tabs synchronously against the new platform:
                // - Initiator's active tab connects & syncs immediately without reloading
                // - Other tabs disconnect while staying in syncedTabs so navigate_update redirects them
                const pending = pendingPlatformSwitch;
                pendingPlatformSwitch = null;
                if (pendingNavigateHere) {
                    pendingNavigateHere = null;
                    sendToPopup({
                        action: 'navigateHereResult',
                        success: false,
                        error: 'Room platform changed',
                    });
                }
                const initiatorTabId =
                    pending && pending.platform === roomState.platform && syncedTabs.has(pending.tabId)
                        ? pending.tabId
                        : null;

                for (const tabId of syncedTabs) {
                    if (tabId === initiatorTabId) {
                        sendToContentScript(tabId, {
                            action: 'connect',
                            roomId: roomState.roomId,
                            platform: roomState.platform,
                        });
                        sendToContentScript(tabId, buildSyncMessage(roomState));
                    } else {
                        sendToContentScript(tabId, { action: 'disconnect' });
                    }
                }
            }
            break;

        case 'navigate_update':
            if (roomState) {
                log('Navigate update:', message.url);
                // Validate URL scheme and platform before navigating synced tabs
                if (isValidUrlForPlatform(message.url, roomState.platform)) {
                    for (const tabId of syncedTabs) {
                        sendToContentScript(tabId, { action: 'disconnect' });
                        browser.tabs.update(tabId, { url: message.url }).catch((err) => {
                            log('Failed to navigate tab:', tabId, err);
                        });
                    }
                } else {
                    log('Rejected navigate URL - not valid for platform:', message.url);
                }
            }
            break;

        case 'navigate_ack':
            if (roomState) {
                if (typeof message.version !== 'number' || message.version >= roomState.version) {
                    roomState.state = message.state;
                    roomState.currentTime = message.currentTime;
                    roomState.anchorMs = computeAnchorMs(message.updatedAt, message.serverTime);
                    if (typeof message.version === 'number') {
                        roomState.version = message.version;
                    }
                }

                if (pendingNavigateHere) {
                    const { tabId } = pendingNavigateHere;
                    pendingNavigateHere = null;

                    // Desync all other tabs without seeking them to the new tab's time
                    for (const otherTabId of Array.from(syncedTabs)) {
                        if (otherTabId !== tabId) {
                            syncedTabs.delete(otherTabId);
                            sendToContentScript(otherTabId, { action: 'disconnect' });
                            log('Desynced tab on navigateHere:', otherTabId);
                        }
                    }

                    // Sync current tab without reloading it; always send connect so
                    // state.isConnected is guaranteed true and stale seek cooldowns reset
                    syncedTabs.add(tabId);
                    sendToContentScript(tabId, {
                        action: 'connect',
                        roomId: roomState.roomId,
                        platform: roomState.platform,
                    });
                    sendToContentScript(tabId, buildSyncMessage(roomState));
                    log('Synced current tab on navigateHere:', tabId);

                    sendToPopup({
                        action: 'tabSyncStatus',
                        isSynced: true,
                        isMatchingPlatform: true,
                    });
                    sendToPopup({
                        action: 'navigateHereResult',
                        success: true,
                    });
                }
            }
            break;

        case 'error': {
            log('Server error:', message.code, message.message);
            const hadPendingNavigateHere = pendingNavigateHere !== null;
            pendingPlatformSwitch = null;
            pendingNavigateHere = null;
            if (message.code === 'ROOM_NOT_FOUND' && roomState) {
                // Room no longer exists after auto-reconnect
                stopHeartbeat();
                clearReconnectTimeout();
                broadcastToContentScripts({ action: 'disconnect' });
                roomState = null;
                currentUserName = null;
                pendingMessage = null;
                syncedTabs.clear();
                connectionStatus = 'disconnected';
                sendToPopup({ action: 'statusUpdate', status: 'disconnected' });
                break;
            }
            if (hadPendingNavigateHere) {
                sendToPopup({
                    action: 'navigateHereResult',
                    success: false,
                    error: message.message,
                });
                break;
            }
            if (!roomState) {
                connectionStatus = 'error';
            }
            sendToPopup({
                action: 'statusUpdate',
                status: 'error',
                error: message.message,
            });
            break;
        }
    }
}

function connect() {
    if (ws?.readyState === WebSocket.CONNECTING || ws?.readyState === WebSocket.OPEN) {
        log('Already connected or connecting');
        return;
    }

    connectionStatus = 'connecting';
    sendToPopup({action: 'statusUpdate', status: 'connecting'});

    ws = new WebSocket(config.backendUrl);

    ws.onopen = () => {
        log('WebSocket connected');
        startHeartbeat();

        // If we have a pending message, send it now
        if (pendingMessage) {
            sendMessage(pendingMessage);
            pendingMessage = null;
        }
    };

    ws.onmessage = (event) => {
        try {
            const message = JSON.parse(event.data) as ServerMessage;
            handleServerMessage(message);
        } catch (err) {
            log('Failed to parse message:', err);
        }
    };

    ws.onclose = (event) => {
        log('WebSocket closed:', event.code, event.reason);
        stopHeartbeat();
        ws = null;

        if (pendingNavigateHere) {
            pendingNavigateHere = null;
            sendToPopup({
                action: 'navigateHereResult',
                success: false,
                error: 'Connection lost. Please try again.',
            });
        }

        if (roomState && currentUserName && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
            // Attempt to reconnect and rejoin the room
            reconnectAttempts++;
            log(`Reconnecting... attempt ${reconnectAttempts}`);
            pendingMessage = {
                type: 'join_room',
                roomId: roomState.roomId,
                userName: currentUserName,
            };
            clearReconnectTimeout();
            reconnectTimeout = setTimeout(() => {
                reconnectTimeout = null;
                connect();
            }, 1000 * reconnectAttempts);
        } else {
            connectionStatus = 'disconnected';
            broadcastToContentScripts({action: 'disconnect'});
            roomState = null;
            currentUserName = null;
            pendingMessage = null;
            pendingPlatformSwitch = null;
            pendingNavigateHere = null;
            syncedTabs.clear();
            sendToPopup({action: 'statusUpdate', status: 'disconnected'});
        }
    };

    ws.onerror = (error) => {
        log('WebSocket error:', error);
    };
}

function disconnect() {
    stopHeartbeat();
    clearReconnectTimeout();
    reconnectAttempts = MAX_RECONNECT_ATTEMPTS; // Prevent auto-reconnect

    if (ws) {
        sendMessage({type: 'leave_room'});
        ws.close();
        ws = null;
    }

    broadcastToContentScripts({action: 'disconnect'});

    roomState = null;
    currentUserName = null;
    connectionStatus = 'disconnected';
    pendingMessage = null;
    pendingPlatformSwitch = null;
    pendingNavigateHere = null;
    syncedTabs.clear();

    sendToPopup({action: 'statusUpdate', status: 'disconnected'});
}

async function handlePopupMessage(message: PopupToBackgroundMessage) {
    log('Popup message:', message);

    switch (message.action) {
        case 'createRoom':
            getOrGenerateUserName(message.userName).then(async (userName) => {
                currentUserName = userName;
                // Add the active tab to syncedTabs
                const tabs = await browser.tabs.query({ active: true, currentWindow: true });
                const activeTabId = tabs[0]?.id;
                if (activeTabId) {
                    syncedTabs.add(activeTabId);
                    log('Added tab to syncedTabs on createRoom:', activeTabId);
                }

                // Query the content script for the current video time
                let currentTime = 0;
                if (activeTabId) {
                    try {
                        const response = await browser.tabs.sendMessage(activeTabId, {action: 'getCurrentTime'});
                        if (typeof response?.currentTime === 'number') {
                            currentTime = response.currentTime;
                        }
                    } catch {
                        // Content script may not be available, default to 0
                    }
                }

                const clientMsg: ClientMessage = {
                    type: 'create_room',
                    userName,
                    platform: message.platform,
                    currentTime,
                };
                if (!ws || ws.readyState !== WebSocket.OPEN) {
                    pendingMessage = clientMsg;
                    connect();
                } else {
                    sendMessage(clientMsg);
                }
            }).catch((err) => log('Failed to create room:', err));
            break;

        case 'joinRoom':
            getOrGenerateUserName(message.userName).then(async (userName) => {
                currentUserName = userName;
                // Add the active tab to syncedTabs
                const tabs = await browser.tabs.query({ active: true, currentWindow: true });
                const activeTabId = tabs[0]?.id;
                if (activeTabId) {
                    syncedTabs.add(activeTabId);
                    log('Added tab to syncedTabs on joinRoom:', activeTabId);
                }

                const clientMsg: ClientMessage = {
                    type: 'join_room',
                    roomId: message.roomId,
                    userName,
                };
                if (!ws || ws.readyState !== WebSocket.OPEN) {
                    pendingMessage = clientMsg;
                    connect();
                } else {
                    sendMessage(clientMsg);
                }
            }).catch((err) => log('Failed to join room:', err));
            break;

        case 'leaveRoom':
            disconnect();
            break;

        case 'getStatus':
            sendToPopup({
                action: 'statusUpdate',
                status: connectionStatus,
                roomId: roomState?.roomId,
                platform: roomState?.platform,
                users: roomState?.users,
            });
            break;

        case 'navigate':
            if (roomState && ws?.readyState === WebSocket.OPEN) {
                sendMessage({
                    type: 'navigate',
                    url: message.url,
                });
            }
            break;

        case 'navigateHere': {
            if (!roomState || ws?.readyState !== WebSocket.OPEN) {
                log('Cannot navigate here: not connected to a room');
                sendToPopup({
                    action: 'navigateHereResult',
                    success: false,
                    error: 'Not connected to the room',
                });
                break;
            }

            try {
                const tab = await browser.tabs.get(message.tabId);
                const tabUrl = tab.url;
                if (!tabUrl || !isValidUrlForPlatform(tabUrl, roomState.platform)) {
                    log('Cannot navigate here: URL does not match room platform:', tabUrl);
                    sendToPopup({
                        action: 'navigateHereResult',
                        success: false,
                        error: 'Current tab does not match the room platform',
                    });
                    break;
                }

                // Query the content script for the current video time
                let currentTime = 0;
                try {
                    const response = await browser.tabs.sendMessage(message.tabId, { action: 'getCurrentTime' });
                    if (typeof response?.currentTime === 'number' && Number.isFinite(response.currentTime)) {
                        currentTime = response.currentTime;
                    }
                } catch {
                    // Content script may not be available, default to 0
                }

                // Re-check tab existence, connection, and URL after async calls
                const refreshedTab = await browser.tabs.get(message.tabId);
                if (!roomState || ws?.readyState !== WebSocket.OPEN) {
                    log('Cannot navigate here: connection closed during preparation');
                    sendToPopup({
                        action: 'navigateHereResult',
                        success: false,
                        error: 'Connection lost. Please try again.',
                    });
                    break;
                }
                const refreshedUrl = refreshedTab.url;
                if (!refreshedUrl || !isValidUrlForPlatform(refreshedUrl, roomState.platform)) {
                    sendToPopup({
                        action: 'navigateHereResult',
                        success: false,
                        error: 'Current tab no longer matches the room platform',
                    });
                    break;
                }

                const cleanUrl = stripRoomParam(refreshedUrl);
                pendingNavigateHere = { tabId: message.tabId };
                sendMessage({
                    type: 'navigate',
                    url: cleanUrl,
                    currentTime,
                    excludeSelf: true,
                });
            } catch (err) {
                log('Failed to navigate here:', err);
                pendingNavigateHere = null;
                sendToPopup({
                    action: 'navigateHereResult',
                    success: false,
                    error: 'Failed to move room to this tab',
                });
            }
            break;
        }

        case 'changePlatform': {
            if (!roomState || ws?.readyState !== WebSocket.OPEN) {
                log('Cannot change platform: not connected to a room');
                sendToPopup({
                    action: 'changePlatformError',
                    error: 'Not connected to the room',
                });
                break;
            }

            try {
                const tab = await browser.tabs.get(message.tabId);
                const tabUrl = tab.url;
                const newPlatform = tabUrl ? detectPlatformFromUrl(tabUrl) : null;
                if (!tabUrl || !newPlatform) {
                    log('Cannot change platform: unsupported tab URL:', tabUrl);
                    sendToPopup({
                        action: 'changePlatformError',
                        error: 'Current tab is not on a supported platform',
                    });
                    break;
                }

                // Query the content script for the current video time before mutating syncedTabs
                let currentTime = 0;
                try {
                    const response = await browser.tabs.sendMessage(message.tabId, { action: 'getCurrentTime' });
                    if (typeof response?.currentTime === 'number' && Number.isFinite(response.currentTime)) {
                        currentTime = response.currentTime;
                    }
                } catch {
                    // Content script may not be available, default to 0
                }

                // Re-check connection after async calls before mutating tab state
                if (!roomState || ws?.readyState !== WebSocket.OPEN) {
                    log('Cannot change platform: connection closed during preparation');
                    sendToPopup({
                        action: 'changePlatformError',
                        error: 'Connection lost. Please try again.',
                    });
                    break;
                }

                // Desync all other tabs
                for (const tabId of Array.from(syncedTabs)) {
                    if (tabId !== message.tabId) {
                        syncedTabs.delete(tabId);
                        sendToContentScript(tabId, { action: 'disconnect' });
                        log('Desynced tab on changePlatform:', tabId);
                    }
                }

                // Sync current tab
                syncedTabs.add(message.tabId);
                log('Synced current tab on changePlatform:', message.tabId);

                pendingPlatformSwitch = { tabId: message.tabId, platform: newPlatform };
                sendMessage({
                    type: 'change_platform',
                    platform: newPlatform,
                    url: stripRoomParam(tabUrl),
                    currentTime,
                });
            } catch (err) {
                log('Failed to change platform:', err);
                pendingPlatformSwitch = null;
                sendToPopup({
                    action: 'changePlatformError',
                    error: 'Failed to switch platform',
                });
            }
            break;
        }

        case 'toggleTabSync':
            if (message.enabled) {
                syncedTabs.add(message.tabId);
                log('Tab added to syncedTabs:', message.tabId);
                // Send connect + sync to the newly synced tab
                if (roomState) {
                    sendToContentScript(message.tabId, {
                        action: 'connect',
                        roomId: roomState.roomId,
                        platform: roomState.platform,
                    });
                    sendToContentScript(message.tabId, buildSyncMessage(roomState));
                }
            } else {
                syncedTabs.delete(message.tabId);
                log('Tab removed from syncedTabs:', message.tabId);
                sendToContentScript(message.tabId, { action: 'disconnect' });
            }
            break;

        case 'getTabSyncStatus': {
            const isSynced = syncedTabs.has(message.tabId);
            let isMatchingPlatform = false;
            if (roomState) {
                try {
                    const tab = await browser.tabs.get(message.tabId);
                    isMatchingPlatform = tab.url ? isValidUrlForPlatform(tab.url, roomState.platform) : false;
                } catch {
                    // Tab might not exist
                }
            }
            sendToPopup({ action: 'tabSyncStatus', isSynced, isMatchingPlatform });
            break;
        }
    }
}

function handleContentScriptMessage(
    message: ContentToBackgroundMessage,
    sender: Browser.runtime.MessageSender
) {
    const tabId = sender.tab?.id;
    log('Content script message:', message, 'from tab:', tabId);

    switch (message.action) {
        case 'videoUpdate':
            if (roomState && tabId && syncedTabs.has(tabId)) {
                roomState.state = message.state;
                roomState.currentTime = message.currentTime;
                roomState.anchorMs = Date.now();

                sendMessage({
                    type: 'video_update',
                    state: message.state,
                    currentTime: message.currentTime,
                });
            }
            break;

        case 'ready':
            // Content script is ready - enable the extension icon for this tab
            if (tabId) {
                activeTabs.add(tabId);
                actionApi.enable(tabId);
                log('Enabled extension for tab:', tabId);

                // Only auto-connect if this tab is in syncedTabs
                if (roomState && syncedTabs.has(tabId)) {
                    sendToContentScript(tabId, {
                        action: 'connect',
                        roomId: roomState.roomId,
                        platform: roomState.platform,
                    });
                    sendToContentScript(tabId, buildSyncMessage(roomState));
                }
            }
            break;

        case 'autoJoin':
            // Auto-join a room from URL parameter
            if (!roomState) {
                // Add the sender tab to syncedTabs
                if (tabId) {
                    syncedTabs.add(tabId);
                    log('Added tab to syncedTabs on autoJoin:', tabId);
                }

                getOrGenerateUserName().then((userName) => {
                    currentUserName = userName;
                    log('Auto-joining room:', message.roomId, 'as', userName);
                    const clientMsg: ClientMessage = {
                        type: 'join_room',
                        roomId: message.roomId,
                        userName,
                    };
                    if (!ws || ws.readyState !== WebSocket.OPEN) {
                        pendingMessage = clientMsg;
                        connect();
                    } else {
                        sendMessage(clientMsg);
                    }
                }).catch((err) => log('Failed to auto-join room:', err));
            } else {
                log('Already in a room, ignoring auto-join');
            }
            break;
    }
}

export default defineBackground(() => {
    log('Background script loaded');

    // Disable the extension action by default
    actionApi.disable();

    // Listen for messages from popup and content scripts
    browser.runtime.onMessage.addListener((message, sender) => {
        // Determine message source and handle accordingly
        if ('action' in message) {
            const contentActions = ['videoUpdate', 'ready', 'autoJoin'];
            if (contentActions.includes(message.action)) {
                handleContentScriptMessage(message as ContentToBackgroundMessage, sender);
            } else {
                handlePopupMessage(message as PopupToBackgroundMessage);
            }
        }
    });

    // Listen for tab removal to clean up
    browser.tabs.onRemoved.addListener((tabId) => {
        if (activeTabs.has(tabId)) {
            activeTabs.delete(tabId);
            log('Tab closed, removed from active tabs:', tabId);
        }
        if (syncedTabs.has(tabId)) {
            syncedTabs.delete(tabId);
            log('Tab closed, removed from synced tabs:', tabId);
        }
        if (pendingNavigateHere?.tabId === tabId) {
            pendingNavigateHere = null;
            sendToPopup({
                action: 'navigateHereResult',
                success: false,
                error: 'Tab was closed',
            });
        }
    });

    // Listen for tab URL changes to disable extension when navigating away
    browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
        if (changeInfo.url && activeTabs.has(tabId)) {
            // Check if the new URL is still a supported site
            if (!isSupportedUrl(changeInfo.url)) {
                activeTabs.delete(tabId);
                actionApi.disable(tabId);
                log('Tab navigated away, disabled extension for tab:', tabId);
            }
        }
    });
});