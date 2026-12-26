import { browserLogin, browserRequest, sessionCookie } from '../../shared/web-session.js';

async function route(context) {
  const { request } = context;
  const web = await browserRequest({ headers: request.headers, method: request.method, url: new URL(request.url) });
  if (!web) return context.next();
  if (web.status) {
    return Response.json({ code: web.status, message: web.message, data: null }, {
      status: web.status, headers: { 'Cache-Control': 'no-store' }
    });
  }
  const headers = new Headers(request.headers);
  if (web.token) headers.set('Authorization', 'Bearer ' + web.token);
  const response = await context.next(new Request(request, { headers }));
  if (!response.ok || (!web.login && !web.logout)) return response;
  const body = await response.json();
  const result = new Headers({ 'Cache-Control': 'no-store' });
  if (web.login) {
    const login = await browserLogin(body.data);
    result.set('Set-Cookie', login.cookie);
    body.data = login.data;
  } else {
    result.set('Set-Cookie', sessionCookie('', 0));
  }
  return Response.json(body, { headers: result });
}

export async function onRequest(context) {
  const startedAt = Date.now();
  let status = 500;
  try {
    const response = await route(context);
    status = response.status;
    return response;
  } finally {
    const duration = Date.now() - startedAt;
    if (status >= 500 || duration >= 1000 || Math.random() < 0.1) {
      console.info('接口请求指标', {
        path: new URL(context.request.url).pathname, method: context.request.method, status, durationMs: duration
      });
    }
  }
}
