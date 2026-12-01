/**
 * Best guess at where someone is when you haven't set their city, the same way Type is guessed
 * (see relationship.ts): it's shown faded, never saved, and anything you type replaces it.
 *
 * - A university email (ucla.edu, g.ucla.edu) → that campus's city. Students usually live there.
 * - A US/Canada phone number → the main city of its area code (where they got the number, which is
 *   often home but not always). Codes covering a wide area give the state or province.
 * - Any other country code → the country.
 *
 * LinkedIn's export (Connections.csv) has no location, so LinkedIn can't help here.
 */

export interface CityGuess {
  city: string;
  /** Shown on hover / on their page: "area code 310". */
  why: string;
}

/** Area code → main city ("City, ST") or, for wide areas, the state/province name. */
const AREA = parse(`
201 Jersey City, NJ|202 Washington, DC|203 New Haven, CT|205 Birmingham, AL|206 Seattle, WA|207 Maine|208 Boise, ID|209 Stockton, CA
210 San Antonio, TX|212 New York, NY|213 Los Angeles, CA|214 Dallas, TX|215 Philadelphia, PA|216 Cleveland, OH|217 Springfield, IL|218 Duluth, MN
219 Gary, IN|220 Ohio|223 Lancaster, PA|224 Chicago, IL|225 Baton Rouge, LA|228 Gulfport, MS|229 Albany, GA|231 Michigan|234 Akron, OH
239 Fort Myers, FL|240 Maryland|248 Detroit, MI|251 Mobile, AL|252 North Carolina|253 Tacoma, WA|254 Waco, TX|256 Huntsville, AL|260 Fort Wayne, IN
262 Milwaukee, WI|267 Philadelphia, PA|269 Kalamazoo, MI|270 Kentucky|272 Scranton, PA|276 Virginia|279 Sacramento, CA|281 Houston, TX
301 Maryland|302 Delaware|303 Denver, CO|304 West Virginia|305 Miami, FL|307 Wyoming|308 Nebraska|309 Peoria, IL|310 Los Angeles, CA
312 Chicago, IL|313 Detroit, MI|314 St. Louis, MO|315 Syracuse, NY|316 Wichita, KS|317 Indianapolis, IN|318 Shreveport, LA|319 Cedar Rapids, IA
320 St. Cloud, MN|321 Orlando, FL|323 Los Angeles, CA|325 Abilene, TX|330 Akron, OH|331 Chicago, IL|332 New York, NY|334 Montgomery, AL
336 Greensboro, NC|337 Lafayette, LA|339 Boston, MA|341 Oakland, CA|346 Houston, TX|347 New York, NY|351 Massachusetts|352 Gainesville, FL
360 Washington|361 Corpus Christi, TX|364 Kentucky|380 Columbus, OH|385 Salt Lake City, UT|386 Daytona Beach, FL|401 Providence, RI|402 Omaha, NE
404 Atlanta, GA|405 Oklahoma City, OK|406 Montana|407 Orlando, FL|408 San Jose, CA|409 Beaumont, TX|410 Baltimore, MD|412 Pittsburgh, PA
413 Springfield, MA|414 Milwaukee, WI|415 San Francisco, CA|417 Springfield, MO|419 Toledo, OH|423 Chattanooga, TN|424 Los Angeles, CA
425 Bellevue, WA|430 Texas|432 Midland, TX|434 Charlottesville, VA|435 Utah|440 Cleveland, OH|442 California|443 Baltimore, MD|445 Philadelphia, PA
458 Oregon|463 Indianapolis, IN|469 Dallas, TX|470 Atlanta, GA|475 Connecticut|478 Macon, GA|479 Arkansas|480 Phoenix, AZ|484 Pennsylvania
501 Little Rock, AR|502 Louisville, KY|503 Portland, OR|504 New Orleans, LA|505 Albuquerque, NM|507 Rochester, MN|508 Worcester, MA|509 Spokane, WA
510 Oakland, CA|512 Austin, TX|513 Cincinnati, OH|515 Des Moines, IA|516 Long Island, NY|517 Lansing, MI|518 Albany, NY|520 Tucson, AZ
530 California|531 Omaha, NE|534 Wisconsin|539 Tulsa, OK|540 Virginia|541 Oregon|551 Jersey City, NJ|559 Fresno, CA|561 West Palm Beach, FL
562 Long Beach, CA|563 Davenport, IA|564 Washington|567 Toledo, OH|570 Scranton, PA|571 Virginia|573 Missouri|574 South Bend, IN|575 New Mexico
580 Oklahoma|585 Rochester, NY|586 Detroit, MI|601 Jackson, MS|602 Phoenix, AZ|603 New Hampshire|605 South Dakota|606 Kentucky|607 Binghamton, NY
608 Madison, WI|609 Trenton, NJ|610 Pennsylvania|612 Minneapolis, MN|614 Columbus, OH|615 Nashville, TN|616 Grand Rapids, MI|617 Boston, MA
618 Illinois|619 San Diego, CA|620 Kansas|623 Phoenix, AZ|626 Pasadena, CA|628 San Francisco, CA|629 Nashville, TN|630 Chicago, IL
631 Long Island, NY|636 St. Louis, MO|641 Iowa|646 New York, NY|650 Palo Alto, CA|651 St. Paul, MN|656 Tampa, FL|657 Orange County, CA
659 Birmingham, AL|660 Missouri|661 Bakersfield, CA|662 Mississippi|667 Baltimore, MD|669 San Jose, CA|678 Atlanta, GA|680 Syracuse, NY
681 West Virginia|682 Fort Worth, TX|689 Orlando, FL|701 North Dakota|702 Las Vegas, NV|703 Virginia|704 Charlotte, NC|706 Georgia
707 California|708 Chicago, IL|712 Iowa|713 Houston, TX|714 Orange County, CA|715 Wisconsin|716 Buffalo, NY|717 Harrisburg, PA|718 New York, NY
719 Colorado Springs, CO|720 Denver, CO|724 Pennsylvania|725 Las Vegas, NV|726 San Antonio, TX|727 St. Petersburg, FL|731 Tennessee|732 New Jersey
734 Ann Arbor, MI|737 Austin, TX|740 Ohio|743 Greensboro, NC|747 Los Angeles, CA|754 Fort Lauderdale, FL|757 Virginia Beach, VA|760 California
762 Georgia|763 Minneapolis, MN|765 Indiana|769 Jackson, MS|770 Atlanta, GA|772 Florida|773 Chicago, IL|774 Worcester, MA|775 Reno, NV
779 Illinois|781 Boston, MA|785 Topeka, KS|786 Miami, FL|801 Salt Lake City, UT|802 Vermont|803 Columbia, SC|804 Richmond, VA|805 California
806 Lubbock, TX|808 Honolulu, HI|810 Flint, MI|812 Indiana|813 Tampa, FL|814 Pennsylvania|815 Illinois|816 Kansas City, MO|817 Fort Worth, TX
818 Los Angeles, CA|820 California|828 Asheville, NC|830 Texas|831 California|832 Houston, TX|838 Albany, NY|843 Charleston, SC|845 New York
847 Chicago, IL|848 New Jersey|850 Tallahassee, FL|854 Charleston, SC|856 New Jersey|857 Boston, MA|858 San Diego, CA|859 Lexington, KY
860 Hartford, CT|862 Newark, NJ|863 Lakeland, FL|864 Greenville, SC|865 Knoxville, TN|870 Arkansas|872 Chicago, IL|878 Pittsburgh, PA
901 Memphis, TN|903 Tyler, TX|904 Jacksonville, FL|906 Michigan|907 Alaska|908 New Jersey|909 San Bernardino, CA|910 Fayetteville, NC
912 Savannah, GA|913 Kansas City, KS|914 New York|915 El Paso, TX|916 Sacramento, CA|917 New York, NY|918 Tulsa, OK|919 Raleigh, NC
920 Green Bay, WI|925 California|928 Arizona|929 New York, NY|930 Indiana|931 Tennessee|934 Long Island, NY|936 Texas|937 Dayton, OH
938 Huntsville, AL|940 Denton, TX|941 Sarasota, FL|945 Dallas, TX|947 Detroit, MI|949 Irvine, CA|951 Riverside, CA|952 Minneapolis, MN
954 Fort Lauderdale, FL|956 Laredo, TX|959 Connecticut|970 Colorado|971 Portland, OR|972 Dallas, TX|973 Newark, NJ|978 Massachusetts|979 Texas
980 Charlotte, NC|984 Raleigh, NC|985 Louisiana|986 Idaho|989 Michigan
204 Winnipeg, MB|226 Ontario|236 Vancouver, BC|249 Ontario|250 British Columbia|289 Ontario|306 Saskatchewan|343 Ottawa, ON|365 Ontario
403 Calgary, AB|416 Toronto, ON|418 Quebec City, QC|431 Winnipeg, MB|437 Toronto, ON|438 Montreal, QC|450 Quebec|506 New Brunswick
514 Montreal, QC|519 Ontario|548 Ontario|579 Quebec|581 Quebec City, QC|587 Calgary, AB|604 Vancouver, BC|613 Ottawa, ON|639 Saskatchewan
647 Toronto, ON|672 Vancouver, BC|705 Ontario|709 Newfoundland|778 Vancouver, BC|780 Edmonton, AB|782 Nova Scotia|807 Ontario|819 Quebec
825 Calgary, AB|873 Quebec|902 Nova Scotia|905 Ontario
`);

/** Country calling code → country, for numbers outside the US and Canada. */
const COUNTRY = parse(`
7 Russia|20 Egypt|27 South Africa|30 Greece|31 Netherlands|32 Belgium|33 France|34 Spain|36 Hungary|39 Italy|40 Romania|41 Switzerland
43 Austria|44 United Kingdom|45 Denmark|46 Sweden|47 Norway|48 Poland|49 Germany|51 Peru|52 Mexico|54 Argentina|55 Brazil|56 Chile
57 Colombia|60 Malaysia|61 Australia|62 Indonesia|63 Philippines|64 New Zealand|65 Singapore|66 Thailand|81 Japan|82 South Korea|84 Vietnam
86 China|90 Turkey|91 India|92 Pakistan|94 Sri Lanka|234 Nigeria|254 Kenya|351 Portugal|353 Ireland|358 Finland|380 Ukraine|420 Czechia
852 Hong Kong|853 Macau|880 Bangladesh|886 Taiwan|966 Saudi Arabia|971 United Arab Emirates|972 Israel|977 Nepal
`);

/** University email domains → campus city. Subdomains count too (g.ucla.edu). */
const SCHOOLS = parse(`
ucla.edu Los Angeles, CA|usc.edu Los Angeles, CA|lmu.edu Los Angeles, CA|ucsd.edu San Diego, CA|sdsu.edu San Diego, CA|berkeley.edu Berkeley, CA
stanford.edu Stanford, CA|uci.edu Irvine, CA|ucsb.edu Santa Barbara, CA|ucdavis.edu Davis, CA|ucsc.edu Santa Cruz, CA|ucr.edu Riverside, CA
ucmerced.edu Merced, CA|caltech.edu Pasadena, CA|calpoly.edu San Luis Obispo, CA|sjsu.edu San Jose, CA|csulb.edu Long Beach, CA
cpp.edu Pomona, CA|csun.edu Los Angeles, CA|scu.edu Santa Clara, CA|pepperdine.edu Malibu, CA|chapman.edu Orange, CA|usfca.edu San Francisco, CA
sfsu.edu San Francisco, CA|mit.edu Cambridge, MA|harvard.edu Cambridge, MA|bu.edu Boston, MA|northeastern.edu Boston, MA|tufts.edu Medford, MA
yale.edu New Haven, CT|princeton.edu Princeton, NJ|columbia.edu New York, NY|nyu.edu New York, NY|cornell.edu Ithaca, NY|upenn.edu Philadelphia, PA
cmu.edu Pittsburgh, PA|jhu.edu Baltimore, MD|georgetown.edu Washington, DC|gwu.edu Washington, DC|duke.edu Durham, NC|unc.edu Chapel Hill, NC
gatech.edu Atlanta, GA|emory.edu Atlanta, GA|uchicago.edu Chicago, IL|northwestern.edu Evanston, IL|illinois.edu Urbana-Champaign, IL
umich.edu Ann Arbor, MI|wisc.edu Madison, WI|umn.edu Minneapolis, MN|utexas.edu Austin, TX|rice.edu Houston, TX|tamu.edu College Station, TX
uw.edu Seattle, WA|washington.edu Seattle, WA|asu.edu Tempe, AZ|arizona.edu Tucson, AZ|colorado.edu Boulder, CO|utah.edu Salt Lake City, UT
uoregon.edu Eugene, OR|purdue.edu West Lafayette, IN|osu.edu Columbus, OH|psu.edu State College, PA|virginia.edu Charlottesville, VA
vt.edu Blacksburg, VA|ufl.edu Gainesville, FL|umiami.edu Miami, FL|nd.edu Notre Dame, IN|vanderbilt.edu Nashville, TN|brown.edu Providence, RI
dartmouth.edu Hanover, NH|utoronto.ca Toronto, ON|ubc.ca Vancouver, BC|mcgill.ca Montreal, QC|uwaterloo.ca Waterloo, ON
`);

function parse(table: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const item of table.trim().split(/[|\n]/)) {
    const i = item.indexOf(' ');
    m.set(item.slice(0, i), item.slice(i + 1).trim());
  }
  return m;
}

/** Country or US/Canada area code from a phone number, however it's written. */
export function cityFromPhone(phone: string | null | undefined): CityGuess | null {
  if (!phone) return null;
  const raw = phone.trim();
  let d = raw.replace(/\D/g, '');
  const intl = raw.startsWith('+') || raw.startsWith('00');
  if (raw.startsWith('00')) d = d.slice(2);
  if (intl && !d.startsWith('1')) {
    for (const len of [3, 2, 1]) {
      const country = COUNTRY.get(d.slice(0, len));
      if (country) return { city: country, why: `phone code +${d.slice(0, len)}` };
    }
    return null;
  }
  const area = d.length === 11 && d.startsWith('1') ? d.slice(1, 4) : d.length === 10 ? d.slice(0, 3) : null;
  const city = area ? AREA.get(area) : undefined;
  return city ? { city, why: `area code ${area}` } : null;
}

export function cityFromEmail(email: string | null | undefined): CityGuess | null {
  const domain = email?.trim().toLowerCase().split('@')[1];
  if (!domain) return null;
  const parts = domain.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join('.');
    const city = SCHOOLS.get(d);
    if (city) return { city, why: `${d} email` };
  }
  return null;
}

/** A school email says where they are now, so it beats the phone's area code. */
export function guessCity(p: { phone?: string | null; email?: string | null }): CityGuess | null {
  return cityFromEmail(p.email) ?? cityFromPhone(p.phone);
}
