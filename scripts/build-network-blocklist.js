// Builds network-blocklist.js, the VPN, hosting and Tor address ranges that
// middleware.js refuses at Vercel's edge. Runs before every Vercel build (the
// prebuild script; local builds skip it, see the end of this file) and once a
// week from GitHub Actions, which commits the result so the live site picks
// up the new lists.
//
// The edge cannot download the lists on each request, so they are baked into
// the deployment. If a download fails, or comes back much smaller than the
// copy already in the repository, the copy in the repository is kept and the
// build carries on: a list that is a few days old is far better than none.
//
// The same sources and the same range format are used by the API
// (wageserver SystemModule/networkBlock.js), which refreshes them itself.
/* global BigInt */
// The project ESLint setup predates BigInt; Node has it.
const fs = require('fs')
const path = require('path')
const { isIP } = require('net')

const SOURCES = [
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/vpn/ipv4.txt',
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/vpn/ipv6.txt',
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/datacenter/ipv4.txt',
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/datacenter/ipv6.txt',
  'https://raw.githubusercontent.com/jhassine/server-ip-addresses/master/data/datacenters.txt',
  'https://check.torproject.org/torbulkexitlist',
]
// iCloud Private Relay exits, let through (see middleware.js).
const RELAY_SOURCE = 'https://mask-api.icloud.com/egress-ip-ranges.csv'
const OUT = path.join(__dirname, '..', 'network-blocklist.js')

const v4ToNumber = (text) => {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  let n = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null
    n = n * 256 + Number(part)
  }
  return n
}

// IPv6 ranges keep their first 64 bits; a narrower entry widens to its /64.
const v6High = (text) => {
  const clean = text.split('%')[0].toLowerCase()
  if (clean.includes('.')) return null
  const halves = clean.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  let value = 0n
  for (let i = 0; i < 4; i += 1) value = (value << 16n) + BigInt(parseInt(groups[i], 16))
  return value
}

const parseLine = (line) => {
  const text = String(line || '').split('#')[0].split(',')[0].trim()
  if (!text) return null
  const [addr, prefixText] = text.split('/')
  if (isIP(addr) === 4) {
    const start = v4ToNumber(addr)
    const prefix = prefixText === undefined ? 32 : Number(prefixText)
    if (start === null || !Number.isInteger(prefix) || prefix < 8 || prefix > 32) return null
    const size = 2 ** (32 - prefix)
    const base = Math.floor(start / size) * size
    return { family: 4, start: base, end: base + size - 1 }
  }
  if (isIP(addr) === 6) {
    const high = v6High(addr)
    const prefix = prefixText === undefined ? 128 : Number(prefixText)
    if (high === null || !Number.isInteger(prefix) || prefix < 16 || prefix > 128) return null
    const bits = BigInt(Math.max(0, 64 - Math.min(prefix, 64)))
    const base = (high >> bits) << bits
    return { family: 6, start: base, end: base + (1n << bits) - 1n }
  }
  return null
}

const merge = (ranges, one) => {
  ranges.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  const out = []
  for (const r of ranges) {
    const last = out[out.length - 1]
    if (last && r.start <= last.end + one) {
      if (r.end > last.end) last.end = r.end
    } else {
      out.push({ start: r.start, end: r.end })
    }
  }
  return out
}

const encode = (texts) => {
  const v4 = []
  const v6 = []
  for (const text of texts) {
    for (const line of String(text || '').split(/\r?\n/)) {
      const r = parseLine(line)
      if (r) (r.family === 4 ? v4 : v6).push(r)
    }
  }
  const m4 = merge(v4, 1)
  const m6 = merge(v6, 1n)
  const b4 = Buffer.alloc(m4.length * 8)
  m4.forEach((r, i) => { b4.writeUInt32BE(r.start, i * 8); b4.writeUInt32BE(r.end, i * 8 + 4) })
  const b6 = Buffer.alloc(m6.length * 16)
  m6.forEach((r, i) => { b6.writeBigUInt64BE(r.start, i * 16); b6.writeBigUInt64BE(r.end, i * 16 + 8) })
  return { v4Count: m4.length, v6Count: m6.length, v4: b4.toString('base64'), v6: b6.toString('base64') }
}

const existingCounts = () => {
  try {
    const text = fs.readFileSync(OUT, 'utf8')
    const count = (name) => Number((text.match(new RegExp(`${name} = (\\d+)`)) || [])[1] || 0)
    return { v4: count('V4_COUNT'), v6: count('V6_COUNT'), r4: count('R4_COUNT'), r6: count('R6_COUNT') }
  } catch (e) {
    return { v4: 0, v6: 0, r4: 0, r6: 0 }
  }
}

const main = async () => {
  const get = async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) })
    if (!res.ok) throw new Error(`${url} answered ${res.status}`)
    return res.text()
  }
  let texts
  let relayText
  try {
    [texts, relayText] = await Promise.all([Promise.all(SOURCES.map(get)), get(RELAY_SOURCE)])
  } catch (err) {
    console.log(`network blocklist: download failed, keeping the copy in the repository (${err.message})`)
    return
  }
  const data = { builtAt: new Date().toISOString(), ...encode(texts) }
  const relay = encode([relayText])
  const before = existingCounts()
  if (data.v4Count < before.v4 * 0.5 || data.v6Count < before.v6 * 0.5 || relay.v4Count < before.r4 * 0.5 || relay.v6Count < before.r6 * 0.5) {
    console.log(`network blocklist: new lists look too small (${data.v4Count} IPv4, ${data.v6Count} IPv6), keeping the copy in the repository`)
    return
  }
  const body = [
    '// Generated by scripts/build-network-blocklist.js. Do not edit by hand.',
    '// VPN, hosting and Tor address ranges refused by middleware.js. IPv4 as',
    '// pairs of big-endian 32-bit start and end; IPv6 as pairs of the first 64',
    '// bits. Sources are listed in the script.',
    `export const BUILT_AT = '${data.builtAt}'`,
    `export const V4_COUNT = ${data.v4Count}`,
    `export const V6_COUNT = ${data.v6Count}`,
    `export const V4 = '${data.v4}'`,
    `export const V6 = '${data.v6}'`,
    '// iCloud Private Relay exits, let through even when inside a listed range.',
    `export const R4_COUNT = ${relay.v4Count}`,
    `export const R6_COUNT = ${relay.v6Count}`,
    `export const R4 = '${relay.v4}'`,
    `export const R6 = '${relay.v6}'`,
    '',
  ].join('\n')
  fs.writeFileSync(OUT, body)
  console.log(`network blocklist: ${data.v4Count} IPv4 and ${data.v6Count} IPv6 ranges written, ${relay.v4Count} and ${relay.v6Count} iCloud Private Relay ranges let through`)
}


// A build on a developer's machine keeps the committed copy. Rebuilding there
// only rewrote the file with an older or identical list, which then sat in
// the working tree as a change nobody should commit: pushing an older copy
// would undo ranges the weekly job had added. Vercel (VERCEL=1) still
// rebuilds on every deploy, and running this script by hand still works,
// since only the prebuild step is skipped.
if (process.env.npm_lifecycle_event === 'prebuild' && !process.env.VERCEL) {
  console.log('network blocklist: local build, keeping the copy in the repository')
} else {
  main()
}
