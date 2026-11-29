import { beforeEach, describe, expect, it } from 'vitest';
import { onSourceDown, onSourceUp, recordSource, resetHealth } from './health.js';

const downs: string[] = [];
const ups: string[] = [];
onSourceDown((name, { error }) => downs.push(`${name}: ${error}`));
onSourceUp((name) => ups.push(name));
const MIN = 60_000;

describe('source alerts', () => {
  beforeEach(() => {
    resetHealth();
    downs.length = 0;
    ups.length = 0;
  });

  it('a blip is not worth a message', () => {
    recordSource('research', new Error('timeout'), 0);
    recordSource('research', undefined, 10 * MIN);
    recordSource('research', new Error('timeout'), 40 * MIN);
    expect(downs).toEqual([]);
    expect(ups).toEqual([]);
  });

  it('down for half an hour: one message, then not again the same day, and a word when it is back', () => {
    recordSource('fandom', new Error('HTTP 503'), 0);
    recordSource('fandom', new Error('HTTP 503'), 20 * MIN);
    expect(downs).toEqual([]);
    recordSource('fandom', new Error('HTTP 503'), 31 * MIN);
    expect(downs).toEqual(['fandom: HTTP 503']);
    for (let t = 40; t < 20 * 60; t += 60) recordSource('fandom', new Error('HTTP 503'), t * MIN);
    expect(downs).toHaveLength(1);
    recordSource('fandom', undefined, 20 * 60 * MIN);
    expect(ups).toEqual(['fandom']);
  });

  it('a new outage the next day speaks again; within the day it stays quiet', () => {
    recordSource('serebii', new Error('x'), 0);
    recordSource('serebii', new Error('x'), 31 * MIN);
    recordSource('serebii', undefined, 60 * MIN);
    recordSource('serebii', new Error('y'), 2 * 60 * MIN);
    recordSource('serebii', new Error('y'), 3 * 60 * MIN);
    expect(downs).toHaveLength(1);
    recordSource('serebii', new Error('z'), 25 * 60 * MIN);
    expect(downs).toHaveLength(2);
  });
});
