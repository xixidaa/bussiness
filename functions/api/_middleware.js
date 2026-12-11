export async function onRequest(context) {
  const startedAt = Date.now();
  let status = 500;
  try {
    const response = await context.next();
    status = response.status;
    return response;
  } finally {
    const duration = Date.now() - startedAt;
    if (status >= 500 || duration >= 1000 || Math.random() < 0.1) {
      console.info('接口请求指标', {
        path: new URL(context.request.url).pathname,
        method: context.request.method,
        status,
        durationMs: duration
      });
    }
  }
}
