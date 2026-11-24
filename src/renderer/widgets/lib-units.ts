// Unit tables for the Unit converter: each unit's size in the category's base unit (temperature has
// its own formulas). Exact definitions where they exist (inch = 25.4 mm, pound = 0.45359237 kg…).

export interface Unit {
  id: string
  label: string
  /** Size in the base unit. */
  k: number
}
export interface Category {
  id: string
  label: string
  units: Unit[]
}

export const CATEGORIES: Category[] = [
  {
    id: 'length',
    label: 'Length',
    units: [
      { id: 'mm', label: 'Millimetres', k: 0.001 },
      { id: 'cm', label: 'Centimetres', k: 0.01 },
      { id: 'm', label: 'Metres', k: 1 },
      { id: 'km', label: 'Kilometres', k: 1000 },
      { id: 'in', label: 'Inches', k: 0.0254 },
      { id: 'ft', label: 'Feet', k: 0.3048 },
      { id: 'yd', label: 'Yards', k: 0.9144 },
      { id: 'mi', label: 'Miles', k: 1609.344 },
      { id: 'nmi', label: 'Nautical miles', k: 1852 }
    ]
  },
  {
    id: 'mass',
    label: 'Weight',
    units: [
      { id: 'mg', label: 'Milligrams', k: 1e-6 },
      { id: 'g', label: 'Grams', k: 0.001 },
      { id: 'kg', label: 'Kilograms', k: 1 },
      { id: 't', label: 'Tonnes', k: 1000 },
      { id: 'oz', label: 'Ounces', k: 0.028349523125 },
      { id: 'lb', label: 'Pounds', k: 0.45359237 },
      { id: 'st', label: 'Stone', k: 6.35029318 }
    ]
  },
  {
    id: 'temp',
    label: 'Temperature',
    units: [
      { id: 'c', label: 'Celsius', k: 1 },
      { id: 'f', label: 'Fahrenheit', k: 1 },
      { id: 'k', label: 'Kelvin', k: 1 }
    ]
  },
  {
    id: 'volume',
    label: 'Volume',
    units: [
      { id: 'ml', label: 'Millilitres', k: 0.001 },
      { id: 'l', label: 'Litres', k: 1 },
      { id: 'm3', label: 'Cubic metres', k: 1000 },
      { id: 'tsp', label: 'Teaspoons (US)', k: 0.00492892159375 },
      { id: 'tbsp', label: 'Tablespoons (US)', k: 0.01478676478125 },
      { id: 'cup', label: 'Cups (US)', k: 0.2365882365 },
      { id: 'floz', label: 'Fluid ounces (US)', k: 0.0295735295625 },
      { id: 'pt', label: 'Pints (US)', k: 0.473176473 },
      { id: 'gal', label: 'Gallons (US)', k: 3.785411784 },
      { id: 'ukpt', label: 'Pints (UK)', k: 0.56826125 },
      { id: 'ukgal', label: 'Gallons (UK)', k: 4.54609 }
    ]
  },
  {
    id: 'area',
    label: 'Area',
    units: [
      { id: 'cm2', label: 'Square centimetres', k: 1e-4 },
      { id: 'm2', label: 'Square metres', k: 1 },
      { id: 'ha', label: 'Hectares', k: 10000 },
      { id: 'km2', label: 'Square kilometres', k: 1e6 },
      { id: 'ft2', label: 'Square feet', k: 0.09290304 },
      { id: 'ac', label: 'Acres', k: 4046.8564224 },
      { id: 'mi2', label: 'Square miles', k: 2589988.110336 }
    ]
  },
  {
    id: 'speed',
    label: 'Speed',
    units: [
      { id: 'ms', label: 'Metres per second', k: 1 },
      { id: 'kmh', label: 'Kilometres per hour', k: 1 / 3.6 },
      { id: 'mph', label: 'Miles per hour', k: 0.44704 },
      { id: 'kn', label: 'Knots', k: 1852 / 3600 }
    ]
  },
  {
    id: 'time',
    label: 'Time',
    units: [
      { id: 's', label: 'Seconds', k: 1 },
      { id: 'min', label: 'Minutes', k: 60 },
      { id: 'h', label: 'Hours', k: 3600 },
      { id: 'd', label: 'Days', k: 86400 },
      { id: 'wk', label: 'Weeks', k: 604800 },
      { id: 'yr', label: 'Years (365.25 days)', k: 31557600 }
    ]
  },
  {
    id: 'data',
    label: 'Data',
    units: [
      { id: 'b', label: 'Bytes', k: 1 },
      { id: 'kb', label: 'Kilobytes (1000)', k: 1e3 },
      { id: 'mb', label: 'Megabytes (1000²)', k: 1e6 },
      { id: 'gb', label: 'Gigabytes (1000³)', k: 1e9 },
      { id: 'tb', label: 'Terabytes (1000⁴)', k: 1e12 },
      { id: 'kib', label: 'Kibibytes (1024)', k: 1024 },
      { id: 'mib', label: 'Mebibytes (1024²)', k: 1024 ** 2 },
      { id: 'gib', label: 'Gibibytes (1024³)', k: 1024 ** 3 }
    ]
  },
  {
    id: 'energy',
    label: 'Energy',
    units: [
      { id: 'j', label: 'Joules', k: 1 },
      { id: 'kj', label: 'Kilojoules', k: 1000 },
      { id: 'cal', label: 'Calories', k: 4.184 },
      { id: 'kcal', label: 'Kilocalories', k: 4184 },
      { id: 'wh', label: 'Watt-hours', k: 3600 },
      { id: 'kwh', label: 'Kilowatt-hours', k: 3.6e6 }
    ]
  },
  {
    id: 'pressure',
    label: 'Pressure',
    units: [
      { id: 'pa', label: 'Pascals', k: 1 },
      { id: 'kpa', label: 'Kilopascals', k: 1000 },
      { id: 'bar', label: 'Bar', k: 1e5 },
      { id: 'psi', label: 'PSI', k: 6894.757293168 },
      { id: 'atm', label: 'Atmospheres', k: 101325 },
      { id: 'mmhg', label: 'mmHg', k: 133.322387415 }
    ]
  }
]

const toC = (v: number, u: string) => (u === 'c' ? v : u === 'f' ? ((v - 32) * 5) / 9 : v - 273.15)
const fromC = (v: number, u: string) => (u === 'c' ? v : u === 'f' ? (v * 9) / 5 + 32 : v + 273.15)

export function convertUnit(value: number, cat: string, from: string, to: string): number | null {
  const c = CATEGORIES.find((x) => x.id === cat)
  if (!c || !Number.isFinite(value)) return null
  if (cat === 'temp') return fromC(toC(value, from), to)
  const a = c.units.find((u) => u.id === from)
  const b = c.units.find((u) => u.id === to)
  if (!a || !b) return null
  return (value * a.k) / b.k
}
