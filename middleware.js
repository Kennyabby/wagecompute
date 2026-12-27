/* Vercel Routing Middleware. Runs before any file is served, for every host
   this project answers on, and does one thing: admin.epxcentral.com is only
   served to addresses on CENTRAL_ADMIN_ALLOWED_IPS. Anyone else gets a plain
   404, so the Central Admin page never reaches their browser.

   The list is a Vercel environment variable with the same name and format as
   the API's on Railway (wageserver UserModule/CentralAdmin/centralAdmin.js):
   comma-separated addresses or ranges, such as
   203.0.113.10, 198.51.100.0/24, 2001:db8::/32.

   Unlike the API, an empty or missing list here blocks everyone. The API
   treats empty as open because password and authenticator code still guard
   it, but a page gate that opens itself when a setting goes missing would
   undo the point of having one.

   The API keeps its own check. This gate hides the page; the API is what
   protects the data. The check runs at the edge, where Node's net module is
   not available, so the address parsing is done here by hand. */

/* global BigInt */
// The project ESLint setup predates BigInt; the edge runtime has it.

const ADMIN_HOSTS = new Set(['admin.epxcentral.com'])

const parseV4 = (text) => {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  let value = 0n
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    value = (value << 8n) + BigInt(n)
  }
  return value
}

const parseV6 = (input) => {
  let text = input.split('%')[0].toLowerCase()
  // An IPv4 tail, as in ::ffff:192.0.2.1, counts as the last two groups.
  const lastColon = text.lastIndexOf(':')
  if (text.includes('.', lastColon)) {
    const v4 = parseV4(text.slice(lastColon + 1))
    if (v4 === null) return null
    text = `${text.slice(0, lastColon + 1)}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  let value = 0n
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null
    value = (value << 16n) + BigInt(parseInt(group, 16))
  }
  return value
}

// { family: 4 | 6, value: BigInt } or null. An IPv4 address on a dual-stack
// socket arrives as ::ffff:a.b.c.d and is compared as plain IPv4, the same
// as the API does.
export const parseAddress = (raw) => {
  const text = String(raw || '').trim()
  if (!text) return null
  if (text.includes(':')) {
    const value = parseV6(text)
    if (value === null) return null
    if (value >> 32n === 0xffffn) return { family: 4, value: value & 0xffffffffn }
    return { family: 6, value }
  }
  const value = parseV4(text)
  return value === null ? null : { family: 4, value }
}

export const parseAllowList = (raw) => String(raw || '').split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
  const [addr, prefixText] = entry.split('/')
  const parsed = parseAddress(addr)
  if (!parsed) return null
  const bits = parsed.family === 4 ? 32 : 128
  // A range written as ::ffff:a.b.c.d/120 counts its prefix over 128 bits,
  // while it is compared here as IPv4, so the first 96 come off.
  const mapped = parsed.family === 4 && addr.includes(':')
  const prefix = prefixText === undefined ? bits : Number(prefixText) - (mapped ? 96 : 0)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return null
  return { ...parsed, bits, prefix }
}).filter(Boolean)

export const addressAllowed = (ip, list) => {
  const parsed = parseAddress(ip)
  if (!parsed) return false
  return list.some((rule) => {
    if (rule.family !== parsed.family) return false
    const shift = BigInt(rule.bits - rule.prefix)
    return (rule.value >> shift) === (parsed.value >> shift)
  })
}

// Vercel sets x-real-ip, and overwrites x-forwarded-for, with the address
// it received the request from, so neither can be supplied by the visitor.
const visitorIp = (request) => {
  const real = request.headers.get('x-real-ip')
  if (real) return real.trim()
  return String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
}

export default function middleware(request) {
  const host = String(request.headers.get('host') || '').toLowerCase().split(':')[0]
  if (!ADMIN_HOSTS.has(host)) return undefined
  const list = parseAllowList(process.env.CENTRAL_ADMIN_ALLOWED_IPS)
  if (list.length && addressAllowed(visitorIp(request), list)) return undefined
  return new Response('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}
