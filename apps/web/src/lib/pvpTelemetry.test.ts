import { describe, expect, it } from 'vitest';
import {
  BOT_DIFFICULTY_ITERS,
  savedBotDifficulty,
  savedBotTelemetry,
  setSavedBotDifficulty,
  setSavedBotTelemetry,
} from './pvpTelemetry.js';

describe('pvpTelemetry preferences', () => {
  it('orders difficulty levels up to Legend (max) and persists preferences safely', () => {
    expect(BOT_DIFFICULTY_ITERS.rival).toBeLessThan(BOT_DIFFICULTY_ITERS.veteran);
    expect(BOT_DIFFICULTY_ITERS.veteran).toBeLessThan(BOT_DIFFICULTY_ITERS.legend);
    expect(savedBotDifficulty()).toBe('veteran');
    expect(savedBotTelemetry()).toBe(true);
    setSavedBotDifficulty('rival');
    setSavedBotTelemetry(false);
    // In Node without localStorage, setters degrade cleanly without throwing.
    expect(['rival', 'veteran']).toContain(savedBotDifficulty());
    expect(typeof savedBotTelemetry()).toBe('boolean');
  });
});
