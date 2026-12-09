import type { Show6ModelFile } from '@mydexpogo/shared';

/**
 * The Show 6 line models, one per league (packages/shared/src/data/show6/<league>.json, written by
 * tools/pvp-train/train_show6.py). Each is its own chunk, fetched the first time its league is used.
 */
const files = import.meta.glob<Show6ModelFile>('../../../../packages/shared/src/data/show6/*.json', { import: 'default' });

export const SHOW6_MODEL_LEAGUES = Object.keys(files).map((k) => k.replace(/^.*\/(\w+)\.json$/, '$1'));

export async function loadShow6ModelFile(league: string): Promise<Show6ModelFile | null> {
  const key = Object.keys(files).find((k) => k.endsWith(`/${league}.json`));
  return key ? files[key]!() : null;
}
