/* Create React App loads this into the development server only; it is not
   part of the build. It mirrors middleware.js (the Vercel gate for
   admin.epxcentral.com) for admin.localhost: the Central Admin page is only
   served to addresses on CENTRAL_ADMIN_ALLOWED_IPS, read from this project's
   .env. Anyone else gets a plain 404.

   As on Vercel, an empty or missing list blocks everyone. The address is the
   socket's own, not a forwarded header, because nothing sits in front of the
   development server and a header could be typed by anyone. Node's BlockList
   is the same matcher the API uses, so a list that works there works here. */
const { BlockList, isIP } = require('net')

const unmap = (value) => (value.startsWith('::ffff:') ? value.slice(7) : value)

const allowList = () => {
  const list = new BlockList()
  let count = 0
  for (const entry of String(process.env.CENTRAL_ADMIN_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [addr, prefix] = entry.split('/')
    const family = isIP(addr)
    if (!family) continue
    const type = family === 6 ? 'ipv6' : 'ipv4'
    try {
      if (prefix !== undefined) list.addSubnet(addr, Number(prefix), type)
      else list.addAddress(addr, type)
      count += 1
    } catch (e) { /* a malformed range is skipped, as the API does */ }
  }
  return count ? list : null
}

module.exports = (app) => {
  app.use((req, res, next) => {
    const host = String(req.headers.host || '').toLowerCase().split(':')[0]
    if (host !== 'admin.localhost') return next()
    // Read on each request so a change to .env needs only a restart of the
    // development server, which reloads it.
    const list = allowList()
    const ip = unmap(String(req.socket.remoteAddress || ''))
    let allowed = false
    try { allowed = !!list && list.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4') } catch (e) { allowed = false }
    if (allowed) return next()
    res.status(404).set({ 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).send('Not found')
  })
}
