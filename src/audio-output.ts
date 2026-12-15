type AudioSessionType =
  'auto' | 'playback' | 'play-and-record' | 'ambient' | 'transient' | 'transient-solo';
type AudioSessionNavigator = { audioSession?: { type: AudioSessionType } };

/**
 * Explicit duplex audio selects Safari's video-chat route, which prefers the
 * speaker when no headset is selected. This is a preference, not a hardware
 * override: the browser/OS still owns routing and the user's volume.
 * Set it before capture, keep it through the call, then restore the prior mode.
 */
export function prepareVoiceAudio(): () => void {
  try {
    const session = (navigator as Navigator & AudioSessionNavigator).audioSession;
    if (!session) return () => {};
    const previous = session.type;
    session.type = 'play-and-record';
    let restored = false;
    return () => {
      if (restored) return;
      restored = true;
      try {
        if (session.type === 'play-and-record') session.type = previous;
      } catch {
        /* Optional routing support must never block teardown. */
      }
    };
  } catch {
    // Older Safari, unsupported browsers and restricted contexts use their
    // normal audio routing. Do not fail a voice call over this optional API.
    return () => {};
  }
}

/** An iPhone or iPad, including an iPad whose Safari presents itself as a Mac with a touch screen. */
const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * The duplex route above is only a preference: Safari on an iPhone still sends a call to the
 * earpiece when the system remembers the receiver as the preferred speaker. Naming the
 * loudspeaker as the page's output device is what clears that memory, and Safari 26 on iOS lists
 * it as an audio output once the microphone is granted, so ask after the grant, when the list
 * has its labels. Only iOS is asked: a desktop lists several outputs, and choosing one would move
 * Tsuko's voice off whatever the person already uses, such as a USB headset. Nothing here can
 * fail a call; without an answer the call keeps the route the browser picks.
 */
export async function speakerOutputId(): Promise<string | undefined> {
  try {
    if (!isIOS()) return undefined;
    if (typeof navigator.mediaDevices?.enumerateDevices !== 'function') return undefined;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter(device => device.kind === 'audiooutput');
    if (outputs.length === 1) return outputs[0].deviceId || undefined;
    const speaker = outputs.find(
      device => /speaker/i.test(device.label) && !/receiver|earpiece/i.test(device.label),
    );
    return speaker?.deviceId || undefined;
  } catch {
    // A browser without the device list, or one that refuses it, keeps its own routing.
    return undefined;
  }
}
