// A plausible speech envelope for the silent previews. Real speech is not a
// sine: it has syllables at four to six per second with uneven stress, short
// gaps between some words and a breath between phrases. Deterministic, so
// the same moment always looks the same. Returns a meter sample in the range
// the SDK's voice-band meter produces for normal speech.
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const SPAN = 2.9;
// Where a moment falls: the phrase, whether it is the breath at the phrase's
// end, and the syllable it is in, with its phase (0 to 1) and stress.
function syllableAt(seconds: number) {
  const phrase = Math.floor(seconds / SPAN),
    into = seconds - phrase * SPAN;
  const breath = into > SPAN - (0.32 + 0.3 * hash(phrase));
  const syllables = into * (4.6 + 1.2 * hash(phrase * 3.1)),
    index = Math.floor(syllables),
    phase = syllables - index;
  const gap = hash(index * 1.7 + phrase * 13.3) < 0.14;
  const stress = 0.35 + 0.65 * hash(index * 2.3 + phrase);
  return { phrase, breath, index, phase, gap, stress };
}
export function speechLevel(seconds: number, loudness = 1) {
  const { breath, phase, gap, stress } = syllableAt(seconds);
  if (breath) return 0.004 * loudness;
  if (gap) return 0.006 * loudness;
  return (0.012 + 0.105 * Math.pow(Math.sin(Math.PI * phase), 1.4) * stress) * loudness;
}
/** The same speech split as the SDK's spectrum would be: [100-300 Hz, 300 Hz-2 kHz, 2-8 kHz]. */
export function speechBands(seconds: number, loudness = 1): [number, number, number] {
  const { phrase, breath, index, phase, gap, stress } = syllableAt(seconds);
  if (breath) return [0.006 * loudness, 0.005 * loudness, 0.003 * loudness];
  // A gap between words can still hiss: a trailing s or a t's release.
  const fricative = hash(index * 3.7 + phrase * 5.1) < 0.3;
  const hiss = (at: number, width: number) => Math.exp(-(((phase - at) / width) ** 2));
  if (gap)
    return [
      0.008 * loudness,
      0.007 * loudness,
      (0.004 + (fricative ? 0.1 * hiss(0.3, 0.12) : 0)) * loudness,
    ];
  // Vowels carry the voice's fundamental (low) and its formants (mid); the
  // onset of a syllable is a short burst of air (high), long for an s or sh.
  const vowel = Math.pow(Math.sin(Math.PI * phase), 1.4) * stress;
  const colour = 0.75 + 0.5 * hash(index * 4.9 + phrase * 2.2);
  const onset = fricative ? 0.17 * hiss(0.1, 0.16) : 0.05 * hiss(0.04, 0.05);
  return [
    (0.03 + 0.34 * vowel) * loudness,
    (0.02 + 0.27 * vowel * colour) * loudness,
    (0.005 + 0.025 * vowel + onset) * loudness,
  ];
}
