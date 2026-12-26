/**
 * The managers' corrections of what the sources say ("trad maison"): anyone reads them (the app applies them),
 * managers and admins write them. One journal line per change.
 */
import { zValidator } from '@hono/zod-validator';
import { monFixSource, tagsOf } from '@mydexpogo/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireRole, userFromRequest, type AuthEnv } from '../auth.js';
import { fixValueProblem, listHouseFixes, writeFix } from '../lib/houseFixes.js';

const fold = (s: string) => s.replace(/\s+/g, ' ').trim();

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), source: z.string().min(1).max(2000), eventId: z.string().max(200).optional() }),
  z.object({ kind: z.literal('mon'), image: z.string().url().max(500), name: z.string().min(1).max(200), eventId: z.string().max(200).optional() }),
]);
type Target = z.infer<typeof target>;

const keyOf = (t: Target) => ({ kind: t.kind, source: t.kind === 'text' ? fold(t.source) : monFixSource(t.image, t.name), eventId: t.eventId ?? '' });

export const fixRoutes = new Hono<AuthEnv>()
  .get('/', async (c) => {
    c.header('cache-control', 'no-cache');
    const viewer = await userFromRequest(c);
    const isStaff = viewer?.role === 'admin' || viewer?.role === 'manager';
    const fixes = await listHouseFixes();
    return c.json({ fixes: isStaff ? fixes : fixes.map(({ updatedBy: _by, ...rest }) => ({ ...rest, updatedBy: null })) });
  })
  /** Managers: sets the French of a text (or sentence model), or what a Pokémon picture really is. */
  .put('/', requireRole('manager'), zValidator('json', z.object({ target, value: z.string().min(1).max(2000) })), async (c) => {
    const { target: t, value: raw } = c.req.valid('json');
    const k = keyOf(t);
    const value = fold(raw);
    const problem = fixValueProblem(k, value);
    if (problem) return c.json(problem, 400);
    const model = k.kind === 'text' && tagsOf(k.source).length > 0;
    return c.json({ fixes: await writeFix(c.get('user').id, k, value, 'fix.set', { model }) });
  })
  /** Managers: back to what the rules give. */
  .delete('/', requireRole('manager'), zValidator('json', z.object({ target })), async (c) => {
    return c.json({ fixes: await writeFix(c.get('user').id, keyOf(c.req.valid('json').target), null, 'fix.reset') });
  });
