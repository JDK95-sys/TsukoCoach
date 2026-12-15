import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Icon } from './Icon';

type FilmPreviewProps = {
  onBack: () => void;
  onExplore: () => void;
  onTalk: () => void;
  /** Leaving the screen or opening a dialog pauses the film. */
  active: boolean;
  talkDisabled: boolean;
  pilot: boolean;
};

/** The narrated example session: a 1:40 film of a scripted call, with sound only after a tap. */
export function FilmPreview({
  onBack,
  onExplore,
  onTalk,
  active,
  talkDisabled,
  pilot,
}: FilmPreviewProps) {
  const film = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false),
    [started, setStarted] = useState(false),
    [error, setError] = useState('');
  const [pending, setPending] = useState(false),
    [ended, setEnded] = useState(false);
  const attempt = useRef(0),
    mounted = useRef(false),
    failedSources = useRef(new Set<string>());

  function pause() {
    ++attempt.current;
    film.current?.pause();
    setPending(false);
  }
  useEffect(() => {
    mounted.current = true;
    const player = film.current;
    const hide = () => {
      if (document.hidden) pause();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      mounted.current = false;
      ++attempt.current;
      player?.pause();
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  useEffect(() => {
    if (!active) pause();
  }, [active]);

  async function play() {
    const player = film.current;
    if (!player || pending || !active) return;
    const id = ++attempt.current;
    if (player.error || failedSources.current.size >= 2) {
      failedSources.current.clear();
      player.load();
    }
    setPending(true);
    setStarted(true);
    setError('');
    player.muted = false;
    player.volume = 1;
    if (player.ended) player.currentTime = 0;
    try {
      await player.play();
    } catch {
      if (mounted.current && id === attempt.current)
        setError(
          'The film couldn’t start. Check your connection, then try again or use the video’s play control.',
        );
    } finally {
      if (mounted.current && id === attempt.current) setPending(false);
    }
  }
  function fail() {
    setPlaying(false);
    setPending(false);
    setError('The film couldn’t load. Check your connection and try again.');
  }
  function sourceFailed(event: SyntheticEvent<HTMLSourceElement>) {
    failedSources.current.add(event.currentTarget.src);
    if (failedSources.current.size >= 2) fail();
  }
  function leave(action: () => void) {
    pause();
    action();
  }

  return (
    <section className={`film-preview${playing ? ' is-playing' : ''}`} aria-labelledby="film-title">
      <div className="film-heading">
        <button className="text-button back-link" onClick={() => leave(onBack)}>
          <span aria-hidden="true">←</span> Back to the studio
        </button>
        <span className="eyebrow">Example session · 1:40</span>
      </div>
      <div className="film-layout">
        <div className="film-screen">
          <video
            ref={film}
            className="narrated-film"
            controls={started}
            playsInline
            preload="none"
            poster="/media/tsuko-film-poster-v8.webp"
            onPlay={() => {
              setPlaying(true);
              setStarted(true);
              setEnded(false);
            }}
            onPlaying={() => {
              setPlaying(true);
              setError('');
              setPending(false);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setEnded(true);
            }}
            onError={event => {
              if (event.target === event.currentTarget) fail();
            }}
            aria-label="Tsuko example session, narrated"
          >
            <source
              src="/media/tsuko-voice-film-web-v8.mp4"
              type="video/mp4"
              onError={sourceFailed}
            />
            <source
              src="/media/tsuko-voice-film-web-v8.webm"
              type="video/webm"
              onError={sourceFailed}
            />
            <track
              kind="captions"
              src="/media/tsuko-voice-film-v8.vtt"
              srcLang="en"
              label="English"
            />
          </video>
          {(!playing || pending) && (
            <button className="film-play" disabled={pending || !active} onClick={() => void play()}>
              <Icon name="play" size={18} />
              {pending
                ? 'Starting…'
                : error
                  ? 'Try again with sound'
                  : ended
                    ? 'Play again with sound'
                    : started
                      ? 'Resume with sound'
                      : 'Play with sound'}
            </button>
          )}
        </div>
        <div className="film-copy">
          <h1 id="film-title">
            Good ideas can take
            <br />
            <em>a little pressure.</em>
          </h1>
          <p>
            Bring your AI idea. Challenge the assumptions, work through the risks, and find a
            practical next step.
          </p>
          <p className="film-disclosure">
            A scripted example session with a fictional case. Tsuko speaks in the voice it uses in
            live conversations; a second AI voice plays the founder.{' '}
            {pilot
              ? 'Live conversations are available to invited pilot members.'
              : 'Live conversations need an account.'}
          </p>
          <div className="film-actions">
            <button
              className="primary-button"
              disabled={talkDisabled}
              onClick={() => leave(onTalk)}
            >
              {talkDisabled ? 'Checking access…' : 'Try a conversation'}
              <Icon name="arrow" />
            </button>
            <button className="secondary-button" onClick={() => leave(onExplore)}>
              Explore the interface
            </button>
          </div>
          <p className="small" role="status">
            {error || 'Sound starts when you tap play. The example doesn’t use your microphone.'}
          </p>
        </div>
      </div>
    </section>
  );
}
