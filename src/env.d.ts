/// <reference types="vite/client" />

export {};

declare global {
  interface DesktopPlayerState {
    trackId: string;
    title: string;
    artist: string;
    thumbnail: string;
    auroraColors: [string, string, string];
    lyrics: {
      synced: boolean;
      lines: Array<{ text: string; timeSec?: number }>;
    } | null;
    isPlaying: boolean;
    isLoading: boolean;
    currentTime: number;
    duration: number;
  }

  interface DesktopPlayerEnergy {
    bass: number;
    mid: number;
    high: number;
  }

  type DesktopPlayerCommand =
    | { action: 'toggle-play' }
    | { action: 'previous' }
    | { action: 'next' }
    | { action: 'seek'; time: number };

  interface Window {
    easyMusicDesktop?: {
      openMiniPlayer: () => Promise<void>;
      publishPlayerState: (state: DesktopPlayerState) => void;
      publishPlayerEnergy: (energy: DesktopPlayerEnergy) => void;
      onMiniPlayerCommand: (callback: (command: DesktopPlayerCommand) => void) => () => void;
      onMiniPlayerState: (callback: (state: DesktopPlayerState) => void) => () => void;
      onMiniPlayerEnergy: (callback: (energy: DesktopPlayerEnergy) => void) => () => void;
      sendMiniPlayerCommand: (command: DesktopPlayerCommand) => void;
      closeMiniPlayer: () => void;
    };
  }
}
