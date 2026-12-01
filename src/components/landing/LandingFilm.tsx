'use client';

import { useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { OrbitLoopSvg, OrigamiCloudSvg, PaperPlaneSvg } from '@/components/landing/LandingArtwork';

export default function LandingFilm({
  label,
  playLabel,
  pauseLabel,
  muteLabel,
  unmuteLabel,
  fallbackLabel,
}: {
  label: string;
  playLabel: string;
  pauseLabel: string;
  muteLabel: string;
  unmuteLabel: string;
  fallbackLabel: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setMuted(nextMuted);
  };

  return (
    <div className="fl-demo-wrap">
      <div className="fl-loop">
        <OrbitLoopSvg className="fl-loop-svg" />
        <div className="fl-loop-plane-box" aria-hidden="true">
          <PaperPlaneSvg />
        </div>

        <figure aria-label={label} className="fl-demo fl-film">
          <video
            ref={videoRef}
            playsInline
            muted={muted}
            preload="metadata"
            poster="/assets/videos/matchply-demo-v1.jpg"
            width={1920}
            height={1080}
            aria-label={label}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onClick={togglePlay}
          >
            <source src="/assets/videos/matchply-demo-v1.mp4" type="video/mp4" />
            <a href="/assets/videos/matchply-demo-v1.mp4">{fallbackLabel}</a>
          </video>

          {!playing && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playLabel}
              className="fl-film-big"
            >
              <Play className="ml-1 h-7 w-7 fill-current" aria-hidden="true" />
            </button>
          )}

          <div className="fl-film-controls">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? pauseLabel : playLabel}
              className="fl-film-btn"
            >
              {playing ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? unmuteLabel : muteLabel}
              className="fl-film-btn"
            >
              {muted ? (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </figure>
      </div>

      <div className="fl-front-clouds" aria-hidden="true">
        <OrigamiCloudSvg className="fl-front-cloud" />
        <OrigamiCloudSvg className="fl-front-cloud" />
      </div>
    </div>
  );
}
