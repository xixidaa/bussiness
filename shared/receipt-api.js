export function createReceiptApi(request) {
  return {
    list: (data) => request('GET', '/receipts', data),
    single: (data) => request('GET', '/receipts/single', data),
    summary: (data) => request('GET', '/receipts/summary', data),
    trend: (data) => request('GET', '/receipts/trend', data),
    create: (data) => request('POST', '/receipts', data),
    importRows: (data) => request('POST', '/receipts/import', data),
    update: (id, data) => request('PUT', `/receipts/${id}`, data),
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
