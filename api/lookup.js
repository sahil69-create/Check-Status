'use strict';

// Shared by the local Node server and the Vercel function. Only these two
// lookups may leave the server. Never take an upstream URL from the client.
const origin = process.env.GMP_API_ORIGIN || 'https://check.ggmousepro.in';
const paths = { email: '/api/v3/users/is_premium/', order: '/api/v3/orders/' };
const maxBody = 2048;
const attempts = new Map();

function reply(res, status, payload) {
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

// Best-effort burst protection per running process. Keep no lookup values.
function retryAfter(req) {
  const ip = (process.env.VERCEL === '1' && req.headers['x-forwarded-for']?.split(',')[0].trim())
    || req.socket.remoteAddress;
  const now = Date.now();
  let entry = attempts.get(ip);
  if (!entry || entry.until <= now) {
    if (attempts.size >= 4096) {
      for (const [key, item] of attempts) if (item.until <= now) attempts.delete(key);
      if (attempts.size >= 4096) attempts.delete(attempts.keys().next().value);
    }
    entry = { until: now + 60000, count: 0 };
    attempts.set(ip, entry);
  }
  return ++entry.count > 30 ? Math.ceil((entry.until - now) / 1000) : 0;
}

async function readInput(req) {
  // Vercel may have parsed JSON already. Local requests are readable streams.
  let body = req.body;
  if (body === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBody) return null;
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') body = JSON.parse(body);
  if (!body || typeof body.value !== 'string' || Object.keys(body).length !== 2) return null;
  const value = body.value.trim();
  if (body.mode === 'email' && validEmail(value)) return { mode: 'email', value };
  if (body.mode === 'order' && value.length <= 96 && /^GPA\.\d+(?:-\d+)+(?:\.\.\d+)?$/i.test(value)) {
    return { mode: 'order', value: value.toUpperCase() };
  }
  return null;
}

function validEmail(email) {
  if (email.length > 254) return false;
  const [local, host, extra] = email.split('@');
  return !!host && extra === undefined && local.length <= 64 &&
    /^[a-z0-9.!$%&'*+=^`{|}~_-]+$/i.test(local) &&
    host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function field(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim().slice(0, 512) : '';
}

function normalize(mode, data) {
  if (!data || (data.code != null && Number(data.code) !== 200)) return null;
  const record = data.data ?? data;
  if (mode === 'email') {
    const flag = record.premium;
    if ([true, 1, '1', 'true'].includes(flag)) return { premium: true };
    if ([false, 0, '0', 'false'].includes(flag)) return { premium: false };
    return null; // Never turn an API failure into an inactive subscription.
  }
  const email = field(record.userEmail);
  const order = {
    userEmail: validEmail(email) ? email : '',
    daysContain: field(record.daysContain),
    purchaseDate: field(record.purchaseDate),
    userSubscriptionExpireTime: field(record.userSubscriptionExpireTime)
  };
  return Object.values(order).some(Boolean) ? order : null;
}

module.exports = async function lookup(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'method_not_allowed' });
  }
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'forbidden' });
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(res, 415, { error: 'json_required' });
  }
  if (Number(req.headers['content-length']) > maxBody) return reply(res, 413, { error: 'too_large' });
  const wait = retryAfter(req);
  if (wait) {
    res.setHeader('Retry-After', String(wait));
    return reply(res, 429, { error: 'rate_limited' });
  }

  let input;
  try { input = await readInput(req); } catch { input = null; }
  if (!input) return reply(res, 400, { error: 'invalid_input' });
  const { mode, value } = input;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const disconnect = () => controller.abort();
  res.once('close', disconnect);
  try {
    const base = new URL(origin);
    if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' ||
        base.search || base.hash) return reply(res, 503, { error: 'service_configuration' });
    const url = new URL(paths[mode] + encodeURIComponent(value), base);
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'Cache-Control': 'no-store' },
      signal: controller.signal, redirect: 'error', cache: 'no-store'
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (mode === 'order' && [400, 404].includes(response.status)) {
        return reply(res, 404, { error: 'order_not_found' });
      }
      if (response.status === 429) return reply(res, 429, { error: 'rate_limited' });
      if (response.status === 403) return reply(res, 403, { error: 'forbidden' });
      if (response.status === 504) return reply(res, 504, { error: 'timeout' });
      return reply(res, 502, { error: 'upstream_error' });
    }
    const data = normalize(mode, await response.json());
    if (!data) return reply(res, 502, { error: 'invalid_response' });
    return reply(res, 200, data);
  } catch {
    if (!res.destroyed) {
      return controller.signal.aborted ? reply(res, 504, { error: 'timeout' })
        : reply(res, 502, { error: 'upstream_error' });
    }
  } finally {
    clearTimeout(timer);
    res.off('close', disconnect);
  }
};
