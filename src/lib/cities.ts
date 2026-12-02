/**
 * The city search behind the location picker, like a weather app's: type a few letters, pick a
 * real city. The list (src/data/cities.ts, from GeoNames) is ~38,000 cities, loaded the first
 * time a picker opens so it never slows down the rest of the app.
 *
 * Cities are stored the way people write them: "Pasadena, CA" in the US and Canada,
 * "Kyoto, Japan" elsewhere.
 */

export interface City {
  /** What gets saved: "Pasadena, CA". */
  label: string;
  /** Shown under it: "California, United States". */
  sub: string;
}

export interface CityDb {
  labels: string[];
  subs: string[];
  /** Accent-free, lowercase city name. */
  names: string[];
  /** Accent-free, lowercase " ca california united states usa" for the part after a comma. */
  rests: string[];
  byLabel: Map<string, number>;
}

export const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

const NICKNAMES: Record<string, string> = { US: 'usa us america', GB: 'uk britain england', AE: 'uae' };

export function parseCities(data: { COUNTRIES: Record<string, string>; REGIONS: string[]; CITY_LINES: string }): CityDb {
  const db: CityDb = { labels: [], subs: [], names: [], rests: [], byLabel: new Map() };
  for (const line of data.CITY_LINES.split('\n')) {
    const [label, region, cc] = line.split('\t');
    const regionName = data.REGIONS[Number(region)] ?? '';
    const country = data.COUNTRIES[cc] ?? cc;
    const cut = label.lastIndexOf(', ');
    const name = cut < 0 ? label : label.slice(0, cut);
    const suffix = cut < 0 ? '' : label.slice(cut + 2);
    db.byLabel.set(label.toLowerCase(), db.labels.length);
    db.labels.push(label);
    db.subs.push([regionName, country].filter((x, i, a) => x && a.indexOf(x) === i).join(', '));
    db.names.push(plain(name));
    db.rests.push(' ' + plain(`${suffix} ${regionName} ${country} ${NICKNAMES[cc] ?? ''}`).replace(/\s+/g, ' '));
  }
  return db;
}

let loading: Promise<CityDb> | null = null;
/** Load the city list once (a separate download, fetched the first time it's needed). */
export function loadCities(): Promise<CityDb> {
  loading ??= import('@/data/cities').then(parseCities);
  return loading;
}

const cityAt = (db: CityDb, i: number): City => ({ label: db.labels[i], sub: db.subs[i] });

/** A saved city as a list entry, if it's one of the listed cities. */
export function findCity(db: CityDb, label: string | null | undefined): City | null {
  const i = label ? db.byLabel.get(label.trim().toLowerCase()) : undefined;
  return i === undefined ? null : cityAt(db, i);
}

/**
 * Cities matching what you typed, best first: the city name itself, then names starting with it,
 * then names with a word starting with it ("Madre" → Sierra Madre); bigger cities first within
 * each. Text after a comma narrows by state, province or country ("Pasadena, Cal").
 * With nothing typed, `first` (their guess, cities you've used) is the list.
 */
export function searchCities(db: CityDb, query: string, first: string[] = [], limit = 8): City[] {
  const q = plain(query);
  if (!q) {
    const seen = new Set<string>();
    const out: City[] = [];
    for (const l of first) {
      const c = findCity(db, l);
      if (c && !seen.has(c.label)) {
        seen.add(c.label);
        out.push(c);
      }
    }
    return out.slice(0, limit);
  }
  const comma = q.indexOf(',');
  const name = (comma < 0 ? q : q.slice(0, comma)).trim();
  const rest = comma < 0 ? '' : q.slice(comma + 1).trim();
  if (!name) return [];
  const mine = new Set(first.map((l) => l.toLowerCase()));
  // Your own cities, then exact names, names starting with it, a word starting with it.
  const tiers: number[][] = [[], [], [], []];
  for (let i = 0; i < db.labels.length; i++) {
    const n = db.names[i];
    let tier = n === name ? 1 : n.startsWith(name) ? 2 : n.includes(' ' + name) ? 3 : -1;
    if (tier < 0) continue;
    if (rest && !db.rests[i].includes(' ' + rest)) continue;
    if (mine.has(db.labels[i].toLowerCase())) tier = 0;
    tiers[tier].push(i);
  }
  return tiers.flat().slice(0, limit).map((i) => cityAt(db, i));
}
