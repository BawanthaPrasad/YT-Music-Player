import { Innertube, Platform, Types, UniversalCache, YTNodes } from 'youtubei.js';
import { BotGuardClient } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders } from 'bgutils-js/utils';
import { JSDOM, VirtualConsole } from 'jsdom';

// Required by youtubei.js v18+ to decipher player n-parameter and signature ciphers
Platform.shim.eval = async (data) => new Function(data.output)();

export interface Track {
  videoId: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  durationText?: string;
  durationSeconds?: number;
  thumbnail: string;
}

export interface AlbumSummary {
  browseId: string;
  title: string;
  artist: string;
  year?: string;
  thumbnail: string;
}

export interface ArtistSummary {
  browseId: string;
  name: string;
  subscribers?: string;
  thumbnail: string;
}

export interface PlaylistSummary {
  browseId: string;
  title: string;
  author?: string;
  itemCount?: string;
  thumbnail: string;
}

export interface HomeSection {
  title: string;
  items: Array<
    | { kind: 'song'; data: Track }
    | { kind: 'album'; data: AlbumSummary }
    | { kind: 'playlist'; data: PlaylistSummary }
  >;
}

export interface ResolvedAudioStream {
  videoId: string;
  url: string;
  mimeType: string;
  codec: string;
  bitrateKbps: number;
  sampleRateHz?: number;
  contentLengthBytes?: number;
  clientUsed: string;
  poTokenUsed: boolean;
  title: string;
  artist: string;
  thumbnail: string;
  durationSeconds: number;
  expiresAt: number;
}

let ytPromise: Promise<Innertube> | null = null;

export async function getInnertube(): Promise<Innertube> {
  if (!ytPromise) {
    ytPromise = Innertube.create({
      cache: new UniversalCache(true, process.env.EASYMUSIC_CACHE_DIR),
      generate_session_locally: true,
      retrieve_player: true,
    });
  }
  return ytPromise;
}

// --- BotGuard / WebPoMinter singleton (bgutils-js v4 + JSDOM) ---
let cachedMinter: { minter: WebPoMinter; expiresAt: number } | null = null;
let minterInFlight: Promise<WebPoMinter | undefined> | null = null;

export async function getWebPoMinter(yt: Innertube): Promise<WebPoMinter | undefined> {
  if (cachedMinter && Date.now() < cachedMinter.expiresAt) {
    return cachedMinter.minter;
  }
  if (minterInFlight) return minterInFlight;

  minterInFlight = (async () => {
    try {
      const challenge = await yt.getAttestationChallenge('ENGAGEMENT_TYPE_UNBOUND');
      const bg = challenge?.bg_challenge;
      const interpreterUrl =
        bg?.interpreter_url?.private_do_not_access_or_else_trusted_resource_url_wrapped_value;
      if (!bg || !interpreterUrl) return undefined;

      // Silence jsdom's harmless HTMLCanvasElement.getContext warning while keeping
      // real browser-like challenge evaluation intact (do not stub canvas, as BotGuard checks it).
      const virtualConsole = new VirtualConsole();
      const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'https://www.youtube.com/',
        referrer: 'https://www.youtube.com/',
        runScripts: 'dangerously',
        virtualConsole,
      });

      const bgJsRes = await fetch(`https:${interpreterUrl}`);
      const bgJs = await bgJsRes.text();
      if (!bgJs) return undefined;

      const script = dom.window.document.createElement('script');
      script.textContent = bgJs;
      dom.window.document.head.appendChild(script);

      const botguard = await BotGuardClient.create({
        globalObject: dom.window,
        globalName: bg.global_name,
        program: bg.program,
      });

      const webPoSignalOutput: any[] = [];
      const botguardResponse = await botguard.snapshot({ webPoSignalOutput });
      const requestKey = 'O43z0dpjhgX20SCx4KAo';

      const itRes = await fetch(buildURL('GenerateIT', true), {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify([requestKey, botguardResponse]),
      });
      const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] =
        (await itRes.json()) as [string, number, number, string];

      if (!integrityToken) return undefined;

      // Bridge JSDOM VM realm Function/Uint8Array into the host Node realm
      const rawGetMinter = webPoSignalOutput[0];
      if (typeof rawGetMinter === 'function') {
        webPoSignalOutput[0] = async (itBytes: Uint8Array) => {
          const domMint = await rawGetMinter(itBytes);
          return async (cbBytes: Uint8Array) => {
            const out = await domMint(cbBytes);
            return out instanceof Uint8Array ? out : new Uint8Array(out);
          };
        };
      }

      const minter = await WebPoMinter.create(
        { integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken },
        webPoSignalOutput
      );

      const ttlSecs = mintRefreshThreshold || estimatedTtlSecs || 3600;
      cachedMinter = {
        minter,
        expiresAt: Date.now() + Math.max(ttlSecs - 120, 300) * 1000,
      };
      return minter;
    } catch (err) {
      console.warn('[WebPoMinter] Failed to initialize BotGuard minter:', err);
      return undefined;
    } finally {
      minterInFlight = null;
    }
  })();

  return minterInFlight;
}

// Warm up Innertube + BotGuard WebPoMinter in the background on server start
export function warmUpInnertube(): void {
  void getInnertube()
    .then((yt) => getWebPoMinter(yt))
    .catch(() => {});
}

// --- Stream Resolution & Multi-Client Fallback ---
const streamCache = new Map<string, ResolvedAudioStream>();

function parseCodec(mimeType: string): string {
  const match = mimeType.match(/codecs="([^"]+)"/i);
  const raw = match ? match[1] : mimeType.split(';')[0];
  if (raw.includes('opus')) return 'Opus (audio/webm)';
  if (raw.includes('mp4a')) return 'AAC-LC (audio/mp4)';
  return raw;
}

function parseExpiryMs(streamUrl: string): number {
  try {
    const u = new URL(streamUrl);
    const exp = Number(u.searchParams.get('expire'));
    if (Number.isFinite(exp) && exp > 0) {
      return exp * 1000 - 60_000;
    }
  } catch {
    // ignore
  }
  return Date.now() + 25 * 60_000;
}

async function probeStreamUrl(url: string, contentLength?: number): Promise<boolean> {
  try {
    // Probe with open-ended Range (what HTML5 <audio> sends) AND tail bytes to catch
    // YouTube's 1MB StreamProtectionStatus=2 cutoff immediately before serving.
    const probeRange =
      contentLength && contentLength > 1_200_000
        ? `bytes=${Math.max(0, contentLength - 4096)}-${contentLength - 1}`
        : 'bytes=0-';

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: probeRange,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(6000),
    });
    await res.body?.cancel().catch(() => {});
    return res.status === 200 || res.status === 206;
  } catch {
    return false;
  }
}

export async function resolveAudioStream(
  videoId: string,
  forceRefresh = false
): Promise<ResolvedAudioStream> {
  if (!forceRefresh) {
    const cached = streamCache.get(videoId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached;
    }
  }

  const yt = await getInnertube();
  const minter = await getWebPoMinter(yt);
  const contentPoToken = minter ? await minter.mintAsWebsafeString(videoId).catch(() => undefined) : undefined;

  // YTMUSIC with content-bound PoToken gives full unthrottled audio streams (200/206 to EOF).
  // Keep other clients as fallbacks in case a track is restricted on one client.
  const clientCandidates: Types.InnerTubeClient[] = [
    'YTMUSIC',
    'YTMUSIC_ANDROID',
    'WEB',
    'MWEB',
    'IOS',
    'TV',
    'TV_SIMPLY',
    'TV_EMBEDDED',
    'WEB_EMBEDDED',
    'ANDROID_VR',
    'ANDROID',
  ];

  let lastError: unknown = new Error('No client returned a usable audio-only stream');

  for (const client of clientCandidates) {
    try {
      let info = await yt.getBasicInfo(videoId, {
        client,
        ...(contentPoToken ? { po_token: contentPoToken } : {}),
      });

      let streamingData = info.streaming_data;
      if (!streamingData && contentPoToken) {
        info = await yt.getBasicInfo(videoId, { client });
        streamingData = info.streaming_data;
      }
      if (!streamingData) {
        const status = info.playability_status;
        const details = [status?.status, status?.reason].filter(Boolean).join(': ');
        lastError = new Error(
          `Client ${client} returned no streaming data${details ? ` (${details})` : ''}`
        );
        continue;
      }

      // Strictly pick audio-only adaptive format (never combined video+audio)
      let format: ReturnType<typeof info.chooseFormat> | undefined;
      try {
        format = info.chooseFormat({
          type: 'audio',
          quality: 'best',
        });
      } catch {
        const audioOnly = streamingData.adaptive_formats.filter(
          (f) => f.has_audio && !f.has_video
        );
        audioOnly.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        format = audioOnly[0];
      }

      if (!format || !(format.url || format.signature_cipher || format.cipher)) {
        const audioOnly = streamingData.adaptive_formats.filter(
          (f) =>
            f.has_audio &&
            !f.has_video &&
            (f.url || f.signature_cipher || f.cipher)
        );
        audioOnly.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        format = audioOnly[0];
      }

      if (!format) {
        lastError = new Error(`Client ${client} returned no decipherable audio-only formats`);
        continue;
      }

      let decipheredUrl = await format.decipher(yt.session.player);
      if (!decipheredUrl) {
        lastError = new Error(`Client ${client} returned an empty deciphered audio URL`);
        continue;
      }

      if (contentPoToken) {
        const u = new URL(decipheredUrl);
        if (!u.searchParams.has('pot')) {
          u.searchParams.set('pot', contentPoToken);
        }
        decipheredUrl = u.toString();
      }

      // Verify stream URL is reachable all the way through EOF (guards against 403 / 1MB cap)
      const ok = await probeStreamUrl(decipheredUrl, format.content_length);
      if (!ok) {
        lastError = new Error(`Client ${client} failed full-range stream probe`);
        continue;
      }

      const thumbs = info.basic_info.thumbnail || [];
      const bestThumb =
        thumbs[thumbs.length - 1]?.url ||
        thumbs[0]?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      const resolved: ResolvedAudioStream = {
        videoId,
        url: decipheredUrl,
        mimeType: format.mime_type.split(';')[0] || 'audio/mp4',
        codec: parseCodec(format.mime_type),
        bitrateKbps: Math.round((format.bitrate || 128000) / 1000),
        sampleRateHz: format.audio_sample_rate,
        contentLengthBytes: format.content_length,
        clientUsed: client,
        poTokenUsed: Boolean(contentPoToken),
        title: info.basic_info.title || 'Unknown Title',
        artist: info.basic_info.author || 'Unknown Artist',
        thumbnail: bestThumb,
        durationSeconds:
          info.basic_info.duration || Math.round((format.approx_duration_ms || 0) / 1000),
        expiresAt: parseExpiryMs(decipheredUrl),
      };

      streamCache.set(videoId, resolved);
      return resolved;
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    `Failed to resolve audio-only stream for ${videoId}: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`
  );
}

// --- Catalog Normalization Helpers ---

function pickThumb(
  thumbnails?: Array<{ url: string; width?: number; height?: number }>,
  fallbackId?: string
): string {
  if (thumbnails && thumbnails.length > 0) {
    const sorted = [...thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0));
    return sorted[0].url;
  }
  if (fallbackId) {
    return `https://i.ytimg.com/vi/${fallbackId}/hqdefault.jpg`;
  }
  return '';
}

export function normalizeListItemToTrack(item: any): Track | null {
  const videoId =
    item?.id ||
    item?.endpoint?.payload?.videoId ||
    item?.overlay?.content?.endpoint?.payload?.videoId;
  if (!videoId || typeof videoId !== 'string') return null;

  const title =
    typeof item.title === 'string'
      ? item.title
      : item.title?.toString?.() || item.flex_columns?.[0]?.title?.toString?.() || 'Unknown Track';

  const artist =
    item.artists?.map((a: any) => a.name).filter(Boolean).join(', ') ||
    item.author?.name ||
    item.authors?.map((a: any) => a.name).filter(Boolean).join(', ') ||
    item.flex_columns?.[1]?.title?.toString?.()?.split('•')?.[0]?.trim() ||
    'Unknown Artist';

  const thumbs = item.thumbnails || item.thumbnail?.contents || item.thumbnail || [];

  return {
    videoId,
    title,
    artist,
    artistId: item.artists?.[0]?.channel_id,
    album: item.album?.name,
    albumId: item.album?.id,
    durationText: item.duration?.text,
    durationSeconds: item.duration?.seconds,
    thumbnail: pickThumb(Array.isArray(thumbs) ? thumbs : [], videoId),
  };
}

export function normalizeTwoRowItem(item: any): HomeSection['items'][number] | null {
  const itemType = item?.item_type;
  const title = item?.title?.toString?.() || '';
  const thumbs = item?.thumbnail || [];
  const browseId = item?.id || item?.endpoint?.payload?.browseId;
  const videoId = item?.id || item?.endpoint?.payload?.videoId;

  if ((itemType === 'song' || itemType === 'video') && videoId) {
    return {
      kind: 'song',
      data: {
        videoId,
        title,
        artist:
          item.artists?.map((a: any) => a.name).join(', ') ||
          item.author?.name ||
          item.subtitle?.toString?.() ||
          'YouTube Music',
        thumbnail: pickThumb(thumbs, videoId),
      },
    };
  }

  if (itemType === 'album' && browseId) {
    return {
      kind: 'album',
      data: {
        browseId,
        title,
        artist:
          item.artists?.map((a: any) => a.name).join(', ') ||
          item.author?.name ||
          item.subtitle?.toString?.() ||
          'Album',
        year: item.year,
        thumbnail: pickThumb(thumbs),
      },
    };
  }

  if (
    browseId &&
    (itemType === 'playlist' ||
      String(browseId).startsWith('VL') ||
      String(browseId).startsWith('PL') ||
      String(browseId).startsWith('RD'))
  ) {
    return {
      kind: 'playlist',
      data: {
        browseId,
        title,
        author: item.author?.name || item.subtitle?.toString?.() || 'YouTube Music',
        itemCount: item.item_count || undefined,
        thumbnail: pickThumb(thumbs),
      },
    };
  }

  if (videoId && item?.endpoint?.payload?.videoId) {
    return {
      kind: 'song',
      data: {
        videoId: item.endpoint.payload.videoId,
        title,
        artist: item.subtitle?.toString?.() || 'YouTube Music',
        thumbnail: pickThumb(thumbs, item.endpoint.payload.videoId),
      },
    };
  }

  return null;
}

export function parseSections(rawSections: any[] | undefined): HomeSection[] {
  if (!rawSections) return [];
  const sections: HomeSection[] = [];

  for (const sec of rawSections) {
    const title = sec?.header?.title?.toString?.() || sec?.title?.toString?.();
    const contents = sec?.contents;
    if (!title || !Array.isArray(contents)) continue;

    const items: HomeSection['items'] = [];
    for (const entry of contents) {
      if (entry?.is?.(YTNodes.MusicTwoRowItem)) {
        const parsed = normalizeTwoRowItem(entry);
        if (parsed) items.push(parsed);
      } else if (entry?.is?.(YTNodes.MusicResponsiveListItem)) {
        const track = normalizeListItemToTrack(entry);
        if (track) items.push({ kind: 'song', data: track });
      }
    }

    if (items.length > 0) {
      sections.push({ title, items });
    }
  }

  return sections;
}

export interface CollectionDetail {
  id: string;
  kind: 'album' | 'playlist';
  title: string;
  subtitle?: string;
  thumbnail: string;
  tracks: Track[];
}

export function extractPanelTracks(panel: any): Track[] {
  const tracks: Track[] = [];
  const seen = new Set<string>();

  for (const entry of (panel?.contents || []) as any[]) {
    const video =
      entry?.primary ||
      (entry?.counterpart ? entry.selected_video || entry : entry);
    const videoId = video?.video_id || video?.id;
    if (!videoId || typeof videoId !== 'string' || seen.has(videoId)) continue;
    seen.add(videoId);

    const thumbs = video?.thumbnail || [];
    tracks.push({
      videoId,
      title: video?.title?.toString?.() || 'Track',
      artist:
        video?.artists?.map((a: any) => a.name).filter(Boolean).join(', ') ||
        video?.author?.name ||
        video?.author ||
        'Artist',
      album: video?.album?.name,
      albumId: video?.album?.id,
      durationText: video?.duration?.text,
      durationSeconds: video?.duration?.seconds,
      thumbnail:
        thumbs[thumbs.length - 1]?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  }

  return tracks;
}

export interface ParsedYoutubeLink {
  videoId?: string;
  listId?: string;
  browseId?: string;
}

export function extractYoutubeLink(rawInput: string): ParsedYoutubeLink | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Bare playlist/album/channel ID
  if (/^(RD|PL|OLAK5uy_|VL|UU|FL|LL)[A-Za-z0-9_-]{8,}$/.test(input)) {
    return { listId: input };
  }
  if (/^(MPREb_|UC)[A-Za-z0-9_-]{10,}$/.test(input)) {
    return { browseId: input };
  }

  let urlStr = input;
  if (/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(urlStr)) {
    urlStr = `https://${urlStr}`;
  }

  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const isYtHost =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtu.be';
  if (!isYtHost) return null;

  const listId = url.searchParams.get('list') || undefined;
  let videoId = url.searchParams.get('v') || undefined;
  let browseId: string | undefined;

  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    if (seg) videoId = seg;
  } else {
    const parts = url.pathname.split('/').filter(Boolean);
    if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
      videoId = parts[1];
    } else if (parts[0] === 'browse' && parts[1]) {
      browseId = parts[1];
    } else if (parts[0] === 'channel' && parts[1]) {
      browseId = parts[1];
    }
  }

  if (!videoId && !listId && !browseId) return null;
  return { videoId, listId, browseId };
}

function inferSeedVideoIdFromMix(listId: string): string | undefined {
  if (listId.startsWith('RDAMVM') && listId.length === 17) {
    return listId.slice(6);
  }
  if (listId.startsWith('RD') && listId.length === 13) {
    return listId.slice(2);
  }
  return undefined;
}

export async function resolvePlaylistOrMix(
  rawListId: string,
  videoId?: string
): Promise<CollectionDetail> {
  const yt = await getInnertube();
  const listId = rawListId.trim();

  // Radio / Mix playlists (e.g. RDjxYSvN6bexk, RDAMVM..., RDCLAK5uy_...)
  // use watchNextEndpoint rather than /browse VL...
  if (listId.startsWith('RD')) {
    const seedVideoId = videoId || inferSeedVideoIdFromMix(listId);
    let tracks: Track[] = [];
    let title = 'YouTube Radio Mix';

    try {
      const ep = new YTNodes.NavigationEndpoint({
        watchNextEndpoint: {
          ...(seedVideoId ? { videoId: seedVideoId } : {}),
          playlistId: listId,
        },
      });
      const res = await ep.call(yt.actions, { client: 'YTMUSIC', parse: true });
      const panels = res.contents_memo?.getType(YTNodes.PlaylistPanel) || [];
      if (panels[0]) {
        tracks = extractPanelTracks(panels[0]);
        if (panels[0].title) title = panels[0].title;
      }
    } catch {
      // fall through to getUpNext
    }

    if (tracks.length === 0 && seedVideoId) {
      const panel = await yt.music.getUpNext(seedVideoId, true);
      tracks = extractPanelTracks(panel);
      if (panel?.title) title = panel.title;
    }

    if (tracks.length > 0) {
      return {
        id: listId,
        kind: 'playlist',
        title,
        subtitle: `${tracks.length} tracks • Radio Mix`,
        thumbnail: tracks[0]?.thumbnail || '',
        tracks,
      };
    }
  }

  // Standard YouTube Music playlist (PL..., OLAK5uy_..., VL...)
  try {
    let playlist = await yt.music.getPlaylist(listId);
    const header: any = playlist.header;
    const thumbs = header?.thumbnail?.contents || playlist.background?.contents || [];
    const thumb = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
    const tracks: Track[] = [];
    const seen = new Set<string>();

    const collectItems = (items: any[]) => {
      for (const item of items) {
        const t = normalizeListItemToTrack(item);
        if (t && !seen.has(t.videoId)) {
          seen.add(t.videoId);
          tracks.push(t);
        }
      }
    };

    collectItems((playlist.items || []) as any[]);
    let pages = 0;
    while (playlist.has_continuation && pages < 2 && tracks.length < 150) {
      playlist = await playlist.getContinuation();
      collectItems((playlist.items || []) as any[]);
      pages++;
    }

    if (tracks.length > 0) {
      return {
        id: listId,
        kind: 'playlist',
        title: header?.title?.toString?.() || 'Playlist',
        subtitle: header?.subtitle?.toString?.() || `${tracks.length} tracks`,
        thumbnail: thumb || tracks[0]?.thumbnail || '',
        tracks,
      };
    }
  } catch {
    // fall through to standard YouTube playlist parser
  }

  // Fallback to standard YouTube playlist (yt.getPlaylist) for non-YTMusic PL... lists
  const cleanId = listId.startsWith('VL') ? listId.slice(2) : listId;
  let ytPlaylist = await yt.getPlaylist(cleanId);
  const tracks: Track[] = [];
  const seen = new Set<string>();

  const collectYtItems = (items: any[]) => {
    for (const item of items) {
      const t = normalizeListItemToTrack(item);
      if (t && !seen.has(t.videoId)) {
        seen.add(t.videoId);
        tracks.push(t);
      }
    }
  };

  collectYtItems((ytPlaylist.items || []) as any[]);
  let pages = 0;
  while (ytPlaylist.has_continuation && pages < 2 && tracks.length < 150) {
    ytPlaylist = await ytPlaylist.getContinuation();
    collectYtItems((ytPlaylist.items || []) as any[]);
    pages++;
  }

  const thumbs = ytPlaylist.info?.thumbnails || [];
  return {
    id: cleanId,
    kind: 'playlist',
    title: ytPlaylist.info?.title || 'YouTube Playlist',
    subtitle:
      ytPlaylist.info?.author?.name
        ? `${ytPlaylist.info.author.name} • ${tracks.length} tracks`
        : `${tracks.length} tracks`,
    thumbnail: thumbs[thumbs.length - 1]?.url || tracks[0]?.thumbnail || '',
    tracks,
  };
}
