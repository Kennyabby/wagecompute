/* Vercel Routing Middleware. Runs before any file is served, for every host
   this project answers on, and does two things. First, VPN, hosting and Tor
   addresses get a bare 404 on every host (see the section further down).
   Then admin.epxcentral.com is only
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
import { V4, V6, V4_COUNT, V6_COUNT, R4, R6, R4_COUNT, R6_COUNT } from './network-blocklist.js'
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

// ---- VPN, hosting and Tor networks ----------------------------------------
// Every host this project answers on (the main site, every workspace and
// Central Admin) refuses addresses on the free VPN, datacenter and Tor lists
// with a bare 404, so to those visitors the site looks like it is not there.
// The ranges are baked in at build time (scripts/build-network-blocklist.js)
// and refreshed weekly by GitHub Actions. The API on Railway runs the same
// check on its own (wageserver SystemModule/networkBlock.js).
//
// Let through even from a listed address: search engines and link previews
// whose address passes a reverse DNS check (see verifiedCrawler), and the
// addresses in NETWORK_BLOCK_EXCEPTIONS. NETWORK_BLOCK=off turns it off.
//
// iCloud Private Relay exits are let through too (owner decision, 27 Dec
// 2026). Apple publishes them, and they carry only Safari and Apple-device
// traffic of paying iCloud+ users, so they cannot be pointed at scripts or
// tools the way a VPN can. Such a visitor's real address stays hidden, as it
// was before this block existed; sign-in and the API's own checks still apply.

const tableOf = (b64) => {
  const raw = atob(b64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return new DataView(bytes.buffer)
}
const V4_TABLE = tableOf(V4)
const V6_TABLE = tableOf(V6)
const R4_TABLE = tableOf(R4)
const R6_TABLE = tableOf(R6)

const inTable = (table, count, width, read, value) => {
  let lo = 0
  let hi = count - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (value < read(table, mid * width)) hi = mid - 1
    else if (value > read(table, mid * width + width / 2)) lo = mid + 1
    else return true
  }
  return false
}
const read32 = (table, at) => table.getUint32(at)
const read64 = (table, at) => table.getBigUint64(at)

// Loopback, private, carrier NAT and link-local addresses are never listed.
const LOCAL = parseAllowList('127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10,169.254.0.0/16,::1/128,fc00::/7,fe80::/10')

export const isListed = (ip) => {
  const parsed = parseAddress(ip)
  if (!parsed || addressAllowed(ip, LOCAL)) return false
  if (parsed.family === 4) {
    const n = Number(parsed.value)
    return inTable(V4_TABLE, V4_COUNT, 8, read32, n) && !inTable(R4_TABLE, R4_COUNT, 8, read32, n)
  }
  const high = parsed.value >> 64n
  return inTable(V6_TABLE, V6_COUNT, 16, read64, high) && !inTable(R6_TABLE, R6_COUNT, 16, read64, high)
}

// Search engines and link previews. The user agent is only a claim: the
// address has to point back (reverse DNS) to a name owned by that company,
// and the name has to point forward to the same address. The edge has no
// DNS module, so the lookups go over DNS-over-HTTPS, and only for an address
// that is already listed and claims to be one of these.
const CRAWLERS = [
  [/googlebot|google-inspectiontool|googleother|google-extended|storebot-google|adsbot-google|mediapartners-google|google-read-aloud|feedfetcher-google|google-site-verification/i, ['.googlebot.com', '.google.com', '.googleusercontent.com']],
  [/bingbot|bingpreview|msnbot|adidxbot/i, ['.search.msn.com']],
  [/applebot/i, ['.applebot.apple.com']],
  [/yandex/i, ['.yandex.ru', '.yandex.net', '.yandex.com']],
  [/duckduckbot|duckassistbot/i, ['.duckduckgo.com']],
  [/facebookexternalhit|facebookcatalog|meta-externalagent|whatsapp/i, ['.facebook.com', '.fbsv.net', '.tfbnw.net']],
  [/linkedinbot/i, ['.linkedin.com']],
  [/twitterbot/i, ['.twttr.com', '.twitter.com']],
]
const crawlerCache = new Map()

const reverseName = (parsed) => {
  if (parsed.family === 4) {
    const n = Number(parsed.value)
    return `${n & 255}.${(n >>> 8) & 255}.${(n >>> 16) & 255}.${n >>> 24}.in-addr.arpa`
  }
  return `${parsed.value.toString(16).padStart(32, '0').split('').reverse().join('.')}.ip6.arpa`
}

const dohAnswers = async (name, type) => {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' } })
  if (!res.ok) return []
  const json = await res.json()
  return (json.Answer || []).map((answer) => String(answer.data || '').toLowerCase().replace(/\.$/, ''))
}

export const verifiedCrawler = async (ip, userAgent) => {
  const match = CRAWLERS.find(([pattern]) => pattern.test(String(userAgent || '')))
  const parsed = parseAddress(ip)
  if (!match || !parsed) return false
  const key = `${ip}|${match[1][0]}`
  if (crawlerCache.has(key)) return crawlerCache.get(key)
  let ok = false
  try {
    for (const host of await dohAnswers(reverseName(parsed), 'PTR')) {
      if (!match[1].some((suffix) => host.endsWith(suffix))) continue
      const forward = await dohAnswers(host, parsed.family === 4 ? 'A' : 'AAAA')
      if (forward.some((address) => { const back = parseAddress(address); return back && back.family === parsed.family && back.value === parsed.value })) { ok = true; break }
    }
  } catch (e) { ok = false }
  if (crawlerCache.size > 2000) crawlerCache.clear()
  crawlerCache.set(key, ok)
  return ok
}

// A bare 404: no body, nothing that names the product.
const notFound = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })

export default async function middleware(request) {
  const ip = visitorIp(request)
  if (process.env.NETWORK_BLOCK !== 'off' && isListed(ip)) {
    const exceptions = parseAllowList(process.env.NETWORK_BLOCK_EXCEPTIONS)
    const excepted = exceptions.length && addressAllowed(ip, exceptions)
    if (!excepted && !(await verifiedCrawler(ip, request.headers.get('user-agent')))) return notFound()
  }

  const host = String(request.headers.get('host') || '').toLowerCase().split(':')[0]
  if (!ADMIN_HOSTS.has(host)) return undefined
  const list = parseAllowList(process.env.CENTRAL_ADMIN_ALLOWED_IPS)
  if (list.length && addressAllowed(ip, list)) return undefined
  return notFound()
}
