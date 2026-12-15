const desktop = window.easyMusicDesktop;
const root = document.querySelector('.mini-player');
const artwork = document.querySelector('#artwork');
const aurora = document.querySelector('#aurora');
const title = document.querySelector('#track-title');
const artist = document.querySelector('#track-artist');
const playbackState = document.querySelector('#playback-state');
const equalizer = document.querySelector('#equalizer');
const playButton = document.querySelector('#play');
const previousButton = document.querySelector('#previous');
const nextButton = document.querySelector('#next');
const seek = document.querySelector('#seek');
const currentTimeLabel = document.querySelector('#current-time');
const durationLabel = document.querySelector('#duration');
const contentStage = document.querySelector('#content-stage');
const lyricsToggle = document.querySelector('#lyrics-toggle');
const lyricsView = document.querySelector('#lyrics-view');
const lyricsLines = document.querySelector('#lyrics-lines');
let appliedPalette = '';
let renderedLyricsKey = '';
let lyricLineElements = [];
let activeLyricIndex = -1;

const icons = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7V5Z" /></svg>',
  pause: '<svg class="pause-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>',
};

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function updatePlayer(state) {
  title.textContent = state.title || 'Nothing playing';
  artist.textContent = state.artist || 'Choose a track to get started';

  const lyrics = state.lyrics && Array.isArray(state.lyrics.lines) && state.lyrics.lines.length
    ? state.lyrics
    : null;
  lyricsToggle.hidden = !lyrics;
  if (!lyrics && contentStage.classList.contains('show-lyrics')) {
    setLyricsView(false);
  }
  if (lyrics) {
    const lyricsKey = JSON.stringify([state.trackId, lyrics]);
    if (lyricsKey !== renderedLyricsKey) renderLyrics(lyrics, lyricsKey);
  } else if (renderedLyricsKey) {
    renderLyrics(null, '');
  }

  const palette = Array.isArray(state.auroraColors) && state.auroraColors.length === 3
    ? state.auroraColors
    : ['#4ecdc4', '#9b87f5', '#ff917a'];
  const paletteKey = palette.join('|');
  if (paletteKey !== appliedPalette) {
    const styles = document.documentElement.style;
    styles.setProperty('--aurora-bass-color', palette[0]);
    styles.setProperty('--aurora-mid-color', palette[1]);
    styles.setProperty('--aurora-high-color', palette[2]);
    appliedPalette = paletteKey;
  }

  const hasArtwork = Boolean(state.thumbnail);
  artwork.classList.toggle('visible', hasArtwork);
  artwork.alt = hasArtwork ? `${state.title} album artwork` : '';
  if (hasArtwork && artwork.dataset.source !== state.thumbnail) {
    artwork.dataset.source = state.thumbnail;
    artwork.src = state.thumbnail;
  } else if (!hasArtwork && artwork.dataset.source) {
    delete artwork.dataset.source;
    artwork.removeAttribute('src');
  }

  const playing = Boolean(state.isPlaying);
  const loading = Boolean(state.isLoading);
  root.classList.toggle('is-playing', playing);
  aurora.classList.toggle('is-playing', playing);
  equalizer.classList.toggle('visible', playing);
  playbackState.textContent = loading ? 'LOADING' : playing ? 'NOW PLAYING' : hasArtwork ? 'PAUSED' : 'READY';

  playButton.innerHTML = playing ? icons.pause : icons.play;
  playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  playButton.title = playing ? 'Pause' : 'Play';
  playButton.disabled = !hasArtwork || loading;
  previousButton.disabled = !hasArtwork;
  nextButton.disabled = !hasArtwork;

  const duration = Number.isFinite(state.duration) && state.duration > 0 ? state.duration : 0;
  const currentTime = Math.min(Math.max(0, state.currentTime || 0), duration || 100);
  updateActiveLyric(lyrics, currentTime, duration);
  seek.max = String(duration || 100);
  if (document.activeElement !== seek) seek.value = String(currentTime);
  seek.disabled = duration === 0;
  seek.style.background = `linear-gradient(to right, #ff2d55 ${duration ? (currentTime / duration) * 100 : 0}%, rgba(255,255,255,0.2) ${duration ? (currentTime / duration) * 100 : 0}%)`;
  currentTimeLabel.textContent = formatTime(currentTime);
  durationLabel.textContent = formatTime(duration);
}

function setLyricsView(show) {
  contentStage.classList.toggle('show-lyrics', show);
  lyricsView.setAttribute('aria-hidden', String(!show));
  lyricsToggle.setAttribute('aria-pressed', String(show));
  lyricsToggle.textContent = show ? 'TRACK' : 'LYRICS';
  lyricsToggle.title = show ? 'Show track details' : 'Show lyrics';
  if (show && activeLyricIndex >= 0) {
    lyricLineElements[activeLyricIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderLyrics(lyrics, key) {
  lyricsLines.replaceChildren();
  lyricLineElements = [];
  activeLyricIndex = -1;
  renderedLyricsKey = key;
  if (!lyrics) return;

  const fragment = document.createDocumentFragment();
  lyricLineElements = lyrics.lines.map(({ text }) => {
    const line = document.createElement('div');
    line.className = 'lyric-line';
    line.textContent = text;
    fragment.append(line);
    return line;
  });
  lyricsLines.append(fragment);
}

function updateActiveLyric(lyrics, currentTime, duration) {
  if (!lyrics) return;

  let nextIndex = -1;
  if (lyrics.synced) {
    for (let index = 0; index < lyrics.lines.length; index += 1) {
      if (currentTime + 0.15 >= (lyrics.lines[index].timeSec ?? 0)) nextIndex = index;
      else break;
    }
  } else if (duration > 0) {
    nextIndex = Math.floor(Math.min(0.999, Math.max(0, currentTime / duration)) * lyrics.lines.length);
  }

  if (nextIndex === activeLyricIndex) return;
  lyricLineElements[activeLyricIndex]?.classList.remove('active');
  lyricLineElements[nextIndex]?.classList.add('active');
  activeLyricIndex = nextIndex;
  if (contentStage.classList.contains('show-lyrics') && nextIndex >= 0) {
    lyricLineElements[nextIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function updateEnergy(energy) {
  const bands = {
    bass: Number.isFinite(energy?.bass) ? Math.max(0, Math.min(1, energy.bass)) : 0,
    mid: Number.isFinite(energy?.mid) ? Math.max(0, Math.min(1, energy.mid)) : 0,
    high: Number.isFinite(energy?.high) ? Math.max(0, Math.min(1, energy.high)) : 0,
  };
  const styles = document.documentElement.style;
  styles.setProperty('--aurora-bass-opacity', String(0.2 + bands.bass * 0.26));
  styles.setProperty('--aurora-bass-scale', String(1 + bands.bass * 0.26));
  styles.setProperty('--aurora-mid-opacity', String(0.16 + bands.mid * 0.22));
  styles.setProperty('--aurora-mid-scale', String(1 + bands.mid * 0.2));
  styles.setProperty('--aurora-high-opacity', String(0.1 + bands.high * 0.18));
  styles.setProperty('--aurora-high-scale', String(1 + bands.high * 0.16));
}

playButton.addEventListener('click', () => desktop.sendMiniPlayerCommand({ action: 'toggle-play' }));
previousButton.addEventListener('click', () => desktop.sendMiniPlayerCommand({ action: 'previous' }));
nextButton.addEventListener('click', () => desktop.sendMiniPlayerCommand({ action: 'next' }));
lyricsToggle.addEventListener('click', () => {
  setLyricsView(!contentStage.classList.contains('show-lyrics'));
});
seek.addEventListener('change', () => {
  const time = Number(seek.value);
  if (Number.isFinite(time)) desktop.sendMiniPlayerCommand({ action: 'seek', time });
});
document.querySelector('#close').addEventListener('click', () => desktop.closeMiniPlayer());

desktop.onMiniPlayerState(updatePlayer);
desktop.onMiniPlayerEnergy(updateEnergy);
