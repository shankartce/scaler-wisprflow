// Munshi service worker: keeps the app shell available offline so the app opens instantly
// in a shop with no signal. Static files are served cache-first and refreshed in the background
// (an updated app is picked up on the next open). /api/* always goes to the network.

const CACHE = 'bolkhata-shell-v19';
const SHELL = [
  '/landing.html', '/index.html', '/styles.css', '/icon.svg', '/manifest.webmanifest',
  '/js/app.js', '/js/data.js', '/js/engine.js', '/js/match.js', '/js/numbers.js', '/js/parser.js',
  '/js/replies.js', '/js/speech.js', '/js/sync.js', '/js/session.js', '/js/clip.js', '/js/earpiece.js', '/js/dictation.js', '/js/serial.js', '/js/dates.js', '/js/onboarding.js', '/js/metrics.js', '/data/starter-items.json', '/js/translit.js', '/js/whatsapp.js', '/js/install.js',
  '/js/core/policy.js', '/js/core/insights.js', '/js/core/collections.js', '/js/core/search.js', '/js/core/learn.js', '/js/adapters/api.js', '/js/app/parse.js', '/js/app/record-command.js', '/js/missed.js', '/js/app/queue-voice.js', '/js/app/cloud-voice.js', '/js/app/chat-log.js', '/js/app/barge-in.js', '/js/app/layout.js', '/js/core/slips.js',
  '/js/ui/dom.js', '/js/ui/icons.js', '/js/ui/illustrations.js', '/js/ui/theme.js', '/js/ui/views/reply.js', '/js/ui/views/home.js', '/js/ui/views/chat.js', '/js/ui/views/voice.js',
  '/js/ui/screens/customers.js', '/js/ui/screens/prices.js', '/js/ui/screens/settings.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bolkhata-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Page navigations (any path without a file extension): "/" is the landing page; everything else except the
  // admin page gets the app shell (/app, /app/, shortcut URLs).
  const navigate = req.mode === 'navigate' && !/\.[a-z0-9]+$/i.test(url.pathname) && !url.pathname.startsWith('/admin');
  const key = navigate ? (url.pathname === '/' ? '/landing.html' : '/index.html') : req;

  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(key);
    const fresh = fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(fresh); return cached; }
    return (await fresh) || new Response('Offline', { status: 503, statusText: 'Offline' });
  }));
});
