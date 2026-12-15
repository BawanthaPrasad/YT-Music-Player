import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  Cpu,
  Disc3,
  Heart,
  Home,
  Library,
  ListMusic,
  Music2,
  Play,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { api } from './api';
import { PlayerBar, type DrawerTab, type RepeatMode } from './components/PlayerBar';
import { ResearchView } from './components/ResearchView';
import { SideDrawer } from './components/SideDrawer';
import { TrackRow } from './components/TrackRow';
import { JamView } from './components/JamView';
import { useJamRoom } from './useJamRoom';
import type {
  AlbumSummary,
  ArtistDetail,
  CollectionDetail,
  HomeSection,
  LyricsResponse,
  PlaylistSummary,
  SearchResults,
  StreamMeta,
  Track,
  UserPlaylist,
} from './types';

type Route =
  | { view: 'home' }
  | { view: 'explore' }
  | { view: 'search'; query: string; filter: 'all' | 'song' | 'album' | 'artist' | 'playlist' }
  | { view: 'liked' }
  | { view: 'recent' }
  | { view: 'user-playlist'; id: string }
  | { view: 'album'; id: string }
  | { view: 'playlist'; id: string; seedVideoId?: string }
  | { view: 'artist'; id: string }
  | { view: 'jam' }
  | { view: 'research' };

type AuroraPalette = [string, string, string];

const DEFAULT_AURORA_PALETTE: AuroraPalette = ['#4ecdc4', '#9b87f5', '#ff917a'];

function extractAuroraPalette(image: HTMLImageElement): AuroraPalette {
  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || image.naturalWidth === 0 || image.naturalHeight === 0) {
    throw new Error('Album artwork is unavailable for color sampling.');
  }

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const buckets = new Map<string, { red: number; green: number; blue: number; count: number }>();
  const allBuckets = new Map<string, { red: number; green: number; blue: number; count: number }>();
  const addPixelToBucket = (
    target: typeof buckets,
    key: string,
    red: number,
    green: number,
    blue: number
  ) => {
    const bucket = target.get(key) ?? { red: 0, green: 0, blue: 0, count: 0 };
    bucket.red += red;
    bucket.green += green;
    bucket.blue += blue;
    bucket.count += 1;
    target.set(key, bucket);
  };

  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] < 128) continue;
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const key = `${red >> 5},${green >> 5},${blue >> 5}`;
    addPixelToBucket(allBuckets, key, red, green, blue);
    if (maximum >= 32 && maximum <= 248 && (maximum - minimum) / maximum >= 0.16) {
      addPixelToBucket(buckets, key, red, green, blue);
    }
  }

  const candidates = [...buckets.values()]
    .sort((left, right) => right.count - left.count)
    .map((bucket) => ({
      red: Math.round(bucket.red / bucket.count),
      green: Math.round(bucket.green / bucket.count),
      blue: Math.round(bucket.blue / bucket.count),
    }));
  const allCandidates = [...allBuckets.values()]
    .sort((left, right) => right.count - left.count)
    .map((bucket) => ({
      red: Math.round(bucket.red / bucket.count),
      green: Math.round(bucket.green / bucket.count),
      blue: Math.round(bucket.blue / bucket.count),
    }));
  const selected: typeof candidates = [];
  for (const candidate of candidates) {
    if (selected.every((color) =>
      Math.hypot(color.red - candidate.red, color.green - candidate.green, color.blue - candidate.blue) > 48
    )) {
      selected.push(candidate);
      if (selected.length === 3) break;
    }
  }
  for (const candidate of candidates) {
    if (selected.length === 3) break;
    if (!selected.includes(candidate)) selected.push(candidate);
  }
  for (const candidate of allCandidates) {
    if (selected.length === 3) break;
    if (selected.every((color) =>
      Math.hypot(color.red - candidate.red, color.green - candidate.green, color.blue - candidate.blue) > 24
    )) {
      selected.push(candidate);
    }
  }
  const primary = selected[0] ?? allCandidates[0];
  if (primary) {
    for (const amount of [0.2, 0.4]) {
      if (selected.length === 3) break;
      selected.push({
        red: Math.round(primary.red + (255 - primary.red) * amount),
        green: Math.round(primary.green + (255 - primary.green) * amount),
        blue: Math.round(primary.blue + (255 - primary.blue) * amount),
      });
    }
  }
  while (selected.length < 3) {
    const fallback = DEFAULT_AURORA_PALETTE[selected.length] ?? DEFAULT_AURORA_PALETTE[0];
    selected.push({
      red: parseInt(fallback.slice(1, 3), 16),
      green: parseInt(fallback.slice(3, 5), 16),
      blue: parseInt(fallback.slice(5, 7), 16),
    });
  }

  return selected.slice(0, 3).map(({ red, green, blue }) =>
    `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
  ) as AuroraPalette;
}

function isYoutubeLinkOrId(input: string): boolean {
  const q = input.trim();
  return (
    /(?:youtube\.com|youtu\.be|music\.youtube\.com)/i.test(q) ||
    /^(RD|PL|OLAK5uy_|VL|UU|FL|LL)[A-Za-z0-9_-]{8,}$/.test(q) ||
    /^(MPREb_|UC)[A-Za-z0-9_-]{10,}$/.test(q)
  );
}

const STORAGE_LIKED = 'easymusic_liked_tracks_v1';
const STORAGE_RECENT = 'easymusic_recent_tracks_v1';
const STORAGE_PLAYLISTS = 'easymusic_user_playlists_v1';

function readStorage<T>(key: string, fallback: T, legacyKey?: string): T {
  try {
    const raw = localStorage.getItem(key) ?? (legacyKey ? localStorage.getItem(legacyKey) : null);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  // Navigation
  const [route, setRoute] = useState<Route>({ view: 'home' });
  const [historyStack, setHistoryStack] = useState<Route[]>([]);
  const jam = useJamRoom(route.view === 'jam');

  const navigate = useCallback((next: Route) => {
    setRoute((curr) => {
      setHistoryStack((h) => [...h.slice(-20), curr]);
      return next;
    });
  }, []);

  const goBack = useCallback(() => {
    setHistoryStack((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setRoute(prev);
      return h.slice(0, -1);
    });
  }, []);

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);

  // Feed / Detail state
  const [homeSections, setHomeSections] = useState<HomeSection[]>([]);
  const [homeLoading, setHomeLoading] = useState(true);
  const [exploreSections, setExploreSections] = useState<HomeSection[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [collectionDetail, setCollectionDetail] = useState<CollectionDetail | null>(null);
  const [artistDetail, setArtistDetail] = useState<ArtistDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Library state (persisted locally)
  const [likedTracks, setLikedTracks] = useState<Track[]>(() =>
    readStorage<Track[]>(STORAGE_LIKED, [], 'sonata_liked_tracks_v1')
  );
  const [recentTracks, setRecentTracks] = useState<Track[]>(() =>
    readStorage<Track[]>(STORAGE_RECENT, [], 'sonata_recent_tracks_v1')
  );
  const [userPlaylists, setUserPlaylists] = useState<UserPlaylist[]>(() =>
    readStorage<UserPlaylist[]>(STORAGE_PLAYLISTS, [], 'sonata_user_playlists_v1')
  );

  useEffect(() => {
    localStorage.setItem(STORAGE_LIKED, JSON.stringify(likedTracks));
  }, [likedTracks]);

  useEffect(() => {
    localStorage.setItem(STORAGE_RECENT, JSON.stringify(recentTracks));
  }, [recentTracks]);

  useEffect(() => {
    localStorage.setItem(STORAGE_PLAYLISTS, JSON.stringify(userPlaylists));
  }, [userPlaylists]);

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.videoId)), [likedTracks]);

  // Playback & Queue state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analysisFrameRef = useRef<number | null>(null);
  const activeJamIdRef = useRef<string | null>(null);
  const queueBeforeJamRef = useRef<Track[]>([]);
  const pendingRemotePlaybackRef = useRef<{
    videoId: string;
    positionSeconds: number;
    isPlaying: boolean;
  } | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingStream, setIsLoadingStream] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [autoplayRadio, setAutoplayRadio] = useState(true);

  // Side drawer state
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab | null>(() =>
    window.matchMedia('(max-width: 720px)').matches ? null : 'queue'
  );
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [streamMeta, setStreamMeta] = useState<StreamMeta | null>(null);
  const [streamMetaLoading, setStreamMetaLoading] = useState(false);

  // Playlist picker modal
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const [auroraPalette, setAuroraPalette] = useState<AuroraPalette>(DEFAULT_AURORA_PALETTE);

  useEffect(() => {
    if (!currentTrack?.thumbnail) {
      setAuroraPalette(DEFAULT_AURORA_PALETTE);
      return;
    }

    let active = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!active) return;
      try {
        setAuroraPalette(extractAuroraPalette(image));
      } catch (error) {
        console.warn('Could not sample album colors for the aurora effect; using the default palette.', error);
        setAuroraPalette(DEFAULT_AURORA_PALETTE);
      }
    };
    image.onerror = () => {
      if (!active) return;
      console.warn('Could not load album artwork colors for the aurora effect; using the default palette.');
      setAuroraPalette(DEFAULT_AURORA_PALETTE);
    };
    image.src = currentTrack.thumbnail;
    return () => {
      active = false;
      image.onload = null;
      image.onerror = null;
    };
  }, [currentTrack?.thumbnail]);

  useEffect(() => {
    const styles = document.documentElement.style;
    styles.setProperty('--aurora-bass-color', auroraPalette[0]);
    styles.setProperty('--aurora-mid-color', auroraPalette[1]);
    styles.setProperty('--aurora-high-color', auroraPalette[2]);
  }, [auroraPalette]);

  const ensureAudioAnalysis = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    let context = audioContextRef.current;
    if (!context) {
      let source: MediaElementAudioSourceNode | null = null;
      try {
        context = new AudioContext();
        audioContextRef.current = context;
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.42;
        source = context.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(context.destination);
        analyserRef.current = analyser;

        const frequencyData = new Uint8Array(analyser.frequencyBinCount);
        const levels = { bass: 0, mid: 0, high: 0 };
        let lastMiniPlayerUpdate = 0;
        let lastSampleTimestamp = 0;
        const sampleAudio = (timestamp: number) => {
          analyser.getByteFrequencyData(frequencyData);
          const readBand = (start: number, end: number) => {
            let squaredTotal = 0;
            let count = 0;
            for (let index = start; index < end; index += 1) {
              squaredTotal += frequencyData[index] ** 2;
              count += 1;
            }
            return count ? Math.sqrt(squaredTotal / count) : 0;
          };
          const normalizeBand = (energy: number, floor: number, ceiling: number, gain: number) => {
            const normalized = Math.min(1, Math.max(0, (energy - floor) / (ceiling - floor)));
            return Math.min(1, Math.pow(normalized, 0.72) * gain);
          };
          const isActive = !audio.paused && context?.state === 'running';
          const targets = {
            bass: isActive ? normalizeBand(readBand(1, 12), 22, 140, 1) : 0,
            mid: isActive ? normalizeBand(readBand(12, 85), 20, 125, 1.18) : 0,
            high: isActive ? normalizeBand(readBand(85, 320), 14, 105, 1.35) : 0,
          };
          const deltaSeconds = lastSampleTimestamp
            ? Math.min(0.1, Math.max(0, (timestamp - lastSampleTimestamp) / 1000))
            : 1 / 60;
          lastSampleTimestamp = timestamp;
          for (const band of ['bass', 'mid', 'high'] as const) {
            const timeConstant = targets[band] > levels[band] ? 0.09 : 0.3;
            const smoothing = 1 - Math.exp(-deltaSeconds / timeConstant);
            levels[band] += (targets[band] - levels[band]) * smoothing;
            levels[band] = Math.round(levels[band] * 1000) / 1000;
          }

          const styles = document.documentElement.style;
          styles.setProperty('--aurora-bass-opacity', String(0.2 + levels.bass * 0.26));
          styles.setProperty('--aurora-bass-scale', String(1 + levels.bass * 0.26));
          styles.setProperty('--aurora-mid-opacity', String(0.16 + levels.mid * 0.22));
          styles.setProperty('--aurora-mid-scale', String(1 + levels.mid * 0.2));
          styles.setProperty('--aurora-high-opacity', String(0.1 + levels.high * 0.18));
          styles.setProperty('--aurora-high-scale', String(1 + levels.high * 0.16));
          styles.setProperty('--music-play-halo', String(0.08 + levels.bass * 0.12));

          if (timestamp - lastMiniPlayerUpdate >= 50) {
            window.easyMusicDesktop?.publishPlayerEnergy(levels);
            lastMiniPlayerUpdate = timestamp;
          }
          analysisFrameRef.current = window.requestAnimationFrame(sampleAudio);
        };
        analysisFrameRef.current = window.requestAnimationFrame(sampleAudio);
      } catch (error) {
        console.error('Could not initialize audio-reactive artwork effects.', error);
        if (source && context) {
          try {
            source.disconnect();
            source.connect(context.destination);
          } catch (fallbackError) {
            console.error('Could not restore direct audio output after visualization setup failed.', fallbackError);
          }
        }
      }
    }

    if (context?.state === 'suspended') {
      void context.resume().catch((error: unknown) => {
        console.error('Could not resume audio-reactive artwork effects.', error);
      });
    }
  }, []);

  const publishJamPlayback = useCallback(
    (trackId: string, positionSeconds: number, isPlaying: boolean) => {
      void jam.setPlayback({ trackId, positionSeconds, isPlaying }).catch((err: unknown) => {
        jam.setError(err instanceof Error ? `Could not sync playback: ${err.message}` : 'Could not sync playback.');
      });
    },
    [jam.setError, jam.setPlayback]
  );

  // Initial Home feed load
  useEffect(() => {
    let active = true;
    setHomeLoading(true);
    api
      .getHome()
      .then((res) => {
        if (active) setHomeSections(res.sections);
      })
      .catch((err) => {
        if (active) setErrorBanner(`Could not load Home feed: ${err.message}`);
      })
      .finally(() => {
        if (active) setHomeLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load Explore when navigated
  useEffect(() => {
    if (route.view !== 'explore' || exploreSections.length > 0) return;
    let active = true;
    setExploreLoading(true);
    api
      .getExplore()
      .then((res) => {
        if (active) setExploreSections(res.sections);
      })
      .catch((err) => {
        if (active) setErrorBanner(`Could not load Explore: ${err.message}`);
      })
      .finally(() => {
        if (active) setExploreLoading(false);
      });
    return () => {
      active = false;
    };
  }, [route.view, exploreSections.length]);

  // Load Album / Playlist / Artist details
  useEffect(() => {
    let active = true;
    if (route.view === 'album') {
      setDetailLoading(true);
      setCollectionDetail(null);
      api
        .getAlbum(route.id)
        .then((res) => active && setCollectionDetail(res))
        .catch((err) => active && setErrorBanner(err.message))
        .finally(() => active && setDetailLoading(false));
    } else if (route.view === 'playlist') {
      if (collectionDetail?.kind === 'playlist' && collectionDetail.id === route.id) {
        return;
      }
      setDetailLoading(true);
      setCollectionDetail(null);
      api
        .getPlaylist(route.id, route.seedVideoId)
        .then((res) => active && setCollectionDetail(res))
        .catch((err) => active && setErrorBanner(err.message))
        .finally(() => active && setDetailLoading(false));
    } else if (route.view === 'artist') {
      setDetailLoading(true);
      setArtistDetail(null);
      api
        .getArtist(route.id)
        .then((res) => active && setArtistDetail(res))
        .catch((err) => active && setErrorBanner(err.message))
        .finally(() => active && setDetailLoading(false));
    }
    return () => {
      active = false;
    };
  }, [route]);

  // Search autocomplete debounce
  useEffect(() => {
    const q = searchInput.trim();
    if (!q || isYoutubeLinkOrId(q)) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .getSuggestions(q)
        .then((res) => setSuggestions(res.suggestions.slice(0, 6)))
        .catch(() => setSuggestions([]));
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load Lyrics & Stream Meta when currentTrack changes
  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      setStreamMeta(null);
      return;
    }
    let active = true;

    setLyrics(null);
    setLyricsLoading(true);
    api
      .getLyrics(
        currentTrack.videoId,
        currentTrack.title,
        currentTrack.artist,
        currentTrack.durationSeconds
      )
      .then((res) => active && setLyrics(res))
      .catch(() => active && setLyrics({ hasLyrics: false, lines: [] }))
      .finally(() => active && setLyricsLoading(false));

    setStreamMetaLoading(true);
    api
      .getStreamMeta(currentTrack.videoId)
      .then((res) => active && setStreamMeta(res))
      .catch(() => active && setStreamMeta(null))
      .finally(() => active && setStreamMetaLoading(false));

    return () => {
      active = false;
    };
  }, [currentTrack?.videoId]);

  // Core play function
  const playTrackFromQueueIndex = useCallback(
    (idx: number, targetQueue?: Track[], syncPlayback = true, shouldPlay = true) => {
      const q = targetQueue ?? queue;
      const track = q[idx];
      if (!track || !audioRef.current) return;
      if (syncPlayback && jam.room && !jam.isHost) {
        setErrorBanner('Only the Jam host can control playback.');
        return;
      }

      setCurrentIndex(idx);
      setIsLoadingStream(true);
      setErrorBanner(null);
      setCurrentTime(0);
      setDuration(track.durationSeconds || 0);

      // Record in recently played
      setRecentTracks((prev) => [track, ...prev.filter((t) => t.videoId !== track.videoId)].slice(0, 50));

      const audio = audioRef.current;
      audio.src = api.getStreamUrl(track.videoId);
      audio.load();
      if (!shouldPlay) {
        setIsPlaying(false);
        setIsLoadingStream(false);
        return;
      }
      ensureAudioAnalysis();
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsLoadingStream(false);
          if (syncPlayback) publishJamPlayback(track.videoId, 0, true);
        })
        .catch((err) => {
          console.error('Audio play error:', err);
          setIsPlaying(false);
          setIsLoadingStream(false);
          setErrorBanner(`Could not start playback: ${err.message || 'The browser blocked audio playback.'}`);
        });
    },
    [ensureAudioAnalysis, jam.isHost, jam.room, publishJamPlayback, queue]
  );

  // Play single track + optionally populate Up Next Radio
  const handlePlayTrack = useCallback(
    async (track: Track, listContext?: Track[]) => {
      if (jam.room) {
        const tracksToShare = jam.isHost && listContext?.length ? listContext : [track];
        const alreadyShared = new Set(jam.room.queue.map((item) => item.videoId));
        try {
          for (const queuedTrack of tracksToShare) {
            if (!alreadyShared.has(queuedTrack.videoId)) await jam.addTrack(queuedTrack);
          }
        } catch (err) {
          setErrorBanner(err instanceof Error ? `Could not add track to the Jam: ${err.message}` : 'Could not add track to the Jam.');
          return;
        }
        if (!jam.isHost) return;
        const sharedQueue = [
          ...jam.room.queue,
          ...tracksToShare.filter((item) => !alreadyShared.has(item.videoId)),
        ];
        const startIndex = sharedQueue.findIndex((item) => item.videoId === track.videoId);
        setQueue(sharedQueue);
        playTrackFromQueueIndex(startIndex, sharedQueue);
        return;
      }
      if (listContext && listContext.length > 0) {
        const idx = listContext.findIndex((t) => t.videoId === track.videoId);
        const startIdx = idx >= 0 ? idx : 0;
        setQueue(listContext);
        playTrackFromQueueIndex(startIdx, listContext);
        return;
      }

      const initialQueue = [track];
      setQueue(initialQueue);
      playTrackFromQueueIndex(0, initialQueue);

      if (autoplayRadio) {
        try {
          const upNext = await api.getUpNext(track.videoId);
          if (upNext.tracks.length > 0) {
            const deduped = upNext.tracks.filter((t) => t.videoId !== track.videoId);
            if (jam.room) {
              const sharedIds = new Set(jam.room.queue.map((item) => item.videoId));
              for (const nextTrack of deduped) {
                if (!sharedIds.has(nextTrack.videoId)) await jam.addTrack(nextTrack);
              }
            }
            setQueue([track, ...deduped]);
          }
        } catch (err) {
          if (jam.room) {
            setErrorBanner(err instanceof Error ? `Could not extend the Jam queue: ${err.message}` : 'Could not extend the Jam queue.');
          }
        }
      }
    },
    [autoplayRadio, playTrackFromQueueIndex, jam.room, jam.isHost, jam.addTrack]
  );

  const executeSearch = useCallback(
    async (query: string, filter: 'all' | 'song' | 'album' | 'artist' | 'playlist' = 'all') => {
      const q = query.trim();
      if (!q) return;
      setShowSuggestions(false);
      setSearchInput(q);
      setErrorBanner(null);

      if (isYoutubeLinkOrId(q)) {
        setDetailLoading(true);
        try {
          const resolved = await api.resolveLink(q);
          if (resolved.type === 'playlist') {
            setCollectionDetail(resolved.collection);
            navigate({
              view: 'playlist',
              id: resolved.collection.id,
              seedVideoId: resolved.startVideoId,
            });
            const tracks = resolved.collection.tracks;
            if (tracks.length > 0) {
              const startTrack =
                (resolved.startVideoId &&
                  tracks.find((t) => t.videoId === resolved.startVideoId)) ||
                tracks[0];
              void handlePlayTrack(startTrack, tracks);
            }
          } else if (resolved.type === 'album') {
            navigate({ view: 'album', id: resolved.id });
          } else if (resolved.type === 'artist') {
            navigate({ view: 'artist', id: resolved.id });
          } else if (resolved.type === 'track') {
            void handlePlayTrack(resolved.track);
          }
        } catch (err: any) {
          setErrorBanner(`Could not open YouTube link: ${err.message}`);
        } finally {
          setDetailLoading(false);
        }
        return;
      }

      navigate({ view: 'search', query: q, filter });
      setSearchLoading(true);
      try {
        const res = await api.search(q, filter);
        setSearchResults(res);
      } catch (err: any) {
        setErrorBanner(`Search failed: ${err.message}`);
      } finally {
        setSearchLoading(false);
      }
    },
    [navigate, handlePlayTrack]
  );

  const handleAddToQueue = useCallback((track: Track) => {
    if (queue.some((t) => t.videoId === track.videoId)) return;
    setQueue((prev) => {
      if (prev.some((t) => t.videoId === track.videoId)) return prev;
      return [...prev, track];
    });
    if (jam.room && !jam.room.queue.some((item) => item.videoId === track.videoId)) {
      void jam.addTrack(track).catch((err: unknown) => {
        jam.setError(err instanceof Error ? `Could not add track to the Jam: ${err.message}` : 'Could not add track to the Jam.');
      });
    }
  }, [jam.addTrack, jam.room, jam.setError, queue]);

  const handleNext = useCallback(async () => {
    if (queue.length === 0) return;
    if (jam.room && !jam.isHost) {
      setErrorBanner('Only the Jam host can control playback.');
      return;
    }

    if (repeat === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      publishJamPlayback(currentTrack?.videoId || '', 0, true);
      ensureAudioAnalysis();
      audioRef.current.play().catch(() => {});
      return;
    }

    if (shuffle && queue.length > 1) {
      let nextIdx = Math.floor(Math.random() * queue.length);
      if (nextIdx === currentIndex) nextIdx = (currentIndex + 1) % queue.length;
      playTrackFromQueueIndex(nextIdx);
      return;
    }

    if (currentIndex + 1 < queue.length) {
      playTrackFromQueueIndex(currentIndex + 1);
      return;
    }

    if (repeat === 'all') {
      playTrackFromQueueIndex(0);
      return;
    }

    // End of queue: fetch radio continuation if autoplayRadio enabled
    if (autoplayRadio && currentTrack) {
      try {
        const upNext = await api.getUpNext(currentTrack.videoId);
        const existingIds = new Set(queue.map((t) => t.videoId));
        const fresh = upNext.tracks.filter((t) => !existingIds.has(t.videoId));
        if (fresh.length > 0) {
          if (jam.room) {
            const sharedIds = new Set(jam.room.queue.map((item) => item.videoId));
            for (const nextTrack of fresh) {
              if (!sharedIds.has(nextTrack.videoId)) await jam.addTrack(nextTrack);
            }
          }
          const nextQueue = [...queue, ...fresh];
          setQueue(nextQueue);
          playTrackFromQueueIndex(currentIndex + 1, nextQueue);
          return;
        }
      } catch (err) {
        if (jam.room) {
          setErrorBanner(err instanceof Error ? `Could not extend the Jam queue: ${err.message}` : 'Could not extend the Jam queue.');
        }
      }
    }

    setIsPlaying(false);
    if (currentTrack) publishJamPlayback(currentTrack.videoId, audioRef.current?.currentTime || 0, false);
  }, [queue, currentIndex, repeat, shuffle, autoplayRadio, currentTrack, playTrackFromQueueIndex, jam.room, jam.isHost, jam.addTrack, publishJamPlayback, ensureAudioAnalysis]);

  const handlePrev = useCallback(() => {
    if (!audioRef.current || queue.length === 0) return;
    if (jam.room && !jam.isHost) {
      setErrorBanner('Only the Jam host can control playback.');
      return;
    }
    if (audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      if (currentTrack) publishJamPlayback(currentTrack.videoId, 0, !audioRef.current.paused);
      return;
    }
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    playTrackFromQueueIndex(prevIdx);
  }, [queue.length, currentIndex, playTrackFromQueueIndex, jam.room, jam.isHost, currentTrack, publishJamPlayback]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (jam.room && !jam.isHost) {
      setErrorBanner('Only the Jam host can control playback.');
      return;
    }
    if (audio.paused) {
      ensureAudioAnalysis();
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          publishJamPlayback(currentTrack.videoId, audio.currentTime, true);
        })
        .catch((err: unknown) => {
          setErrorBanner(err instanceof Error ? `Could not start playback: ${err.message}` : 'Could not start playback.');
        });
    } else {
      audio.pause();
      setIsPlaying(false);
      publishJamPlayback(currentTrack.videoId, audio.currentTime, false);
    }
  }, [currentTrack, jam.room, jam.isHost, publishJamPlayback, ensureAudioAnalysis]);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (jam.room && !jam.isHost) {
      setErrorBanner('Only the Jam host can seek during a Jam.');
      return;
    }
    audio.currentTime = seconds;
    setCurrentTime(seconds);
    publishJamPlayback(currentTrack.videoId, seconds, !audio.paused);
  }, [currentTrack, jam.room, jam.isHost, publishJamPlayback]);

  useEffect(() => {
    if (!jam.room) {
      if (activeJamIdRef.current) setQueue(queueBeforeJamRef.current);
      activeJamIdRef.current = null;
      return;
    }
    if (activeJamIdRef.current !== jam.room.id) {
      activeJamIdRef.current = jam.room.id;
      queueBeforeJamRef.current = queue;
    }
    setQueue(jam.room.queue);
  }, [jam.room?.id, jam.room?.queue]);

  useEffect(() => {
    const room = jam.room;
    const playback = room?.playback;
    if (!room || !playback?.trackId || playback.updatedBy === jam.user?.uid) return;
    const trackIndex = room.queue.findIndex((track) => track.videoId === playback.trackId);
    if (trackIndex < 0) return;

    const elapsed = playback.isPlaying
      ? Math.max(0, (Date.now() - playback.updatedAt) / 1000)
      : 0;
    const positionSeconds = Math.max(0, playback.positionSeconds + elapsed);
    const audio = audioRef.current;
    if (currentTrack?.videoId !== playback.trackId || !audio) {
      pendingRemotePlaybackRef.current = {
        videoId: playback.trackId,
        positionSeconds,
        isPlaying: playback.isPlaying,
      };
      playTrackFromQueueIndex(trackIndex, room.queue, false, playback.isPlaying);
      return;
    }

    audio.currentTime = positionSeconds;
    setCurrentTime(positionSeconds);
    if (playback.isPlaying && audio.paused) {
      ensureAudioAnalysis();
      audio.play().catch((err: unknown) => {
        setErrorBanner(err instanceof Error ? `Could not join Jam playback: ${err.message}` : 'Could not join Jam playback.');
      });
    } else if (!playback.isPlaying && !audio.paused) {
      audio.pause();
    }
  }, [
    jam.room?.id,
    jam.room?.queue,
    jam.room?.playback.revision,
    jam.room?.playback.updatedAt,
    jam.room?.playback.trackId,
    jam.room?.playback.positionSeconds,
    jam.room?.playback.isPlaying,
    jam.user?.uid,
    currentTrack?.videoId,
    ensureAudioAnalysis,
    playTrackFromQueueIndex,
  ]);

  useEffect(() => {
    if (!jam.room || !jam.isHost || !isPlaying || !currentTrack) return;
    const timer = window.setInterval(() => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        publishJamPlayback(currentTrack.videoId, audio.currentTime, true);
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [jam.room?.id, jam.isHost, isPlaying, currentTrack?.videoId, publishJamPlayback]);

  // Sync volume/mute to audio element
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  // Media Session API for OS lock-screen / hardware media keys
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || 'YouTube Music (Audio-Only)',
      artwork: currentTrack.thumbnail
        ? [{ src: currentTrack.thumbnail, sizes: '512x512', type: 'image/jpeg' }]
        : [],
    });
    navigator.mediaSession.setActionHandler('play', togglePlay);
    navigator.mediaSession.setActionHandler('pause', togglePlay);
    navigator.mediaSession.setActionHandler('previoustrack', handlePrev);
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      void handleNext();
    });
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime !== undefined) seekTo(details.seekTime);
    });
  }, [currentTrack, togglePlay, handlePrev, handleNext, seekTo]);

  useEffect(() => {
    const desktop = window.easyMusicDesktop;
    if (!desktop) return;

    return desktop.onMiniPlayerCommand((command) => {
      if (command.action === 'toggle-play') togglePlay();
      else if (command.action === 'previous') handlePrev();
      else if (command.action === 'next') void handleNext();
      else if (command.action === 'seek') seekTo(command.time);
    });
  }, [togglePlay, handlePrev, handleNext, seekTo]);

  useEffect(() => {
    const desktop = window.easyMusicDesktop;
    if (!desktop) return;

    desktop.publishPlayerState({
      trackId: currentTrack?.videoId || '',
      title: currentTrack?.title || 'Nothing playing',
      artist: currentTrack?.artist || 'Choose a track to get started',
      thumbnail: currentTrack?.thumbnail || '',
      auroraColors: auroraPalette,
      lyrics: lyrics?.hasLyrics
        ? {
            synced: Boolean(lyrics.synced && lyrics.timedLines?.length),
            lines:
              lyrics.synced && lyrics.timedLines?.length
                ? lyrics.timedLines.map(({ text, timeSec }) => ({ text, timeSec }))
                : lyrics.lines.map((text) => ({ text })),
          }
        : null,
      isPlaying,
      isLoading: isLoadingStream,
      currentTime,
      duration: duration || currentTrack?.durationSeconds || 0,
    });
  }, [currentTrack, auroraPalette, lyrics, isPlaying, isLoadingStream, currentTime, duration]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 'n') {
        void handleNext();
      } else if (e.key.toLowerCase() === 'p') {
        handlePrev();
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 's') {
        setShuffle((s) => !s);
      } else if (e.key.toLowerCase() === 'r') {
        setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, handleNext, handlePrev]);

  const toggleLike = useCallback((track: Track) => {
    setLikedTracks((prev) => {
      const exists = prev.some((t) => t.videoId === track.videoId);
      if (exists) return prev.filter((t) => t.videoId !== track.videoId);
      return [track, ...prev];
    });
  }, []);

  const createPlaylist = (name: string, initialTrack?: Track) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const created: UserPlaylist = {
      id: `pl_${Date.now()}`,
      name: trimmed,
      createdAt: Date.now(),
      tracks: initialTrack ? [initialTrack] : [],
    };
    setUserPlaylists((prev) => [...prev, created]);
    setNewPlaylistName('');
    if (initialTrack) setPlaylistModalTrack(null);
  };

  const addTrackToUserPlaylist = (playlistId: string, track: Track) => {
    setUserPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.tracks.some((t) => t.videoId === track.videoId)) return pl;
        return { ...pl, tracks: [...pl.tracks, track] };
      })
    );
    setPlaylistModalTrack(null);
  };

  const removeUserPlaylist = (playlistId: string) => {
    setUserPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    if (route.view === 'user-playlist' && route.id === playlistId) {
      setRoute({ view: 'home' });
    }
  };

  const renderSection = (section: HomeSection) => (
    <div key={section.title} style={{ marginBottom: 32 }}>
      <h2 className="section-heading">{section.title}</h2>
      <div className="card-grid">
        {section.items.map((item, idx) => {
          if (item.kind === 'song') {
            const t = item.data;
            return (
              <div
                key={`${t.videoId}-${idx}`}
                className="media-card"
                onClick={() => void handlePlayTrack(t)}
              >
                <div className="card-art-wrap">
                  <img src={t.thumbnail} alt={t.title} className="card-art" loading="lazy" />
                  <button
                    className="card-play-fab"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handlePlayTrack(t);
                    }}
                  >
                    <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
                  </button>
                </div>
                <div className="card-title">{t.title}</div>
                <div className="card-sub">{t.artist}</div>
              </div>
            );
          }

          if (item.kind === 'album') {
            const a = item.data;
            return (
              <div
                key={`${a.browseId}-${idx}`}
                className="media-card"
                onClick={() => navigate({ view: 'album', id: a.browseId })}
              >
                <div className="card-art-wrap">
                  <img src={a.thumbnail} alt={a.title} className="card-art" loading="lazy" />
                </div>
                <div className="card-title">{a.title}</div>
                <div className="card-sub">
                  Album • {a.artist}
                </div>
              </div>
            );
          }

          const p = item.data;
          return (
            <div
              key={`${p.browseId}-${idx}`}
              className="media-card"
              onClick={() => navigate({ view: 'playlist', id: p.browseId })}
            >
              <div className="card-art-wrap">
                <img src={p.thumbnail} alt={p.title} className="card-art" loading="lazy" />
              </div>
              <div className="card-title">{p.title}</div>
              <div className="card-sub">{p.author || 'Playlist'}</div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      {/* Hidden HTML5 Audio Element (Zero video, zero ads!) */}
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={() => {
          if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
        }}
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
            setDuration(audioRef.current.duration);
          }
          const pending = pendingRemotePlaybackRef.current;
          if (audioRef.current && pending && pending.videoId === currentTrack?.videoId) {
            audioRef.current.currentTime = pending.positionSeconds;
            setCurrentTime(pending.positionSeconds);
            if (!pending.isPlaying) audioRef.current.pause();
            pendingRemotePlaybackRef.current = null;
          }
          setIsLoadingStream(false);
        }}
        onWaiting={() => setIsLoadingStream(true)}
        onPlaying={() => {
          setIsLoadingStream(false);
          setIsPlaying(true);
        }}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          void handleNext();
        }}
        onError={() => {
          setIsLoadingStream(false);
          setIsPlaying(false);
          setErrorBanner('Audio stream failed or expired. Try playing again or skipping to the next track.');
        }}
      />

      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">
            <Music2 size={18} color="#fff" />
          </div>
          <div>
            <div className="brand-name">EasyMusic</div>
            <span className="brand-tag">Audio-Only • Ad-Free</span>
          </div>
        </div>

        <nav className="nav-group">
          <div className="nav-label">Discover</div>
          <button
            className={`nav-btn ${route.view === 'home' ? 'active' : ''}`}
            onClick={() => navigate({ view: 'home' })}
          >
            <Home size={18} /> Home
          </button>
          <button
            className={`nav-btn ${route.view === 'explore' ? 'active' : ''}`}
            onClick={() => navigate({ view: 'explore' })}
          >
            <Compass size={18} /> Explore
          </button>
          <button
            className={`nav-btn ${route.view === 'jam' ? 'active' : ''}`}
            onClick={() => navigate({ view: 'jam' })}
          >
            <Radio size={18} /> Listen together
          </button>
          <button
            className={`nav-btn ${route.view === 'research' ? 'active' : ''}`}
            onClick={() => navigate({ view: 'research' })}
          >
            <Cpu size={18} /> Architecture &amp; Methods
          </button>
        </nav>

        <nav className="nav-group">
          <div className="nav-label">Your Library</div>
          <button
            className={`nav-btn ${route.view === 'liked' ? 'active' : ''}`}
            onClick={() => navigate({ view: 'liked' })}
          >
            <Heart size={18} /> Liked Songs ({likedTracks.length})
          </button>
          <button
            className={`nav-btn ${route.view === 'recent' ? 'active' : ''}`}
            onClick={() => navigate({ view: 'recent' })}
          >
            <Disc3 size={18} /> Recently Played
          </button>
        </nav>

        <div className="nav-group" style={{ flex: 1 }}>
          <div className="playlist-header">
            <span className="nav-label" style={{ padding: 0 }}>
              Playlists
            </span>
            <button
              className="icon-btn-sm"
              onClick={() => {
                const name = window.prompt('New playlist name:');
                if (name) createPlaylist(name);
              }}
              title="Create local playlist"
            >
              <Plus size={16} />
            </button>
          </div>
          {userPlaylists.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 12px' }}>
              Click + to create a playlist
            </div>
          ) : (
            userPlaylists.map((pl) => (
              <div
                key={pl.id}
                className={`nav-btn ${route.view === 'user-playlist' && route.id === pl.id ? 'active' : ''}`}
                style={{ justifyContent: 'space-between' }}
                onClick={() => navigate({ view: 'user-playlist', id: pl.id })}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Library size={16} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {pl.name}
                  </span>
                </span>
                <button
                  className="icon-btn-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeUserPlaylist(pl.id);
                  }}
                  title="Delete playlist"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Main navigation">
        <button
          className={`mobile-nav-btn ${route.view === 'home' ? 'active' : ''}`}
          onClick={() => navigate({ view: 'home' })}
        >
          <Home size={18} />
          <span>Home</span>
        </button>
        <button
          className={`mobile-nav-btn ${route.view === 'explore' ? 'active' : ''}`}
          onClick={() => navigate({ view: 'explore' })}
        >
          <Compass size={18} />
          <span>Explore</span>
        </button>
        <button
          className={`mobile-nav-btn ${route.view === 'liked' ? 'active' : ''}`}
          onClick={() => navigate({ view: 'liked' })}
        >
          <Heart size={18} />
          <span>Liked</span>
        </button>
        <button
          className={`mobile-nav-btn ${activeDrawer === 'queue' ? 'active' : ''}`}
          onClick={() => setActiveDrawer((tab) => (tab === 'queue' ? null : 'queue'))}
        >
          <ListMusic size={18} />
          <span>Queue</span>
        </button>
        <button
          className={`mobile-nav-btn ${route.view === 'jam' ? 'active' : ''}`}
          onClick={() => navigate({ view: 'jam' })}
        >
          <Radio size={18} />
          <span>Jam</span>
        </button>
      </nav>

      {/* Main Content */}
      <main className="main-area">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
            {historyStack.length > 0 && (
              <button className="icon-btn-sm" onClick={goBack} title="Back">
                <ArrowLeft size={18} />
              </button>
            )}

            <div className="search-wrap">
              <form
                className="search-input-box"
                onSubmit={(e) => {
                  e.preventDefault();
                  void executeSearch(searchInput, 'all');
                }}
              >
                <Search size={17} style={{ color: 'var(--text-muted)' }} />
                <input
                  className="search-input"
                  placeholder="Search music or paste a YouTube link..."
                  value={searchInput}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setShowSuggestions(true);
                  }}
                />
                {searchInput && (
                  <button
                    type="button"
                    className="icon-btn-sm"
                    onClick={() => {
                      setSearchInput('');
                      setSuggestions([]);
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </form>

              {showSuggestions && suggestions.length > 0 && (
                <div className="suggestions-dropdown">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      className="suggestion-item"
                      onMouseDown={() => void executeSearch(s, 'all')}
                    >
                      <Search size={14} style={{ color: 'var(--text-muted)' }} />
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="status-pills">
            <span className="pill-badge emerald" title="Video stream stripped; adaptive audio only">
              <Volume2 size={14} />
              0 Video Bytes
            </span>
            <span className="pill-badge emerald" title="Ad pods bypassed via direct InnerTube audio stream">
              <ShieldCheck size={14} />
              Ad-Free
            </span>
          </div>
        </header>

        {errorBanner && (
          <div
            style={{
              background: 'rgba(239, 68, 68, 0.16)',
              borderBottom: '1px solid rgba(239, 68, 68, 0.35)',
              padding: '9px 24px',
              fontSize: 13,
              color: '#fca5a5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>{errorBanner}</span>
            <button onClick={() => setErrorBanner(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        <div className="content-body">
          <div className="scroll-view">
            {route.view === 'jam' && (
              <JamView
                room={jam.room}
                userId={jam.user?.uid}
                userName={jam.user?.displayName}
                busy={jam.busy}
                signingIn={jam.signingIn}
                error={jam.error}
                configured={jam.configured}
                localQueue={queueBeforeJamRef.current}
                onCreateRoom={async (name) => {
                  try {
                    return await jam.createRoom(name);
                  } catch (err) {
                    jam.setError(err instanceof Error ? err.message : 'Could not create the Jam room.');
                    return '';
                  }
                }}
                onJoinRoom={async (roomId, name) => {
                  try {
                    return await jam.joinRoom(roomId, name);
                  } catch (err) {
                    jam.setError(err instanceof Error ? err.message : 'Could not join the Jam room.');
                    return '';
                  }
                }}
                onLeaveRoom={async () => {
                  try {
                    await jam.leaveRoom();
                  } catch (err) {
                    jam.setError(err instanceof Error ? err.message : 'Could not leave the Jam room.');
                  }
                }}
                onSignIn={jam.signInWithGoogle}
                onSignOut={jam.signOut}
                onAddTrack={handleAddToQueue}
                onPlayTrack={(track, roomQueue) => {
                  const index = roomQueue.findIndex((item) => item.videoId === track.videoId);
                  if (index >= 0) playTrackFromQueueIndex(index, roomQueue);
                }}
                onClearError={() => jam.setError(null)}
              />
            )}
            {/* HOME VIEW */}
            {route.view === 'home' && (
              <div>
                <div className="hero-banner" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#34d399',
                        marginBottom: 8,
                      }}
                    >
                      <Sparkles size={14} />
                      DIRECT INNERTUBE ADAPTIVE AUDIO
                    </div>
                    <h1 style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.03em' }}>
                      Pure Music. Zero Video. Zero Ads.
                    </h1>
                    <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 6, maxWidth: 620 }}>
                      Streams Opus &amp; AAC audio directly from YouTube Music via InnerTube without
                      iframe embeds, video bandwidth, or ad manifests.
                    </p>
                    <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                      <button
                        className="btn-primary"
                        onClick={() => void executeSearch('lo-fi chill beats', 'song')}
                      >
                        <Search size={15} /> Try Quick Search
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={() => navigate({ view: 'research' })}
                      >
                        <Cpu size={15} /> View How It Works
                      </button>
                    </div>
                  </div>
                </div>

                {homeLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
                    <div className="spinner" />
                  </div>
                ) : homeSections.length > 0 ? (
                  homeSections.map(renderSection)
                ) : (
                  <div style={{ color: 'var(--text-muted)', padding: 24 }}>
                    No home recommendations returned. Use the search bar above to find any track!
                  </div>
                )}
              </div>
            )}

            {/* EXPLORE VIEW */}
            {route.view === 'explore' && (
              <div>
                <h1 className="section-heading" style={{ fontSize: 26 }}>
                  Explore Music
                </h1>
                {exploreLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
                    <div className="spinner" />
                  </div>
                ) : (
                  exploreSections.map(renderSection)
                )}
              </div>
            )}

            {/* SEARCH VIEW */}
            {route.view === 'search' && (
              <div>
                <h1 className="section-heading" style={{ fontSize: 24 }}>
                  Results for “{route.query}”
                </h1>
                <div className="filter-tabs">
                  {(['all', 'song', 'album', 'artist', 'playlist'] as const).map((f) => (
                    <button
                      key={f}
                      className={`filter-tab ${route.filter === f ? 'active' : ''}`}
                      onClick={() => void executeSearch(route.query, f)}
                    >
                      {f === 'all' ? 'All' : `${f.charAt(0).toUpperCase() + f.slice(1)}s`}
                    </button>
                  ))}
                </div>

                {searchLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
                    <div className="spinner" />
                  </div>
                ) : searchResults ? (
                  <div>
                    {searchResults.songs.length > 0 && (
                      <div style={{ marginBottom: 32 }}>
                        <h2 className="section-heading">Songs</h2>
                        <div className="track-list">
                          {searchResults.songs.map((song, i) => (
                            <TrackRow
                              key={`${song.videoId}-${i}`}
                              track={song}
                              index={i}
                              isCurrent={currentTrack?.videoId === song.videoId}
                              isPlaying={isPlaying}
                              isLiked={likedIds.has(song.videoId)}
                              onPlay={(t) => void handlePlayTrack(t, searchResults.songs)}
                              onAddToQueue={(t) => setPlaylistModalTrack(t)}
                              onToggleLike={toggleLike}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {searchResults.albums.length > 0 && (
                      <div style={{ marginBottom: 32 }}>
                        <h2 className="section-heading">Albums</h2>
                        <div className="card-grid">
                          {searchResults.albums.map((a: AlbumSummary) => (
                            <div
                              key={a.browseId}
                              className="media-card"
                              onClick={() => navigate({ view: 'album', id: a.browseId })}
                            >
                              <div className="card-art-wrap">
                                <img src={a.thumbnail} alt={a.title} className="card-art" />
                              </div>
                              <div className="card-title">{a.title}</div>
                              <div className="card-sub">
                                {a.artist} {a.year ? `• ${a.year}` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {searchResults.artists.length > 0 && (
                      <div style={{ marginBottom: 32 }}>
                        <h2 className="section-heading">Artists</h2>
                        <div className="card-grid">
                          {searchResults.artists.map((ar) => (
                            <div
                              key={ar.browseId}
                              className="media-card"
                              onClick={() => navigate({ view: 'artist', id: ar.browseId })}
                            >
                              <div className="card-art-wrap round">
                                <img src={ar.thumbnail} alt={ar.name} className="card-art" />
                              </div>
                              <div className="card-title" style={{ textAlign: 'center' }}>
                                {ar.name}
                              </div>
                              <div className="card-sub" style={{ textAlign: 'center' }}>
                                {ar.subscribers || 'Artist'}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {searchResults.playlists.length > 0 && (
                      <div style={{ marginBottom: 32 }}>
                        <h2 className="section-heading">Playlists</h2>
                        <div className="card-grid">
                          {searchResults.playlists.map((pl: PlaylistSummary) => (
                            <div
                              key={pl.browseId}
                              className="media-card"
                              onClick={() => navigate({ view: 'playlist', id: pl.browseId })}
                            >
                              <div className="card-art-wrap">
                                <img src={pl.thumbnail} alt={pl.title} className="card-art" />
                              </div>
                              <div className="card-title">{pl.title}</div>
                              <div className="card-sub">{pl.author || 'Playlist'}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {/* ALBUM / PLAYLIST DETAIL */}
            {(route.view === 'album' || route.view === 'playlist') && (
              <div>
                {detailLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
                    <div className="spinner" />
                  </div>
                ) : collectionDetail ? (
                  <div>
                    <div className="hero-banner">
                      <img
                        src={collectionDetail.thumbnail}
                        alt={collectionDetail.title}
                        className="hero-art"
                      />
                      <div>
                        <span className="brand-tag" style={{ marginBottom: 8 }}>
                          {collectionDetail.kind}
                        </span>
                        <h1 style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em' }}>
                          {collectionDetail.title}
                        </h1>
                        {collectionDetail.subtitle && (
                          <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 6 }}>
                            {collectionDetail.subtitle}
                          </p>
                        )}
                        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                          <button
                            className="btn-primary"
                            disabled={collectionDetail.tracks.length === 0}
                            onClick={() =>
                              collectionDetail.tracks[0] &&
                              void handlePlayTrack(
                                collectionDetail.tracks[0],
                                collectionDetail.tracks
                              )
                            }
                          >
                            <Play size={16} fill="currentColor" /> Play All
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="track-list">
                      {collectionDetail.tracks.map((t, i) => (
                        <TrackRow
                          key={`${t.videoId}-${i}`}
                          track={t}
                          index={i}
                          isCurrent={currentTrack?.videoId === t.videoId}
                          isPlaying={isPlaying}
                          isLiked={likedIds.has(t.videoId)}
                          onPlay={(tr) => void handlePlayTrack(tr, collectionDetail.tracks)}
                          onAddToQueue={handleAddToQueue}
                          onToggleLike={toggleLike}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* ARTIST DETAIL */}
            {route.view === 'artist' && (
              <div>
                {detailLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
                    <div className="spinner" />
                  </div>
                ) : artistDetail ? (
                  <div>
                    <div className="hero-banner">
                      <img
                        src={artistDetail.thumbnail}
                        alt={artistDetail.name}
                        className="hero-art"
                        style={{ borderRadius: '50%' }}
                      />
                      <div>
                        <span className="brand-tag" style={{ marginBottom: 8 }}>
                          Artist
                        </span>
                        <h1 style={{ fontSize: 32, fontWeight: 800 }}>{artistDetail.name}</h1>
                        {artistDetail.subscribers && (
                          <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 4 }}>
                            {artistDetail.subscribers}
                          </p>
                        )}
                        {artistDetail.topSongs.length > 0 && (
                          <button
                            className="btn-primary"
                            style={{ marginTop: 14 }}
                            onClick={() =>
                              void handlePlayTrack(
                                artistDetail.topSongs[0],
                                artistDetail.topSongs
                              )
                            }
                          >
                            <Play size={16} fill="currentColor" /> Play Top Songs
                          </button>
                        )}
                      </div>
                    </div>

                    {artistDetail.topSongs.length > 0 && (
                      <div style={{ marginBottom: 32 }}>
                        <h2 className="section-heading">Top Songs</h2>
                        <div className="track-list">
                          {artistDetail.topSongs.map((t, i) => (
                            <TrackRow
                              key={`${t.videoId}-${i}`}
                              track={t}
                              index={i}
                              isCurrent={currentTrack?.videoId === t.videoId}
                              isPlaying={isPlaying}
                              isLiked={likedIds.has(t.videoId)}
                              onPlay={(tr) => void handlePlayTrack(tr, artistDetail.topSongs)}
                              onAddToQueue={handleAddToQueue}
                              onToggleLike={toggleLike}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {artistDetail.albums.length > 0 && (
                      <div>
                        <h2 className="section-heading">Albums</h2>
                        <div className="card-grid">
                          {artistDetail.albums.map((a) => (
                            <div
                              key={a.browseId}
                              className="media-card"
                              onClick={() => navigate({ view: 'album', id: a.browseId })}
                            >
                              <div className="card-art-wrap">
                                <img src={a.thumbnail} alt={a.title} className="card-art" />
                              </div>
                              <div className="card-title">{a.title}</div>
                              <div className="card-sub">{a.year || 'Album'}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {/* LIKED SONGS */}
            {route.view === 'liked' && (
              <div>
                <div className="hero-banner">
                  <div
                    className="hero-art"
                    style={{
                      background: 'linear-gradient(135deg, #ff2d55, #7928ca)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <Heart size={56} color="#fff" fill="#fff" />
                  </div>
                  <div>
                    <h1 style={{ fontSize: 28, fontWeight: 800 }}>Liked Songs</h1>
                    <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 6 }}>
                      {likedTracks.length} saved tracks (stored locally in your browser)
                    </p>
                    {likedTracks.length > 0 && (
                      <button
                        className="btn-primary"
                        style={{ marginTop: 14 }}
                        onClick={() => void handlePlayTrack(likedTracks[0], likedTracks)}
                      >
                        <Play size={16} fill="currentColor" /> Play All
                      </button>
                    )}
                  </div>
                </div>
                {likedTracks.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', padding: 24 }}>
                    No liked songs yet. Click the heart icon on any track to save it here.
                  </div>
                ) : (
                  <div className="track-list">
                    {likedTracks.map((t, i) => (
                      <TrackRow
                        key={t.videoId}
                        track={t}
                        index={i}
                        isCurrent={currentTrack?.videoId === t.videoId}
                        isPlaying={isPlaying}
                        isLiked={true}
                        onPlay={(tr) => void handlePlayTrack(tr, likedTracks)}
                        onAddToQueue={handleAddToQueue}
                        onToggleLike={toggleLike}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* RECENTLY PLAYED */}
            {route.view === 'recent' && (
              <div>
                <h1 className="section-heading" style={{ fontSize: 24 }}>
                  Recently Played
                </h1>
                {recentTracks.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', padding: 24 }}>
                    Tracks you play will appear here.
                  </div>
                ) : (
                  <div className="track-list">
                    {recentTracks.map((t, i) => (
                      <TrackRow
                        key={t.videoId}
                        track={t}
                        index={i}
                        isCurrent={currentTrack?.videoId === t.videoId}
                        isPlaying={isPlaying}
                        isLiked={likedIds.has(t.videoId)}
                        onPlay={(tr) => void handlePlayTrack(tr, recentTracks)}
                        onAddToQueue={handleAddToQueue}
                        onToggleLike={toggleLike}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* USER LOCAL PLAYLIST */}
            {route.view === 'user-playlist' && (
              (() => {
                const pl = userPlaylists.find((p) => p.id === route.id);
                if (!pl) return null;
                return (
                  <div>
                    <div className="hero-banner">
                      <div
                        className="hero-art"
                        style={{
                          background: 'linear-gradient(135deg, #27272a, #3f3f46)',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <ListMusic size={54} color="#fff" />
                      </div>
                      <div>
                        <span className="brand-tag" style={{ marginBottom: 8 }}>
                          Local Playlist
                        </span>
                        <h1 style={{ fontSize: 28, fontWeight: 800 }}>{pl.name}</h1>
                        <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 6 }}>
                          {pl.tracks.length} tracks
                        </p>
                        {pl.tracks.length > 0 && (
                          <button
                            className="btn-primary"
                            style={{ marginTop: 14 }}
                            onClick={() => void handlePlayTrack(pl.tracks[0], pl.tracks)}
                          >
                            <Play size={16} fill="currentColor" /> Play All
                          </button>
                        )}
                      </div>
                    </div>
                    {pl.tracks.length === 0 ? (
                      <div style={{ color: 'var(--text-muted)', padding: 24 }}>
                        Empty playlist. Click the + queue/playlist icon on any search song to add tracks!
                      </div>
                    ) : (
                      <div className="track-list">
                        {pl.tracks.map((t, i) => (
                          <TrackRow
                            key={t.videoId}
                            track={t}
                            index={i}
                            isCurrent={currentTrack?.videoId === t.videoId}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(t.videoId)}
                            onPlay={(tr) => void handlePlayTrack(tr, pl.tracks)}
                            onAddToQueue={handleAddToQueue}
                            onToggleLike={toggleLike}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()
            )}

            {/* ARCHITECTURE & RESEARCH */}
            {route.view === 'research' && <ResearchView />}
          </div>

          {/* Right Side Drawer */}
          {activeDrawer && (
            <SideDrawer
              activeTab={activeDrawer}
              onChangeTab={setActiveDrawer}
              onClose={() => setActiveDrawer(null)}
              queue={queue}
              currentIndex={currentIndex}
              autoplayRadio={autoplayRadio}
              onToggleAutoplay={() => setAutoplayRadio((a) => !a)}
              onSelectQueueIndex={(idx) => playTrackFromQueueIndex(idx)}
              onRemoveQueueIndex={(idx) => {
                const removedTrack = queue[idx];
                if (jam.room && removedTrack && jam.room.queue.some((track) => track.videoId === removedTrack.videoId)) {
                  void jam.removeTrack(removedTrack).catch((err: unknown) => {
                    jam.setError(err instanceof Error ? `Could not remove track from the Jam: ${err.message}` : 'Could not remove track from the Jam.');
                  });
                }
                setQueue((prev) => prev.filter((_, i) => i !== idx));
                if (idx < currentIndex) setCurrentIndex((c) => c - 1);
              }}
              lyrics={lyrics}
              lyricsLoading={lyricsLoading}
              currentTime={currentTime}
              duration={duration || currentTrack?.durationSeconds || 0}
              isPlaying={isPlaying}
              onSeek={seekTo}
              streamMeta={streamMeta}
              streamMetaLoading={streamMetaLoading}
            />
          )}
        </div>
      </main>

      {/* Bottom Player Bar */}
      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        isLoadingStream={isLoadingStream}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeat={repeat}
        isLiked={currentTrack ? likedIds.has(currentTrack.videoId) : false}
        activeDrawer={activeDrawer}
        onTogglePlay={togglePlay}
        onPrev={handlePrev}
        onNext={() => void handleNext()}
        onSeek={seekTo}
        onVolumeChange={(v) => {
          setVolume(v);
          if (v > 0 && muted) setMuted(false);
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
        }
        onToggleLike={() => currentTrack && toggleLike(currentTrack)}
        onToggleDrawer={(tab) =>
          setActiveDrawer((curr) => (curr === tab ? null : tab))
        }
        onOpenMiniPlayer={() => {
          const desktop = window.easyMusicDesktop;
          if (!desktop) return;
          void desktop.openMiniPlayer().catch((err: unknown) => {
            setErrorBanner(err instanceof Error ? `Could not open mini player: ${err.message}` : 'Could not open mini player.');
          });
        }}
      />

      {/* Add to Playlist / Queue Modal */}
      {playlistModalTrack && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.65)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 100,
          }}
          onClick={() => setPlaylistModalTrack(null)}
        >
          <div
            style={{
              width: 360,
              background: '#16161d',
              border: '1px solid var(--border-strong)',
              borderRadius: 16,
              padding: 20,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700 }}>Add Track</h3>
              <button className="icon-btn-sm" onClick={() => setPlaylistModalTrack(null)}>
                <X size={16} />
              </button>
            </div>
            <button
              className="btn-secondary"
              style={{ width: '100%', justifyContent: 'center', marginBottom: 14 }}
              onClick={() => {
                handleAddToQueue(playlistModalTrack);
                setPlaylistModalTrack(null);
              }}
            >
              Add to Up Next Queue
            </button>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              Or save to a playlist:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
              {userPlaylists.map((pl) => (
                <button
                  key={pl.id}
                  className="nav-btn"
                  onClick={() => addTrackToUserPlaylist(pl.id, playlistModalTrack)}
                >
                  <ListMusic size={15} /> {pl.name}
                </button>
              ))}
            </div>
            <form
              style={{ display: 'flex', gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                createPlaylist(newPlaylistName, playlistModalTrack);
              }}
            >
              <input
                className="search-input-box"
                style={{ flex: 1, borderRadius: 10, padding: '8px 12px', fontSize: 13 }}
                placeholder="New playlist name..."
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
              />
              <button type="submit" className="btn-primary" style={{ borderRadius: 10, padding: '8px 14px' }}>
                Create
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
