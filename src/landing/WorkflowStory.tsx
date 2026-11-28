import { Player, type CallbackListener, type PlayerRef } from '@remotion/player';
import { useEffect, useRef, useState } from 'react';
import { WorkflowReel } from './WorkflowReel.tsx';
import { REEL_DURATION_FRAMES, REEL_FPS, STORY_SCENES, prefersReducedMotion, sceneIndexForFrame } from './story-data.ts';

export function WorkflowStory() {
  const playerRef = useRef<PlayerRef>(null);
  const [reducedMotion] = useState(prefersReducedMotion);
  const initialFrame = reducedMotion ? STORY_SCENES[0].settledFrame : 0;
  const [activeScene, setActiveScene] = useState(0);
  const [playing, setPlaying] = useState(!reducedMotion);
  const [frame, setFrame] = useState(initialFrame);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrameUpdate: CallbackListener<'frameupdate'> = (event) => {
      const nextFrame = event.detail.frame;
      setFrame(nextFrame);
      setActiveScene(sceneIndexForFrame(nextFrame));
    };
    const onPlay: CallbackListener<'play'> = () => setPlaying(true);
    const onPause: CallbackListener<'pause'> = () => setPlaying(false);

    player.addEventListener('frameupdate', onFrameUpdate);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    return () => {
      player.removeEventListener('frameupdate', onFrameUpdate);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
    };
  }, []);

  function jumpToScene(index: number) {
    const target = STORY_SCENES[index];
    if (!target) return;
    const seekFrame = reducedMotion ? target.settledFrame : target.startFrame;
    setActiveScene(index);
    setFrame(seekFrame);
    playerRef.current?.seekTo(seekFrame);
    if (!reducedMotion && !playing) {
      playerRef.current?.play();
    }
  }

  function togglePlayback() {
    const player = playerRef.current;
    if (!player) return;
    if (playing) player.pause();
    else player.play();
  }

  const currentSpec = STORY_SCENES[activeScene] ?? STORY_SCENES[0];
  const sceneProgress = Math.max(
    0,
    Math.min(1, (frame - currentSpec.startFrame) / Math.max(1, currentSpec.durationFrames)),
  );

  return (
    <section id="how-it-works" className="story-band" aria-labelledby="story-heading">
      <div className="landing-wrap story-grid">
        <div className="story-copy">
          <p className="kicker">How it flows</p>
          <h2 id="story-heading">From rough stock notes to cut-ready sheets.</h2>
          <p className="story-lead">
            Follow how a batch entry organizes into numbered A4 receipts—and carries straight over into Siloed.
          </p>

          <div className="story-steps" role="tablist" aria-label="Workflow scenes">
            {STORY_SCENES.map((scene, index) => {
              const selected = activeScene === index;
              return (
                <button
                  key={scene.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`story-step ${selected ? 'is-active' : ''}`}
                  onClick={() => jumpToScene(index)}
                >
                  <span className="story-step-tag">{scene.stepLabel}</span>
                  <strong>{scene.title}</strong>
                  <span className="story-step-summary">{scene.summary}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="story-stage">
          <div className="reel-frame">
            <div className="reel-viewport">
              <Player
                ref={playerRef}
                component={WorkflowReel}
                durationInFrames={REEL_DURATION_FRAMES}
                initialFrame={initialFrame}
                compositionWidth={960}
                compositionHeight={600}
                fps={REEL_FPS}
                autoPlay={!reducedMotion}
                loop
                acknowledgeRemotionLicense
                style={{ width: '100%', height: '100%' }}
              />
            </div>

            <div className="reel-controls">
              <button
                type="button"
                className="reel-control-btn"
                onClick={togglePlayback}
                aria-label={playing ? 'Pause workflow preview' : 'Play workflow preview'}
              >
                {playing ? 'Pause' : 'Play'}
              </button>

              <div className="reel-progress-track" aria-hidden="true">
                <div className="reel-progress-fill" style={{ width: `${(sceneProgress * 100).toFixed(1)}%` }} />
              </div>

              <button
                type="button"
                className="reel-control-btn"
                onClick={() => jumpToScene((activeScene + 1) % STORY_SCENES.length)}
              >
                Next →
              </button>

              <span className="reel-counter" aria-live="polite">
                0{activeScene + 1} / 0{STORY_SCENES.length}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
