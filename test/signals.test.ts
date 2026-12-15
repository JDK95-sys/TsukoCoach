import test from 'node:test';
import assert from 'node:assert/strict';
import { anySignal, beforeAbort } from '../src/signals.ts';

test('beforeAbort settles as the work does while the signal holds', async () => {
  const signal = new AbortController().signal;
  assert.equal(await beforeAbort(Promise.resolve('done'), signal), 'done');
  await assert.rejects(beforeAbort(Promise.reject(new Error('failed')), signal), /failed/);
});

test('beforeAbort fails once the signal aborts, also when it already has', async () => {
  const controller = new AbortController();
  const pending = beforeAbort(new Promise(() => {}), controller.signal);
  controller.abort(new DOMException('The request timed out.', 'TimeoutError'));
  await assert.rejects(pending, { name: 'TimeoutError' });
  await assert.rejects(beforeAbort(Promise.resolve('late'), controller.signal), {
    name: 'TimeoutError',
  });
});

test('anySignal aborts with the first signal that does', () => {
  const first = new AbortController(),
    second = new AbortController();
  const combined = anySignal([first.signal, second.signal]);
  assert.equal(combined.aborted, false);
  second.abort('second');
  assert.equal(combined.aborted, true);
  assert.equal(combined.reason, 'second');
});
