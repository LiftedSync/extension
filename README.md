# LiftedSync Browser Extension

Chrome (Manifest V3) and Firefox (Manifest V2) extension for synchronized video watching with friends across YouTube, Crunchyroll, Netflix, and Prime Video.

## Overview

LiftedSync allows multiple users to watch videos together in sync. Create a room, share the code or link with friends, and enjoy synchronized playback — when one person plays, pauses, seeks, navigates, or switches platforms, everyone stays in sync.

### Features

- Create and join watch rooms with 4-letter codes
- Automatic video synchronization (play, pause, seek) with drift reconciliation
- Support for YouTube, Crunchyroll, Netflix, and Prime Video
- Per-tab sync control (toggle individual tabs in/out of sync)
- Navigate together (send all room members to a new video URL on the same platform)
- Cross-platform switching (switch the room to your current platform and move all synced tabs over)
- Auto-join rooms via share URL (`?liftedSyncRoom=CODE`)
- Automatic WebSocket reconnect with room rejoin
- Dark themed UI with real-time user presence

## Technology Stack

- **WXT** - Web Extension Framework (MV3 Chrome & MV2 Firefox)
- **React 19** - Frontend popup UI
- **TypeScript** - Type-safe JavaScript
- **Vite** - Bundler & dev server
- **Tailwind CSS 4** - Utility-first CSS framework
- **shadcn/ui** - Accessible UI components (Radix UI)
- **Lucide React** & **React Icons** - Icons

## Project Structure

```
extension/
├── assets/
│   └── lifted.png                        # Extension logo
├── entrypoints/
│   ├── background.ts                     # WebSocket, room state & tab sync management
│   ├── youtube.content.ts                # YouTube video controller
│   ├── crunchyroll.content.ts            # Crunchyroll video controller
│   ├── netflix.content.ts                # Netflix video controller
│   ├── primevideo.content.ts             # Prime Video video controller
│   └── popup/
│       ├── App.tsx                       # Main popup application & page routing
│       ├── index.html                    # Popup HTML entry
│       ├── main.tsx                      # React entry point
│       └── pages/
│           ├── HomePage.tsx              # Create/Join options
│           ├── CreateRoomPage.tsx        # Room creation form
│           ├── JoinRoomPage.tsx          # Room join form
│           ├── RoomPage.tsx              # Connected room view
│           └── DifferentPlatformPage.tsx # Switch room platform & navigate view
├── components/
│   └── ui/                               # shadcn/ui components
├── lib/
│   ├── config.ts                         # Backend URLs & constants
│   ├── types.ts                          # TypeScript interfaces
│   ├── messages.ts                       # Message type definitions
│   ├── platforms.ts                      # Platform URL detection & host validation
│   ├── content-shared.ts                 # Room clock, echo suppression & reconcile loop
│   └── utils.ts                          # Tailwind & share URL utilities
├── public/
│   ├── icon/                             # Extension icons (16, 32, 48, 128)
│   ├── crunchyroll-inject.js             # Crunchyroll Bitmovin main-world inject script
│   ├── netflix-inject.js                 # Netflix player main-world inject script
│   └── primevideo-inject.js              # Prime Video DraperPlayer main-world inject script
├── styles/
│   └── globals.css                       # Tailwind v4 theme & base styles
├── components.json                       # shadcn/ui config
├── tsconfig.json                         # TypeScript config
└── wxt.config.ts                         # Extension manifest & WXT config
```

## Quick Start

### Prerequisites

- Node.js 22 or higher
- npm

### Development

```bash
# Install dependencies
npm install

# Start development server with hot reload
npm run dev
```

Development builds output to `.output/chrome-mv3-dev/` (or `.output/firefox-mv2-dev/` with `npm run dev:firefox`).

**Load manually in Chrome**
1. Go to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select `.output/chrome-mv3-dev` (for dev) or `.output/chrome-mv3` (for production build)

### Production Build

```bash
# Build for Chrome (Manifest V3)
npm run build

# Build for Firefox (Manifest V2)
npm run build:firefox

# Create distributable zip files (Firefox also produces a sources zip)
npm run zip
npm run zip:firefox
```

Production builds are output to `.output/chrome-mv3/` or `.output/firefox-mv2/`.

## Configuration

### Backend URL & Constants

Edit `lib/config.ts`:

```typescript
export const config = {
  backendUrl: import.meta.env.DEV
    ? 'ws://localhost:8080/ws'
    : 'wss://liftedgang.de/api/ws',
  DRIFT_TOLERANCE: 3,        // seconds (playing); paused uses 0.5s
  HEARTBEAT_INTERVAL: 20000, // Keep Chrome MV3 service worker alive (<30s)
};
```

### Extension Permissions

Configured in `wxt.config.ts`:

```typescript
manifest: {
  name: 'LiftedSync',
  permissions: ['storage', 'tabs'],
  host_permissions: [
    '*://www.youtube.com/*',
    '*://www.crunchyroll.com/*',
    '*://static.crunchyroll.com/*',
    '*://www.netflix.com/*',
    '*://www.primevideo.com/*',
    '*://www.amazon.com/gp/video/*',
    '*://www.amazon.de/gp/video/*',
  ],
  web_accessible_resources: [
    { resources: ['netflix-inject.js'], matches: ['*://www.netflix.com/*'] },
    { resources: ['crunchyroll-inject.js'], matches: ['*://www.crunchyroll.com/*', '*://static.crunchyroll.com/*'] },
    { resources: ['primevideo-inject.js'], matches: ['*://www.primevideo.com/*', '*://www.amazon.com/*', '*://www.amazon.de/*'] },
  ],
}
```

## Usage

1. **Start the backend server** (see `backend/README.md`)
2. **Create a Room**
   - Open a video on a supported platform, click the extension icon, choose **Create Room**, enter an optional name, and select the platform.
   - The room starts paused at your current video timestamp and copies a shareable URL (`?liftedSyncRoom=CODE`) to your clipboard.
3. **Join a Room**
   - Open a shared room URL to auto-join, or click **Join Room** and enter the 4-letter code.
4. **Watch Together**
   - Play, pause, or seek — everyone stays synced to the room clock.
   - Use **Tab Synced** to opt individual tabs in or out of sync.
   - Use **Navigate Together** to send everyone's synced tabs to another video on the same platform.
   - Open the popup while on a **different** supported platform to switch the room's platform and bring all participants' synced tabs to your current video.

## Platform Notes

- **YouTube** — Uses the standard HTML5 video element (`video.html5-main-video`).
- **Crunchyroll** — Runs across iframes (`allFrames: true`) and injects `crunchyroll-inject.js` into the page's main world to control Crunchyroll's Bitmovin player API.
- **Netflix** — Injects `netflix-inject.js` into the page's main world to access Netflix's internal player API for play/pause/seek control.
- **Prime Video** — Picks the largest visible `<video>` element (ignoring background previews) and injects `primevideo-inject.js` into the page's main world to control Prime Video's native DraperPlayer API.

## Development Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start dev server for Chrome |
| `npm run dev:firefox` | Start dev server for Firefox |
| `npm run build` | Production build for Chrome |
| `npm run build:firefox` | Production build for Firefox |
| `npm run zip` | Create distributable Chrome zip |
| `npm run zip:firefox` | Create distributable Firefox zip + sources zip |
| `npm run compile` | Type-check without emitting (`tsc --noEmit`) |

## Sync Algorithm

Synchronization uses a **server-authoritative room clock** with monotonic state versions and periodic reconciliation (`lib/content-shared.ts`):

1. **Room clock & versioning:** Each room update (`room_joined`, `sync_update`, `platform_changed`) carries `state`, `currentTime`, `updatedAt`, `serverTime`, and a monotonically increasing `version`. Content scripts compute an anchored local `roomClock` and ignore stale updates with an older `version`.
2. **Ordered remote application:** When applying a remote update, the player pauses before seeking when transitioning `playing → paused`, and seeks before playing when transitioning `paused → playing`. Drift tolerances are `0.5s` while paused and `3s` (`DRIFT_TOLERANCE`) while playing.
3. **Echo & snap-back suppression:** Instead of boolean `ignoreNext` flags, local `play`, `pause`, and `seeked` listeners compare the player's state and position against the expected `roomClock` and `lastRemoteSeek` (including a `1.5s` snap-back window for MSE/DRM players and buffering-pause guards). Genuine local user actions update `roomClock` and broadcast `video_update`.
4. **Periodic reconciliation:** Every `1.5s`, a reconcile loop checks player state and position against `getExpectedTime(roomClock)` to heal drift or seek snap-backs automatically (pausing attempts to force `play()` if browser autoplay was blocked).
Refresh the page after installing or reloading the extension.