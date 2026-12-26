import { describe, expect, it } from 'vitest';
import { errorId, isBotUserAgent, scrubErrorText } from './clientErrors.js';

describe('clientErrors helpers', () => {
  it('filters known crawler and AI bots without blocking real browsers or Playwright', () => {
    expect(
      isBotUserAgent(
        'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Reflectionbot/1.0; +https://reflection.ai/bot) Chrome/159.0.0.0 Safari/537.36',
      ),
    ).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')).toBe(false);
    expect(isBotUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36')).toBe(false);
    expect(isBotUserAgent(undefined)).toBe(false);
  });

  it('hashes errors identically across build chunk hashes', () => {
    const a = errorId('Error: boom', 'Error: boom\n    at fn (https://pogo.remynln.fr/assets/PvpBattlePage-pZ3FPOX0.js:1:25026)');
    const b = errorId('Error: boom', 'Error: boom\n    at fn (https://pogo.remynln.fr/assets/PvpBattlePage-Ab12Cd34.js:9:102)');
    expect(a).toBe(b);
  });

  it('redacts share tokens and query strings inside error messages and stacks', () => {
    expect(scrubErrorText('Failed loading https://pogo.remynln.fr/s/AbCdEf123456?secret=1')).toBe('Failed loading https://pogo.remynln.fr/s/…?…');
  });
});
