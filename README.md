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

Firebase is optional. You can use EasyMusic's music features without configuring Firebase; only **Listen Together** (Jam Rooms) needs it.

Jam rooms use Firebase Google Authentication and Realtime Database for live room membership, the shared queue, and host-controlled playback. Music is still played by each listener's browser; Firebase does not relay audio.

1. Create a Firebase project, register a Web app, enable **Authentication → Google**, and create a **Realtime Database**.
2. In Firebase Database → Rules, publish the rules from [`database.rules.json`](./database.rules.json).
3. Copy `.env.example` to `.env.local` and fill in the Firebase Web app values, including the Realtime Database URL.
4. In Authentication → Settings → Authorized domains, make sure your app hostname is listed (for local development, add `localhost` if it is missing).
5. Restart the Vite development server (`npm run dev`) and open **Listen together** in the sidebar, then choose **Continue with Google**.

Firebase Web app configuration is public client configuration; database access must be protected by the included rules. Room codes act as invite codes: anyone who knows one can join with a Google-authenticated account. Members can add tracks, and only the host can change playback. When the host disconnects or leaves, the room is deleted. This initial version keeps room state in the Realtime Database only while the host is connected.

## Windows Desktop Installer

The desktop installer starts the Express music service on `localhost:3001` and opens the player in its own resizable Windows app window. It does not open a separate browser window. Close any separately running `npm start` service before launching the desktop app. Each friend runs their own copy; Firebase synchronizes Jam rooms, not audio.

In the Windows app, use the picture-in-picture button in the player controls to open a separate always-on-top mini-player. Playback, track changes, seeking, lyrics when available, and the album-color aurora stay synchronized with the main window. The mini-player's Lyrics toggle smoothly switches to the lyrics and follows the current line. The three softly drifting color clouds react independently to bass, mids, and highs without blurring the artwork.

To build the Windows installer on Windows:

1. To enable **Listen Together**, configure `.env.local` with the Firebase Web app values as described above. To use the player without Firebase, skip this step. Vite embeds these public client settings into the built frontend; do not put server secrets in `VITE_*` variables.
2. Run `npm install`.
3. Run `npm run dist:win`.
4. Share `release/EasyMusic-Setup-1.0.0.exe` with friends. They install it, launch EasyMusic, and use the player directly in the app window. The `localhost` domain must be authorized in Firebase Authentication.

If Firebase is configured before building, the installer contains its public client configuration for **Listen Together**. Without Firebase configuration, the other music features remain available and Jam Rooms are disabled. `.env.local` itself is not packaged or committed. The installer is unsigned, so Windows may show a SmartScreen warning. Friends do not need Node.js or this repository installed.

The desktop backend stores the `youtubei.js` persistent cache under the current Windows user's EasyMusic application data directory, not inside the read-only packaged application archive.

### Production Build

```bash
npm run build
npm start
```

## Deploy on Render

The repository includes a Render Blueprint (`render.yaml`) that deploys the frontend and Express API together as one Node web service. This keeps the app's `/api` requests and audio stream proxy on the same HTTPS origin.
The checked-in `.node-version` pins the deployment runtime to Node.js 24.12.0, required by the patched Firebase dependency tree.

1. Push the repository to GitHub and create a new Blueprint on [Render](https://render.com/) from that repository.
2. When prompted, set `EASYMUSIC_ACCESS_PASSWORD` to a unique, long password (at least 32 random characters). Store it in Render only; do not commit it or use it as a `VITE_*` variable. The server requires it in production and protects the frontend, API, and audio stream with HTTP Basic Authentication. The Render health check endpoint is intentionally unauthenticated.
3. Provide the Firebase values listed in `.env.example` if you want Jam Rooms. These public client settings are embedded into the frontend at build time; they are not server secrets.
4. In Firebase Authentication → Settings → Authorized domains, add the Render hostname (for example, `easymusic.onrender.com`).
5. Deploy the Blueprint and open the service URL. Your browser will ask for the Basic Auth credentials; enter username `easymusic` and the password you set. On Android, open it in Chrome and choose **Install app** or **Add to Home screen**. On iPhone, open it in Safari, tap **Share**, then **Add to Home Screen**.

The API is same-origin only; cross-origin requests are not enabled. The free Render web service may spin down after inactivity, so the first visit or API request after a quiet period can take a while to respond. Free-tier availability and usage limits are controlled by Render and may change. The service also uses ephemeral storage, so its local cache is not guaranteed to persist across restarts or redeploys.

The Firebase Hosting root URL (`https://yt-player-71a95.firebaseapp.com`) redirects to the Render service so the frontend and API stay on the same origin. Firebase Hosting's `firebase.json` redirect must be deployed with `firebase deploy --only hosting`; Google sign-in still uses the Firebase `authDomain`.

## Keyboard Shortcuts

- `Space` — Play / Pause
- `N` — Next track
- `P` — Previous track
- `M` — Mute / Unmute
- `S` — Toggle Shuffle
- `R` — Cycle Repeat (`off` → `all` → `one`)
