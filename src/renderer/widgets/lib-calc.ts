// The calculator's own expression parser (recursive descent; nothing is ever passed to eval). Numbers,
// + − × ÷ ^ %, parentheses, unary minus, factorial (!), constants pi and e, and functions sin cos tan
// asin acos atan sqrt cbrt ln log abs round floor ceil. "%" after a number means percent.

export type Angle = 'deg' | 'rad'

const FUNCS: Record<string, (x: number, a: Angle) => number> = {
  sin: (x, a) => Math.sin(a === 'deg' ? (x * Math.PI) / 180 : x),
  cos: (x, a) => Math.cos(a === 'deg' ? (x * Math.PI) / 180 : x),
  tan: (x, a) => Math.tan(a === 'deg' ? (x * Math.PI) / 180 : x),
  asin: (x, a) => (a === 'deg' ? (Math.asin(x) * 180) / Math.PI : Math.asin(x)),
  acos: (x, a) => (a === 'deg' ? (Math.acos(x) * 180) / Math.PI : Math.acos(x)),
  atan: (x, a) => (a === 'deg' ? (Math.atan(x) * 180) / Math.PI : Math.atan(x)),
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  ln: (x) => Math.log(x),
  log: (x) => Math.log10(x),
  abs: (x) => Math.abs(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x)
}

function factorial(n: number): number {
  if (n < 0 || !Number.isInteger(n)) throw new Error('Factorial needs a whole number')
  if (n > 170) return Infinity
  let r = 1
  for (let i = 2; i <= n; i++) r *= i
  return r
}

/** Evaluate an expression. Throws Error with a short message when it can't. */
export function evaluate(src: string, angle: Angle = 'deg'): number {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'pi').replace(/\s+/g, '').toLowerCase()
  if (!s) throw new Error('Empty')
  if (s.length > 500) throw new Error('Too long')
  let i = 0
  const peek = () => s[i]
  const eat = (c: string) => (s[i] === c ? (i++, true) : false)

  // expr := term (('+'|'-') term)*
  const expr = (): number => {
    let v = term()
    for (;;) {
      if (eat('+')) v += term()
      else if (eat('-')) v -= term()
      else return v
    }
  }
  // term := unary (('*'|'/') unary | implicit multiplication)*
  const term = (): number => {
    let v = unary()
    for (;;) {
      if (eat('*')) v *= unary()
      else if (eat('/')) {
        const d = unary()
        if (d === 0) throw new Error('Can’t divide by zero')
        v /= d
      } else if (peek() === '(' || /[a-z]/.test(peek() ?? '')) v *= power() // 2(3) or 2pi
      else return v
    }
  }
  // unary := ('-'|'+') unary | power   — so -2^2 is -(2^2), as in maths
  const unary = (): number => {
    if (eat('-')) return -unary()
    if (eat('+')) return unary()
    return power()
  }
  // power := postfix ('^' unary)?   (right-associative; 2^-1 works)
  const power = (): number => {
    const b = postfix()
    if (eat('^')) return Math.pow(b, unary())
    return b
  }
  const postfix = (): number => {
    let v = atom()
    for (;;) {
      if (eat('!')) v = factorial(v)
      else if (eat('%')) v = v / 100
      else return v
    }
  }
  const atom = (): number => {
    if (eat('(')) {
      const v = expr()
      if (!eat(')')) throw new Error('Missing )')
      return v
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i))
    if (num) {
      i += num[0].length
      return Number(num[0])
    }
    const name = /^[a-z]+/.exec(s.slice(i))?.[0]
    if (name) {
      i += name.length
      if (name === 'pi') return Math.PI
      if (name === 'e') return Math.E
      const f = FUNCS[name]
      if (!f) throw new Error(`Unknown “${name}”`)
      if (eat('(')) {
        const v = expr()
        if (!eat(')')) throw new Error('Missing )')
        return f(v, angle)
      }
      return f(postfix(), angle)
    }
    throw new Error(i >= s.length ? 'Incomplete' : `Unexpected “${s[i]}”`)
  }

  const v = expr()
  if (i < s.length) throw new Error(`Unexpected “${s[i]}”`)
  if (Number.isNaN(v)) throw new Error('Not a number')
  return v
}

/** Display a result without float noise (0.1+0.2 → 0.3), using exponents for huge or tiny values. */
export function formatResult(v: number): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : 'Error'
  if (v === 0) return '0'
  const a = Math.abs(v)
  if (a >= 1e15 || a < 1e-9) return v.toExponential(8).replace(/\.?0+e/, 'e')
  return String(Number(v.toPrecision(12)))
}
