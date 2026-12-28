// Only the static, empty photo wall belongs here. Never cache sign-in routes,
// arbitrary paths, requests with query strings, user photos or exported backups.
const RELEASE = '4d0cca559ea97e56207c'
const PREFIX = 'wishwall-shell-'
const BUCKET = PREFIX + RELEASE
const ROOT = self.registration.scope
const FILES = ["heic.js","apple-touch-icon.png","favicon-32.png","favicon.svg","app-192.png","app-512.png","maskable-512.png","manifest.webmanifest"]
const staticPaths = new Set(FILES.map(name => new URL(name, ROOT).href))
const marker = '<meta name="wish-release" content="' + RELEASE + '"'

async function fill() {
  const cache = await caches.open(BUCKET)
  const request = new Request(ROOT, { credentials: 'same-origin', redirect: 'error', cache: 'reload' })
  const response = await fetch(request)
  if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes('text/html') ||
      !(await response.clone().text()).includes(marker)) {
    throw new Error('Unavailable application shell')
  }
  // Icons are optional for the offline UI. A failed icon never replaces a
  // working shell. The gallery, styles, empty-state art and scripts are inline.
  await Promise.allSettled([...staticPaths].map(async url => {
    const asset = await fetch(url, { credentials: 'same-origin', redirect: 'error', cache: 'reload' })
    if (!asset.ok || asset.redirected || asset.headers.get('content-type')?.includes('text/html')) return
    await cache.put(url, asset)
  }))
  await cache.put(ROOT, response)
}

self.addEventListener('install', event => {
  event.waitUntil(fill().then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim()
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== BUCKET).map(key => caches.delete(key)))
  })())
})

self.addEventListener('message', event => {
  if (event.data?.type !== 'check-shell' || event.data.release !== RELEASE) return
  event.waitUntil((async () => {
    const present = await caches.match(ROOT, { cacheName: BUCKET, ignoreVary: true })
    if (!present) await fill()
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  // A QR link can include #wall. Match its document without the fragment,
  // while preserving the query string and the actual URL used for fetch.
  const address = new URL(request.url)
  address.hash = ''
  const isApp = request.mode === 'navigate' && (address.href === ROOT || address.href === ROOT + 'index.html')
  if (!isApp && !staticPaths.has(request.url)) return
  event.respondWith((async () => {
    const installed = () => caches.match(isApp ? ROOT : request.url, { cacheName: BUCKET, ignoreVary: true })
    if (self.navigator.onLine === false) {
      const local = await installed()
      if (local) return local
    }
    // Some web views return a gateway error instead of rejecting a failed
    // fetch. Preserve real access checks and never store an auth response.
    try {
      const live = await fetch(request)
      if (live.redirected || ![502, 503, 504].includes(live.status)) return live
      return (await installed()) || live
    } catch (error) {
      const local = await installed()
      if (!local) throw error
      return local
    }
  })())
})
