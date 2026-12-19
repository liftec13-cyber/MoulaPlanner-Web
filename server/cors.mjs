// CORS transports approved browser requests; it never replaces JWT/staff checks.
const headersAllowed = new Set([
  'authorization',
  'apikey',
  'content-type',
  'x-client-info',
  'x-retry-count',
]);
export function withWebCors(handler, env = (name) => Deno.env.get(name)) {
  return async (request) => {
    const origin = request.headers.get('origin');
    if (!origin) return handler(request);
    let origins = [];
    try {
      origins = JSON.parse(env('MOULA_WEB_ORIGINS') || '[]');
      if (!Array.isArray(origins) || origins.length > 8) origins = [];
    } catch {}
    const allowed =
      origins.includes(origin) &&
      (() => {
        try {
          const u = new URL(origin);
          return (
            u.origin === origin &&
            (u.protocol === 'https:' ||
              (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname)))
          );
        } catch {
          return false;
        }
      })();
    const vary = 'Origin';
    if (!allowed)
      return Response.json(
        { status: 'WEB_ORIGIN_DENIED' },
        { status: 403, headers: { 'Cache-Control': 'no-store', Vary: vary } },
      );
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': [...headersAllowed].join(', '),
      'Access-Control-Expose-Headers': 'Retry-After',
      'Access-Control-Max-Age': '600',
      'Cache-Control': 'no-store',
      Vary: vary,
    };
    if (request.method === 'OPTIONS') {
      const method = request.headers.get('access-control-request-method'),
        headers = (request.headers.get('access-control-request-headers') || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
      if (method !== 'POST' || headers.some((h) => !headersAllowed.has(h)))
        return Response.json({ status: 'WEB_PREFLIGHT_DENIED' }, { status: 403, headers: cors });
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'POST')
      return Response.json({ status: 'METHOD_NOT_ALLOWED' }, { status: 405, headers: cors });
    const response = await handler(request);
    const h = new Headers(response.headers);
    for (const [k, v] of Object.entries(cors)) if (k !== 'Vary') h.set(k, v);
    h.set('Vary', [response.headers.get('Vary'), vary].filter(Boolean).join(', '));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: h,
    });
  };
}
