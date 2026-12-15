import test from 'node:test';
import assert from 'node:assert/strict';
import { TSUKO_CUES, VOICE_CUES, withoutVoiceCues } from '../src/voice-cues.ts';

test('every cue Tsuko may speak is removed, wherever it sits in the line', () => {
  for (const cue of TSUKO_CUES) {
    assert.equal(withoutVoiceCues(`[${cue}] Right.`), 'Right.', cue);
    assert.equal(
      withoutVoiceCues(`Okay. [${cue}] Here's my worry.`),
      "Okay. Here's my worry.",
      cue,
    );
    assert.equal(withoutVoiceCues(`That holds [${cue}].`), 'That holds.', cue);
  }
});

test('cues from the first voicelight-v4 versions still leave clean captions', () => {
  for (const cue of ['curious', 'softly', 'slowly', 'short pause', 'chuckles']) {
    assert.ok(VOICE_CUES.includes(cue), cue);
    assert.equal(
      withoutVoiceCues(`Okay. [${cue}] Here's my worry.`),
      "Okay. Here's my worry.",
      cue,
    );
  }
});

test('the new cues of the v4 voice leave clean captions', () => {
  assert.equal(
    withoutVoiceCues('[slowly] Signups divided by visitors. [short pause] That’s the measure.'),
    'Signups divided by visitors. That’s the measure.',
  );
  assert.equal(withoutVoiceCues('[warmly, curious] What would change?'), 'What would change?');
  assert.equal(withoutVoiceCues('[Excited] [laughs softly] Nice.'), 'Nice.');
  assert.equal(withoutVoiceCues('[gently and slowly] Take a moment.'), 'Take a moment.');
  assert.equal(withoutVoiceCues('[short-pause] Then we stop.'), 'Then we stop.');
  assert.equal(withoutVoiceCues('[ Thoughtfully ] My worry is the data.'), 'My worry is the data.');
});

test('a Dutch line loses its cue, also when the cue was translated', () => {
  assert.equal(
    withoutVoiceCues('[warmly] Hallo, ik ben Tsuko. Wat is het idee?'),
    'Hallo, ik ben Tsuko. Wat is het idee?',
  );
  assert.equal(withoutVoiceCues('[zachtjes] Dat is lastig.'), 'Dat is lastig.');
  assert.equal(withoutVoiceCues('Goed. [korte pauze] Dan stoppen we.'), 'Goed. Dan stoppen we.');
});

test('placeholders and other bracketed words stay', () => {
  assert.equal(
    withoutVoiceCues('Write for {audience} about [product name] at [Company X].'),
    'Write for {audience} about [product name] at [Company X].',
  );
  assert.equal(withoutVoiceCues('Test the [happy path] first.'), 'Test the [happy path] first.');
  assert.equal(withoutVoiceCues('[warmly] Use [product name].'), 'Use [product name].');
});

test('the cue list has no duplicates that would hide a typo', () => {
  assert.equal(new Set(VOICE_CUES).size, VOICE_CUES.length);
  for (const cue of VOICE_CUES) assert.match(cue, /^[a-z]+(?: [a-z]+)*$/);
});
