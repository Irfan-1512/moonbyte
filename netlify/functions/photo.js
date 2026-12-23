// Finds one outfit photo on Unsplash. The Access Key lives only here (env var UNSPLASH_ACCESS_KEY).
// Auth needed: API key (Unsplash "Access Key"), sent as "Client-ID <key>".
const QUERY = /^[\w\s'&,-]{2,80}$/;

const json = (body, status = 200, maxAge = 0) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    ...(maxAge ? { 'Netlify-CDN-Cache-Control': `public, max-age=${maxAge}` } : {}),
  },
});

export default async (req) => {
  const key = Netlify.env.get('UNSPLASH_ACCESS_KEY');
  if (!key) return json({ error: 'Photos are not set up.' }, 503);

  const q = (new URL(req.url).searchParams.get('q') || '').trim();
  if (!QUERY.test(q)) return json({ error: 'Bad search words.' }, 400);

  let res;
  try {
    res = await fetch(
      'https://api.unsplash.com/search/photos?per_page=1&orientation=portrait&content_filter=high&query='
        + encodeURIComponent(q),
      { headers: { Authorization: 'Client-ID ' + key, 'Accept-Version': 'v1' }, signal: AbortSignal.timeout(8000) },
    );
  } catch {
    return json({ error: 'Photo service unreachable.' }, 502);
  }
  // Unsplash answers 403 when the hourly limit is used up
  if (res.status === 403 || res.status === 429) return json({ error: 'Photo limit reached.' }, 429);
  if (!res.ok) return json({ error: 'Photo lookup failed.' }, 502);

  const hit = (await res.json()).results?.[0];
  if (!hit?.urls?.small || !hit.user?.name || !hit.user?.links?.html) return json({ none: true }, 200, 3600);

  return json({
    url: hit.urls.small,
    name: hit.user.name,
    link: hit.user.links.html + '?utm_source=moonbyte&utm_medium=referral',
  }, 200, 86400);
};

export const config = {
  path: '/api/photo',
  method: 'GET',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};