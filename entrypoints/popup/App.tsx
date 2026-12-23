import { useState, useEffect, useCallback, useRef } from 'react';
import { HomePage } from './pages/HomePage';
import { CreateRoomPage } from './pages/CreateRoomPage';
import { JoinRoomPage } from './pages/JoinRoomPage';
import { RoomPage } from './pages/RoomPage';
import { DifferentPlatformPage } from './pages/DifferentPlatformPage';
import type { Platform, UserInfo, ConnectionStatus } from '@/lib/types';
import type { PopupToBackgroundMessage, BackgroundToPopupMessage } from '@/lib/messages';
import { detectPlatformFromUrl } from '@/lib/platforms';
import { buildShareUrl } from '@/lib/utils';

type Page = 'home' | 'create' | 'join' | 'room';

const SWITCH_FEEDBACK_DELAY_MS = 800;

function App() {
  const [page, setPage] = useState<Page>('home');
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [roomId, setRoomId] = useState<string>('');
  const [platform, setPlatform] = useState<Platform>('youtube');
  const [detectedPlatform, setDetectedPlatform] = useState<Platform | null>(null);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [isTabLoaded, setIsTabLoaded] = useState(false);
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [error, setError] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSwitchingPlatform, setIsSwitchingPlatform] = useState(false);
  const switchStartTimeRef = useRef<number | null>(null);
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingSwitch = useCallback(() => {
    if (switchTimerRef.current !== null) {
      clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }
    switchStartTimeRef.current = null;
  }, []);

  // Detect platform from current tab URL and capture tab ID
  useEffect(() => {
    browser.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      const tab = tabs[0];
      if (tab?.id) setActiveTabId(tab.id);
      const url = tab?.url;
      if (url) {
        const detected = detectPlatformFromUrl(url);
        if (detected) setDetectedPlatform(detected);
      }
    }).finally(() => {
      setIsTabLoaded(true);
    });
  }, []);

  // Listen for messages from background script
  useEffect(() => {
    const handleMessage = (message: BackgroundToPopupMessage) => {
      console.log('Popup received message:', message);

      switch (message.action) {
        case 'statusUpdate':
          setStatus(message.status);
          if (message.status === 'connected' && message.roomId) {
            setRoomId(message.roomId);
            if (message.users) setUsers(message.users);
            setPage('room');
            setIsLoading(false);
            setError('');

            if (switchStartTimeRef.current !== null && message.platform) {
              const nextPlatform = message.platform;
              const elapsed = Date.now() - switchStartTimeRef.current;
              const remaining = Math.max(0, SWITCH_FEEDBACK_DELAY_MS - elapsed);

              if (switchTimerRef.current !== null) {
                clearTimeout(switchTimerRef.current);
              }

              if (remaining > 0) {
                switchTimerRef.current = setTimeout(() => {
                  switchTimerRef.current = null;
                  switchStartTimeRef.current = null;
                  setPlatform(nextPlatform);
                  setIsSwitchingPlatform(false);
                }, remaining);
              } else {
                clearPendingSwitch();
                setPlatform(nextPlatform);
                setIsSwitchingPlatform(false);
              }
            } else {
              clearPendingSwitch();
              if (message.platform) setPlatform(message.platform);
              setIsSwitchingPlatform(false);
            }
          } else if (message.status === 'error') {
            clearPendingSwitch();
            setError(message.error || 'An error occurred');
            setIsLoading(false);
            setIsSwitchingPlatform(false);
          } else if (message.status === 'disconnected') {
            clearPendingSwitch();
            setPage('home');
            setRoomId('');
            setUsers([]);
            setIsLoading(false);
            setIsSwitchingPlatform(false);
          }
          break;

        case 'roomCreated':
          setRoomId(message.roomId);
          // Silently copy room url to share
          browser.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
            const tab = tabs[0];
            if (tab?.url) {
              const shareUrl = buildShareUrl(tab.url, message.roomId);
              if (shareUrl) {
                navigator.clipboard.writeText(shareUrl).catch(() => {});
              }
            }
          });
          break;

        case 'userUpdate':
          setUsers(message.users);
          break;

        case 'changePlatformError':
          clearPendingSwitch();
          setError(message.error);
          setIsSwitchingPlatform(false);
          break;
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);

    // Request current status when popup opens
    const sendMessage = (msg: PopupToBackgroundMessage) => {
      browser.runtime.sendMessage(msg).catch(console.error);
    };
    sendMessage({ action: 'getStatus' });

    return () => {
      clearPendingSwitch();
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, [clearPendingSwitch]);

  const handleCreateRoom = useCallback((userName: string, selectedPlatform: Platform) => {
    setIsLoading(true);
    setError('');
    setPlatform(selectedPlatform);
    const message: PopupToBackgroundMessage = {
      action: 'createRoom',
      userName,
      platform: selectedPlatform,
    };
    browser.runtime.sendMessage(message).catch((err) => {
      console.error('Failed to send createRoom message:', err);
      setError('Failed to create room');
      setIsLoading(false);
    });
  }, []);

  const handleJoinRoom = useCallback((joinRoomId: string, userName: string) => {
    setIsLoading(true);
    setError('');
    const message: PopupToBackgroundMessage = {
      action: 'joinRoom',
      roomId: joinRoomId,
      userName,
    };
    browser.runtime.sendMessage(message).catch((err) => {
      console.error('Failed to send joinRoom message:', err);
      setError('Failed to join room');
      setIsLoading(false);
    });
  }, []);

  const handleLeaveRoom = useCallback(() => {
    clearPendingSwitch();
    const message: PopupToBackgroundMessage = { action: 'leaveRoom' };
    browser.runtime.sendMessage(message).catch(console.error);
    setPage('home');
    setRoomId('');
    setUsers([]);
    setStatus('disconnected');
    setIsSwitchingPlatform(false);
  }, [clearPendingSwitch]);

  const handleChangePlatform = useCallback(() => {
    if (activeTabId === null || switchStartTimeRef.current !== null) return;
    switchStartTimeRef.current = Date.now();
    setIsSwitchingPlatform(true);
    setError('');
    const message: PopupToBackgroundMessage = {
      action: 'changePlatform',
      tabId: activeTabId,
    };
    browser.runtime.sendMessage(message).catch((err) => {
      console.error('Failed to send changePlatform message:', err);
      clearPendingSwitch();
      setError('Failed to switch platform');
      setIsSwitchingPlatform(false);
    });
  }, [activeTabId, clearPendingSwitch]);

  // Render current page
  switch (page) {
    case 'create':
      return (
        <CreateRoomPage
          onBack={() => setPage('home')}
          onCreateRoom={handleCreateRoom}
          isLoading={isLoading}
          initialPlatform={detectedPlatform}
        />
      );

    case 'join':
      return (
        <JoinRoomPage
          onBack={() => {
            setPage('home');
            setError('');
          }}
          onJoinRoom={handleJoinRoom}
          isLoading={isLoading}
          error={error}
        />
      );

    case 'room':
      if (!isTabLoaded) {
        return null;
      }
      if (detectedPlatform && detectedPlatform !== platform) {
        return (
          <DifferentPlatformPage
            roomId={roomId}
            roomPlatform={platform}
            currentPlatform={detectedPlatform}
            users={users}
            onLeaveRoom={handleLeaveRoom}
            onChangePlatform={handleChangePlatform}
            activeTabId={activeTabId}
            isSwitching={isSwitchingPlatform}
            error={error}
          />
        );
      }
      return (
        <RoomPage
          roomId={roomId}
          platform={platform}
          users={users}
          onLeaveRoom={handleLeaveRoom}
          activeTabId={activeTabId}
        />
      );

    default:
      return (
        <HomePage
          onCreateRoom={() => setPage('create')}
          onJoinRoom={() => setPage('join')}
        />
      );
  }
}

export default App;
