import type { Circle, Rating } from './constants';

const SOCIAL = new Set(['instagram', 'facebook', 'discord']);

/**
 * Best guess at personal vs professional when you haven't set it:
 * LinkedIn or the pipeline means professional, Instagram/Facebook/Discord means personal.
 * Phone and Gmail contacts could be either, so they don't count.
 */
export function inferCircle(sources: string[], inPipeline: boolean): Circle | null {
  const pro = inPipeline || sources.includes('linkedin');
  const personal = sources.some((s) => SOCIAL.has(s));
  return pro && personal ? 'both' : pro ? 'professional' : personal ? 'personal' : null;
}

/**
 * Which page(s) someone is on: what you set, else the guess, else Personal (phone and Gmail
 * contacts with nothing else to go on are usually personal).
 */
export function effectiveCircle(circle: Circle | null, sources: string[], inPipeline: boolean): Circle {
  return circle ?? inferCircle(sources, inPipeline) ?? 'personal';
}

/** Is someone of this type rated in this rating system? */
export const inRating = (circle: Circle, rating: Rating) => circle === rating || circle === 'both';

/** The ratings someone of this type has, personal first. */
export const ratingsOf = (circle: Circle): Rating[] => (['personal', 'professional'] as const).filter((r) => inRating(circle, r));

/**
 * Type of two records merged into one person: the same type stays, a personal one with a
 * professional one (say Instagram + LinkedIn) becomes Both. Unknown takes the other's.
 */
export function combineCircles(a: Circle | null, b: Circle | null): Circle | null {
  if (!a) return b;
  if (!b) return a;
  return a === b ? a : 'both';
}
