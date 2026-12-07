/**
 * Place → IANA time zone data for contact import (M4 design §3.1).
 *
 * Rules:
 * - A country with one time zone maps from its name alone (`zone`).
 * - A country with several (no `zone`) maps only through a region whose
 *   zones all keep the same time today (`regions`, value = zone), or a city
 *   (`cities`). A region spanning time zones is listed with `null`, so it is
 *   recognised but never guessed.
 * - Keys are written naturally; they are normalised when indexed.
 * - Zone names are long-standing IANA names (e.g. Europe/Kiev) so that the
 *   Apps Script runtime, which may have older time zone data, accepts them.
 */

export interface CountryTz {
  /** Display name first, then aliases. */
  names: readonly string[];
  zone?: string;
  /**
   * Multi-zone countries: the zone used when the location names only the
   * country (most of the population or the capital). Shown as "<Country>'s
   * main time zone — add a city to be exact".
   */
  mainZone?: string;
  regions?: Readonly<Record<string, string | null>>;
  cities?: Readonly<Record<string, string>>;
}

const ET = "America/New_York";
const CT = "America/Chicago";
const MT = "America/Denver";
const PT = "America/Los_Angeles";

const US: CountryTz = {
  names: ["United States", "United States of America", "USA", "US", "U.S.", "U.S.A."],
  mainZone: "America/New_York",
  regions: {
    // Single-zone states.
    "Connecticut": ET, CT: ET, "Delaware": ET, DE: ET, "District of Columbia": ET, DC: ET, "Washington DC": ET, "Washington D.C.": ET,
    "Georgia": ET, GA: ET, "Maine": ET, ME: ET, "Maryland": ET, MD: ET, "Massachusetts": ET, MA: ET, "New Hampshire": ET, NH: ET,
    "New Jersey": ET, NJ: ET, "New York": ET, NY: ET, "North Carolina": ET, NC: ET, "Ohio": ET, OH: ET, "Pennsylvania": ET, PA: ET,
    "Rhode Island": ET, RI: ET, "South Carolina": ET, SC: ET, "Vermont": ET, VT: ET, "Virginia": ET, VA: ET, "West Virginia": ET, WV: ET,
    "Alabama": CT, AL: CT, "Arkansas": CT, AR: CT, "Illinois": CT, IL: CT, "Iowa": CT, IA: CT, "Louisiana": CT, LA: CT,
    "Minnesota": CT, MN: CT, "Mississippi": CT, MS: CT, "Missouri": CT, MO: CT, "Oklahoma": CT, OK: CT, "Wisconsin": CT, WI: CT,
    "Colorado": MT, CO: MT, "Montana": MT, MT: MT, "New Mexico": MT, NM: MT, "Utah": MT, UT: MT, "Wyoming": MT, WY: MT,
    "California": PT, CA: PT, "Nevada": PT, NV: PT, "Washington State": PT, WA: PT,
    "Hawaii": "Pacific/Honolulu", HI: "Pacific/Honolulu",
    // Recognised but spanning time zones: need a city.
    "Washington": null, "Florida": null, FL: null, "Indiana": null, IN: null, "Kentucky": null, KY: null, "Michigan": null, MI: null,
    "Tennessee": null, TN: null, "Texas": null, TX: null, "Kansas": null, KS: null, "Nebraska": null, NE: null,
    "North Dakota": null, ND: null, "South Dakota": null, SD: null, "Oregon": null, OR: null, "Idaho": null, ID: null,
    "Arizona": null, AZ: null, "Alaska": null, AK: null,
  },
  cities: {
    // Eastern
    "New York": ET, "New York City": ET, NYC: ET, "Manhattan": ET, "Brooklyn": ET, "Queens": ET, "Bronx": ET, "Staten Island": ET,
    "Boston": ET, "Cambridge MA": ET, "Philadelphia": ET, "Pittsburgh": ET, "Baltimore": ET, "Washington DC": ET,
    "Atlanta": ET, "Charlotte": ET, "Raleigh": ET, "Durham": ET, "Research Triangle": ET, "Richmond": ET,
    "Cleveland": ET, "Columbus": ET, "Cincinnati": ET, "Newark": ET, "Jersey City": ET, "Hoboken": ET, "Princeton": ET,
    "Stamford": ET, "Greenwich": ET, "Hartford": ET, "New Haven": ET, "Providence": ET, "Burlington": ET, "Buffalo": ET, "Rochester": ET,
    "Miami": ET, "Orlando": ET, "Tampa": ET, "Jacksonville": ET, "Fort Lauderdale": ET, "Boca Raton": ET, "West Palm Beach": ET,
    "Tallahassee": ET, "Naples": ET, "Sarasota": ET, "St Petersburg FL": ET,
    "Detroit": "America/Detroit", "Ann Arbor": "America/Detroit", "Grand Rapids": "America/Detroit", "Lansing": "America/Detroit",
    "Indianapolis": "America/Indiana/Indianapolis", "Fort Wayne": "America/Indiana/Indianapolis", "Carmel": "America/Indiana/Indianapolis",
    "South Bend": "America/Indiana/Indianapolis", "Bloomington IN": "America/Indiana/Indianapolis",
    "Louisville": "America/Kentucky/Louisville", "Lexington": ET, "Knoxville": ET, "Chattanooga": ET,
    // Central
    "Chicago": CT, "Houston": CT, "Dallas": CT, "Austin": CT, "San Antonio": CT, "Fort Worth": CT, "Plano": CT, "Irving": CT,
    "Frisco": CT, "Round Rock": CT, "The Woodlands": CT, "Dallas-Fort Worth": CT, "DFW": CT, "Corpus Christi": CT,
    "Nashville": CT, "Memphis": CT, "Minneapolis": CT, "St Paul": CT, "Milwaukee": CT, "Madison": CT, "St Louis": CT,
    "Kansas City": CT, "Wichita": CT, "Overland Park": CT, "Omaha": CT, "Lincoln": CT, "Des Moines": CT, "New Orleans": CT,
    "Oklahoma City": CT, "Tulsa": CT, "Little Rock": CT, "Fargo": CT, "Bismarck": CT, "Sioux Falls": CT, "Pensacola": CT,
    "Evansville": CT, "Bowling Green": CT,
    // Mountain
    "Denver": MT, "Boulder": MT, "Colorado Springs": MT, "Salt Lake City": MT, "Albuquerque": MT, "Santa Fe": MT,
    "El Paso": MT, "Rapid City": MT, "Boise": "America/Boise",
    "Phoenix": "America/Phoenix", "Scottsdale": "America/Phoenix", "Tempe": "America/Phoenix", "Mesa": "America/Phoenix",
    "Chandler": "America/Phoenix", "Tucson": "America/Phoenix",
    // Pacific
    "Los Angeles": PT, "San Francisco": PT, "SF": PT, "San Francisco Bay": PT, "Bay": PT, "Silicon Valley": PT, "San Jose": PT,
    "Palo Alto": PT, "Mountain View": PT, "Menlo Park": PT, "Sunnyvale": PT, "Santa Clara": PT, "Cupertino": PT, "Redwood City": PT,
    "Oakland": PT, "Berkeley": PT, "San Mateo": PT, "Santa Monica": PT, "Irvine": PT, "San Diego": PT, "Sacramento": PT,
    "Seattle": PT, "Bellevue": PT, "Redmond": PT, "Tacoma": PT, "Spokane": PT, "Las Vegas": PT, "Reno": PT,
    "Portland OR": PT, "Eugene": PT, "Bend": PT,
    "Anchorage": "America/Anchorage", "Juneau": "America/Anchorage", "Fairbanks": "America/Anchorage",
    "Honolulu": "Pacific/Honolulu",
  },
};

const CANADA: CountryTz = {
  names: ["Canada"],
  mainZone: "America/Toronto",
  regions: {
    "Alberta": "America/Edmonton", AB: "America/Edmonton", "Manitoba": "America/Winnipeg", MB: "America/Winnipeg",
    "New Brunswick": "America/Moncton", NB: "America/Moncton", "Nova Scotia": "America/Halifax", NS: "America/Halifax",
    "Prince Edward Island": "America/Halifax", PE: "America/Halifax", PEI: "America/Halifax",
    "Yukon": "America/Whitehorse", YT: "America/Whitehorse", "Northwest Territories": "America/Yellowknife", NT: "America/Yellowknife",
    "British Columbia": null, BC: null, "Ontario": null, ON: null, "Quebec": null, QC: null,
    "Saskatchewan": null, SK: null, "Newfoundland and Labrador": null, NL: null, "Nunavut": null, NU: null,
  },
  cities: {
    "Toronto": "America/Toronto", "Ottawa": "America/Toronto", "Mississauga": "America/Toronto", "Hamilton": "America/Toronto",
    "Waterloo": "America/Toronto", "Kitchener": "America/Toronto", "Markham": "America/Toronto", "Thunder Bay": "America/Toronto",
    "Montreal": "America/Toronto", "Quebec City": "America/Toronto", "Laval": "America/Toronto", "Gatineau": "America/Toronto",
    "Vancouver": "America/Vancouver", "Victoria": "America/Vancouver", "Surrey": "America/Vancouver", "Burnaby": "America/Vancouver",
    "Kelowna": "America/Vancouver", "Calgary": "America/Edmonton", "Edmonton": "America/Edmonton", "Winnipeg": "America/Winnipeg",
    "Regina": "America/Regina", "Saskatoon": "America/Regina", "Halifax": "America/Halifax", "St Johns NL": "America/St_Johns",
    "Moncton": "America/Moncton", "Fredericton": "America/Moncton", "Yellowknife": "America/Yellowknife",
    "Whitehorse": "America/Whitehorse", "Iqaluit": "America/Iqaluit",
  },
};

const AUSTRALIA: CountryTz = {
  names: ["Australia"],
  mainZone: "Australia/Sydney",
  regions: {
    "Victoria": "Australia/Melbourne", VIC: "Australia/Melbourne", "Queensland": "Australia/Brisbane", QLD: "Australia/Brisbane",
    "South Australia": "Australia/Adelaide", SA: "Australia/Adelaide", "Tasmania": "Australia/Hobart", TAS: "Australia/Hobart",
    "Northern Territory": "Australia/Darwin", NT: "Australia/Darwin", "Australian Capital Territory": "Australia/Sydney", ACT: "Australia/Sydney",
    "New South Wales": null, NSW: null, "Western Australia": null, WA: null,
  },
  cities: {
    "Sydney": "Australia/Sydney", "Newcastle NSW": "Australia/Sydney", "Wollongong": "Australia/Sydney", "Canberra": "Australia/Sydney",
    "Melbourne": "Australia/Melbourne", "Geelong": "Australia/Melbourne", "Brisbane": "Australia/Brisbane",
    "Gold Coast": "Australia/Brisbane", "Sunshine Coast": "Australia/Brisbane", "Perth": "Australia/Perth", "Fremantle": "Australia/Perth",
    "Adelaide": "Australia/Adelaide", "Hobart": "Australia/Hobart", "Darwin": "Australia/Darwin", "Broken Hill": "Australia/Broken_Hill",
  },
};

const BRAZIL: CountryTz = {
  names: ["Brazil", "Brasil"],
  mainZone: "America/Sao_Paulo",
  regions: {
    "Sao Paulo": "America/Sao_Paulo", SP: "America/Sao_Paulo", "Rio de Janeiro": "America/Sao_Paulo", RJ: "America/Sao_Paulo",
    "Minas Gerais": "America/Sao_Paulo", MG: "America/Sao_Paulo", "Espirito Santo": "America/Sao_Paulo", ES: "America/Sao_Paulo",
    "Parana": "America/Sao_Paulo", PR: "America/Sao_Paulo", "Santa Catarina": "America/Sao_Paulo", SC: "America/Sao_Paulo",
    "Rio Grande do Sul": "America/Sao_Paulo", RS: "America/Sao_Paulo", "Goias": "America/Sao_Paulo", GO: "America/Sao_Paulo",
    "Distrito Federal": "America/Sao_Paulo", DF: "America/Sao_Paulo", "Bahia": "America/Bahia", BA: "America/Bahia",
    "Sergipe": "America/Maceio", SE: "America/Maceio", "Alagoas": "America/Maceio", AL: "America/Maceio",
    "Paraiba": "America/Fortaleza", PB: "America/Fortaleza", "Rio Grande do Norte": "America/Fortaleza", RN: "America/Fortaleza",
    "Ceara": "America/Fortaleza", CE: "America/Fortaleza", "Piaui": "America/Fortaleza", PI: "America/Fortaleza",
    "Maranhao": "America/Fortaleza", MA: "America/Fortaleza", "Tocantins": "America/Araguaina", TO: "America/Araguaina",
    "Para": "America/Belem", PA: "America/Belem", "Amapa": "America/Belem", AP: "America/Belem",
    "Roraima": "America/Boa_Vista", RR: "America/Boa_Vista", "Rondonia": "America/Porto_Velho", RO: "America/Porto_Velho",
    "Acre": "America/Rio_Branco", AC: "America/Rio_Branco", "Mato Grosso": "America/Cuiaba", MT: "America/Cuiaba",
    "Mato Grosso do Sul": "America/Campo_Grande", MS: "America/Campo_Grande",
    "Pernambuco": null, PE: null, "Amazonas": null, AM: null,
  },
  cities: {
    "Sao Paulo": "America/Sao_Paulo", "Rio de Janeiro": "America/Sao_Paulo", "Rio": "America/Sao_Paulo", "Belo Horizonte": "America/Sao_Paulo",
    "Brasilia": "America/Sao_Paulo", "Curitiba": "America/Sao_Paulo", "Porto Alegre": "America/Sao_Paulo", "Florianopolis": "America/Sao_Paulo",
    "Campinas": "America/Sao_Paulo", "Salvador": "America/Bahia", "Recife": "America/Recife", "Fortaleza": "America/Fortaleza",
    "Manaus": "America/Manaus", "Belem": "America/Belem",
  },
};

const MEXICO: CountryTz = {
  names: ["Mexico"],
  mainZone: "America/Mexico_City",
  regions: {
    "Ciudad de Mexico": "America/Mexico_City", CDMX: "America/Mexico_City", "Mexico City": "America/Mexico_City",
    "Jalisco": "America/Mexico_City", "Aguascalientes": "America/Mexico_City", "Chiapas": "America/Mexico_City",
    "Colima": "America/Mexico_City", "Durango": "America/Mexico_City", "Guanajuato": "America/Mexico_City", "Guerrero": "America/Mexico_City",
    "Hidalgo": "America/Mexico_City", "Estado de Mexico": "America/Mexico_City", "Michoacan": "America/Mexico_City",
    "Morelos": "America/Mexico_City", "Oaxaca": "America/Mexico_City", "Puebla": "America/Mexico_City", "Queretaro": "America/Mexico_City",
    "San Luis Potosi": "America/Mexico_City", "Tabasco": "America/Mexico_City", "Tlaxcala": "America/Mexico_City",
    "Veracruz": "America/Mexico_City", "Zacatecas": "America/Mexico_City", "Campeche": "America/Merida", "Yucatan": "America/Merida",
    "Quintana Roo": "America/Cancun", "Baja California": "America/Tijuana", "Baja California Sur": "America/Mazatlan",
    "Sinaloa": "America/Mazatlan", "Sonora": "America/Hermosillo",
    "Chihuahua": null, "Coahuila": null, "Nuevo Leon": null, "Tamaulipas": null, "Nayarit": null,
  },
  cities: {
    "Mexico City": "America/Mexico_City", "CDMX": "America/Mexico_City", "Guadalajara": "America/Mexico_City", "Puebla": "America/Mexico_City",
    "Queretaro": "America/Mexico_City", "Leon": "America/Mexico_City", "Monterrey": "America/Monterrey", "Saltillo": "America/Monterrey",
    "Tijuana": "America/Tijuana", "Mexicali": "America/Tijuana", "Cancun": "America/Cancun", "Playa del Carmen": "America/Cancun",
    "Merida": "America/Merida", "Hermosillo": "America/Hermosillo", "Mazatlan": "America/Mazatlan", "Culiacan": "America/Mazatlan",
    "Ciudad Juarez": MT, "Chihuahua City": "America/Chihuahua",
  },
};

const RUSSIA: CountryTz = {
  names: ["Russia", "Russian Federation"],
  mainZone: "Europe/Moscow",
  regions: { "Moscow Oblast": "Europe/Moscow", "Leningrad Oblast": "Europe/Moscow" },
  cities: {
    "Moscow": "Europe/Moscow", "St Petersburg Russia": "Europe/Moscow", "Saint Petersburg": "Europe/Moscow", "Kazan": "Europe/Moscow",
    "Nizhny Novgorod": "Europe/Moscow", "Sochi": "Europe/Moscow", "Krasnodar": "Europe/Moscow", "Rostov-on-Don": "Europe/Moscow",
    "Voronezh": "Europe/Moscow", "Kaliningrad": "Europe/Kaliningrad", "Samara": "Europe/Samara", "Yekaterinburg": "Asia/Yekaterinburg",
    "Chelyabinsk": "Asia/Yekaterinburg", "Perm": "Asia/Yekaterinburg", "Ufa": "Asia/Yekaterinburg", "Omsk": "Asia/Omsk",
    "Novosibirsk": "Asia/Novosibirsk", "Krasnoyarsk": "Asia/Krasnoyarsk", "Irkutsk": "Asia/Irkutsk", "Vladivostok": "Asia/Vladivostok",
  },
};

const INDONESIA: CountryTz = {
  names: ["Indonesia"],
  mainZone: "Asia/Jakarta",
  regions: {
    "Jakarta": "Asia/Jakarta", "DKI Jakarta": "Asia/Jakarta", "West Java": "Asia/Jakarta", "Central Java": "Asia/Jakarta",
    "East Java": "Asia/Jakarta", "Banten": "Asia/Jakarta", "Yogyakarta": "Asia/Jakarta", "North Sumatra": "Asia/Jakarta",
    "Bali": "Asia/Makassar", "South Sulawesi": "Asia/Makassar", "East Kalimantan": "Asia/Makassar", "Papua": "Asia/Jayapura",
  },
  cities: {
    "Jakarta": "Asia/Jakarta", "Surabaya": "Asia/Jakarta", "Bandung": "Asia/Jakarta", "Medan": "Asia/Jakarta", "Semarang": "Asia/Jakarta",
    "Yogyakarta": "Asia/Jakarta", "Tangerang": "Asia/Jakarta", "Bekasi": "Asia/Jakarta", "Denpasar": "Asia/Makassar",
    "Makassar": "Asia/Makassar", "Balikpapan": "Asia/Makassar", "Manado": "Asia/Makassar", "Jayapura": "Asia/Jayapura",
  },
};

/** Countries with outlying islands in another zone: cities only. */
const SPAIN: CountryTz = {
  names: ["Spain", "Espana"],
  mainZone: "Europe/Madrid",
  regions: { "Canary Islands": "Atlantic/Canary", "Catalonia": "Europe/Madrid", "Community of Madrid": "Europe/Madrid", "Andalusia": "Europe/Madrid" },
  cities: {
    "Madrid": "Europe/Madrid", "Barcelona": "Europe/Madrid", "Valencia": "Europe/Madrid", "Seville": "Europe/Madrid", "Sevilla": "Europe/Madrid",
    "Bilbao": "Europe/Madrid", "Malaga": "Europe/Madrid", "Zaragoza": "Europe/Madrid", "Palma": "Europe/Madrid", "Alicante": "Europe/Madrid",
    "Las Palmas": "Atlantic/Canary", "Santa Cruz de Tenerife": "Atlantic/Canary", "Tenerife": "Atlantic/Canary", "Gran Canaria": "Atlantic/Canary",
  },
};
const PORTUGAL: CountryTz = {
  names: ["Portugal"],
  mainZone: "Europe/Lisbon",
  regions: { "Azores": "Atlantic/Azores", "Madeira": "Atlantic/Madeira" },
  cities: {
    "Lisbon": "Europe/Lisbon", "Lisboa": "Europe/Lisbon", "Porto": "Europe/Lisbon", "Braga": "Europe/Lisbon", "Coimbra": "Europe/Lisbon",
    "Faro": "Europe/Lisbon", "Funchal": "Atlantic/Madeira", "Ponta Delgada": "Atlantic/Azores",
  },
};
const CHILE: CountryTz = {
  names: ["Chile"],
  mainZone: "America/Santiago",
  cities: { "Santiago": "America/Santiago", "Valparaiso": "America/Santiago", "Vina del Mar": "America/Santiago", "Concepcion": "America/Santiago", "Punta Arenas": "America/Punta_Arenas" },
};
const ECUADOR: CountryTz = {
  names: ["Ecuador"],
  mainZone: "America/Guayaquil",
  cities: { "Quito": "America/Guayaquil", "Guayaquil": "America/Guayaquil", "Cuenca": "America/Guayaquil" },
};
const NEW_ZEALAND: CountryTz = {
  names: ["New Zealand", "NZ", "Aotearoa"],
  mainZone: "Pacific/Auckland",
  cities: {
    "Auckland": "Pacific/Auckland", "Wellington": "Pacific/Auckland", "Christchurch": "Pacific/Auckland", "Hamilton NZ": "Pacific/Auckland",
    "Tauranga": "Pacific/Auckland", "Dunedin": "Pacific/Auckland", "Queenstown": "Pacific/Auckland",
  },
};
const DR_CONGO: CountryTz = {
  names: ["Democratic Republic of the Congo", "DR Congo", "DRC", "Congo-Kinshasa"],
  mainZone: "Africa/Kinshasa",
  cities: { "Kinshasa": "Africa/Kinshasa", "Lubumbashi": "Africa/Lubumbashi" },
};
const MONGOLIA: CountryTz = { names: ["Mongolia"], mainZone: "Asia/Ulaanbaatar", cities: { "Ulaanbaatar": "Asia/Ulaanbaatar", "Ulan Bator": "Asia/Ulaanbaatar" } };

/** Single-zone countries: [names, zone, notable cities]. */
type SingleCountry = [names: readonly string[], zone: string, cities?: readonly string[]];
const SINGLE: readonly SingleCountry[] = [
  [["United Kingdom", "UK", "U.K.", "GB", "Great Britain", "Britain", "England", "Scotland", "Wales", "Northern Ireland"], "Europe/London",
    ["London", "Manchester", "Edinburgh", "Glasgow", "Bristol", "Leeds", "Liverpool", "Oxford", "Cambridge UK", "Belfast", "Cardiff", "Reading", "Brighton"]],
  [["Ireland", "Republic of Ireland"], "Europe/Dublin", ["Dublin", "Cork", "Galway", "Limerick"]],
  [["Germany", "Deutschland"], "Europe/Berlin", ["Berlin", "Munich", "Munchen", "Hamburg", "Frankfurt", "Frankfurt am Main", "Cologne", "Koln", "Stuttgart", "Dusseldorf", "Leipzig", "Dresden", "Hannover", "Nuremberg"]],
  [["France"], "Europe/Paris", ["Paris", "Lyon", "Marseille", "Toulouse", "Nice", "Nantes", "Bordeaux", "Lille", "Strasbourg", "Montpellier"]],
  [["Netherlands", "The Netherlands", "Holland", "Nederland"], "Europe/Amsterdam", ["Amsterdam", "Rotterdam", "The Hague", "Den Haag", "Utrecht", "Eindhoven"]],
  [["Belgium"], "Europe/Brussels", ["Brussels", "Antwerp", "Ghent", "Leuven"]],
  [["Luxembourg"], "Europe/Luxembourg"],
  [["Switzerland", "Schweiz", "Suisse"], "Europe/Zurich", ["Zurich", "Geneva", "Basel", "Lausanne", "Bern", "Zug", "Lugano"]],
  [["Austria", "Osterreich"], "Europe/Vienna", ["Vienna", "Wien", "Graz", "Salzburg", "Linz", "Innsbruck"]],
  [["Italy", "Italia"], "Europe/Rome", ["Rome", "Roma", "Milan", "Milano", "Turin", "Torino", "Florence", "Bologna", "Venice"]],
  [["Denmark"], "Europe/Copenhagen", ["Copenhagen", "Aarhus"]],
  [["Sweden"], "Europe/Stockholm", ["Stockholm", "Gothenburg", "Malmo", "Uppsala"]],
  [["Norway"], "Europe/Oslo", ["Oslo", "Bergen", "Trondheim", "Stavanger"]],
  [["Finland"], "Europe/Helsinki", ["Helsinki", "Espoo", "Tampere"]],
  [["Iceland"], "Atlantic/Reykjavik", ["Reykjavik"]],
  [["Poland"], "Europe/Warsaw", ["Warsaw", "Krakow", "Wroclaw", "Gdansk", "Poznan"]],
  [["Czech Republic", "Czechia"], "Europe/Prague", ["Prague", "Brno"]],
  [["Slovakia"], "Europe/Bratislava", ["Bratislava"]],
  [["Hungary"], "Europe/Budapest", ["Budapest"]],
  [["Romania"], "Europe/Bucharest", ["Bucharest", "Cluj-Napoca", "Cluj"]],
  [["Bulgaria"], "Europe/Sofia", ["Sofia"]],
  [["Greece"], "Europe/Athens", ["Athens", "Thessaloniki"]],
  [["Turkey", "Turkiye"], "Europe/Istanbul", ["Istanbul", "Ankara", "Izmir"]],
  [["Ukraine"], "Europe/Kiev", ["Kyiv", "Kiev", "Lviv", "Kharkiv", "Odesa", "Odessa", "Dnipro"]],
  [["Estonia"], "Europe/Tallinn", ["Tallinn", "Tartu"]],
  [["Latvia"], "Europe/Riga", ["Riga"]],
  [["Lithuania"], "Europe/Vilnius", ["Vilnius", "Kaunas"]],
  [["Belarus"], "Europe/Minsk", ["Minsk"]],
  [["Moldova"], "Europe/Chisinau", ["Chisinau"]],
  [["Serbia"], "Europe/Belgrade", ["Belgrade", "Novi Sad"]],
  [["Croatia"], "Europe/Zagreb", ["Zagreb", "Split"]],
  [["Slovenia"], "Europe/Ljubljana", ["Ljubljana"]],
  [["Bosnia and Herzegovina", "Bosnia"], "Europe/Sarajevo", ["Sarajevo"]],
  [["Montenegro"], "Europe/Podgorica", ["Podgorica"]],
  [["North Macedonia", "Macedonia"], "Europe/Skopje", ["Skopje"]],
  [["Albania"], "Europe/Tirane", ["Tirana"]],
  [["Malta"], "Europe/Malta", ["Valletta"]],
  [["Cyprus"], "Asia/Nicosia", ["Nicosia", "Limassol", "Larnaca"]],
  [["Monaco"], "Europe/Monaco"],
  [["Andorra"], "Europe/Andorra"],
  [["Liechtenstein"], "Europe/Vaduz"],
  [["San Marino"], "Europe/San_Marino"],
  // "Georgia" is also a US state: alone it is ambiguous (see AMBIGUOUS_ALONE).
  [["Georgia", "Sakartvelo"], "Asia/Tbilisi", ["Tbilisi", "Batumi"]],
  [["Armenia"], "Asia/Yerevan", ["Yerevan"]],
  [["Azerbaijan"], "Asia/Baku", ["Baku"]],
  [["Kazakhstan"], "Asia/Almaty", ["Almaty", "Astana", "Nur-Sultan"]],
  [["Uzbekistan"], "Asia/Tashkent", ["Tashkent", "Samarkand"]],
  [["Kyrgyzstan"], "Asia/Bishkek", ["Bishkek"]],
  [["Tajikistan"], "Asia/Dushanbe", ["Dushanbe"]],
  [["Turkmenistan"], "Asia/Ashgabat", ["Ashgabat"]],
  [["Israel"], "Asia/Jerusalem", ["Tel Aviv", "Tel Aviv-Yafo", "Jerusalem", "Haifa", "Herzliya", "Ramat Gan"]],
  [["United Arab Emirates", "UAE", "U.A.E."], "Asia/Dubai", ["Dubai", "Abu Dhabi", "Sharjah"]],
  [["Saudi Arabia", "KSA"], "Asia/Riyadh", ["Riyadh", "Jeddah", "Dammam"]],
  [["Qatar"], "Asia/Qatar", ["Doha"]],
  [["Bahrain"], "Asia/Bahrain", ["Manama"]],
  [["Kuwait"], "Asia/Kuwait", ["Kuwait City"]],
  [["Oman"], "Asia/Muscat", ["Muscat"]],
  [["Jordan"], "Asia/Amman", ["Amman"]],
  [["Lebanon"], "Asia/Beirut", ["Beirut"]],
  [["Iraq"], "Asia/Baghdad", ["Baghdad", "Erbil"]],
  [["Iran"], "Asia/Tehran", ["Tehran"]],
  [["Syria"], "Asia/Damascus", ["Damascus"]],
  [["Yemen"], "Asia/Aden"],
  [["Afghanistan"], "Asia/Kabul", ["Kabul"]],
  [["Pakistan"], "Asia/Karachi", ["Karachi", "Lahore", "Islamabad", "Rawalpindi"]],
  [["India"], "Asia/Kolkata", ["Mumbai", "Bombay", "Delhi", "New Delhi", "Bangalore", "Bengaluru", "Chennai", "Pune", "Kolkata", "Gurgaon", "Gurugram", "Noida", "Ahmedabad", "Jaipur", "Kochi"]],
  [["Bangladesh"], "Asia/Dhaka", ["Dhaka", "Chittagong"]],
  [["Sri Lanka"], "Asia/Colombo", ["Colombo"]],
  [["Nepal"], "Asia/Kathmandu", ["Kathmandu"]],
  [["Bhutan"], "Asia/Thimphu"],
  [["Maldives"], "Indian/Maldives"],
  [["Myanmar", "Burma"], "Asia/Yangon", ["Yangon"]],
  [["Thailand"], "Asia/Bangkok", ["Bangkok", "Chiang Mai", "Phuket"]],
  [["Vietnam", "Viet Nam"], "Asia/Ho_Chi_Minh", ["Ho Chi Minh City", "Saigon", "Hanoi", "Da Nang"]],
  [["Cambodia"], "Asia/Phnom_Penh", ["Phnom Penh"]],
  [["Laos"], "Asia/Vientiane", ["Vientiane"]],
  [["Malaysia"], "Asia/Kuala_Lumpur", ["Kuala Lumpur", "Penang", "Johor Bahru", "Kuching", "Kota Kinabalu", "Petaling Jaya", "Cyberjaya"]],
  [["Singapore"], "Asia/Singapore", ["Singapore"]],
  [["Brunei"], "Asia/Brunei"],
  [["Philippines"], "Asia/Manila", ["Manila", "Makati", "Cebu", "Taguig", "Quezon City"]],
  [["China", "People's Republic of China", "PRC"], "Asia/Shanghai", ["Beijing", "Shanghai", "Shenzhen", "Guangzhou", "Hangzhou", "Chengdu", "Nanjing", "Wuhan", "Suzhou", "Xi'an"]],
  [["Hong Kong", "Hong Kong SAR"], "Asia/Hong_Kong", ["Hong Kong"]],
  [["Macau", "Macao"], "Asia/Macau"],
  [["Taiwan"], "Asia/Taipei", ["Taipei", "Hsinchu", "Taichung", "Kaohsiung"]],
  [["South Korea", "Korea", "Republic of Korea"], "Asia/Seoul", ["Seoul", "Busan", "Incheon", "Pangyo"]],
  [["Japan"], "Asia/Tokyo", ["Tokyo", "Osaka", "Kyoto", "Yokohama", "Nagoya", "Fukuoka", "Sapporo"]],
  [["Timor-Leste", "East Timor"], "Asia/Dili"],
  [["Papua New Guinea"], "Pacific/Port_Moresby", ["Port Moresby"]],
  [["Fiji"], "Pacific/Fiji", ["Suva"]],
  [["Samoa"], "Pacific/Apia"],
  [["Tonga"], "Pacific/Tongatapu"],
  [["Vanuatu"], "Pacific/Efate"],
  [["Solomon Islands"], "Pacific/Guadalcanal"],
  [["Egypt"], "Africa/Cairo", ["Cairo", "Alexandria"]],
  [["Morocco"], "Africa/Casablanca", ["Casablanca", "Rabat", "Marrakesh", "Marrakech"]],
  [["Algeria"], "Africa/Algiers", ["Algiers"]],
  [["Tunisia"], "Africa/Tunis", ["Tunis"]],
  [["Libya"], "Africa/Tripoli"],
  [["Nigeria"], "Africa/Lagos", ["Lagos", "Abuja"]],
  [["Ghana"], "Africa/Accra", ["Accra"]],
  [["Kenya"], "Africa/Nairobi", ["Nairobi", "Mombasa"]],
  [["Ethiopia"], "Africa/Addis_Ababa", ["Addis Ababa"]],
  [["Tanzania"], "Africa/Dar_es_Salaam", ["Dar es Salaam"]],
  [["Uganda"], "Africa/Kampala", ["Kampala"]],
  [["Rwanda"], "Africa/Kigali", ["Kigali"]],
  [["South Africa"], "Africa/Johannesburg", ["Johannesburg", "Cape Town", "Durban", "Pretoria", "Sandton", "Stellenbosch"]],
  [["Senegal"], "Africa/Dakar", ["Dakar"]],
  [["Cote d'Ivoire", "Ivory Coast"], "Africa/Abidjan", ["Abidjan"]],
  [["Cameroon"], "Africa/Douala", ["Douala", "Yaounde"]],
  [["Angola"], "Africa/Luanda", ["Luanda"]],
  [["Zambia"], "Africa/Lusaka", ["Lusaka"]],
  [["Zimbabwe"], "Africa/Harare", ["Harare"]],
  [["Mozambique"], "Africa/Maputo", ["Maputo"]],
  [["Botswana"], "Africa/Gaborone", ["Gaborone"]],
  [["Namibia"], "Africa/Windhoek", ["Windhoek"]],
  [["Mauritius"], "Indian/Mauritius", ["Port Louis"]],
  [["Madagascar"], "Indian/Antananarivo"],
  [["Sudan"], "Africa/Khartoum"],
  [["Argentina"], "America/Argentina/Buenos_Aires", ["Buenos Aires", "Cordoba", "Rosario", "Mendoza"]],
  [["Colombia"], "America/Bogota", ["Bogota", "Medellin", "Cali", "Barranquilla"]],
  [["Peru"], "America/Lima", ["Lima"]],
  [["Venezuela"], "America/Caracas", ["Caracas"]],
  [["Uruguay"], "America/Montevideo", ["Montevideo"]],
  [["Paraguay"], "America/Asuncion", ["Asuncion"]],
  [["Bolivia"], "America/La_Paz", ["La Paz", "Santa Cruz de la Sierra"]],
  [["Costa Rica"], "America/Costa_Rica", ["San Jose CR"]],
  [["Panama"], "America/Panama", ["Panama City"]],
  [["Guatemala"], "America/Guatemala", ["Guatemala City"]],
  [["El Salvador"], "America/El_Salvador", ["San Salvador"]],
  [["Honduras"], "America/Tegucigalpa"],
  [["Nicaragua"], "America/Managua"],
  [["Belize"], "America/Belize"],
  [["Dominican Republic"], "America/Santo_Domingo", ["Santo Domingo"]],
  [["Puerto Rico"], "America/Puerto_Rico", ["San Juan"]],
  [["Jamaica"], "America/Jamaica", ["Kingston"]],
  [["Cuba"], "America/Havana", ["Havana"]],
  [["Haiti"], "America/Port-au-Prince"],
  [["Bahamas", "The Bahamas"], "America/Nassau", ["Nassau"]],
  [["Barbados"], "America/Barbados"],
  [["Trinidad and Tobago"], "America/Port_of_Spain"],
];

function single([names, zone, cities = []]: (typeof SINGLE)[number]): CountryTz {
  return { names, zone, cities: Object.fromEntries(cities.map((c) => [c, zone])) };
}

export const COUNTRIES: readonly CountryTz[] = [
  US, CANADA, AUSTRALIA, BRAZIL, MEXICO, RUSSIA, INDONESIA, SPAIN, PORTUGAL, CHILE, ECUADOR, NEW_ZEALAND, DR_CONGO, MONGOLIA,
  ...SINGLE.map(single),
];

/** Shown first in the list-default picker (M4 design §3.2). */
export const COMMON_ZONES: readonly { zone: string; label: string }[] = [
  { zone: "America/New_York", label: "US Eastern (New York)" },
  { zone: "America/Chicago", label: "US Central (Chicago)" },
  { zone: "America/Denver", label: "US Mountain (Denver)" },
  { zone: "America/Phoenix", label: "US Mountain, no daylight saving (Phoenix)" },
  { zone: "America/Los_Angeles", label: "US Pacific (Los Angeles)" },
  { zone: "Europe/London", label: "London" },
  { zone: "Europe/Berlin", label: "Berlin" },
  { zone: "Europe/Paris", label: "Paris" },
  { zone: "Australia/Sydney", label: "Sydney" },
  { zone: "Australia/Melbourne", label: "Melbourne" },
  { zone: "Australia/Perth", label: "Perth" },
  { zone: "Asia/Singapore", label: "Singapore" },
];

/**
 * Place names that mean different places with different times. Alone (or
 * with nothing that settles them) they are never resolved.
 */
export const AMBIGUOUS_ALONE: readonly string[] = [
  "Georgia", "Washington", "Victoria", "Hamilton", "Richmond", "Columbus", "Lexington", "Burlington", "Rochester", "Naples",
  "Madison", "Lincoln", "Durham", "Reading", "Birmingham", "Cambridge", "Newcastle", "Portland", "Salem", "Arlington",
  "Aurora", "Springfield", "Kingston", "San Juan", "La Paz", "Santiago", "Leon", "Cordoba", "Valencia", "San Jose", "Surrey",
  "Carmel", "Laval", "Mesa", "Bay", "St Petersburg", "Bloomington", "Rio", "Split", "Cork", "Bend",
];
