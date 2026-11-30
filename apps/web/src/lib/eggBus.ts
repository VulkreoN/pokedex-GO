/**
 * Easter eggs found outside a React screen (a list named "Team Rocket", a PvP team of Magikarp, the theme changed ten
 * times): told here, found by the EasterEggs component (effect, theme, medal).
 */
import type { SecretEggId } from '@mydexpogo/shared';

const listeners = new Set<(id: SecretEggId) => void>();

export function emitEgg(id: SecretEggId) {
  listeners.forEach((l) => l(id));
}

export function onEgg(l: (id: SecretEggId) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** A collection named after Team Rocket. */
export function checkListName(name: string | undefined) {
  if (name && name.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase() === 'teamrocket') emitEgg('team_rocket');
}

/** A PvP team of three Magikarp; one with Shedinja. */
export function checkPvpTeam(members: string[] | undefined) {
  const dex = (members ?? []).map((k) => k.split('.')[0]);
  if (dex.length === 3 && dex.every((d) => d === '129')) emitEgg('magikarp_team');
  if (dex.includes('292')) emitEgg('shedinja_team');
}

let bellTaps: number[] = [];
/** The notification bell tapped: ten times within four seconds, Rotom. */
export function noteBellTap() {
  const now = Date.now();
  bellTaps = [...bellTaps.filter((t) => now - t < 4000), now];
  if (bellTaps.length >= 10) {
    bellTaps = [];
    emitEgg('rotom');
  }
}

let themeChanges: number[] = [];
/** The look changed by hand (light / dark, a team colour): ten times within a minute, Kecleon. */
export function noteThemeChange() {
  const now = Date.now();
  themeChanges = [...themeChanges.filter((t) => now - t < 60_000), now];
  if (themeChanges.length >= 10) {
    themeChanges = [];
    emitEgg('kecleon');
  }
}
