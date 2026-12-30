import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('the self-hosted release ships no payment endpoints or product-plan screen', () => {
  for (const file of [
    'netlify/functions/checkout.mts',
    'netlify/functions/billing-portal.mts',
    'netlify/functions/stripe-webhook.mts',
    'netlify/functions/_shared/billing.ts',
    'src/Pricing.tsx',
    'src/plans.ts',
    'pages/pricing.html',
  ])
    assert.equal(existsSync(new URL(`../${file}`, import.meta.url)), false, file);
  assert.doesNotMatch(read('.env.example'), /^STRIPE_/m);
  assert.doesNotMatch(read('README.md'), /STRIPE_\*/);
});

test('quick start clones the public project and uses independently configured agents', () => {
  assert.match(read('README.md'), /git clone https:\/\/github\.com\/JDK95-sys\/TsukoCoach\.git/);
  assert.doesNotMatch(read('agents/voice-agent-prompt.md'), /bring it back to using AI well/);
  assert.match(read('agents/voice-agent-prompt.md'), /business idea/);
  assert.match(read('agents/referee-prompt.md'), /business idea/);
});
