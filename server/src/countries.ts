// Works out which country (or countries) a job is in from its location text.
// Job boards write locations many ways: "New York, NY", "Remote - US", "London, UK", "Bengaluru".
// A job can list several places ("San Francisco, CA; Toronto"), so this returns a list.
// An empty list means the posting doesn't say (often just "Remote").

export const US = "United States";
export const NOT_LISTED = "Not listed";

const US_STATES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
const US_STATE_NAMES =
  "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|wisconsin|wyoming";
const US_CITIES =
  "new york|nyc|san francisco|sf bay|bay area|seattle|austin|boston|chicago|denver|los angeles|atlanta|washington,? d\\.?c|miami|dallas|houston|san jose|san diego|palo alto|mountain view|menlo park|sunnyvale|santa clara|redwood city|san mateo|oakland|irvine|portland|phoenix|salt lake city|pittsburgh|philadelphia|detroit|minneapolis|nashville|raleigh|columbus|boulder|brooklyn|cambridge, ma";

const US_PATTERN = new RegExp(
  `\\b(united states|usa|u\\.s\\.a?\\.?|us[- ]remote|remote[ ,()-]*(us|usa|u\\.s\\.)|(us|usa)[ ,()-]*remote|${US_STATE_NAMES}|${US_CITIES})\\b|,\\s*(${US_STATES})\\b`,
  "i",
);

// Other countries: the country name plus its big tech cities.
const OTHER: [string, RegExp][] = [
  ["Canada", /\b(canada|toronto|vancouver|montr[eé]al|ottawa|waterloo|calgary)\b|,\s*(ON|BC|QC|AB)\b/i],
  ["United Kingdom", /\b(united kingdom|uk|u\.k\.|england|scotland|london|manchester|edinburgh|cambridge, uk|bristol)\b/i],
  ["Ireland", /\b(ireland|dublin|cork)\b/i],
  ["Germany", /\b(germany|deutschland|berlin|munich|m[üu]nchen|hamburg|frankfurt|nrw|cologne)\b/i],
  ["France", /\b(france|paris|lille|lyon)\b/i],
  ["Netherlands", /\b(netherlands|amsterdam|rotterdam|utrecht)\b/i],
  ["Spain", /\b(spain|madrid|barcelona)\b/i],
  ["Portugal", /\b(portugal|lisbon|porto)\b/i],
  ["Italy", /\b(italy|milan|rome)\b/i],
  ["Switzerland", /\b(switzerland|zurich|z[üu]rich|geneva)\b/i],
  ["Poland", /\b(poland|warsaw|krak[oó]w|wroc[lł]aw)\b/i],
  ["Czech Republic", /\b(czech|czechia|prague)\b/i],
  ["Sweden", /\b(sweden|stockholm)\b/i],
  ["Norway", /\b(norway|oslo)\b/i],
  ["Denmark", /\b(denmark|copenhagen)\b/i],
  ["Finland", /\b(finland|helsinki)\b/i],
  ["Lithuania", /\b(lithuania|vilnius)\b/i],
  ["Romania", /\b(romania|bucharest)\b/i],
  ["Serbia", /\b(serbia|belgrade)\b/i],
  ["Israel", /\b(israel|tel aviv)\b/i],
  ["Turkey", /\b(turkey|t[üu]rkiye|istanbul)\b/i],
  ["United Arab Emirates", /\b(uae|united arab emirates|dubai|abu dhabi)\b/i],
  ["India", /\b(india|bangalore|bengaluru|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|chennai)\b/i],
  ["Singapore", /\bsingapore\b/i],
  ["Japan", /\b(japan|tokyo|osaka)\b/i],
  ["South Korea", /\b(south korea|korea|seoul)\b/i],
  ["China", /\b(china|beijing|shanghai|shenzhen)\b/i],
  ["Hong Kong", /\bhong kong\b/i],
  ["Taiwan", /\b(taiwan|taipei)\b/i],
  ["Philippines", /\b(philippines|manila)\b/i],
  ["Australia", /\b(australia|sydney|melbourne|brisbane|queensland)\b/i],
  ["New Zealand", /\b(new zealand|auckland)\b/i],
  ["Mexico", /\b(mexico|m[eé]xico|guadalajara)\b/i],
  ["Brazil", /\b(brazil|brasil|s[ãa]o paulo)\b/i],
  ["Argentina", /\b(argentina|buenos aires)\b/i],
  ["Colombia", /\b(colombia|bogot[aá]|medell[ií]n)\b/i],
  ["Europe (region)", /\b(emea|europe)\b/i],
  ["Latin America (region)", /\b(latam|latin america)\b/i],
  ["Asia-Pacific (region)", /\b(apac|asia[- ]pacific)\b/i],
];

export function detectCountries(text: string): string[] {
  const found: string[] = [];
  // "New Mexico" is a US state, not Mexico; "Cambridge, MA" is not the UK.
  const cleaned = text.replace(/\bnew mexico\b/gi, "NewMexicoState");
  if (US_PATTERN.test(text)) found.push(US);
  for (const [country, pattern] of OTHER) {
    if (pattern.test(cleaned)) found.push(country);
  }
  return found;
}
