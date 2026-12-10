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

export interface SearchSuggestion {
  text: string;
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

export interface SearchResults {
  songs: Track[];
  albums: AlbumSummary[];
  artists: ArtistSummary[];
  playlists: PlaylistSummary[];
}

export interface HomeSection {
  title: string;
  items: Array<
    | { kind: 'song'; data: Track }
    | { kind: 'album'; data: AlbumSummary }
    | { kind: 'playlist'; data: PlaylistSummary }
  >;
}

export interface LyricLine {
  text: string;
  timeSec?: number;
}

export interface LyricsResponse {
  hasLyrics: boolean;
  synced?: boolean;
  lines: string[];
  timedLines?: LyricLine[];
  footer?: string;
}

export interface StreamMeta {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  durationSeconds: number;
  mimeType: string;
  codec: string;
  bitrateKbps: number;
  sampleRateHz?: number;
  contentLengthBytes?: number;
  clientUsed: string;
  poTokenUsed: boolean;
  videoBytesDownloaded: number;
  adsBlocked: boolean;
  estimatedVideoSavedMB?: number;
}

export interface UserPlaylist {
  id: string;
  name: string;
  createdAt: number;
  tracks: Track[];
}

export interface CollectionDetail {
  id: string;
  kind: 'album' | 'playlist';
  title: string;
  subtitle?: string;
  description?: string;
  thumbnail: string;
  tracks: Track[];
}

export interface ArtistDetail {
  id: string;
  name: string;
  description?: string;
  subscribers?: string;
  thumbnail: string;
  topSongs: Track[];
  albums: AlbumSummary[];
}

export type ResolveLinkResponse =
  | { type: 'playlist'; collection: CollectionDetail; startVideoId?: string }
  | { type: 'album'; id: string }
  | { type: 'artist'; id: string }
  | { type: 'track'; track: Track };
