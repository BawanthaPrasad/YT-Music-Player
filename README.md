# EasyMusic — Ad-Free, Audio-Only YouTube Music Web Player

A modern full-stack web application that streams **YouTube Music audio only** — with **zero video bandwidth** and **zero ads**.

## Researched Methods Implemented

Based on modern open-source GitHub ecosystems (`LuanRT/YouTube.js`, `LuanRT/BgUtils`, `TeamPiped/Piped`, `iv-org/invidious`, `yt-dlp/yt-dlp`, `KRTirtho/spotube`, `Mercyy00/Raaga`):

1. **InnerTube Music API (`youtubei.js`)**:
   - Queries YouTube Music's internal catalog directly (Home feed, Explore, Search, Search Suggestions, Albums, Artists, Playlists, Up Next Autoplay Radio, and Lyrics) without iframe embeds or YouTube Data API v3 quota keys.
2. **Adaptive Audio-Only Format Selection**:
   - Uses `info.chooseFormat({ type: 'audio', quality: 'best' })` (and adaptive audio-only fallback filtering `has_audio && !has_video`) to extract pure `Opus` (`audio/webm`) or `AAC-LC` (`audio/mp4`) streams. Zero video frames are ever fetched.
3. **Zero Ads by Architecture**:
   - Bypassing the official web player / iframe embed skips ad-pod manifests, tracking beacons, and pre-roll/mid-roll ads completely.
4. **Signature Deciphering + Multi-Client Fallback + BotGuard PoToken (`bgutils-js`)**:
   - Evaluates rolling `n`-parameter / signature ciphers in Node.js (`jintr`), generates BotGuard Proof-of-Origin tokens via `bgutils-js` + `jsdom` when needed, and probes clients (`ANDROID`, `IOS`, `TV`, `YTMUSIC_ANDROID`, `WEB`, `YTMUSIC`) to prevent `403 Forbidden` failures.
5. **HTTP 206 Byte-Range Streaming Proxy (`/api/stream/:videoId`)**:
   - Proxies `googlevideo.com` CDN audio bytes through Express while forwarding `Range: bytes=...` headers (`206 Partial Content`) for instant seeking/scrubbing and zero browser CORS errors.

## Getting Started

```bash
npm install
npm run dev
```

- **Frontend (Vite):** `http://localhost:5173`
- **Backend API & Stream Proxy (Express):** `http://localhost:3001`

## Jam Rooms (Firebase)

Jam rooms use Firebase Google Authentication and Realtime Database for live room membership, the shared queue, and host-controlled playback. Music is still played by each listener's browser; Firebase does not relay audio.

1. Create a Firebase project, register a Web app, enable **Authentication → Google**, and create a **Realtime Database**.
2. In Firebase Database → Rules, publish the rules from [`database.rules.json`](./database.rules.json).
3. Copy `.env.example` to `.env.local` and fill in the Firebase Web app values, including the Realtime Database URL.
4. In Authentication → Settings → Authorized domains, make sure your app hostname is listed (for local development, add `localhost` if it is missing).
5. Restart the Vite development server (`npm run dev`) and open **Listen together** in the sidebar, then choose **Continue with Google**.

Firebase Web app configuration is public client configuration; database access must be protected by the included rules. Room codes act as invite codes: anyone who knows one can join with a Google-authenticated account. Members can add tracks, and only the host can change playback. When the host disconnects or leaves, the room is deleted. This initial version keeps room state in the Realtime Database only while the host is connected.

### Production Build

```bash
npm run build
npm start
```

## Keyboard Shortcuts

- `Space` — Play / Pause
- `N` — Next track
- `P` — Previous track
- `M` — Mute / Unmute
- `S` — Toggle Shuffle
- `R` — Cycle Repeat (`off` → `all` → `one`)
