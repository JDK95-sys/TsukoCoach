// The example session behind the narrated film and the motion sandbox: a fictional
// board-briefing case in six chapters. Tsuko speaks in the agent's own voice; the founder
// is a second AI voice. Times are seconds on the film's timeline, and each word carries
// the timing it has in the film's soundtrack, measured by transcribing the takes.
// The level track is an ElevenLabs-style voice meter of that soundtrack, 30 samples a
// second, so the silent sandbox moves the orb exactly as the film does.
// Made from the film's production files, which this repository doesn't hold: the timings follow the
// film's soundtrack, so they change only together with a new film.
import type { OrbState } from './Orb';

type DemoSpeaker = 'founder' | 'tsuko';
/** A word with the seconds at which it starts and ends. */
export type DemoWord = readonly [text: string, start: number, end: number];
interface DemoRow {
  label: string;
  at: number;
  words: readonly DemoWord[];
}
/** What is on screen from `at` until the next page. The brief is one page of labelled rows. */
interface DemoPage {
  at: number;
  words: readonly DemoWord[];
  rows?: readonly DemoRow[];
}
interface DemoLine {
  who: DemoSpeaker;
  chapter: number;
  start: number;
  end: number;
  pages: readonly DemoPage[];
}

export const demoLength = 100.45;
/** The closing card begins here. */
export const demoOutro = 96.45;
export const demoChapters: readonly { title: string; at: number }[] = [
  { title: 'The ambition', at: 0 },
  { title: 'The question', at: 14.89 },
  { title: 'The pushback', at: 27.51 },
  { title: 'A better prompt', at: 43.54 },
  { title: 'The test', at: 60.99 },
  { title: 'The brief', at: 76.49 },
];
export const demoLines: readonly DemoLine[] = [
  {
    who: 'founder',
    chapter: 0,
    start: 1.6,
    end: 14.14,
    pages: [
      {
        at: 1.25,
        words: [
          ['We', 1.69, 1.81],
          ['brief', 1.85, 2.09],
          ['the', 2.11, 2.19],
          ['board', 2.27, 2.53],
          ['on', 2.59, 2.69],
          ['Thursday.', 2.79, 3.33],
          ['A', 3.89, 3.93],
          ['hundred', 4.07, 4.35],
          ['customers,', 4.49, 5.05],
          ['twelve', 5.43, 5.75],
          ['cancelled', 5.85, 6.19],
          ['this', 6.23, 6.39],
          ['quarter,', 6.45, 6.71],
          ['and', 7.09, 7.25],
          ['two', 7.33, 7.59],
          ['exit', 7.67, 7.91],
          ['interviews', 7.97, 8.39],
          ['blamed', 8.47, 8.73],
          ['slow', 8.87, 9.05],
          ['support.', 9.15, 9.61],
        ],
      },
      {
        at: 9.96,
        words: [
          ['So', 10.21, 10.63],
          ['I', 10.79, 10.79],
          ['want', 10.83, 10.97],
          ['the', 11.01, 11.11],
          ['AI', 11.19, 11.53],
          ['to', 11.57, 11.67],
          ['write', 11.69, 11.93],
          ['that', 11.97, 12.15],
          ['slow', 12.27, 12.49],
          ['support', 12.61, 13.15],
          ['drove', 13.25, 13.49],
          ['the', 13.53, 13.63],
          ['churn.', 13.67, 14.03],
        ],
      },
    ],
  },
  {
    who: 'tsuko',
    chapter: 1,
    start: 15.24,
    end: 22.63,
    pages: [
      {
        at: 14.89,
        words: [
          ['Here’s', 15.37, 15.63],
          ['my', 15.67, 15.87],
          ['worry.', 15.93, 16.27],
          ['Two', 16.95, 17.09],
          ['people', 17.19, 17.43],
          ['mentioned', 17.53, 17.85],
          ['slow', 18.01, 18.23],
          ['support,', 18.35, 18.89],
          ['but', 19.17, 19.43],
          ['twelve', 19.51, 19.89],
          ['left.', 19.99, 20.37],
          ['Do', 21.03, 21.09],
          ['you', 21.13, 21.19],
          ['know', 21.23, 21.39],
          ['why', 21.43, 21.59],
          ['the', 21.63, 21.69],
          ['other', 21.73, 21.87],
          ['ten', 22.01, 22.21],
          ['went?', 22.27, 22.51],
        ],
      },
    ],
  },
  {
    who: 'founder',
    chapter: 1,
    start: 23.48,
    end: 26.91,
    pages: [
      {
        at: 23.13,
        words: [
          ['Honestly?', 23.52, 24.04],
          ['No.', 24.72, 24.92],
          ['We', 25.46, 25.6],
          ['only', 25.66, 25.88],
          ['interviewed', 25.94, 26.4],
          ['two.', 26.48, 26.8],
        ],
      },
    ],
  },
  {
    who: 'tsuko',
    chapter: 2,
    start: 27.86,
    end: 38.19,
    pages: [
      {
        at: 27.51,
        words: [
          ['Then', 27.96, 28.14],
          ['slow', 28.48, 28.68],
          ['support', 28.78, 29.22],
          ['is', 29.26, 29.34],
          ['a', 29.4, 29.48],
          ['lead,', 29.56, 29.92],
          ['not', 30.3, 30.46],
          ['the', 30.5, 30.58],
          ['cause.', 30.64, 31.08],
        ],
      },
      {
        at: 31.45,
        words: [
          ['If', 31.7, 31.76],
          ['the', 31.82, 31.88],
          ['update', 31.92, 32.22],
          ['states', 32.34, 32.58],
          ['it', 32.62, 32.68],
          ['as', 32.72, 32.92],
          ['fact,', 32.96, 33.32],
          ['the', 33.62, 33.74],
          ['board', 33.76, 33.98],
          ['fixes', 34.12, 34.46],
          ['support…', 34.52, 34.96],
          ['while', 35.52, 35.66],
          ['the', 35.68, 35.76],
          ['real', 35.9, 36.1],
          ['reason', 36.18, 36.58],
          ['keeps', 36.62, 36.86],
          ['costing', 36.92, 37.3],
          ['you', 37.34, 37.42],
          ['customers.', 37.48, 38.06],
        ],
      },
    ],
  },
  {
    who: 'founder',
    chapter: 2,
    start: 38.94,
    end: 42.84,
    pages: [
      {
        at: 38.59,
        words: [
          ['Fair.', 38.96, 39.24],
          ['So', 39.96, 40.22],
          ['what', 40.58, 40.72],
          ['do', 40.74, 40.84],
          ['I', 41.02, 41.02],
          ['ask', 41.1, 41.32],
          ['the', 41.36, 41.5],
          ['AI', 41.58, 41.84],
          ['for', 41.96, 42.12],
          ['instead?', 42.18, 42.7],
        ],
      },
    ],
  },
  {
    who: 'tsuko',
    chapter: 3,
    start: 43.89,
    end: 60.49,
    pages: [
      {
        at: 43.54,
        words: [
          ['Give', 44.03, 44.15],
          ['it', 44.19, 44.37],
          ['only', 44.45, 44.77],
          ['what', 44.81, 44.97],
          ['you', 45.03, 45.07],
          ['know:', 45.19, 45.41],
          ['a', 46.03, 46.05],
          ['hundred', 46.09, 46.29],
          ['customers,', 46.41, 47.03],
          ['twelve', 47.35, 47.55],
          ['cancellations,', 47.63, 48.45],
          ['two', 48.81, 48.97],
          ['interviews', 49.01, 49.43],
          ['about', 49.49, 49.73],
          ['slow', 49.79, 49.99],
          ['support.', 50.07, 50.49],
        ],
      },
      {
        at: 51.02,
        words: [
          ['Ask', 51.27, 51.49],
          ['for', 51.53, 51.69],
          ['three', 51.77, 51.99],
          ['short', 52.13, 52.37],
          ['parts:', 52.47, 52.83],
          ['what', 53.39, 53.51],
          ['we', 53.55, 53.65],
          ['know,', 53.69, 53.89],
          ['what', 54.37, 54.47],
          ['we', 54.51, 54.63],
          ['don’t,', 54.67, 54.99],
          ['and', 55.39, 55.63],
          ['what', 55.69, 55.81],
          ['we’ll', 55.85, 55.97],
          ['check', 56.03, 56.25],
          ['next.', 56.31, 56.63],
          ['And', 57.27, 57.47],
          ['tell', 57.69, 57.81],
          ['it', 57.85, 57.93],
          ['to', 57.97, 58.09],
          ['flag', 58.13, 58.41],
          ['any', 58.59, 58.73],
          ['claim', 58.85, 59.19],
          ['the', 59.23, 59.33],
          ['facts', 59.39, 59.71],
          ['don’t', 59.73, 59.91],
          ['support.', 59.95, 60.39],
        ],
      },
    ],
  },
  {
    who: 'founder',
    chapter: 4,
    start: 61.34,
    end: 64.18,
    pages: [
      {
        at: 60.99,
        words: [
          ['And', 61.42, 61.62],
          ['how', 61.96, 62.12],
          ['would', 62.14, 62.26],
          ['I', 62.34, 62.4],
          ['know', 62.44, 62.6],
          ['that’s', 62.66, 63.02],
          ['actually', 63.12, 63.66],
          ['better?', 63.7, 64.06],
        ],
      },
    ],
  },
  {
    who: 'tsuko',
    chapter: 4,
    start: 65.13,
    end: 76.04,
    pages: [
      {
        at: 64.78,
        words: [
          ['Run', 65.27, 65.39],
          ['it', 65.43, 65.51],
          ['next', 65.55, 65.77],
          ['to', 65.79, 65.89],
          ['your', 65.93, 66.03],
          ['usual', 66.17, 66.45],
          ['prompt,', 66.57, 66.91],
          ['and', 67.13, 67.25],
          ['have', 67.31, 67.43],
          ['a', 67.53, 67.53],
          ['colleague', 67.59, 68.03],
          ['count', 68.11, 68.35],
          ['the', 68.39, 68.49],
          ['unsupported', 68.53, 69.09],
          ['claims.', 69.17, 69.59],
        ],
      },
      {
        at: 70.0,
        words: [
          ['If', 70.25, 70.33],
          ['the', 70.37, 70.45],
          ['new', 70.49, 70.61],
          ['one', 70.65, 70.75],
          ['has', 70.79, 70.99],
          ['none,', 71.05, 71.27],
          ['keep', 71.69, 71.87],
          ['it.', 71.91, 72.03],
          ['Then', 72.59, 72.83],
          ['let', 73.07, 73.21],
          ['your', 73.23, 73.35],
          ['customer', 73.39, 73.79],
          ['team', 73.83, 74.09],
          ['ask', 74.19, 74.39],
          ['the', 74.45, 74.59],
          ['other', 74.67, 74.89],
          ['ten', 74.93, 75.13],
          ['why', 75.25, 75.41],
          ['they', 75.43, 75.55],
          ['left.', 75.59, 75.93],
        ],
      },
    ],
  },
  {
    who: 'founder',
    chapter: 5,
    start: 76.84,
    end: 79.76,
    pages: [
      {
        at: 76.49,
        words: [
          ['Okay.', 76.93, 77.17],
          ['Give', 77.69, 77.85],
          ['me', 77.89, 77.99],
          ['the', 78.03, 78.15],
          ['short', 78.23, 78.49],
          ['version', 78.53, 78.91],
          ['for', 78.93, 79.03],
          ['my', 79.07, 79.17],
          ['notes.', 79.21, 79.63],
        ],
      },
    ],
  },
  {
    who: 'tsuko',
    chapter: 5,
    start: 80.91,
    end: 95.25,
    pages: [
      {
        at: 80.56,
        words: [
          ['Goal:', 81.07, 81.35],
          ['an', 81.87, 81.95],
          ['honest', 82.09, 82.45],
          ['board', 82.57, 82.77],
          ['update.', 82.83, 83.19],
          ['Risk:', 83.85, 84.17],
          ['treating', 84.69, 84.95],
          ['two', 85.11, 85.25],
          ['interviews', 85.33, 85.89],
          ['as', 85.95, 86.11],
          ['twelve', 86.17, 86.47],
          ['explanations.', 86.53, 87.31],
          ['Next', 87.99, 88.17],
          ['step:', 88.25, 88.51],
          ['compare', 88.99, 89.35],
          ['the', 89.39, 89.47],
          ['two', 89.51, 89.61],
          ['prompts', 89.73, 90.11],
          ['and', 90.21, 90.29],
          ['count', 90.41, 90.63],
          ['the', 90.67, 90.77],
          ['unsupported', 90.83, 91.35],
          ['claims.', 91.45, 91.85],
          ['Still', 92.59, 92.75],
          ['unknown:', 92.81, 93.23],
          ['why', 93.79, 93.97],
          ['the', 94.01, 94.13],
          ['other', 94.19, 94.33],
          ['ten', 94.47, 94.67],
          ['left.', 94.79, 95.15],
        ],
        rows: [
          {
            label: 'Goal',
            at: 81.07,
            words: [
              ['An', 81.87, 81.95],
              ['honest', 82.09, 82.45],
              ['board', 82.57, 82.77],
              ['update.', 82.83, 83.19],
            ],
          },
          {
            label: 'Risk',
            at: 83.85,
            words: [
              ['Treating', 84.69, 84.95],
              ['two', 85.11, 85.25],
              ['interviews', 85.33, 85.89],
              ['as', 85.95, 86.11],
              ['twelve', 86.17, 86.47],
              ['explanations.', 86.53, 87.31],
            ],
          },
          {
            label: 'Next step',
            at: 87.99,
            words: [
              ['Compare', 88.99, 89.35],
              ['the', 89.39, 89.47],
              ['two', 89.51, 89.61],
              ['prompts', 89.73, 90.11],
              ['and', 90.21, 90.29],
              ['count', 90.41, 90.63],
              ['the', 90.67, 90.77],
              ['unsupported', 90.83, 91.35],
              ['claims.', 91.45, 91.85],
            ],
          },
          {
            label: 'Still unknown',
            at: 92.59,
            words: [
              ['Why', 93.79, 93.97],
              ['the', 94.01, 94.13],
              ['other', 94.19, 94.33],
              ['ten', 94.47, 94.67],
              ['left.', 94.79, 95.15],
            ],
          },
        ],
      },
    ],
  },
];

const LEVEL_RATE = 30,
  CODES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LEVEL = [
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJRTTRUWXYYZZZXYYXVVUTSRRRTWYYXVURPSVVUUVYZZYZaaZ',
  'YXVUTSQOKFAAAAAAAGTXZaaaaaaZYXZZYXVUVYZZaaaaaaYXVUWYZZZXVSPKFAAOUWVVWYYXXWWVWXYYZYXXZZZXWWXYZYXVUTTT',
  'SSSTTSRSTTSRRPTZaZXWZbddcbaZYYZaaZaaabbaaaZXWVTTVWWXZZZXWXXXXVUXabbaaZYYXVXZZaZYWUTRRQPNMNQRPLIFAAAA',
  'AAAAAEPTYbbaZXWVSPKFHSXZZYWWWWUTXZabbbbaZZZZYYYXaccaZXXZabaYWYaZXXYZZYYXWWXXWYaaabaZWTTTSRQRTVUTQNOU',
  'XXXXWUUTWXWZcccbaYXVTRPNLHAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAANafijihjorqpnmljhdaZXXXWVUWaceeeffedbZVR',
  'NFAAAAAATmrssrpmjklmligghhggikkkqttsqoqrssssrppolmpsstrpljjhgfeffdaYhlmljgdZUXcebWRJAdoqomljjjihhjln',
  'ljkkllkjlnonoomjfaWTPKAAAAAAAAAAFgmnmmlllkigdcegiiiklnooomkhkrsrrrqpnkihhhfeknmjgbWPAAAAAAAAAAAAAAAA',
  'AAAAAAAAKRVYYZaaaZYYZaZYWUTROLFAAAAAAAAAJOPUZbbaZXWURPMHAAAAAAAAJPSUYZaaaYXXYZaabaaaaZXWXYYXVSVZbbba',
  'ZYXVTQOLIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcjmnmkjheaWYjoqsstsrrqoqsttspnlkigfebYXdjnpqpomkiijjjjjigebc',
  'cbZVPFAAAATdfgfcfjihkmnnmlkigffloqqomieZUPHAAAAAAAAOchmmopqrqolkmoonorttrrsrqooqrqpppqrsqpoqqqpomkie',
  'hnonkhdYSKUddaWYacfhffkmmmnomnrstssstttspmkjjjihfcfiheaVODAAAAAAAAAAUchhhihgecbdgjmnmljhhhhmrttsqpml',
  'mnmkjmqqpppqpopssrrqonmkhhjkllqttsrpnkhefloonlieZTKAAAAAAAAAAAAAAAAAAAAQWZabaZYXVUUTRPMJEAAAAAAAJSUV',
  'VYZYXVUSSSRPLHAAAAAFPVWWXYXWWXYZabbbbbbaZXWZaaabcbaZZZZZZZYXWVWWWVVXYXXYYYYZaaaaZYXWUROJAAAAAAAAAAAA',
  'AAAAAAAAAAAAAAAAAAAAAAdknnoopoliecfghhgfehihfcbeggecddcbacgjkigebXTPHAAAAAAAAAAAAATbgiklklmkhilmnost',
  'tssqonkigjnpqqqpolhdZcghijllnnnnnnmpstsqrrrpqrsrqpnkknpppomieZUMJgpssrpopponllllkjhkoqpnoppnmprsrqpp',
  'onoprqoljhfecZVXccZUOEAAAAAAAAAAAAAAAAbhjkquvtsqpponlkjlmlkjkklprstttrqolidbdfgfebYYjoqqpnkgbWQHAAAA',
  'AAAAJRTQUbeefjmooonljgdZUOHAAAAAAJQQNRXZXiqsrrqpomnqqpmieZTLGYgklllkjigdbdedbYadchorrrqnkihjkkjgkprq',
  'oolieZTLAAAAAAAAAGdkmoppononkgcjqttsrqomorrqpppoopponmkkheilmmmmliikllklmnonljhhjlmnopomjiorrpqqpnmo',
  'qrqnljihgecZYddbXSLAAAAAAAAAAAAAAAAAAAAAAAANVXWVTTWXWTQSWYaabccbbZXWWWXZZYXWWVTTTUXXWUTVWWWVVYZaaZZb',
  'cccbZYYYWURNOUWYZZYYXVUSQOMKGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHZilkmmljijkkprsrrrpmmmljgghijknppomkhedg',
  'hhhgeecaglmlieafjkjkmnnmmlkhhjmnmlkjknnmjfcflnoonmkgdcfghjkkkorsrpmkiijihfcYZfhhjkkigddknonkhcXRIAAA',
  'AAALQQPMRYfjikmkjkmlkkmmlmmmnqrqnmoqqqomkheaVQJAAAAAWglnljklkhdZTNAAAAAAAAAAAAAblooponljheaWSUfmonlk',
  'jhfiklnrtssrpomkorqponlkjjjkkostspnmmkiegklllmljmrsrqqpnkifcceghhilmmllnnnmlmmkkkheZTLAAAAAAAAAAAAAA',
  'AAAAAAAAQXYXXZabaaZYXWUTROKEAAAASXZZYYYXWVVXaceffefeccbZXWWVVWZbcccaZXXWVUVXYXXZZYXVTRTVWWVVTROJAAAA',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASeijjifdbYWVUSOGAAAAAAAANehhgdZbgiijjjkpstsrolkjiiihggfcYbikjheehig',
  'dZUNAAAAAAAAAAAAARcijnsuutsqomieZTKAAAAAAalpqppnnmljglqtttrpoopoopomkjiihhhkprsrrrstsrrrpnnnnnmllnon',
  'rtsqooonoonoqrrpmjilnoonkgcWQDAAAAAAAAAAAYikkquvvustsrolhebXRIAAAAAAAAALfjjgfhiiiijklknrssqnlkllllkk',
  'jhehnqrqqqoljlnpponlifhjiijlkjorsspmkjihhhgcbfihjkjigddknppnkgcWQGAAAAAAAAAGbjnnprsrpoonmljjkllkigdb',
  'aZWTOIAAAAAAAAAAAPYdgfgghijkkjkjhhorrrqonljhfdeghhghkmllmkhdYSHAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'AAAAAAAAAAAAAA',
].join('');
let levels: Float32Array | null = null;
/** The voice meter at a moment, in the SDK's range: Tsuko's output while Tsuko speaks, the founder's input otherwise. */
export function demoLevel(t: number) {
  levels ??= Float32Array.from(LEVEL, code => 0.2 * (CODES.indexOf(code) / 63) ** 2);
  const x = t * LEVEL_RATE,
    i = Math.floor(x);
  if (!(i >= 0 && i < levels.length - 1)) return 0;
  return levels[i] + (levels[i + 1] - levels[i]) * (x - i);
}
/** Founder speaking or a pause between turns: listening. Before Tsuko answers: thinking. */
export function demoState(t: number): OrbState {
  if (t >= demoOutro) return 'idle';
  const line = demoLines.find(candidate => t < candidate.end);
  if (!line) return 'listening';
  if (t >= line.start) return line.who === 'tsuko' ? 'speaking' : 'listening';
  return line.who === 'tsuko' ? 'thinking' : 'listening';
}
export function demoChapter(t: number) {
  let index = 0;
  demoChapters.forEach((chapter, i) => {
    if (t >= chapter.at) index = i;
  });
  return index;
}
/** The page on screen at a moment, with the line it belongs to; nothing before the first page. */
export function demoMoment(t: number) {
  let found: { line: DemoLine; page: DemoPage; index: number } | undefined;
  let index = 0;
  for (const line of demoLines)
    for (const page of line.pages) {
      if (t >= page.at) found = { line, page, index };
      index++;
    }
  return found;
}
