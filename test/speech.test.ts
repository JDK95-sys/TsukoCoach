import test from 'node:test';
import assert from 'node:assert/strict';
import { speechBands, speechLevel } from '../src/speech.ts';

// The SDK's level is the mean over 100 Hz-8 kHz of linearly spaced bins, so
// the bands weigh in by the width of their ranges.
const asLevel = ([low, mid, high]: number[]) => (200 * low + 1700 * mid + 6000 * high) / 7900;

test('the simulated bands are deterministic and add up to the simulated level', () => {
  assert.deepEqual(speechBands(12.34), speechBands(12.34));
  let level = 0,
    combined = 0,
    product = 0,
    levelSquares = 0,
    combinedSquares = 0,
    n = 0;
  for (let t = 0; t < 60; t += 1 / 60) {
    const a = speechLevel(t),
      b = asLevel(speechBands(t));
    level += a;
    combined += b;
    product += a * b;
    levelSquares += a * a;
    combinedSquares += b * b;
    n++;
  }
  const ratio = combined / level;
  assert.ok(ratio > 0.8 && ratio < 1.2, `bands carry ${ratio.toFixed(2)} of the level`);
  const correlation =
    (n * product - level * combined) /
    Math.sqrt((n * levelSquares - level * level) * (n * combinedSquares - combined * combined));
  assert.ok(correlation > 0.6, `correlation ${correlation.toFixed(2)}`);
});

test('vowels carry low and mid, sibilance comes in short bursts of high, and gaps are quiet', () => {
  let low = 0,
    mid = 0,
    high = 0,
    loudestHigh = 0,
    burstFrames = 0,
    n = 0;
  for (let t = 0; t < 60; t += 1 / 120) {
    const [l, m, h] = speechBands(t);
    for (const value of [l, m, h]) assert.ok(value >= 0 && value <= 1);
    low += l;
    mid += m;
    high += h;
    loudestHigh = Math.max(loudestHigh, h);
    if (h > 0.08) burstFrames++;
    n++;
    if (speechLevel(t) < 0.007) assert.ok(Math.max(l, m) < 0.01, `gap at ${t.toFixed(2)} s`);
  }
  assert.ok(low / n > high / n && mid / n > high / n);
  assert.ok(loudestHigh > 0.12, 'some onsets hiss');
  // Bursts, not a bed: a small share of the time.
  assert.ok(burstFrames / n > 0.02 && burstFrames / n < 0.2, `${burstFrames / n}`);
  // Quieter speech scales every band.
  const [ql, qm, qh] = speechBands(3.21, 0.35),
    [fl, fm, fh] = speechBands(3.21);
  assert.ok(Math.abs(ql - fl * 0.35) < 1e-9 && Math.abs(qm - fm * 0.35) < 1e-9);
  assert.ok(Math.abs(qh - fh * 0.35) < 1e-9);
});
