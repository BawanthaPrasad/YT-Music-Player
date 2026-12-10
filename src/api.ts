import type {
  ArtistDetail,
  CollectionDetail,
  HomeSection,
  LyricsResponse,
  ResolveLinkResponse,
  SearchResults,
  StreamMeta,
  Track,
} from './types';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHome: () => fetchJson<{ sections: HomeSection[] }>('/api/home'),
  getExplore: () => fetchJson<{ sections: HomeSection[] }>('/api/explore'),
  getSuggestions: (q: string) =>
    fetchJson<{ suggestions: string[] }>(`/api/suggestions?q=${encodeURIComponent(q)}`),
  search: (q: string, type = 'all') =>
    fetchJson<SearchResults>(
      `/api/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}`
    ),
  getAlbum: (id: string) =>
    fetchJson<CollectionDetail>(`/api/album/${encodeURIComponent(id)}`),
  getPlaylist: (id: string, seedVideoId?: string) =>
    fetchJson<CollectionDetail>(
      `/api/playlist/${encodeURIComponent(id)}${
        seedVideoId ? `?v=${encodeURIComponent(seedVideoId)}` : ''
      }`
    ),
  resolveLink: (q: string) =>
    fetchJson<ResolveLinkResponse>(`/api/resolve?q=${encodeURIComponent(q)}`),
  getArtist: (id: string) =>
    fetchJson<ArtistDetail>(`/api/artist/${encodeURIComponent(id)}`),
  getUpNext: (videoId: string) =>
    fetchJson<{ tracks: Track[] }>(`/api/upnext/${encodeURIComponent(videoId)}`),
  getLyrics: (videoId: string, title?: string, artist?: string, duration?: number) => {
    const params = new URLSearchParams();
    if (title) params.set('title', title);
    if (artist) params.set('artist', artist);
    if (duration && duration > 0) params.set('duration', String(Math.round(duration)));
    const qs = params.toString();
    return fetchJson<LyricsResponse>(
      `/api/lyrics/${encodeURIComponent(videoId)}${qs ? `?${qs}` : ''}`
    );
  },
  getStreamMeta: (videoId: string) =>
    fetchJson<StreamMeta>(`/api/stream-meta/${encodeURIComponent(videoId)}`),
  getStreamUrl: (videoId: string) => `/api/stream/${encodeURIComponent(videoId)}`,
};
