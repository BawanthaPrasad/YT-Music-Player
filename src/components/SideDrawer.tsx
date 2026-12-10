import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ListMusic,
  Mic2,
  Radio,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { LyricsResponse, StreamMeta, Track } from '../types';
import type { DrawerTab } from './PlayerBar';

interface SideDrawerProps {
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  onClose: () => void;
  queue: Track[];
  currentIndex: number;
  autoplayRadio: boolean;
  onToggleAutoplay: () => void;
  onSelectQueueIndex: (idx: number) => void;
  onRemoveQueueIndex: (idx: number) => void;
  lyrics: LyricsResponse | null;
  lyricsLoading: boolean;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  streamMeta: StreamMeta | null;
  streamMetaLoading: boolean;
}

export const SideDrawer: React.FC<SideDrawerProps> = ({
  activeTab,
  onChangeTab,
  onClose,
  queue,
  currentIndex,
  autoplayRadio,
  onToggleAutoplay,
  onSelectQueueIndex,
  onRemoveQueueIndex,
  lyrics,
  lyricsLoading,
  currentTime,
  duration,
  isPlaying,
  onSeek,
  streamMeta,
  streamMetaLoading,
}) => {
  const [autoScrollLyrics, setAutoScrollLyrics] = useState(true);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const activeLyricIndex = useMemo(() => {
    if (!lyrics?.hasLyrics) return -1;

    if (lyrics.synced && lyrics.timedLines && lyrics.timedLines.length > 0) {
      let active = -1;
      for (let i = 0; i < lyrics.timedLines.length; i++) {
        const t = lyrics.timedLines[i].timeSec ?? 0;
        if (currentTime + 0.15 >= t) {
          active = i;
        } else {
          break;
        }
      }
      return active;
    }

    // Fallback proportional progress for unsynced plain lyrics
    if (duration > 0 && lyrics.lines.length > 0) {
      const ratio = Math.min(0.999, Math.max(0, currentTime / duration));
      return Math.floor(ratio * lyrics.lines.length);
    }
    return -1;
  }, [lyrics, currentTime, duration]);

  useEffect(() => {
    if (
      activeTab === 'lyrics' &&
      autoScrollLyrics &&
      activeLyricIndex >= 0 &&
      activeLineRef.current
    ) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeTab, autoScrollLyrics, activeLyricIndex]);
  return (
    <aside className="side-drawer">
      <div className="drawer-tabs">
        <button
          className={`drawer-tab ${activeTab === 'queue' ? 'active' : ''}`}
          onClick={() => onChangeTab('queue')}
        >
          <ListMusic size={15} />
          Queue
        </button>
        <button
          className={`drawer-tab ${activeTab === 'lyrics' ? 'active' : ''}`}
          onClick={() => onChangeTab('lyrics')}
        >
          <Mic2 size={15} />
          Lyrics
        </button>
        <button
          className={`drawer-tab ${activeTab === 'inspector' ? 'active' : ''}`}
          onClick={() => onChangeTab('inspector')}
        >
          <ShieldCheck size={15} />
          Stream
        </button>
        <button className="icon-btn-sm" onClick={onClose} title="Close panel">
          <X size={16} />
        </button>
      </div>

      <div className="drawer-content">
        {activeTab === 'queue' && (
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
                padding: '8px 10px',
                borderRadius: 10,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <Radio size={15} style={{ color: autoplayRadio ? 'var(--emerald)' : 'var(--text-muted)' }} />
                <span>Autoplay Radio (Up Next)</span>
              </div>
              <button
                onClick={onToggleAutoplay}
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: autoplayRadio ? 'var(--emerald-soft)' : 'var(--bg-hover)',
                  color: autoplayRadio ? '#34d399' : 'var(--text-secondary)',
                }}
              >
                {autoplayRadio ? 'ON' : 'OFF'}
              </button>
            </div>

            {queue.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '24px 8px', textAlign: 'center' }}>
                Queue is empty. Play any song to load Up Next tracks.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {queue.map((t, idx) => {
                  const isCurr = idx === currentIndex;
                  return (
                    <div
                      key={`${t.videoId}-${idx}`}
                      onClick={() => onSelectQueueIndex(idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '7px 8px',
                        borderRadius: 9,
                        cursor: 'pointer',
                        background: isCurr ? 'rgba(255, 45, 85, 0.14)' : 'transparent',
                      }}
                    >
                      <img
                        src={t.thumbnail}
                        alt={t.title}
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: 7,
                          objectFit: 'cover',
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          className="track-title"
                          style={{
                            fontSize: 13,
                            color: isCurr ? 'var(--accent-hover)' : 'var(--text-primary)',
                          }}
                        >
                          {t.title}
                        </div>
                        <div className="track-artist" style={{ fontSize: 11.5 }}>
                          {t.artist}
                        </div>
                      </div>
                      <button
                        className="icon-btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveQueueIndex(idx);
                        }}
                        title="Remove from queue"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'lyrics' && (
          <div>
            {lyricsLoading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
                <div className="spinner" />
              </div>
            ) : lyrics?.hasLyrics ? (
              <div>
                <div className="lyrics-header-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    {isPlaying ? (
                      <div className="eq-bars" title="Live Lyrics">
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                      </div>
                    ) : (
                      <Sparkles
                        size={14}
                        style={{ color: lyrics.synced ? 'var(--emerald)' : 'var(--text-muted)' }}
                      />
                    )}
                    <span style={{ fontWeight: 600, color: lyrics.synced ? '#34d399' : 'var(--text-secondary)' }}>
                      {lyrics.synced ? 'Time-Synced Lyrics' : 'Lyrics (Auto-Scroll)'}
                    </span>
                  </div>
                  <button
                    onClick={() => setAutoScrollLyrics((v) => !v)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      background: autoScrollLyrics ? 'var(--accent-soft)' : 'var(--bg-hover)',
                      color: autoScrollLyrics ? 'var(--accent-hover)' : 'var(--text-secondary)',
                    }}
                  >
                    Follow {autoScrollLyrics ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="lyrics-stage">
                  {lyrics.synced && lyrics.timedLines
                    ? lyrics.timedLines.map((line, i) => {
                        const isActive = i === activeLyricIndex;
                        const isPast = activeLyricIndex >= 0 && i < activeLyricIndex;
                        const stateClass = isActive
                          ? `active ${isPlaying ? 'playing-glow' : ''}`
                          : isPast
                            ? 'past'
                            : 'upcoming';

                        return (
                          <button
                            key={`${i}-${line.timeSec}`}
                            ref={isActive ? activeLineRef : undefined}
                            type="button"
                            className={`lyric-line clickable ${stateClass}`}
                            onClick={() => {
                              if (typeof line.timeSec === 'number') {
                                onSeek(line.timeSec);
                              }
                            }}
                            title="Jump to this lyric"
                          >
                            {isActive && isPlaying && <span className="lyric-pulse-dot" />}
                            {line.text}
                          </button>
                        );
                      })
                    : lyrics.lines.map((line, i) => {
                        if (line.trim() === '') {
                          return <div key={i} style={{ height: 10 }} />;
                        }
                        const isActive = i === activeLyricIndex;
                        const isPast = activeLyricIndex >= 0 && i < activeLyricIndex;
                        const stateClass = isActive
                          ? `active ${isPlaying ? 'playing-glow' : ''}`
                          : isPast
                            ? 'past'
                            : 'upcoming';

                        return (
                          <button
                            key={i}
                            ref={isActive ? activeLineRef : undefined}
                            type="button"
                            className={`lyric-line ${stateClass}`}
                            style={{ cursor: 'default' }}
                          >
                            {isActive && isPlaying && <span className="lyric-pulse-dot" />}
                            {line}
                          </button>
                        );
                      })}
                </div>

                {lyrics.footer && (
                  <p style={{ marginTop: 12, fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {lyrics.footer}
                  </p>
                )}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', padding: '32px 12px' }}>
                Lyrics are not available for the current track.
              </div>
            )}
          </div>
        )}

        {activeTab === 'inspector' && (
          <div>
            <div className="inspector-card">
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: '#34d399', display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={16} />
                Ad-Free & Audio-Only Pipeline
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Streams are resolved directly via InnerTube adaptive audio formats (Opus/AAC) and
                byte-range proxied into an HTML5 &lt;audio&gt; element. Video streams and ad pods are
                never fetched or decoded.
              </p>
            </div>

            {streamMetaLoading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
                <div className="spinner" />
              </div>
            ) : streamMeta ? (
              <div className="inspector-card">
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
                  Active Adaptive Audio Stream
                </div>
                <div className="inspector-kv">
                  <span style={{ color: 'var(--text-muted)' }}>InnerTube Client</span>
                  <span style={{ fontWeight: 600 }}>{streamMeta.clientUsed}</span>
                </div>
                <div className="inspector-kv">
                  <span style={{ color: 'var(--text-muted)' }}>MIME / Codec</span>
                  <span style={{ fontWeight: 600 }}>{streamMeta.codec}</span>
                </div>
                <div className="inspector-kv">
                  <span style={{ color: 'var(--text-muted)' }}>Bitrate</span>
                  <span style={{ fontWeight: 600 }}>{streamMeta.bitrateKbps} kbps</span>
                </div>
                {streamMeta.sampleRateHz && (
                  <div className="inspector-kv">
                    <span style={{ color: 'var(--text-muted)' }}>Sample Rate</span>
                    <span style={{ fontWeight: 600 }}>{streamMeta.sampleRateHz} Hz</span>
                  </div>
                )}
                {streamMeta.contentLengthBytes && (
                  <div className="inspector-kv">
                    <span style={{ color: 'var(--text-muted)' }}>Audio Size</span>
                    <span style={{ fontWeight: 600 }}>
                      {(streamMeta.contentLengthBytes / (1024 * 1024)).toFixed(2)} MB
                    </span>
                  </div>
                )}
                <div className="inspector-kv">
                  <span style={{ color: 'var(--text-muted)' }}>Video Downloaded</span>
                  <span style={{ fontWeight: 700, color: '#34d399' }}>
                    {streamMeta.videoBytesDownloaded} bytes
                  </span>
                </div>
                <div className="inspector-kv">
                  <span style={{ color: 'var(--text-muted)' }}>Ads / Pre-rolls</span>
                  <span style={{ fontWeight: 700, color: '#34d399' }}>
                    {streamMeta.adsBlocked ? '0 (Bypassed)' : '0'}
                  </span>
                </div>
                <div className="inspector-kv">
                  <span style={{ color: 'var(--text-muted)' }}>BotGuard PoToken</span>
                  <span style={{ fontWeight: 600 }}>
                    {streamMeta.poTokenUsed ? 'Active' : 'Not required'}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: 12.5, textAlign: 'center', padding: 16 }}>
                Play a track to inspect live adaptive audio stream telemetry.
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
