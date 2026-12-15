import React from 'react';
import {
  Heart,
  ListMusic,
  Mic2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  ShieldCheck,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Track } from '../types';

export type RepeatMode = 'off' | 'all' | 'one';
export type DrawerTab = 'queue' | 'lyrics' | 'inspector';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoadingStream: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  isLiked: boolean;
  activeDrawer: DrawerTab | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleDrawer: (tab: DrawerTab) => void;
  onOpenMiniPlayer?: () => void;
}

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  currentTrack,
  isPlaying,
  isLoadingStream,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  isLiked,
  activeDrawer,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleDrawer,
  onOpenMiniPlayer,
}) => {
  const effectiveDuration = duration || currentTrack?.durationSeconds || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <footer className={`player-bar ${isPlaying ? 'is-playing' : ''}`}>
      <div className={`player-aurora ${isPlaying ? 'is-playing' : ''}`} aria-hidden="true">
        <span className="aurora-cloud aurora-cloud--bass" />
        <span className="aurora-cloud aurora-cloud--mid" />
        <span className="aurora-cloud aurora-cloud--high" />
      </div>
      {/* Left: Now Playing Info */}
      <div className="player-now">
        {currentTrack ? (
          <>
            <img
              src={currentTrack.thumbnail}
              alt={currentTrack.title}
              className="player-art"
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="track-title" title={currentTrack.title}>
                {currentTrack.title}
              </div>
              <div className="track-artist" title={currentTrack.artist}>
                {currentTrack.artist}
              </div>
            </div>
            <button
              className={`ctrl-btn ${isLiked ? 'active' : ''}`}
              onClick={onToggleLike}
              title={isLiked ? 'Remove from Liked' : 'Save to Liked'}
            >
              <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
            </button>
          </>
        ) : (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            Select a track to stream audio-only
          </div>
        )}
      </div>

      {/* Center: Playback Controls & Scrub Bar */}
      <div className="player-controls-col">
        <div className="player-buttons">
          <button
            className={`ctrl-btn ${shuffle ? 'active' : ''}`}
            onClick={onToggleShuffle}
            title="Shuffle (S)"
          >
            <Shuffle size={17} />
          </button>

          <button
            className="ctrl-btn"
            onClick={onPrev}
            disabled={!currentTrack}
            title="Previous (P)"
          >
            <SkipBack size={20} fill="currentColor" />
          </button>

          <button
            className="play-btn-main"
            onClick={onTogglePlay}
            disabled={!currentTrack || isLoadingStream}
            title="Play / Pause (Space)"
          >
            {isLoadingStream ? (
              <div
                className="spinner"
                style={{ width: 18, height: 18, borderTopColor: '#09090b' }}
              />
            ) : isPlaying ? (
              <Pause size={20} fill="currentColor" />
            ) : (
              <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />
            )}
          </button>

          <button
            className="ctrl-btn"
            onClick={onNext}
            disabled={!currentTrack}
            title="Next (N)"
          >
            <SkipForward size={20} fill="currentColor" />
          </button>

          <button
            className={`ctrl-btn ${repeat !== 'off' ? 'active' : ''}`}
            onClick={onCycleRepeat}
            title={`Repeat: ${repeat} (R)`}
          >
            {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
          </button>
        </div>

        <div className="progress-row">
          <span className="time-label" style={{ textAlign: 'right' }}>
            {formatSeconds(currentTime)}
          </span>
          <input
            type="range"
            className="range-slider"
            min={0}
            max={effectiveDuration || 100}
            step={0.5}
            value={Math.min(currentTime, effectiveDuration || 100)}
            disabled={!currentTrack}
            onChange={(e) => onSeek(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, #ff2d55 ${progressPct}%, rgba(255,255,255,0.16) ${progressPct}%)`,
            }}
          />
          <span className="time-label">{formatSeconds(effectiveDuration)}</span>
        </div>
      </div>

      {/* Right: Drawer toggles & Volume */}
      <div className="player-right">
        <button
          className={`ctrl-btn ${activeDrawer === 'lyrics' ? 'active' : ''}`}
          onClick={() => onToggleDrawer('lyrics')}
          title="Lyrics"
        >
          <Mic2 size={18} />
        </button>

        <button
          className={`ctrl-btn ${activeDrawer === 'queue' ? 'active' : ''}`}
          onClick={() => onToggleDrawer('queue')}
          title="Up Next Queue"
        >
          <ListMusic size={18} />
        </button>

        {onOpenMiniPlayer && (
          <button
            className="ctrl-btn"
            onClick={onOpenMiniPlayer}
            title="Open always-on-top mini player"
            aria-label="Open mini player"
          >
            <PictureInPicture2 size={18} />
          </button>
        )}

        <button
          className={`ctrl-btn ${activeDrawer === 'inspector' ? 'active' : ''}`}
          onClick={() => onToggleDrawer('inspector')}
          title="Audio-Only & Ad-Free Stream Inspector"
        >
          <ShieldCheck size={18} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: 118 }}>
          <button className="ctrl-btn" onClick={onToggleMute} title="Mute (M)">
            {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <input
            type="range"
            className="range-slider"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, #fff ${(muted ? 0 : volume) * 100}%, rgba(255,255,255,0.16) ${(muted ? 0 : volume) * 100}%)`,
            }}
          />
        </div>
      </div>
    </footer>
  );
};
