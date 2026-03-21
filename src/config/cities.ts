import { CityConfig } from '../types';

export const CITIES: Record<string, CityConfig> = {
  // === US Cities (NWS primary, °F, 2°F buckets) ===
  'New York':      { name: 'New York',      icao: 'KLGA', lat: 40.7769,  lon: -73.8740,  tz: 'America/New_York',       unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'San Francisco': { name: 'San Francisco', icao: 'KSFO', lat: 37.6213,  lon: -122.3790, tz: 'America/Los_Angeles',   unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Los Angeles':   { name: 'Los Angeles',   icao: 'KLAX', lat: 33.9425,  lon: -118.4081, tz: 'America/Los_Angeles',   unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Chicago':       { name: 'Chicago',       icao: 'KORD', lat: 41.9742,  lon: -87.9073,  tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Houston':       { name: 'Houston',       icao: 'KIAH', lat: 29.9844,  lon: -95.3414,  tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Dallas':        { name: 'Dallas',        icao: 'KDFW', lat: 32.8998,  lon: -97.0403,  tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Austin':        { name: 'Austin',        icao: 'KAUS', lat: 30.1945,  lon: -97.6699,  tz: 'America/Chicago',        unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Denver':        { name: 'Denver',        icao: 'KDEN', lat: 39.8561,  lon: -104.6737, tz: 'America/Denver',         unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Atlanta':       { name: 'Atlanta',       icao: 'KATL', lat: 33.6407,  lon: -84.4277,  tz: 'America/New_York',       unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Miami':         { name: 'Miami',         icao: 'KMIA', lat: 25.7959,  lon: -80.2870,  tz: 'America/New_York',       unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },
  'Seattle':       { name: 'Seattle',       icao: 'KSEA', lat: 47.4502,  lon: -122.3088, tz: 'America/Los_Angeles',   unit: 'F', region: 'us',      primarySource: 'nws', backupSource: 'openweather' },

  // === Asia Cities (OpenWeather primary, °C) ===
  'Seoul':         { name: 'Seoul',         icao: 'RKSI', lat: 37.4602,  lon: 126.4407,  tz: 'Asia/Seoul',             unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Shanghai':      { name: 'Shanghai',      icao: 'ZSPD', lat: 31.1434,  lon: 121.8052,  tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Singapore':     { name: 'Singapore',     icao: 'WSSS', lat: 1.3502,   lon: 103.9944,  tz: 'Asia/Singapore',         unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Tokyo':         { name: 'Tokyo',         icao: 'RJTT', lat: 35.5533,  lon: 139.7811,  tz: 'Asia/Tokyo',             unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Hong Kong':     { name: 'Hong Kong',     icao: 'VHHH', lat: 22.3080,  lon: 113.9185,  tz: 'Asia/Hong_Kong',         unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Taipei':        { name: 'Taipei',        icao: 'RCTP', lat: 25.0777,  lon: 121.2325,  tz: 'Asia/Taipei',            unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Beijing':       { name: 'Beijing',       icao: 'ZBAA', lat: 40.0799,  lon: 116.6031,  tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Chongqing':     { name: 'Chongqing',     icao: 'ZUCK', lat: 29.7192,  lon: 106.6413,  tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Shenzhen':      { name: 'Shenzhen',      icao: 'ZGSZ', lat: 22.6393,  lon: 113.8107,  tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Wuhan':         { name: 'Wuhan',         icao: 'ZHHH', lat: 30.7838,  lon: 114.2081,  tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Chengdu':       { name: 'Chengdu',       icao: 'ZUUU', lat: 30.5728,  lon: 103.9422,  tz: 'Asia/Shanghai',          unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },
  'Lucknow':       { name: 'Lucknow',       icao: 'VILK', lat: 26.7606,  lon: 80.8893,   tz: 'Asia/Kolkata',           unit: 'C', region: 'asia',    primarySource: 'openweather', backupSource: 'qweather' },

  // === Europe Cities (OpenWeather primary, °C) ===
  'London':        { name: 'London',        icao: 'EGLC', lat: 51.5053,  lon: 0.0553,    tz: 'Europe/London',          unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Munich':        { name: 'Munich',        icao: 'EDDM', lat: 48.3537,  lon: 11.7750,   tz: 'Europe/Berlin',          unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Paris':         { name: 'Paris',         icao: 'LFPG', lat: 49.0097,  lon: 2.5479,    tz: 'Europe/Paris',           unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Tel Aviv':      { name: 'Tel Aviv',      icao: 'LLBG', lat: 32.0114,  lon: 34.8867,   tz: 'Asia/Jerusalem',         unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Warsaw':        { name: 'Warsaw',        icao: 'EPWA', lat: 52.1657,  lon: 20.9671,   tz: 'Europe/Warsaw',          unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Madrid':        { name: 'Madrid',        icao: 'LEMD', lat: 40.4936,  lon: -3.5668,   tz: 'Europe/Madrid',          unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Milan':         { name: 'Milan',         icao: 'LIMC', lat: 45.6306,  lon: 8.7281,    tz: 'Europe/Rome',            unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Ankara':        { name: 'Ankara',        icao: 'LTAC', lat: 40.1281,  lon: 32.9951,   tz: 'Europe/Istanbul',        unit: 'C', region: 'eu',      primarySource: 'openweather', backupSource: 'weatherapi' },

  // === Americas (non-US) ===
  'Toronto':       { name: 'Toronto',       icao: 'CYYZ', lat: 43.6772,  lon: -79.6306,  tz: 'America/Toronto',        unit: 'C', region: 'us',      primarySource: 'openweather', backupSource: 'weatherapi' },
  'Sao Paulo':     { name: 'Sao Paulo',     icao: 'SBSP', lat: -23.6261, lon: -46.6564,  tz: 'America/Sao_Paulo',      unit: 'C', region: 'latam',   primarySource: 'openweather', backupSource: 'weatherapi' },
  'Buenos Aires':  { name: 'Buenos Aires',  icao: 'SAEZ', lat: -34.8222, lon: -58.5358,  tz: 'America/Argentina/Buenos_Aires', unit: 'C', region: 'latam', primarySource: 'openweather', backupSource: 'weatherapi' },

  // === Oceania ===
  'Wellington':    { name: 'Wellington',    icao: 'NZWN', lat: -41.3272, lon: 174.8050,  tz: 'Pacific/Auckland',       unit: 'C', region: 'oceania', primarySource: 'openweather', backupSource: 'weatherapi' },
};

// Slug-to-city name mapping (Polymarket uses lowercase slug names)
const SLUG_MAP: Record<string, string> = {
  'nyc': 'New York',
  'new-york-city': 'New York',
  'san-francisco': 'San Francisco',
  'los-angeles': 'Los Angeles',
  'chicago': 'Chicago',
  'houston': 'Houston',
  'dallas': 'Dallas',
  'austin': 'Austin',
  'denver': 'Denver',
  'atlanta': 'Atlanta',
  'miami': 'Miami',
  'seattle': 'Seattle',
  'seoul': 'Seoul',
  'shanghai': 'Shanghai',
  'singapore': 'Singapore',
  'tokyo': 'Tokyo',
  'hong-kong': 'Hong Kong',
  'taipei': 'Taipei',
  'beijing': 'Beijing',
  'chongqing': 'Chongqing',
  'shenzhen': 'Shenzhen',
  'wuhan': 'Wuhan',
  'chengdu': 'Chengdu',
  'lucknow': 'Lucknow',
  'london': 'London',
  'munich': 'Munich',
  'paris': 'Paris',
  'tel-aviv': 'Tel Aviv',
  'warsaw': 'Warsaw',
  'madrid': 'Madrid',
  'milan': 'Milan',
  'ankara': 'Ankara',
  'toronto': 'Toronto',
  'sao-paulo': 'Sao Paulo',
  'buenos-aires': 'Buenos Aires',
  'wellington': 'Wellington',
};

export function getCityFromSlug(slug: string): CityConfig | null {
  const cityName = SLUG_MAP[slug];
  if (cityName && CITIES[cityName]) return CITIES[cityName];
  // Try direct match
  for (const [name, config] of Object.entries(CITIES)) {
    if (name.toLowerCase().replace(/\s+/g, '-') === slug) return config;
  }
  return null;
}

export function getSlugFromCity(cityName: string): string {
  for (const [slug, name] of Object.entries(SLUG_MAP)) {
    if (name === cityName) return slug;
  }
  return cityName.toLowerCase().replace(/\s+/g, '-');
}
