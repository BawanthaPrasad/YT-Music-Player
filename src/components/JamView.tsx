import React, { useState } from 'react';
import { Check, Copy, Headphones, LogOut, Radio, Users, X } from 'lucide-react';
import type { JamRoom } from '../useJamRoom';
import type { Track } from '../types';

interface JamViewProps {
  room: JamRoom | null;
  userId?: string;
  userName?: string | null;
  busy: boolean;
  signingIn: boolean;
  error: string | null;
  configured: boolean;
  localQueue: Track[];
  onCreateRoom: (name: string) => Promise<string>;
  onJoinRoom: (roomId: string, name: string) => Promise<string>;
  onLeaveRoom: () => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onAddTrack: (track: Track) => void;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onClearError: () => void;
}

export const JamView: React.FC<JamViewProps> = ({
  room,
  userId,
  userName,
  busy,
  signingIn,
  error,
  configured,
  localQueue,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSignIn,
  onSignOut,
  onAddTrack,
  onPlayTrack,
  onClearError,
}) => {
  const [displayName, setDisplayName] = useState(() => localStorage.getItem('jam_display_name') || '');
  const [roomCode, setRoomCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!displayName.trim() && userName) saveName(userName);
  }, [displayName, userName]);

  const saveName = (value: string) => {
    setDisplayName(value);
    localStorage.setItem('jam_display_name', value);
  };

  const copyRoomCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.id);
      setCopyError(null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch (err) {
      setCopyError(err instanceof Error ? `Could not copy room code: ${err.message}` : 'Could not copy room code.');
    }
  };

  if (!configured) {
    return (
      <section className="jam-panel">
        <div className="jam-heading">
          <div className="jam-icon"><Radio size={24} /></div>
          <div>
            <h1>Listen together</h1>
            <p>Firebase needs to be configured before you can create or join a room.</p>
          </div>
        </div>
        <div className="jam-notice">
          Copy <code>.env.example</code> to <code>.env.local</code>, fill in your Firebase web app settings,
          enable Google sign-in and create a Realtime Database. Then restart the dev server.
        </div>
      </section>
    );
  }

  return (
    <section className="jam-panel">
      <div className="jam-heading">
        <div className="jam-icon"><Radio size={24} /></div>
        <div>
          <h1>Listen together</h1>
          <p>Start a room and share playback with friends.</p>
        </div>
      </div>

      {error && (
        <div className="jam-error" role="alert">
          <span>{error}</span>
          <button onClick={onClearError} aria-label="Dismiss error"><X size={15} /></button>
        </div>
      )}
      {copyError && <div className="jam-error" role="alert">{copyError}</div>}

      {!userId ? (
        <div className="jam-entry-card">
          <h2 className="jam-section-title">Sign in to start a Jam</h2>
          <p className="jam-muted">Use your Google account to create a room or join a friend.</p>
          <button
            className="btn-primary jam-google-button"
            disabled={signingIn}
            onClick={() => void onSignIn()}
          >
            <span className="jam-google-mark">G</span>
            {signingIn ? 'Opening Google sign-in…' : 'Continue with Google'}
          </button>
        </div>
      ) : !room ? (
        <div className="jam-entry-card">
          <div className="jam-signed-in">
            <span>Signed in as <strong>{userName || displayName || 'Google user'}</strong></span>
            <button className="jam-sign-out" onClick={() => void onSignOut()} title="Sign out">
              <LogOut size={15} /> Sign out
            </button>
          </div>
          <label className="jam-label" htmlFor="jam-name">Your display name</label>
          <input
            id="jam-name"
            className="jam-input"
            maxLength={32}
            placeholder="e.g. Alex"
            value={displayName}
            onChange={(event) => saveName(event.target.value)}
          />
          <div className="jam-entry-actions">
            <button
              className="btn-primary"
              disabled={busy || !userId || !displayName.trim()}
              onClick={() => void onCreateRoom(displayName)}
            >
              <Radio size={16} /> Create a room
            </button>
            <span className="jam-or">or join a friend</span>
            <div className="jam-join-row">
              <input
                className="jam-input jam-code-input"
                maxLength={6}
                placeholder="6-character code"
                aria-label="Room code"
                value={roomCode}
                onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
              />
              <button
                className="btn-secondary"
                disabled={busy || !userId || !displayName.trim() || roomCode.trim().length !== 6}
                onClick={() => void onJoinRoom(roomCode, displayName)}
              >
                Join room
              </button>
            </div>
          </div>
          {busy && <p className="jam-muted">Connecting to Firebase…</p>}
        </div>
      ) : (
        <>
          <div className="jam-room-card">
            <div>
              <span className="jam-label">Room code</span>
              <div className="jam-room-code">{room.id}</div>
            </div>
            <button className="btn-secondary" onClick={() => void copyRoomCode()}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'Copied' : 'Copy code'}
            </button>
          </div>
          <div className="jam-room-card">
            <div className="jam-section-title"><Users size={17} /> Listeners <span>{room.members.length}</span></div>
            <div className="jam-members">
              {room.members.map((member) => (
                <span key={member.uid} className="jam-member">
                  <span className="jam-member-dot" />
                  {member.name}{member.uid === room.hostUid ? ' · Host' : ''}
                </span>
              ))}
            </div>
          </div>
          <div className="jam-room-card">
            <div className="jam-section-title">
              <Headphones size={17} /> Shared queue <span>{room.queue.length}</span>
            </div>
            <p className="jam-muted">
              {userId === room.hostUid
                ? 'You control playback. Everyone can add tracks to the shared queue.'
                : 'The host controls playback. Add tracks for everyone to hear next.'}
            </p>
            <div className="jam-queue-actions">
              <button
                className="btn-secondary"
                disabled={localQueue.length === 0 || busy}
                onClick={() => localQueue.forEach(onAddTrack)}
              >
                Share my current queue
              </button>
              <button
                className="btn-secondary jam-leave"
                disabled={busy}
                onClick={() => void onLeaveRoom()}
              >
                Leave room
              </button>
            </div>
            {room.queue.length === 0 ? (
              <p className="jam-empty">The shared queue is empty. Add tracks from your library or search results.</p>
            ) : (
              <div className="jam-track-list">
                {room.queue.map((track, index) => (
                  <div className="jam-track" key={`${track.videoId}-${index}`}>
                    <img src={track.thumbnail} alt="" />
                    <div className="jam-track-copy">
                      <strong>{track.title}</strong>
                      <span>{track.artist}</span>
                    </div>
                    {track.videoId === room.playback.trackId && room.playback.isPlaying && (
                      <span className="jam-live">LIVE</span>
                    )}
                    <button
                      className="btn-secondary"
                      disabled={userId !== room.hostUid}
                      title={userId === room.hostUid ? 'Play for the room' : 'Only the host can change playback'}
                      onClick={() => onPlayTrack(track, room.queue)}
                    >
                      Play
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {busy && <p className="jam-muted">Updating room…</p>}
        </>
      )}
    </section>
  );
};
