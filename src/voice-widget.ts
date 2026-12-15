import type { PartialOptions } from '@elevenlabs/client';
import type { VoiceCall } from './session';

let loading: Promise<void> | undefined;
// The widget's audio worklets, served from this site (scripts/build-widget.mjs writes them).
const worklets = {
  libsamplerate: '/vendor/libsamplerate-2.1.2.worklet.js',
  rawAudioProcessor: '/vendor/raw-audio-processor-0.18.3.worklet.js',
  audioConcatProcessor: '/vendor/audio-concat-processor-0.18.3.worklet.js',
};
/** Loads the pinned widget once. It fails on a browser that can't run it, or without a connection. */
export function loadVoiceWidget() {
  if (customElements.get('elevenlabs-convai')) return Promise.resolve();
  return (loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/elevenlabs-widget-0.18.3-tsuko.js';
    const fail = () => {
      clearTimeout(timeout);
      loading = undefined;
      script.remove();
      reject(new Error('Widget unavailable'));
    };
    const timeout = setTimeout(fail, 15_000);
    script.onload = () => {
      clearTimeout(timeout);
      if (customElements.get('elevenlabs-convai')) resolve();
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }));
}

/**
 * The call room's place for the widget. Screens change on their own beat (App.tsx), so a quick
 * connection that arrives before the room has come in waits for it a moment rather than fail.
 */
function widgetMount(signal?: AbortSignal) {
  return new Promise<HTMLElement>((resolve, reject) => {
    const find = () => document.getElementById('tsuko-voice-widget');
    const now = find();
    if (now) return resolve(now);
    const observer = new MutationObserver(() => {
      const mount = find();
      if (!mount) return;
      settle();
      resolve(mount);
    });
    const missing = () => {
      settle();
      reject(new Error('Widget unavailable'));
    };
    const cancel = () => {
      settle();
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    const timer = setTimeout(missing, 3000);
    const settle = () => {
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    };
    observer.observe(document.body, { childList: true, subtree: true });
    signal?.addEventListener('abort', cancel);
  });
}

export async function connectVoiceWidget(
  options: PartialOptions,
  signal?: AbortSignal,
  ready?: () => void,
  starting?: () => void,
  registered?: (call: VoiceCall) => void,
): Promise<VoiceCall> {
  await loadVoiceWidget();
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const mount = await widgetMount(signal);
  if (!('signedUrl' in options) || !options.signedUrl) throw new Error('Widget unavailable');
  const sessionOptions: PartialOptions = {
    ...options,
    signedUrl: options.signedUrl,
    connectionType: 'websocket',
    agentId: undefined,
    conversationToken: undefined,
    orchestrator: undefined,
  };
  const widget = document.createElement('elevenlabs-convai');
  const language = options.overrides?.agent?.language === 'nl' ? 'nl' : 'en';
  // Supplying a random per-session ID bypasses upstream's browser fingerprint.
  const attrs: Record<string, string> = {
    'signed-url': options.signedUrl,
    'server-location': 'global',
    'user-id': crypto.randomUUID(),
    'override-language': language,
    language: language,
    'worklet-path-libsamplerate': worklets.libsamplerate,
    'worklet-path-raw-audio-processor': worklets.rawAudioProcessor,
    'worklet-path-audio-concat-processor': worklets.audioConcatProcessor,
    'override-config': JSON.stringify({
      variant: 'compact',
      placement: 'bottom',
      avatar: { type: 'image', url: '/icon.svg' },
      feedback_mode: 'none',
      language,
      supported_language_overrides: [],
      mic_muting_enabled: true,
      transcript_enabled: false,
      text_input_enabled: false,
      default_expanded: false,
      always_expanded: false,
      dismissible: false,
      text_contents: {
        main_label: 'Tsuko',
        start_call: 'Call Tsuko',
        new_call: 'Call Tsuko',
        end_call: 'End conversation',
      },
      language_presets: {},
      disable_banner: false,
      text_only: false,
      supports_text_only: false,
      use_rtc: false,
      conversation_mode_toggle_enabled: false,
      show_resize_button: false,
      file_input_config: { enabled: false },
      // The app's own surfaces (the deep glass, in white type) and a white call button with its
      // label in sky blue, like every other primary action.
      styles: {
        base: '#03557c',
        base_primary: '#fcffff',
        base_subtle: '#bfe3f2',
        base_border: '#2a7aa3',
        accent: '#fcffff',
        accent_primary: '#047aa8',
        accent_hover: '#e6f7fd',
        overlay_padding: 0,
        sheet_radius: '24px',
      },
    }),
  };
  for (const [key, value] of Object.entries(attrs)) widget.setAttribute(key, value);
  return new Promise<VoiceCall>((resolve, reject) => {
    let used = false,
      call: VoiceCall | undefined,
      managed: VoiceCall | undefined,
      ending: Promise<void> | undefined;
    const remove = () => {
      widget.remove();
      signal?.removeEventListener('abort', cancel);
    };
    const end = () =>
      call ? (ending ??= Promise.resolve().then(() => call!.endSession())) : Promise.resolve();
    const cancel = () => {
      remove();
      void end().catch(() => undefined);
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    widget.addEventListener('elevenlabs-convai:call', raw => {
      const event = raw as CustomEvent<{ config: PartialOptions }>;
      // Never reuse a signed URL or start a second call outside the quota gate.
      if (used || signal?.aborted) {
        event.detail.config = {
          signedUrl: 'wss://api.elevenlabs.io/invalid',
          onConversationCreated: value => {
            void value.endSession().catch(() => undefined);
          },
        };
        remove();
        return;
      }
      used = true;
      starting?.();
      event.detail.config = {
        ...sessionOptions,
        userId: attrs['user-id'],
        libsampleratePath: worklets.libsamplerate,
        workletPaths: {
          rawAudioProcessor: worklets.rawAudioProcessor,
          audioConcatProcessor: worklets.audioConcatProcessor,
        },
        onConversationCreated: value => {
          call = value;
          if (signal?.aborted) {
            void value.endSession().catch(() => undefined);
            return;
          }
          // Abort and the app's End button share one shutdown promise. The SDK's
          // second endSession() otherwise resolves while its first call is still closing audio.
          managed = {
            endSession: () => {
              remove();
              return end();
            },
            setMicMuted: muted => value.setMicMuted(muted),
            // The widget's Input is a plain object at runtime, though its typing keeps it private,
            // so its microphone stream is read with optional chaining: a widget built another way
            // gives no tracks, and the SDK's own mute above stays the one that always applies.
            inputTracks: () =>
              (
                value as unknown as { input?: { inputStream?: MediaStream } }
              ).input?.inputStream?.getAudioTracks?.() ?? [],
            sendUserActivity: () => value.sendUserActivity?.(),
            sendContextualUpdate: text => value.sendContextualUpdate?.(text),
            sendUserMessage: message => value.sendUserMessage(message),
            getInputVolume: () => value.getInputVolume?.() ?? 0,
            getOutputVolume: () => value.getOutputVolume?.() ?? 0,
            getInputByteFrequencyData: () => value.getInputByteFrequencyData?.(),
            getOutputByteFrequencyData: () => value.getOutputByteFrequencyData?.(),
            // The loudspeaker is chosen here, on the conversation the SDK has made, and not by
            // naming the device in the session options: the SDK applies those while it sets up
            // its output, where a sink the browser refuses fails the start, and would again on
            // every try. A refusal here leaves the call on the device's own route. The method is
            // the SDK's own (its voice conversation); a widget built without it changes nothing.
            changeOutputDevice: options =>
              (
                value as unknown as {
                  changeOutputDevice?: (o: { outputDeviceId: string }) => Promise<void> | void;
                }
              ).changeOutputDevice?.(options),
          };
          registered?.(managed);
          options.onConversationCreated?.(value);
        },
        onConnect: info => {
          if (!managed || signal?.aborted) {
            void end().catch(() => undefined);
            return;
          }
          options.onConnect?.(info);
          resolve(managed);
        },
        // The context carries the widget's own reason, such as a microphone or audio failure.
        onError: (_message, context) => {
          remove();
          reject(new Error('Widget connection failed'));
          options.onError?.('widget_connection_failed', context);
        },
      };
    });
    signal?.addEventListener('abort', cancel, { once: true });
    mount.replaceChildren(widget);
    // The widget sits in the page's flow instead of floating in a corner, in the app's font, and
    // its call button looks like the app's own: a full-size white pill, without the widget's
    // avatar (the orb above it is Tsuko). Its credit line reads at the size of the app's small
    // print, a little further from the pill.
    const style = document.createElement('style');
    style.textContent = [
      ':host{font-family:system-ui,sans-serif!important;display:block;width:100%;position:relative!important;inset:auto!important;z-index:auto!important;transform:none!important}',
      '.overlay{position:relative!important;inset:auto!important;width:100%!important;height:auto!important;max-height:none!important;padding:0!important;z-index:auto!important}',
      '.sheet{position:relative!important;inset:auto!important;width:100%!important;max-width:none!important;max-height:50dvh!important;margin:0!important;border-radius:24px!important}',
      '*{font-family:system-ui,sans-serif!important}',
      '.rounded-compact-sheet{background:transparent!important;box-shadow:none!important;padding:0!important;margin-bottom:10px!important}',
      '.rounded-compact-sheet>.w-9{display:none!important}',
      '.rounded-compact-sheet>button{height:54px!important;padding:0 28px!important;border-radius:999px!important;font-size:14px!important;font-weight:500!important}',
      '.overlay>p{font-size:12px!important;translate:0 4px!important}',
      '.overlay>p>.opacity-30{opacity:.5!important}',
      '.overlay>p>a:hover{opacity:.75!important}',
      '.overlay>p>a:focus-visible{opacity:1!important}',
    ].join('');
    widget.shadowRoot?.append(style);
    ready?.();
  });
}
