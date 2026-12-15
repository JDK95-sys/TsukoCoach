import test from 'node:test';
import assert from 'node:assert/strict';
import {
  demoChapter,
  demoChapters,
  demoLength,
  demoLevel,
  demoLines,
  demoMoment,
  demoOutro,
  demoState,
} from '../src/demo-script.ts';

test('the example session runs in order: lines, pages, words and chapters never overlap or go backwards', () => {
  let previousEnd = 0,
    previousPage = -1;
  for (const line of demoLines) {
    assert.ok(
      line.start >= previousEnd,
      `line at ${line.start} starts before the previous one ends`,
    );
    assert.ok(line.end > line.start);
    for (const page of line.pages) {
      assert.ok(page.at > previousPage, `page at ${page.at} is out of order`);
      assert.ok(page.at <= page.words[0][1], `page at ${page.at} appears after its first word`);
      let word = page.at;
      for (const [text, start, end] of page.words) {
        assert.ok(
          text.trim().length > 0 && start >= word && end >= start && end <= line.end + 0.01,
          `word "${text}" is mistimed`,
        );
        word = start;
      }
      previousPage = page.at;
    }
    previousEnd = line.end;
  }
  assert.ok(demoOutro > previousEnd && demoLength > demoOutro);
  demoChapters.forEach((chapter, index) => {
    const first = demoLines.find(line => line.chapter === index)!;
    assert.ok(first, `chapter ${index + 1} has no lines`);
    assert.ok(
      chapter.at <= first.start && (index === 0 || chapter.at > demoChapters[index - 1].at),
    );
  });
});

test('the orb listens to the founder, thinks before Tsuko answers, speaks with Tsuko and rests at the close', () => {
  for (const [index, line] of demoLines.entries()) {
    const middle = (line.start + line.end) / 2;
    assert.equal(demoState(middle), line.who === 'tsuko' ? 'speaking' : 'listening');
    if (index > 0)
      assert.equal(demoState(line.start - 0.05), line.who === 'tsuko' ? 'thinking' : 'listening');
  }
  assert.equal(demoState(0), 'listening');
  assert.equal(demoState(demoOutro + 0.1), 'idle');
});

test('the level track moves only while someone speaks and stays in the meter range', () => {
  assert.equal(demoLevel(0), 0);
  assert.equal(demoLevel(-1), 0);
  assert.equal(demoLevel(demoLength + 1), 0);
  let loudest = 0;
  for (let t = 0; t < demoLength; t += 0.05) {
    const value = demoLevel(t);
    assert.ok(value >= 0 && value <= 0.2);
    const speaking = demoLines.some(line => t >= line.start && t < line.end + 0.3);
    if (!speaking) assert.ok(value < 0.001, `level ${value} at ${t.toFixed(2)} s outside speech`);
    loudest = Math.max(loudest, value);
  }
  assert.ok(loudest > 0.05);
});

test('a chapter opens on its own first line, and nothing is on screen before the first page', () => {
  assert.equal(demoMoment(0), undefined);
  demoChapters.forEach((chapter, index) => {
    const moment = demoMoment(chapter.at);
    if (index === 0) return;
    assert.equal(
      moment?.line,
      demoLines.find(line => line.chapter === index),
    );
    assert.equal(demoChapter(chapter.at), index);
  });
  const brief = demoLines.at(-1)!.pages[0];
  assert.deepEqual(
    brief.rows?.map(row => row.label),
    ['Goal', 'Risk', 'Next step', 'Still unknown'],
  );
});
