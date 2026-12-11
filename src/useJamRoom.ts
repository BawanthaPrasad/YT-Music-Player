import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { DataSnapshot } from 'firebase/database';
import type { Track } from './types';
import { getFirebaseServices, isFirebaseConfigured } from './firebase';

export interface JamMember {
  uid: string;
  name: string;
}

export interface JamPlayback {
  trackId: string;
  positionSeconds: number;
  isPlaying: boolean;
  updatedAt: number;
  updatedBy: string;
  revision: number;
}

export interface JamRoom {
  id: string;
  hostUid: string;
  members: JamMember[];
  queue: Track[];
  playback: JamPlayback;
}

interface QueueItem {
  track: Track;
  addedBy: string;
  addedAt: number;
}

function getAuthErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : '';
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return 'Google sign-in is not enabled. In Firebase Console, open Authentication → Sign-in method, enable Google, save, then try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This site is not authorized for Firebase sign-in. In Firebase Console, open Authentication → Settings → Authorized domains and add this app’s hostname.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'The Google sign-in window was closed before sign-in completed.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.';
  }
  if (error instanceof Error) return error.message;
  return 'Google sign-in failed.';
}

function snapshotToRoom(id: string, snapshot: DataSnapshot): JamRoom | null {
  if (!snapshot.exists()) return null;

  const value = snapshot.val();
  const members: JamMember[] = Object.entries(value.members || {}).map(([uid, member]) => ({
    uid,
    name: (member as { name?: string })?.name || 'Listener',
  }));
  const queueItems = Object.values(value.queue || {}) as QueueItem[];
  const queue = queueItems
    .filter((item) => item?.track?.videoId)
    .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))
    .map((item) => item.track);

  return {
    id,
    hostUid: value.hostUid,
    members,
    queue,
    playback: {
      trackId: value.playback?.trackId || '',
      positionSeconds: Number(value.playback?.positionSeconds) || 0,
      isPlaying: Boolean(value.playback?.isPlaying),
      updatedAt: Number(value.playback?.updatedAt) || 0,
      updatedBy: value.playback?.updatedBy || '',
      revision: Number(value.playback?.revision) || 0,
    },
  };
}

function createRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

export function useJamRoom(enabled: boolean) {
  const [user, setUser] = useState<User | null>(null);
  const [room, setRoom] = useState<JamRoom | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (!enabled || !isFirebaseConfigured) return;
    let active = true;
    let unsubscribe = () => {};
    void getFirebaseServices()
      .then(({ auth, authSdk }) => {
        if (!active) return;
        unsubscribe = authSdk.onAuthStateChanged(auth, (nextUser) => {
          setUser(nextUser);
        });
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not initialize Firebase.');
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [enabled]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setError(null);
    try {
      const { auth, authSdk } = await getFirebaseServices();
      await authSdk.signInWithPopup(auth, new authSdk.GoogleAuthProvider());
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      const { auth, authSdk, database, databaseSdk } = await getFirebaseServices();
      if (user && room) {
        const roomRef = databaseSdk.ref(database, `rooms/${room.id}`);
        await databaseSdk.onDisconnect(roomRef).cancel();
        if (room.hostUid === user.uid) {
          await databaseSdk.remove(roomRef);
        } else {
          const memberRef = databaseSdk.ref(database, `rooms/${room.id}/members/${user.uid}`);
          await databaseSdk.onDisconnect(memberRef).cancel();
          await databaseSdk.remove(memberRef);
        }
      }
      await authSdk.signOut(auth);
      setRoom(null);
    } catch (err) {
      setError(err instanceof Error ? `Could not sign out: ${err.message}` : 'Could not sign out.');
    }
  }, [room, user]);

  useEffect(() => {
    if (!room || !user) return;
    let active = true;
    let unsubscribe = () => {};
    void getFirebaseServices()
      .then(({ database, databaseSdk }) => {
        if (!active) return;
        const roomRef = databaseSdk.ref(database, `rooms/${room.id}`);
        unsubscribe = databaseSdk.onValue(
          roomRef,
          (snapshot) => {
            const nextRoom = snapshotToRoom(room.id, snapshot);
            if (!nextRoom) {
              setRoom(null);
              return;
            }
            setRoom(nextRoom);
          },
          (err) => setError(`Room update failed: ${err.message}`)
        );
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? `Room update failed: ${err.message}` : 'Room update failed.');
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [room?.id, user?.uid]);

  const createRoom = useCallback(async (displayName: string) => {
    if (!user) throw new Error('Firebase sign-in is not ready yet.');
    const name = displayName.trim().slice(0, 32);
    if (!name) throw new Error('Enter a display name first.');

    setBusy(true);
    setError(null);
    try {
      const { database, databaseSdk } = await getFirebaseServices();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const id = createRoomCode();
        const roomRef = databaseSdk.ref(database, `rooms/${id}`);
        const roomData = {
          hostUid: user.uid,
          createdAt: databaseSdk.serverTimestamp(),
          members: {
            [user.uid]: { name, joinedAt: databaseSdk.serverTimestamp() },
          },
          queue: {},
          playback: {
            trackId: '',
            positionSeconds: 0,
            isPlaying: false,
            updatedAt: databaseSdk.serverTimestamp(),
            updatedBy: user.uid,
            revision: 0,
          },
        };
        try {
          await databaseSdk.set(roomRef, roomData);
          try {
            await databaseSdk.onDisconnect(roomRef).remove();
          } catch (err) {
            await databaseSdk.remove(roomRef);
            throw err;
          }
          setRoom({
            id,
            hostUid: user.uid,
            members: [{ uid: user.uid, name }],
            queue: [],
            playback: {
              trackId: '',
              positionSeconds: 0,
              isPlaying: false,
              updatedAt: Date.now(),
              updatedBy: user.uid,
              revision: 0,
            },
          });
          return id;
        } catch (err) {
          if (attempt === 4) throw err;
        }
      }
      throw new Error('Could not allocate a room code. Please try again.');
    } finally {
      setBusy(false);
    }
  }, [user]);

  const joinRoom = useCallback(async (rawId: string, displayName: string) => {
    if (!user) throw new Error('Firebase sign-in is not ready yet.');
    const id = rawId.trim().toUpperCase();
    const name = displayName.trim().slice(0, 32);
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(id)) throw new Error('Enter a valid six-character room code.');
    if (!name) throw new Error('Enter a display name first.');

    setBusy(true);
    setError(null);
    try {
      const { database, databaseSdk } = await getFirebaseServices();
      const roomRef = databaseSdk.ref(database, `rooms/${id}`);
      const memberRef = databaseSdk.ref(database, `rooms/${id}/members/${user.uid}`);
      await databaseSdk.onDisconnect(memberRef).remove();
      await databaseSdk.set(memberRef, { name, joinedAt: databaseSdk.serverTimestamp() });
      const snapshot = await databaseSdk.get(roomRef);
      const joinedRoom = snapshotToRoom(id, snapshot);
      if (!joinedRoom) throw new Error('That room no longer exists.');
      setRoom(joinedRoom);
      return id;
    } finally {
      setBusy(false);
    }
  }, [user]);

  const leaveRoom = useCallback(async () => {
    if (!user || !room) return;
    const { database, databaseSdk } = await getFirebaseServices();
    const roomRef = databaseSdk.ref(database, `rooms/${room.id}`);
    await databaseSdk.onDisconnect(roomRef).cancel();
    if (room.hostUid === user.uid) {
      await databaseSdk.remove(roomRef);
    } else {
      const memberRef = databaseSdk.ref(database, `rooms/${room.id}/members/${user.uid}`);
      await databaseSdk.onDisconnect(memberRef).cancel();
      await databaseSdk.remove(memberRef);
    }
    setRoom(null);
  }, [room, user]);

  const addTrack = useCallback(async (track: Track) => {
    if (!user || !room) throw new Error('Join a Jam room first.');
    const { database, databaseSdk } = await getFirebaseServices();
    const queueRef = databaseSdk.ref(database, `rooms/${room.id}/queue`);
    const itemRef = databaseSdk.push(queueRef);
    await databaseSdk.set(itemRef, { track, addedBy: user.uid, addedAt: databaseSdk.serverTimestamp() });
  }, [room, user]);

  const removeTrack = useCallback(async (track: Track) => {
    if (!user || !room) throw new Error('Join a Jam room first.');
    const { database, databaseSdk } = await getFirebaseServices();
    const queueRef = databaseSdk.ref(database, `rooms/${room.id}/queue`);
    const snapshot = await databaseSdk.get(queueRef);
    const entries = Object.entries(snapshot.val() || {}) as Array<[string, QueueItem]>;
    const entry = entries.find(([, item]) =>
      item?.track?.videoId === track.videoId &&
      (room.hostUid === user.uid || item.addedBy === user.uid)
    );
    if (!entry) throw new Error('Only the host or the person who added this track can remove it.');
    await databaseSdk.remove(databaseSdk.child(queueRef, entry[0]));
  }, [room, user]);

  const setPlayback = useCallback(async (
    state: Pick<JamPlayback, 'trackId' | 'positionSeconds' | 'isPlaying'>
  ) => {
    if (!user || !room || room.hostUid !== user.uid) return;
    const { database, databaseSdk } = await getFirebaseServices();
    const playbackRef = databaseSdk.ref(database, `rooms/${room.id}/playback`);
    await databaseSdk.set(playbackRef, {
      ...state,
      positionSeconds: Math.max(0, state.positionSeconds),
      updatedAt: databaseSdk.serverTimestamp(),
      updatedBy: user.uid,
      revision: room.playback.revision + 1,
    });
  }, [room, user]);

  return {
    configured: isFirebaseConfigured,
    user,
    room,
    error,
    busy,
    signingIn,
    isHost: Boolean(user && room?.hostUid === user.uid),
    setError,
    signInWithGoogle,
    signOut,
    createRoom,
    joinRoom,
    leaveRoom,
    addTrack,
    removeTrack,
    setPlayback,
  };
}
