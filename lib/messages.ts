import type { Platform, VideoState, UserInfo } from './types';

// ============== Client -> Server Messages ==============

export interface JoinRoomMessage {
  type: 'join_room';
  roomId: string;
  userName: string;
}

export interface CreateRoomMessage {
  type: 'create_room';
  userName: string;
  platform: Platform;
  currentTime: number;
}

export interface VideoUpdateMessage {
  type: 'video_update';
  state: VideoState;
  currentTime: number;
}

export interface HeartbeatMessage {
  type: 'heartbeat';
}

export interface LeaveRoomMessage {
  type: 'leave_room';
}

export interface NavigateMessage {
  type: 'navigate';
  url: string;
  currentTime?: number;
  excludeSelf?: boolean;
}

export interface ChangePlatformMessage {
  type: 'change_platform';
  platform: Platform;
  url: string;
  currentTime: number;
}

export type ClientMessage =
  | JoinRoomMessage
  | CreateRoomMessage
  | VideoUpdateMessage
  | HeartbeatMessage
  | LeaveRoomMessage
  | NavigateMessage
  | ChangePlatformMessage;

// ============== Server -> Client Messages ==============

export interface RoomJoinedMessage {
  type: 'room_joined';
  roomId: string;
  platform: Platform;
  state: VideoState;
  currentTime: number;
  users: UserInfo[];
  updatedAt?: number;
  serverTime?: number;
  version?: number;
}

export interface RoomCreatedMessage {
  type: 'room_created';
  roomId: string;
}

export interface SyncUpdateMessage {
  type: 'sync_update';
  state: VideoState;
  currentTime: number;
  fromUserId: string;
  updatedAt?: number;
  serverTime?: number;
  version?: number;
}

export interface UserJoinedMessage {
  type: 'user_joined';
  userName: string;
  userCount: number;
  users: UserInfo[];
}

export interface UserLeftMessage {
  type: 'user_left';
  userName: string;
  userCount: number;
  users: UserInfo[];
}

export interface ErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export interface NavigateUpdateMessage {
  type: 'navigate_update';
  url: string;
  fromUserId: string;
}

export interface NavigateAckMessage {
  type: 'navigate_ack';
  state: VideoState;
  currentTime: number;
  updatedAt?: number;
  serverTime?: number;
  version?: number;
}

export interface PlatformChangedMessage {
  type: 'platform_changed';
  platform: Platform;
  state: VideoState;
  currentTime: number;
  fromUserId: string;
  updatedAt?: number;
  serverTime?: number;
  version?: number;
}

export type ServerMessage =
  | RoomJoinedMessage
  | RoomCreatedMessage
  | SyncUpdateMessage
  | UserJoinedMessage
  | UserLeftMessage
  | ErrorMessage
  | NavigateUpdateMessage
  | NavigateAckMessage
  | PlatformChangedMessage;

// ============== Internal Extension Messages ==============
// Messages between popup, background, and content scripts

export type PopupToBackgroundMessage =
  | { action: 'createRoom'; userName: string; platform: Platform }
  | { action: 'joinRoom'; roomId: string; userName: string }
  | { action: 'leaveRoom' }
  | { action: 'getStatus' }
  | { action: 'navigate'; url: string }
  | { action: 'navigateHere'; tabId: number }
  | { action: 'changePlatform'; tabId: number }
  | { action: 'toggleTabSync'; tabId: number; enabled: boolean }
  | { action: 'getTabSyncStatus'; tabId: number };

export type BackgroundToPopupMessage =
  | { action: 'statusUpdate'; status: 'disconnected' | 'connecting' | 'connected' | 'error'; roomId?: string; platform?: Platform; users?: UserInfo[]; error?: string }
  | { action: 'roomCreated'; roomId: string }
  | { action: 'userUpdate'; users: UserInfo[] }
  | { action: 'tabSyncStatus'; isSynced: boolean; isMatchingPlatform: boolean }
  | { action: 'navigateHereResult'; success: boolean; error?: string }
  | { action: 'changePlatformError'; error: string };

export type BackgroundToContentMessage =
  | {
      action: 'syncUpdate';
      state: VideoState;
      currentTime: number;
      fromUserName?: string;
      updatedAt?: number;
      serverTime?: number;
      version?: number;
    }
  | { action: 'connect'; roomId: string; platform: Platform }
  | { action: 'disconnect' }
  | { action: 'navigate'; url: string };

export type ContentToBackgroundMessage =
  | { action: 'videoUpdate'; state: VideoState; currentTime: number }
  | { action: 'ready' }
  | { action: 'autoJoin'; roomId: string };
