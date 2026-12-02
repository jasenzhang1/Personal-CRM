/**
 * A short code for a city, for the phone's People list: ATL, LAX, NYC, SFO.
 * Well-known cities use the code people already say (mostly their airport's); any other city
 * gets the first three letters of its name ("Pasadena, CA" → PAS, "Sierra Madre, CA" → SMA).
 */

const CODES: Record<string, string> = {
  // United States
  'atlanta, ga': 'ATL', 'los angeles, ca': 'LAX', 'new york city, ny': 'NYC', 'new york, ny': 'NYC', 'brooklyn, ny': 'BKN',
  'san francisco, ca': 'SFO', 'san jose, ca': 'SJC', 'oakland, ca': 'OAK', 'san diego, ca': 'SAN', 'sacramento, ca': 'SAC',
  'irvine, ca': 'IRV', 'santa monica, ca': 'SMO', 'berkeley, ca': 'BRK', 'palo alto, ca': 'PAL', 'long beach, ca': 'LGB',
  'seattle, wa': 'SEA', 'portland, or': 'PDX', 'chicago, il': 'CHI', 'boston, ma': 'BOS', 'cambridge, ma': 'CAM',
  'washington, dc': 'DC', 'philadelphia, pa': 'PHL', 'pittsburgh, pa': 'PIT', 'baltimore, md': 'BAL', 'miami, fl': 'MIA',
  'orlando, fl': 'ORL', 'tampa, fl': 'TPA', 'dallas, tx': 'DAL', 'houston, tx': 'HOU', 'austin, tx': 'AUS', 'san antonio, tx': 'SAT',
  'denver, co': 'DEN', 'phoenix, az': 'PHX', 'las vegas, nv': 'LAS', 'detroit, mi': 'DET', 'minneapolis, mn': 'MSP',
  'st. louis, mo': 'STL', 'saint louis, mo': 'STL', 'nashville, tn': 'NSH', 'charlotte, nc': 'CLT', 'raleigh, nc': 'RDU',
  'new orleans, la': 'NOL', 'salt lake city, ut': 'SLC', 'honolulu, hi': 'HNL',
  // Canada
  'toronto, on': 'TOR', 'vancouver, bc': 'VAN', 'montreal, qc': 'MTL', 'montréal, qc': 'MTL',
  // Elsewhere
  'london, united kingdom': 'LON', 'paris, france': 'PAR', 'tokyo, japan': 'TYO', 'seoul, south korea': 'SEL',
  'hong kong': 'HKG', 'singapore': 'SIN', 'shanghai, china': 'SHA', 'beijing, china': 'PEK',
  'taipei, taiwan': 'TPE', 'bangkok, thailand': 'BKK', 'sydney, australia': 'SYD', 'melbourne, australia': 'MEL',
  'berlin, germany': 'BER', 'dubai, united arab emirates': 'DXB', 'mumbai, india': 'BOM', 'delhi, india': 'DEL', 'new delhi, india': 'DEL',
  'mexico city, mexico': 'MEX', 'madrid, spain': 'MAD', 'barcelona, spain': 'BCN', 'rome, italy': 'ROM',
  'amsterdam, the netherlands': 'AMS', 'dublin, ireland': 'DUB', 'zürich, switzerland': 'ZRH', 'são paulo, brazil': 'SAO',
};

/** The well-known labels (for tests). */
export const KNOWN_CODES = CODES;

export function cityCode(label: string | null | undefined): string | null {
  const l = label?.trim();
  if (!l) return null;
  const known = CODES[l.toLowerCase()];
  if (known) return known;
  const name = l.split(',')[0].normalize('NFD').replace(/[̀-ͯ]/g, '');
  const words = name.split(/[\s-]+/).map((w) => w.replace(/[^A-Za-z]/g, '')).filter(Boolean);
  if (!words.length) return null;
  // One word: its first three letters. Several: initials, filled out from the last word.
  const code = words.length === 1 ? words[0].slice(0, 3) : words.length >= 3 ? words.map((w) => w[0]).join('') : words[0][0] + words[1].slice(0, 2);
  return code.slice(0, 3).toUpperCase();
}
