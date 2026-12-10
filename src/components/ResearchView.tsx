import React from 'react';
import { Code2, Cpu, ExternalLink, Radio, ShieldCheck, Zap } from 'lucide-react';

export const ResearchView: React.FC = () => {
  const methods = [
    {
      icon: <Radio size={18} style={{ color: '#ff2d55' }} />,
      title: '1. InnerTube Music API (youtubei.js)',
      repo: 'LuanRT/YouTube.js',
      desc: 'Queries YouTube Music’s internal InnerTube endpoints directly without official YouTube Data API quota limits or iframe embeds. Powers Home Feed, Search, Autocomplete, Albums, Artists, Playlists, Up Next Radio, and Lyrics.',
    },
    {
      icon: <Zap size={18} style={{ color: '#fbbf24' }} />,
      title: '2. Adaptive Audio-Only Stream Selection',
      repo: 'chooseFormat({ type: "audio", quality: "best" })',
      desc: 'YouTube separates video and audio into adaptive DASH tracks. By filtering solely for audio/webm (Opus) or audio/mp4 (AAC-LC) adaptive formats, zero video frames are requested—cutting bandwidth by ~85–95% and eliminating video player overhead.',
    },
    {
      icon: <ShieldCheck size={18} style={{ color: '#34d399' }} />,
      title: '3. Zero Ads by Architecture',
      repo: 'Direct googlevideo.com CDN Audio Stream',
      desc: 'Standard YouTube embeds and web clients inject ad-pod manifests via the player runtime. Extracting the direct adaptive audio stream URL and feeding it to a native HTML5 <audio> element skips ad pods, tracking scripts, and pre-roll/mid-roll ads completely.',
    },
    {
      icon: <Cpu size={18} style={{ color: '#60a5fa' }} />,
      title: '4. Multi-Client Fallback + BotGuard PoToken (bgutils-js)',
      repo: 'LuanRT/BgUtils + Platform.shim.eval',
      desc: 'Handles YouTube signature cipher / n-parameter deciphering in Node.js, generates BotGuard Proof-of-Origin (poToken) via bgutils-js + JSDOM when challenged, and cycles through ANDROID / IOS / TV / WEB clients for resilient playback.',
    },
    {
      icon: <Code2 size={18} style={{ color: '#c084fc' }} />,
      title: '5. HTTP 206 Byte-Range Streaming Proxy',
      repo: 'Express /api/stream/:videoId',
      desc: 'Browsers block direct googlevideo.com XHR/audio fetches via CORS and bind URLs to IP/User-Agent. Our backend proxies bytes while forwarding HTTP Range headers (206 Partial Content) so scrubbing/seeking is instant.',
    },
  ];

  return (
    <div style={{ maxWidth: 920 }}>
      <div className="hero-banner" style={{ alignItems: 'center' }}>
        <div>
          <span className="brand-tag" style={{ marginBottom: 10 }}>
            Open-Source Architecture
          </span>
          <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', marginBottom: 8 }}>
            How Ad-Free Audio-Only Playback Works
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.6 }}>
            Implemented from modern GitHub open-source InnerTube research (used by projects like
            YouTube.js, Spotube, Harmony Music, Muzeec, and Musike) — avoiding iframe embeds, video
            downloads, and ad manifests.
          </p>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 14 }}>
        {methods.map((m) => (
          <div
            key={m.title}
            className="inspector-card"
            style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 8 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 700 }}>
                {m.icon}
                {m.title}
              </div>
              <span
                style={{
                  fontSize: 12,
                  fontFamily: 'monospace',
                  color: 'var(--text-secondary)',
                  background: 'rgba(255,255,255,0.06)',
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                {m.repo}
              </span>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {m.desc}
            </p>
          </div>
        ))}
      </div>

      <div
        className="inspector-card"
        style={{ marginTop: 18, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ExternalLink size={16} />
          Key GitHub References Researched
        </div>
        <ul style={{ paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.8 }}>
          <li>
            <strong>LuanRT/YouTube.js</strong> (<code>youtubei.js</code>) — Full TypeScript InnerTube &amp; YTMusic API wrapper
          </li>
          <li>
            <strong>LuanRT/BgUtils</strong> (<code>bgutils-js</code>) — Programmatic BotGuard / Web Anti-Abuse PoToken generation
          </li>
          <li>
            <strong>TeamPiped/Piped &amp; iv-org/invidious</strong> — Alternative proxy &amp; HTTP Range streaming architectures
          </li>
          <li>
            <strong>yt-dlp/yt-dlp &amp; Mercyy00/Raaga &amp; KRTirtho/spotube</strong> — Multi-client fallback &amp; audio-only extraction patterns
          </li>
        </ul>
      </div>
    </div>
  );
};
