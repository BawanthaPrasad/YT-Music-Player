import React from 'react';
import { Heart, ListPlus, Play } from 'lucide-react';
import type { Track } from '../types';

interface TrackRowProps {
  track: Track;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (track: Track) => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  onPlay,
  onAddToQueue,
  onToggleLike,
}) => {
  return (
    <div
      className={`track-row ${isCurrent ? 'playing' : ''}`}
      onClick={() => onPlay(track)}
    >
      <div className="track-index">
        {isCurrent && isPlaying ? (
          <div className="eq-bars" title="Playing">
            <span className="eq-bar" />
            <span className="eq-bar" />
            <span className="eq-bar" />
          </div>
        ) : isCurrent ? (
          <Play size={14} fill="currentColor" style={{ color: 'var(--accent)' }} />
        ) : (
          index + 1
        )}
      </div>

      <img
        src={track.thumbnail}
        alt={track.title}
        className="track-thumb"
        loading="lazy"
      />

      <div className="track-meta">
        <div className="track-title">{track.title}</div>
        <div className="track-artist">
          {track.artist}
          {track.album ? ` • ${track.album}` : ''}
        </div>
      </div>

      <div className="track-actions" onClick={(e) => e.stopPropagation()}>
        <button
          className={`icon-btn-sm ${isLiked ? 'active' : ''}`}
          style={{ color: isLiked ? 'var(--accent)' : undefined }}
          onClick={() => onToggleLike(track)}
          title={isLiked ? 'Unlike' : 'Like'}
        >
          <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
        </button>
        <button
          className="icon-btn-sm"
          onClick={() => onAddToQueue(track)}
          title="Add to queue"
        >
          <ListPlus size={16} />
        </button>
      </div>

      <div className="track-duration">{track.durationText || '--:--'}</div>
    </div>
  );
};
