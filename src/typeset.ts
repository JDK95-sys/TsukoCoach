/**
 * Typographic quotes for text shown in the serif captions and transcripts. The voice agent writes
 * straight quotes ("I'm"), which read as typewriter marks at display sizes.
 */
export function typeset(text: string) {
  return text
    .replace(/(\w)'(?=\w)/g, '$1’')
    .replace(/(^|[\s([{“])'/g, '$1‘')
    .replace(/'/g, '’')
    .replace(/(^|[\s([{‘])"/g, '$1“')
    .replace(/"/g, '”');
}
