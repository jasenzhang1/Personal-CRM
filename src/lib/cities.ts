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

/** Where a saved city is in the list: its exact label, or else the biggest city with that name in that state/country. */
export function cityIndex(db: CityDb, label: string | null | undefined): number | null {
  if (!label?.trim()) return null;
  const exact = db.byLabel.get(label.trim().toLowerCase());
  if (exact !== undefined) return exact;
  // A bare name could be a state or country ("California", "China"), so only "City, Place" is looked up.
  if (!label.includes(',')) return null;
  const top = searchCities(db, label, [], 1)[0];
  if (!top) return null;
  const name = plain(label.split(',')[0]);
  const i = db.byLabel.get(top.label.toLowerCase())!;
  return db.names[i] === name ? i : null;
}

let coords: Promise<Float32Array> | null = null;
/** Latitude/longitude of every city ([lat0, lng0, lat1, lng1, …]); only the map loads this. */
export function loadCoords(): Promise<Float32Array> {
  coords ??= import('@/data/cityCoords').then((m) => parseCoords(m.CITY_COORDS));
  return coords;
}

export function parseCoords(text: string): Float32Array {
  const lines = text.split('\n');
  const out = new Float32Array(lines.length * 2);
  lines.forEach((l, i) => {
    const c = l.indexOf(',');
    out[i * 2] = Number(l.slice(0, c));
    out[i * 2 + 1] = Number(l.slice(c + 1));
  });
  return out;
}

/** Straight-line distance in miles. */
export function milesBetween(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * How far (km) people in a city are spread on the map. The list is biggest-first, so a city's
 * position stands in for its size: a metro like Los Angeles gets ~18 km, a small town ~2 km.
 */
export function spreadKm(rank: number): number {
  return rank < 60 ? 18 : rank < 400 ? 12 : rank < 2500 ? 7 : rank < 10000 ? 4 : 2;
}

/**
 * A person's own spot in their city, so people in the same place don't stack on one pin.
 * Random-looking but always the same for the same person (it comes from their id), spread
 * evenly over a circle the size of the city.
 */
export function scatter(at: [number, number], rank: number, seed: number): [number, number] {
  const rand = (n: number) => {
    let x = (n ^ 0x9e3779b9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  };
  const r = spreadKm(rank) * Math.sqrt(rand(seed * 2 + 1));
  const t = 2 * Math.PI * rand(seed * 2 + 2);
  const lat = at[0] + (r / 111) * Math.cos(t);
  const lng = at[1] + (r / (111 * Math.max(0.2, Math.cos((at[0] * Math.PI) / 180)))) * Math.sin(t);
  return [lat, lng];
}
