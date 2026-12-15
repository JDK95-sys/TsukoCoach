import test from 'node:test';
import assert from 'node:assert/strict';
import { typeset } from '../src/typeset.ts';

test('captions get typographic apostrophes and quotes', () => {
  assert.equal(
    typeset("Hi, I'm Tsuko. What's on your mind?"),
    'Hi, I’m Tsuko. What’s on your mind?',
  );
  assert.equal(typeset('She said "test it first" twice.'), 'She said “test it first” twice.');
  assert.equal(typeset("Call it 'the pilot'."), 'Call it ‘the pilot’.');
  assert.equal(typeset("The teams' plan"), 'The teams’ plan');
  assert.equal(typeset('Already “curly” and I’m fine.'), 'Already “curly” and I’m fine.');
});
