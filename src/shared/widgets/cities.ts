// Cities for the clock widgets: label, IANA time zone, and coordinates (for day/night). A bundled list,
// so no network is needed to pick one.
export interface City {
  id: string
  label: string
  tz: string
  lat: number
  lon: number
}

export const CITIES: City[] = [
  { id: 'honolulu', label: 'Honolulu', tz: 'Pacific/Honolulu', lat: 21.31, lon: -157.86 },
  { id: 'anchorage', label: 'Anchorage', tz: 'America/Anchorage', lat: 61.22, lon: -149.9 },
  { id: 'los-angeles', label: 'Los Angeles', tz: 'America/Los_Angeles', lat: 34.05, lon: -118.24 },
  { id: 'vancouver', label: 'Vancouver', tz: 'America/Vancouver', lat: 49.28, lon: -123.12 },
  { id: 'denver', label: 'Denver', tz: 'America/Denver', lat: 39.74, lon: -104.99 },
  { id: 'phoenix', label: 'Phoenix', tz: 'America/Phoenix', lat: 33.45, lon: -112.07 },
  { id: 'chicago', label: 'Chicago', tz: 'America/Chicago', lat: 41.88, lon: -87.63 },
  { id: 'mexico-city', label: 'Mexico City', tz: 'America/Mexico_City', lat: 19.43, lon: -99.13 },
  { id: 'new-york', label: 'New York', tz: 'America/New_York', lat: 40.71, lon: -74.01 },
  { id: 'toronto', label: 'Toronto', tz: 'America/Toronto', lat: 43.65, lon: -79.38 },
  { id: 'bogota', label: 'Bogotá', tz: 'America/Bogota', lat: 4.71, lon: -74.07 },
  { id: 'lima', label: 'Lima', tz: 'America/Lima', lat: -12.05, lon: -77.04 },
  { id: 'santiago', label: 'Santiago', tz: 'America/Santiago', lat: -33.45, lon: -70.67 },
  { id: 'buenos-aires', label: 'Buenos Aires', tz: 'America/Argentina/Buenos_Aires', lat: -34.6, lon: -58.38 },
  { id: 'sao-paulo', label: 'São Paulo', tz: 'America/Sao_Paulo', lat: -23.55, lon: -46.63 },
  { id: 'reykjavik', label: 'Reykjavík', tz: 'Atlantic/Reykjavik', lat: 64.15, lon: -21.94 },
  { id: 'london', label: 'London', tz: 'Europe/London', lat: 51.51, lon: -0.13 },
  { id: 'dublin', label: 'Dublin', tz: 'Europe/Dublin', lat: 53.35, lon: -6.26 },
  { id: 'lisbon', label: 'Lisbon', tz: 'Europe/Lisbon', lat: 38.72, lon: -9.14 },
  { id: 'madrid', label: 'Madrid', tz: 'Europe/Madrid', lat: 40.42, lon: -3.7 },
  { id: 'paris', label: 'Paris', tz: 'Europe/Paris', lat: 48.86, lon: 2.35 },
  { id: 'amsterdam', label: 'Amsterdam', tz: 'Europe/Amsterdam', lat: 52.37, lon: 4.9 },
  { id: 'berlin', label: 'Berlin', tz: 'Europe/Berlin', lat: 52.52, lon: 13.4 },
  { id: 'rome', label: 'Rome', tz: 'Europe/Rome', lat: 41.9, lon: 12.5 },
  { id: 'stockholm', label: 'Stockholm', tz: 'Europe/Stockholm', lat: 59.33, lon: 18.07 },
  { id: 'warsaw', label: 'Warsaw', tz: 'Europe/Warsaw', lat: 52.23, lon: 21.01 },
  { id: 'athens', label: 'Athens', tz: 'Europe/Athens', lat: 37.98, lon: 23.73 },
  { id: 'istanbul', label: 'Istanbul', tz: 'Europe/Istanbul', lat: 41.01, lon: 28.98 },
  { id: 'kyiv', label: 'Kyiv', tz: 'Europe/Kyiv', lat: 50.45, lon: 30.52 },
  { id: 'moscow', label: 'Moscow', tz: 'Europe/Moscow', lat: 55.76, lon: 37.62 },
  { id: 'cairo', label: 'Cairo', tz: 'Africa/Cairo', lat: 30.04, lon: 31.24 },
  { id: 'lagos', label: 'Lagos', tz: 'Africa/Lagos', lat: 6.52, lon: 3.38 },
  { id: 'nairobi', label: 'Nairobi', tz: 'Africa/Nairobi', lat: -1.29, lon: 36.82 },
  { id: 'johannesburg', label: 'Johannesburg', tz: 'Africa/Johannesburg', lat: -26.2, lon: 28.05 },
  { id: 'jerusalem', label: 'Jerusalem', tz: 'Asia/Jerusalem', lat: 31.77, lon: 35.21 },
  { id: 'dubai', label: 'Dubai', tz: 'Asia/Dubai', lat: 25.2, lon: 55.27 },
  { id: 'tehran', label: 'Tehran', tz: 'Asia/Tehran', lat: 35.69, lon: 51.39 },
  { id: 'karachi', label: 'Karachi', tz: 'Asia/Karachi', lat: 24.86, lon: 67.0 },
  { id: 'mumbai', label: 'Mumbai', tz: 'Asia/Kolkata', lat: 19.08, lon: 72.88 },
  { id: 'delhi', label: 'New Delhi', tz: 'Asia/Kolkata', lat: 28.61, lon: 77.21 },
  { id: 'kathmandu', label: 'Kathmandu', tz: 'Asia/Kathmandu', lat: 27.72, lon: 85.32 },
  { id: 'dhaka', label: 'Dhaka', tz: 'Asia/Dhaka', lat: 23.81, lon: 90.41 },
  { id: 'bangkok', label: 'Bangkok', tz: 'Asia/Bangkok', lat: 13.76, lon: 100.5 },
  { id: 'jakarta', label: 'Jakarta', tz: 'Asia/Jakarta', lat: -6.21, lon: 106.85 },
  { id: 'singapore', label: 'Singapore', tz: 'Asia/Singapore', lat: 1.35, lon: 103.82 },
  { id: 'hong-kong', label: 'Hong Kong', tz: 'Asia/Hong_Kong', lat: 22.32, lon: 114.17 },
  { id: 'shanghai', label: 'Shanghai', tz: 'Asia/Shanghai', lat: 31.23, lon: 121.47 },
  { id: 'taipei', label: 'Taipei', tz: 'Asia/Taipei', lat: 25.03, lon: 121.57 },
  { id: 'manila', label: 'Manila', tz: 'Asia/Manila', lat: 14.6, lon: 120.98 },
  { id: 'seoul', label: 'Seoul', tz: 'Asia/Seoul', lat: 37.57, lon: 126.98 },
  { id: 'tokyo', label: 'Tokyo', tz: 'Asia/Tokyo', lat: 35.68, lon: 139.69 },
  { id: 'perth', label: 'Perth', tz: 'Australia/Perth', lat: -31.95, lon: 115.86 },
  { id: 'adelaide', label: 'Adelaide', tz: 'Australia/Adelaide', lat: -34.93, lon: 138.6 },
  { id: 'brisbane', label: 'Brisbane', tz: 'Australia/Brisbane', lat: -27.47, lon: 153.03 },
  { id: 'sydney', label: 'Sydney', tz: 'Australia/Sydney', lat: -33.87, lon: 151.21 },
  { id: 'auckland', label: 'Auckland', tz: 'Pacific/Auckland', lat: -36.85, lon: 174.76 },
  { id: 'utc', label: 'UTC', tz: 'UTC', lat: 0, lon: 0 }
]

export const cityById = (id: string): City | undefined => CITIES.find((c) => c.id === id)
export const CITY_OPTIONS = CITIES.map((c) => ({ value: c.id, label: c.label }))
