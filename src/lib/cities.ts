/**
 * Cities to suggest when you set someone's location, written the way the app stores them
 * ("Pasadena, CA"). Searching works with the full state name too ("Pasadena, California").
 * Any city not listed can still be typed in.
 */

export const REGIONS: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland', NS: 'Nova Scotia', ON: 'Ontario',
  QC: 'Quebec', SK: 'Saskatchewan',
};

const BY_REGION = `
CA: Los Angeles, Pasadena, Glendale, Burbank, Santa Monica, Culver City, Beverly Hills, West Hollywood, Malibu, Long Beach, Torrance, Redondo Beach, Manhattan Beach, Hermosa Beach, El Segundo, Inglewood, Hawthorne, Downey, Whittier, Cerritos, Norwalk, Alhambra, Arcadia, Monterey Park, San Gabriel, Rosemead, Temple City, El Monte, West Covina, Diamond Bar, Walnut, Rowland Heights, Hacienda Heights, Pomona, Claremont, Azusa, Covina, Glendora, Monrovia, Sierra Madre, South Pasadena, San Marino, La Cañada Flintridge, Altadena, Santa Clarita, Valencia, Lancaster, Palmdale, Thousand Oaks, Calabasas, Agoura Hills, Simi Valley, Oxnard, Ventura, Camarillo, Irvine, Anaheim, Santa Ana, Orange, Fullerton, Costa Mesa, Newport Beach, Huntington Beach, Tustin, Garden Grove, Westminster, Fountain Valley, Mission Viejo, Lake Forest, Laguna Beach, Laguna Niguel, Yorba Linda, Brea, Cypress, Buena Park, Riverside, San Bernardino, Ontario, Rancho Cucamonga, Chino, Chino Hills, Corona, Eastvale, Fontana, Redlands, Temecula, Murrieta, Palm Springs, Palm Desert, San Diego, La Jolla, Chula Vista, Oceanside, Carlsbad, Encinitas, Escondido, San Marcos, Del Mar, Poway, El Cajon, Santa Barbara, Goleta, Isla Vista, San Luis Obispo, Santa Maria, Bakersfield, Fresno, Visalia, Merced, Modesto, Stockton, Sacramento, Davis, Roseville, Elk Grove, Folsom, Chico, Redding, San Francisco, Oakland, Berkeley, Emeryville, Alameda, San Leandro, Hayward, Fremont, Union City, Newark, Walnut Creek, Concord, Pleasanton, Dublin, Livermore, San Ramon, Danville, Richmond, El Cerrito, Daly City, South San Francisco, San Bruno, Millbrae, Burlingame, San Mateo, Foster City, Belmont, Redwood City, Menlo Park, Palo Alto, Stanford, Mountain View, Los Altos, Sunnyvale, Cupertino, Santa Clara, San Jose, Milpitas, Campbell, Saratoga, Los Gatos, Santa Cruz, Monterey, Salinas, Napa, Sonoma, Santa Rosa, Petaluma, San Rafael, Mill Valley, Sausalito, Vallejo, Eureka, Arcata, Lake Tahoe
NY: New York, Brooklyn, Queens, Bronx, Staten Island, Manhattan, Long Island, Yonkers, White Plains, New Rochelle, Scarsdale, Albany, Buffalo, Rochester, Syracuse, Ithaca, Binghamton, Poughkeepsie
NJ: Jersey City, Hoboken, Newark, Princeton, Trenton, New Brunswick, Edison, Paramus, Fort Lee, Montclair, Morristown, Cherry Hill
MA: Boston, Cambridge, Somerville, Brookline, Newton, Quincy, Medford, Waltham, Worcester, Springfield, Amherst, Lowell
WA: Seattle, Bellevue, Redmond, Kirkland, Bothell, Tacoma, Everett, Olympia, Spokane, Vancouver
OR: Portland, Beaverton, Eugene, Salem, Bend, Corvallis
TX: Houston, Dallas, Austin, San Antonio, Fort Worth, Plano, Frisco, Irving, Arlington, Sugar Land, The Woodlands, El Paso, College Station, Lubbock, Corpus Christi, Round Rock
IL: Chicago, Evanston, Naperville, Schaumburg, Oak Park, Urbana, Champaign, Springfield, Peoria
FL: Miami, Miami Beach, Fort Lauderdale, Boca Raton, West Palm Beach, Orlando, Tampa, St. Petersburg, Jacksonville, Tallahassee, Gainesville, Sarasota, Naples, Fort Myers
GA: Atlanta, Decatur, Marietta, Alpharetta, Athens, Savannah, Augusta
NC: Charlotte, Raleigh, Durham, Chapel Hill, Cary, Greensboro, Winston-Salem, Asheville, Wilmington
VA: Arlington, Alexandria, Fairfax, McLean, Reston, Richmond, Virginia Beach, Norfolk, Charlottesville, Blacksburg
MD: Baltimore, Bethesda, Silver Spring, Rockville, College Park, Annapolis, Columbia
DC: Washington
PA: Philadelphia, Pittsburgh, State College, Harrisburg, Allentown, Lancaster, Scranton
OH: Columbus, Cleveland, Cincinnati, Dayton, Toledo, Akron
MI: Detroit, Ann Arbor, Grand Rapids, Lansing, East Lansing, Troy, Dearborn, Kalamazoo
MN: Minneapolis, St. Paul, Rochester, Duluth
WI: Milwaukee, Madison, Green Bay
CO: Denver, Boulder, Colorado Springs, Fort Collins, Aurora, Aspen
AZ: Phoenix, Scottsdale, Tempe, Mesa, Chandler, Gilbert, Tucson, Flagstaff
NV: Las Vegas, Henderson, Reno
UT: Salt Lake City, Provo, Park City, Ogden
NM: Albuquerque, Santa Fe
TN: Nashville, Memphis, Knoxville, Chattanooga
KY: Louisville, Lexington
LA: New Orleans, Baton Rouge
MO: St. Louis, Kansas City
KS: Wichita, Lawrence, Overland Park
IN: Indianapolis, Bloomington, West Lafayette, South Bend, Fort Wayne
IA: Des Moines, Iowa City, Ames
NE: Omaha, Lincoln
OK: Oklahoma City, Tulsa
AR: Little Rock
AL: Birmingham, Huntsville, Montgomery
SC: Charleston, Columbia, Greenville
CT: New Haven, Hartford, Stamford, Greenwich
RI: Providence
NH: Hanover, Manchester
VT: Burlington
ME: Portland
DE: Wilmington
HI: Honolulu
AK: Anchorage
ID: Boise
MT: Bozeman, Missoula
ON: Toronto, Ottawa, Mississauga, Markham, Waterloo, Hamilton, London
BC: Vancouver, Victoria, Burnaby, Richmond
QC: Montreal, Quebec City
AB: Calgary, Edmonton
`;

const WORLD = `London, United Kingdom|Paris, France|Berlin, Germany|Amsterdam, Netherlands|Dublin, Ireland|Madrid, Spain|Barcelona, Spain|Rome, Italy|Milan, Italy|Zurich, Switzerland|Stockholm, Sweden|Tokyo, Japan|Osaka, Japan|Seoul, South Korea|Beijing, China|Shanghai, China|Shenzhen, China|Guangzhou, China|Hangzhou, China|Hong Kong|Taipei, Taiwan|Singapore|Bangkok, Thailand|Ho Chi Minh City, Vietnam|Hanoi, Vietnam|Manila, Philippines|Kuala Lumpur, Malaysia|Jakarta, Indonesia|Mumbai, India|Bangalore, India|Delhi, India|Sydney, Australia|Melbourne, Australia|Auckland, New Zealand|Dubai, United Arab Emirates|Tel Aviv, Israel|Mexico City, Mexico|São Paulo, Brazil|Buenos Aires, Argentina`;

export const KNOWN_CITIES: string[] = [
  ...BY_REGION.trim()
    .split('\n')
    .flatMap((line) => {
      const [region, list] = line.split(': ');
      return list.split(', ').map((c) => `${c.trim()}, ${region}`);
    }),
  ...WORLD.split('|'),
];

/** "Pasadena, CA" → "pasadena, ca pasadena, california", so either spelling of the state finds it. */
function searchable(city: string): string {
  const m = /^(.*), ([A-Z]{2})$/.exec(city);
  const s = m && REGIONS[m[2]] ? `${city} ${m[1]}, ${REGIONS[m[2]]}` : city;
  return s.toLowerCase();
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Cities matching what you typed: `first` (their guess, cities you've used) before the built-in
 * list, and within each, names that start with it before names that contain it.
 */
export function searchCities(query: string, first: string[] = [], limit = 8): string[] {
  const q = plain(query.trim());
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const c of [...first, ...KNOWN_CITIES]) {
    const k = c.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      pool.push(c);
    }
  }
  if (!q) return first.filter((c, i) => first.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i).slice(0, limit);
  const starts: string[] = [];
  const contains: string[] = [];
  for (const c of pool) {
    const s = plain(searchable(c));
    if (s.startsWith(q) || s.includes(` ${q}`)) starts.push(c);
    else if (s.includes(q)) contains.push(c);
  }
  return [...starts, ...contains].slice(0, limit);
}

/** What you typed, as a listed city if it is one ("pasadena, california" → "Pasadena, CA"). */
export function canonicalCity(typed: string): string {
  const t = plain(typed.trim());
  return KNOWN_CITIES.find((c) => {
    const m = /^(.*), ([A-Z]{2})$/.exec(c);
    return plain(c) === t || (!!m && REGIONS[m[2]] && plain(`${m[1]}, ${REGIONS[m[2]]}`) === t);
  }) ?? typed.trim();
}
