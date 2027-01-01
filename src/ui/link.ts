/** The part of the address that starts a particular run: #city=detroit&seed=k3v9 */
export interface RunLink {
  cityId: string | null;
  seed: string | null;
}
export function readLink(hash: string): RunLink {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const clean = (value: string | null): string | null =>
    value !== null && /^[\w -]{1,40}$/.test(value) ? value : null;
  return { cityId: clean(params.get('city')), seed: clean(params.get('seed')) };
}
export const makeLink = (base: string, cityId: string, seed: string): string =>
  `${base.replace(/#.*$/, '')}#${new URLSearchParams({ city: cityId, seed }).toString()}`;

/** The same for everybody who opens the game today: one city, one stroke of luck. */
export function dailyRun(
  cities: readonly string[],
  now = new Date(),
): { cityId: string; seed: string } {
  const two = (n: number): string => String(n).padStart(2, '0');
  const date = `${now.getUTCFullYear()}-${two(now.getUTCMonth() + 1)}-${two(now.getUTCDate())}`;
  const day = Math.floor(now.getTime() / 86_400_000);
  return { cityId: [...cities].sort()[day % cities.length]!, seed: `daily-${date}` };
}
export const isDaily = (seed: string): boolean => /^daily-\d{4}-\d\d-\d\d$/.test(seed);
/** How long the race of a daily run is, in days. The life goes on after it. */
export const DAILY_DAYS = 7;

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('');
}
