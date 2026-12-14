import express from 'express';
import { Readable } from 'node:stream';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { YTNodes } from 'youtubei.js';
import {
  extractPanelTracks,
  extractYoutubeLink,
  getInnertube,
  normalizeListItemToTrack,
  normalizeTwoRowItem,
  parseSections,
  resolveAudioStream,
  resolvePlaylistOrMix,
  warmUpInnertube,
  type AlbumSummary,
  type ArtistSummary,
  type PlaylistSummary,
  type Track,
} from './innertube.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const accessPassword = process.env.EASYMUSIC_ACCESS_PASSWORD;

if (process.env.NODE_ENV === 'production' && !accessPassword) {
  throw new Error('EASYMUSIC_ACCESS_PASSWORD must be set in production.');
}

app.use((req, res, next) => {
  if (req.path === '/api/health' || !accessPassword) {
    next();
    return;
  }

  const authorization = req.get('authorization');
  if (authorization?.startsWith('Basic ')) {
    const credentials = Buffer.from(authorization.slice(6), 'base64').toString('utf8');
    const separator = credentials.indexOf(':');
    const password = separator >= 0 ? credentials.slice(separator + 1) : '';
    const provided = Buffer.from(password);
    const expected = Buffer.from(accessPassword);

    if (
      separator > 0 &&
      credentials.slice(0, separator) === 'easymusic' &&
      provided.length === expected.length &&
      timingSafeEqual(provided, expected)
    ) {
      next();
      return;
    }
  }

  res.setHeader('WWW-Authenticate', 'Basic realm="EasyMusic", charset="UTF-8"');
  res.status(401).type('text').send('Authentication required.');
});

app.use(express.json());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: 'audio-only', ads: false });
});

// Simple TTL cache for Home & Explore feeds
let homeCache: { sections: ReturnType<typeof parseSections>; expiresAt: number } | null = null;
let exploreCache: { sections: ReturnType<typeof parseSections>; expiresAt: number } | null = null;

// Home feed
app.get('/api/home', async (_req, res) => {
  try {
    if (homeCache && Date.now() < homeCache.expiresAt) {
      return res.json({ sections: homeCache.sections });
    }
    const yt = await getInnertube();
    const feed = await yt.music.getHomeFeed();
    const sections = parseSections(feed.sections as unknown as any[]);
    homeCache = { sections, expiresAt: Date.now() + 10 * 60_000 };
    res.json({ sections });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load home feed' });
  }
});

// Explore feed
app.get('/api/explore', async (_req, res) => {
  try {
    if (exploreCache && Date.now() < exploreCache.expiresAt) {
      return res.json({ sections: exploreCache.sections });
    }
    const yt = await getInnertube();
    const explore = await yt.music.getExplore();
    const sections = parseSections(explore.sections as unknown as any[]);
    exploreCache = { sections, expiresAt: Date.now() + 10 * 60_000 };
    res.json({ sections });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load explore' });
  }
});

// Live search suggestions
app.get('/api/suggestions', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ suggestions: [] });
  try {
    const yt = await getInnertube();
    const sections = await yt.music.getSearchSuggestions(q);
    const suggestions: string[] = [];
    for (const sec of sections) {
      if (Array.isArray((sec as any).contents)) {
        for (const item of (sec as any).contents) {
          const text = item?.suggestion?.toString?.() || item?.title?.toString?.();
          if (text && !suggestions.includes(text)) suggestions.push(text);
        }
      }
    }
    res.json({ suggestions });
  } catch {
    res.json({ suggestions: [] });
  }
});

// Music search
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'all') as
    | 'all'
    | 'song'
    | 'video'
    | 'album'
    | 'playlist'
    | 'artist';

  if (!q) {
    return res.json({ songs: [], albums: [], artists: [], playlists: [] });
  }

  try {
    const yt = await getInnertube();
    const results = await yt.music.search(q, type === 'all' ? undefined : { type });

    const songs: Track[] = [];
    const albums: AlbumSummary[] = [];
    const artists: ArtistSummary[] = [];
    const playlists: PlaylistSummary[] = [];

    const shelves = [
      results.songs,
      results.videos,
      results.albums,
      results.artists,
      results.playlists,
      ...(results.contents || []),
    ].filter(Boolean);

    const seenSongIds = new Set<string>();
    const seenAlbumIds = new Set<string>();
    const seenArtistIds = new Set<string>();
    const seenPlaylistIds = new Set<string>();

    for (const shelf of shelves as any[]) {
      const items = shelf?.contents || (shelf?.header ? [shelf] : []);
      for (const item of items) {
        const itemType = item?.item_type;
        if (itemType === 'song' || itemType === 'video' || (!itemType && item?.id?.length === 11)) {
          const track = normalizeListItemToTrack(item);
          if (track && !seenSongIds.has(track.videoId)) {
            seenSongIds.add(track.videoId);
            songs.push(track);
          }
        } else if (itemType === 'album' && item?.id && !seenAlbumIds.has(item.id)) {
          seenAlbumIds.add(item.id);
          const thumbs = item.thumbnails || item.thumbnail?.contents || [];
          albums.push({
            browseId: item.id,
            title: item.title || 'Album',
            artist: item.artists?.map((a: any) => a.name).join(', ') || item.author?.name || 'Artist',
            year: item.year,
            thumbnail: thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '',
          });
        } else if (itemType === 'artist' && item?.id && !seenArtistIds.has(item.id)) {
          seenArtistIds.add(item.id);
          const thumbs = item.thumbnails || item.thumbnail?.contents || [];
          artists.push({
            browseId: item.id,
            name: item.name || item.title || 'Artist',
            subscribers: item.subscribers,
            thumbnail: thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '',
          });
        } else if (itemType === 'playlist' && item?.id && !seenPlaylistIds.has(item.id)) {
          seenPlaylistIds.add(item.id);
          const thumbs = item.thumbnails || item.thumbnail?.contents || [];
          playlists.push({
            browseId: item.id,
            title: item.title || 'Playlist',
            author: item.author?.name,
            itemCount: item.item_count,
            thumbnail: thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '',
          });
        }
      }
    }

    // Also inspect top MusicCardShelf if present
    for (const c of (results.contents || []) as any[]) {
      if (c?.is?.(YTNodes.MusicCardShelf)) {
        const videoId = c?.title?.endpoint?.payload?.videoId || c?.on_tap?.payload?.videoId;
        if (videoId && !seenSongIds.has(videoId)) {
          seenSongIds.add(videoId);
          const thumbs = c.thumbnail?.contents || [];
          songs.unshift({
            videoId,
            title: c.title?.toString?.() || 'Top Result',
            artist: c.subtitle?.toString?.() || 'YouTube Music',
            thumbnail: thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          });
        }
      }
    }

    res.json({ songs, albums, artists, playlists });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Search failed' });
  }
});

// Album detail
app.get('/api/album/:id', async (req, res) => {
  try {
    const yt = await getInnertube();
    const album = await yt.music.getAlbum(req.params.id);
    const header: any = album.header;
    const thumbs = header?.thumbnail?.contents || album.background?.contents || [];
    const thumb = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
    const tracks: Track[] = [];
    for (const item of album.contents || []) {
      const t = normalizeListItemToTrack(item);
      if (t) {
        if (!t.thumbnail) t.thumbnail = thumb;
        if (!t.album) t.album = header?.title?.toString?.();
        tracks.push(t);
      }
    }
    res.json({
      id: req.params.id,
      kind: 'album',
      title: header?.title?.toString?.() || 'Album',
      subtitle: header?.subtitle?.toString?.() || header?.strapline_text_one?.toString?.(),
      thumbnail: thumb,
      tracks,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load album' });
  }
});

// Playlist or Radio Mix detail (supports PL..., OLAK5uy_..., VL..., and RD... mixes)
app.get('/api/playlist/:id', async (req, res) => {
  try {
    const seedVideoId = req.query.v ? String(req.query.v) : undefined;
    const collection = await resolvePlaylistOrMix(req.params.id, seedVideoId);
    res.json(collection);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load playlist' });
  }
});

// Resolve any YouTube / YouTube Music URL or playlist/mix/album/artist ID
app.get('/api/resolve', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const parsed = extractYoutubeLink(q);
  if (!parsed) {
    return res.status(400).json({ error: 'Not a recognized YouTube or YouTube Music URL/ID' });
  }

  try {
    if (parsed.listId) {
      const collection = await resolvePlaylistOrMix(parsed.listId, parsed.videoId);
      return res.json({
        type: 'playlist',
        collection,
        startVideoId: parsed.videoId,
      });
    }

    if (parsed.browseId) {
      if (parsed.browseId.startsWith('MPR')) {
        return res.json({ type: 'album', id: parsed.browseId });
      }
      if (parsed.browseId.startsWith('UC')) {
        return res.json({ type: 'artist', id: parsed.browseId });
      }
      const collection = await resolvePlaylistOrMix(parsed.browseId);
      return res.json({ type: 'playlist', collection });
    }

    if (parsed.videoId) {
      const yt = await getInnertube();
      const info = await yt.getBasicInfo(parsed.videoId, { client: 'YTMUSIC' });
      const thumbs = info.basic_info.thumbnail || [];
      const track: Track = {
        videoId: parsed.videoId,
        title: info.basic_info.title || 'Track',
        artist: info.basic_info.author || 'YouTube Music',
        durationSeconds: info.basic_info.duration,
        thumbnail:
          thumbs[thumbs.length - 1]?.url ||
          `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`,
      };
      return res.json({ type: 'track', track });
    }

    return res.status(400).json({ error: 'Could not extract video or playlist from URL' });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to resolve YouTube link' });
  }
});

// Artist detail
app.get('/api/artist/:id', async (req, res) => {
  try {
    const yt = await getInnertube();
    const artist = await yt.music.getArtist(req.params.id);
    const header: any = artist.header;
    const thumbs = header?.thumbnail?.contents || [];
    const topSongs: Track[] = [];
    const albums: AlbumSummary[] = [];

    for (const sec of (artist.sections || []) as any[]) {
      for (const item of sec?.contents || []) {
        if (item?.is?.(YTNodes.MusicResponsiveListItem)) {
          const t = normalizeListItemToTrack(item);
          if (t) topSongs.push(t);
        } else if (item?.is?.(YTNodes.MusicTwoRowItem)) {
          const parsed = normalizeTwoRowItem(item);
          if (parsed?.kind === 'album') albums.push(parsed.data);
        }
      }
    }

    res.json({
      id: req.params.id,
      name: header?.title?.toString?.() || 'Artist',
      subscribers: header?.subscription_button?.subscribe_accessibility_label,
      thumbnail: thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '',
      topSongs,
      albums,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load artist' });
  }
});

// Up Next / Radio Queue
app.get('/api/upnext/:videoId', async (req, res) => {
  try {
    const yt = await getInnertube();
    const panel = await yt.music.getUpNext(req.params.videoId, true);
    res.json({ tracks: extractPanelTracks(panel) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to fetch Up Next queue' });
  }
});

interface TimedLyricLine {
  timeSec: number;
  text: string;
}

function parseLrc(lrc: string): TimedLyricLine[] {
  const result: TimedLyricLine[] = [];
  const lines = lrc.split(/\r?\n/);
  const tagRe = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lines) {
    const matches = [...rawLine.matchAll(tagRe)];
    if (matches.length === 0) continue;
    const text = rawLine.replace(tagRe, '').trim();
    for (const m of matches) {
      const mins = Number(m[1]);
      const secs = Number(m[2]);
      const fracRaw = m[3] || '0';
      const frac = Number(fracRaw.padEnd(3, '0')) / 1000;
      const timeSec = mins * 60 + secs + frac;
      result.push({ timeSec, text: text || '♪' });
    }
  }

  result.sort((a, b) => a.timeSec - b.timeSec);
  return result;
}

function cleanTrackQuery(raw: string): string {
  return raw
    .replace(/\([^)]*(official|lyrics?|audio|video|hd|4k|visualizer|remaster)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(official|lyrics?|audio|video|hd|4k|visualizer|remaster)[^\]]*\]/gi, '')
    .replace(/\s-\s*Topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchLrcLib(
  title: string,
  artist: string,
  durationSec?: number
): Promise<{ syncedLyrics?: string; plainLyrics?: string } | null> {
  if (!title) return null;
  const cleanTitle = cleanTrackQuery(title);
  const cleanArtist = cleanTrackQuery(artist.split(',')[0] || artist);

  try {
    const getUrl = new URL('https://lrclib.net/api/get');
    getUrl.searchParams.set('track_name', cleanTitle);
    if (cleanArtist) getUrl.searchParams.set('artist_name', cleanArtist);
    if (durationSec && durationSec > 0) {
      getUrl.searchParams.set('duration', String(Math.round(durationSec)));
    }
    const res = await fetch(getUrl, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = (await res.json()) as { syncedLyrics?: string; plainLyrics?: string };
      if (data.syncedLyrics || data.plainLyrics) return data;
    }
  } catch {
    // fall through to search
  }

  try {
    const searchUrl = new URL('https://lrclib.net/api/search');
    searchUrl.searchParams.set('q', cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle);
    const res = await fetch(searchUrl, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const list = (await res.json()) as Array<{
        syncedLyrics?: string;
        plainLyrics?: string;
        duration?: number;
      }>;
      if (Array.isArray(list) && list.length > 0) {
        const syncedMatch = list.find((item) => Boolean(item.syncedLyrics));
        const pick = syncedMatch || list[0];
        if (pick?.syncedLyrics || pick?.plainLyrics) return pick;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

// Lyrics (Synced LRCLIB + InnerTube YTMusic fallback)
app.get('/api/lyrics/:videoId', async (req, res) => {
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const durationSec = req.query.duration ? Number(req.query.duration) : undefined;

  const [ytLyricsResult, lrcResult] = await Promise.all([
    (async () => {
      try {
        const yt = await getInnertube();
        const shelf = await Promise.race([
          yt.music.getLyrics(req.params.videoId).catch(() => undefined),
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 5000)),
        ]);
        const text = shelf?.description?.toString?.();
        if (!text) return null;
        return { text, footer: shelf?.footer?.toString?.() };
      } catch {
        return null;
      }
    })(),
    fetchLrcLib(title, artist, durationSec),
  ]);

  if (lrcResult?.syncedLyrics) {
    const timedLines = parseLrc(lrcResult.syncedLyrics);
    if (timedLines.length > 0) {
      return res.json({
        hasLyrics: true,
        synced: true,
        lines: timedLines.map((l) => l.text),
        timedLines,
        footer: 'Time-synced lyrics via LRCLIB',
      });
    }
  }

  if (ytLyricsResult?.text) {
    return res.json({
      hasLyrics: true,
      synced: false,
      lines: ytLyricsResult.text.split(/\r?\n/),
      footer: ytLyricsResult.footer,
    });
  }

  if (lrcResult?.plainLyrics) {
    return res.json({
      hasLyrics: true,
      synced: false,
      lines: lrcResult.plainLyrics.split(/\r?\n/),
      footer: 'Lyrics via LRCLIB',
    });
  }

  res.json({ hasLyrics: false, synced: false, lines: [] });
});

// Audio stream metadata (for Stream Inspector)
app.get('/api/stream-meta/:videoId', async (req, res) => {
  try {
    const meta = await resolveAudioStream(req.params.videoId);
    res.json({
      videoId: meta.videoId,
      title: meta.title,
      artist: meta.artist,
      thumbnail: meta.thumbnail,
      durationSeconds: meta.durationSeconds,
      mimeType: meta.mimeType,
      codec: meta.codec,
      bitrateKbps: meta.bitrateKbps,
      sampleRateHz: meta.sampleRateHz,
      contentLengthBytes: meta.contentLengthBytes,
      clientUsed: meta.clientUsed,
      poTokenUsed: meta.poTokenUsed,
      videoBytesDownloaded: 0,
      adsBlocked: true,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to inspect stream' });
  }
});

// HTTP 206 Range-supporting Audio-Only Streaming Proxy
app.get('/api/stream/:videoId', async (req, res) => {
  const { videoId } = req.params;
  const rangeHeader = req.headers.range;

  const attemptStream = async (forceRefresh: boolean): Promise<boolean> => {
    const resolved = await resolveAudioStream(videoId, forceRefresh);

    const upstreamHeaders: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };
    if (rangeHeader) {
      upstreamHeaders['Range'] = rangeHeader;
    } else if (resolved.clientUsed === 'IOS') {
      upstreamHeaders['Range'] = 'bytes=0-524287';
    }

    const upstream = await fetch(resolved.url, {
      method: 'GET',
      headers: upstreamHeaders,
    });

    if (upstream.status === 403 && !forceRefresh) {
      await upstream.body?.cancel().catch(() => {});
      return false;
    }

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      throw new Error(`Upstream CDN returned HTTP ${upstream.status}`);
    }

    res.status(upstream.status);
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || resolved.mimeType || 'audio/mp4'
    );
    res.setHeader('Accept-Ranges', 'bytes');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);

    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) {
      res.end();
      return true;
    }

    const nodeStream = Readable.fromWeb(upstream.body as any);
    req.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    nodeStream.pipe(res);
    return true;
  };

  try {
    const ok = await attemptStream(false);
    if (!ok) {
      await attemptStream(true);
    }
  } catch (err: any) {
    console.error(`[stream:${videoId}]`, err);
    if (!res.headersSent) {
      res.status(502).json({ error: err?.message || 'Audio stream failed' });
    }
  }
});

// Serve built SPA in production if dist/ exists
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

export function startServer(port = PORT, host?: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = host
      ? app.listen(port, host)
      : app.listen(port);
    server.once('error', reject);
    server.once('listening', () => {
      const address = server.address();
      const actualPort = address && typeof address !== 'string' ? address.port : port;
      console.log(`EasyMusic Audio Server listening on http://${host || 'localhost'}:${actualPort}`);
      warmUpInnertube();
      resolve(server);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void startServer();
}
