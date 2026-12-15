// Expressive voices perform cues such as [warmly] instead of speaking them. The app keeps
// the known cues out of the captions, the saved history and what the referee reads; any
// other bracketed text, such as a placeholder like [product name], stays.

/** The five cues Tsuko's prompt allows (voicelight-v4 branch). The agent's audio tags list the same five. */
export const TSUKO_CUES = ['warmly', 'thoughtfully', 'gently', 'firmly', 'dryly'] as const;

/**
 * Every cue the app removes: Tsuko's five, the ones earlier versions used, close variants,
 * the tags ElevenLabs documents for its v4 voices (which the voice may add on its own), and
 * Dutch translations, in case a Dutch call translates a cue.
 */
export const VOICE_CUES: readonly string[] = [
  ...TSUKO_CUES,
  // The first voicelight-v4 versions also allowed these five.
  'curious',
  'softly',
  'slowly',
  'short pause',
  'chuckles',
  // Earlier versions and their variants.
  'curiously',
  'laughs',
  'sighs',
  'calmly',
  'seriously',
  'empathetically',
  'confidently',
  'excitedly',
  'reassuringly',
  'playfully',
  'hesitates',
  'exhales',
  'clears throat',
  'whispers',
  'pause',
  'long pause',
  'warm',
  'thoughtful',
  'gentle',
  'firm',
  'slow',
  'soft',
  'dry',
  'calm',
  'serious',
  'measured',
  'quietly',
  'confident',
  'reassuring',
  'encouraging',
  'encouragingly',
  'empathetic',
  'sympathetic',
  'playful',
  'amused',
  'interested',
  'hesitant',
  'skeptical',
  'sceptical',
  'professional',
  'casual',
  'chuckle',
  'chuckling',
  'soft chuckle',
  'chuckles softly',
  'laughs softly',
  'laughing',
  'laugh',
  'sigh',
  'inhales',
  'breathes',
  'whispering',
  'pauses',
  // Tags ElevenLabs documents for Eleven v4.
  'excited',
  'happy',
  'sad',
  'angry',
  'nervous',
  'sarcastic',
  'surprised',
  'tired',
  'shouting',
  'dramatically',
  'mischievously',
  'cautiously',
  'giggles',
  'gasps',
  'snorts',
  'crying',
  'laughs harder',
  'starts laughing',
  // Dutch translations.
  'hartelijk',
  'vriendelijk',
  'nieuwsgierig',
  'nadenkend',
  'bedachtzaam',
  'zacht',
  'zachtjes',
  'rustig',
  'kalm',
  'stellig',
  'beslist',
  'langzaam',
  'droog',
  'droogjes',
  'grinnikt',
  'lacht',
  'zucht',
  'fluistert',
  'aarzelt',
  'pauze',
  'korte pauze',
  'lange pauze',
];

// Longest first, so "short pause" wins over "pause"; a space in a cue also matches a hyphen.
const alternatives = [...new Set(VOICE_CUES)]
  .sort((a, b) => b.length - a.length)
  .map(cue => cue.replace(/ /g, '[\\s-]+'))
  .join('|');
// One cue, or several joined by commas or "and"/"en", as in [warmly, curious].
const voiceCue = new RegExp(
  `\\s*\\[\\s*(?:${alternatives})(?:(?:\\s*,\\s*|\\s+(?:and|en)\\s+)(?:${alternatives}))*\\s*\\]`,
  'gi',
);

/** Removes the known voice cues from an agent line. */
export const withoutVoiceCues = (text: string) => text.replace(voiceCue, '').trim();
