export function createReceiptRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const randomPart = () => Math.floor(Math.random() * 0x100000000).toString(36).padStart(7, '0');
  return `${Date.now().toString(36)}-${randomPart()}-${randomPart()}`;
}

export function createReceiptApi(request) {
  return {
    list: (data) => request('GET', '/receipts', data),
    single: (data) => request('GET', '/receipts/single', data),
    summary: (data) => request('GET', '/receipts/summary', data),
    trend: (data) => request('GET', '/receipts/trend', data),
    trends: (queries) => request('POST', '/receipts/trends', { queries }),
    create: (data) => request('POST', '/receipts', { ...data, requestId: data.requestId || createReceiptRequestId() }),
    importRows: (data) => request('POST', '/receipts/import', data),
    update: (id, data) => request('PUT', `/receipts/${id}`, { ...data, requestId: data.requestId || createReceiptRequestId() }),
    remove: (id) => request('DELETE', `/receipts/${id}`)
  };
}

export function createUserApi(request) {
  return {
    list: () => request('GET', '/users'),
    me: () => request('GET', '/users/me'),
    updateStoreName: (storeName) => request('PATCH', '/users/me', { storeName }),
    login: (data) => request('POST', '/users/login', data),
    logout: () => request('POST', '/users/logout'),
    create: (data) => request('POST', '/users', data)
  };
}
