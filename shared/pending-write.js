// Persist the original request before sending it. A retry after a reload must keep
// the server's idempotency key, including when the first response was lost.
export function pendingWrites(storage, operation) {
  const key = id => `receipt-pending:${operation}:${id}`;
  function get(id) {
    if (!id) return null;
    const raw = storage.getItem(key(id));
    if (!raw) return null;
    let value;
    try { value = JSON.parse(raw); } catch { /* malformed data must not be resubmitted */ }
    if (!value?.payload?.requestId) throw new Error('上次提交记录异常，请先核对账本');
    return value;
  }
  function set(id, value) {
    const original = get(id);
    if (original && original.payload.requestId !== value.payload.requestId) {
      throw new Error('另一个页面有待确认的提交，请先核对账本');
    }
    if (storage.setItem(key(id), JSON.stringify(value)) === false) throw new Error('无法保留提交信息，请检查存储空间');
  }
  function remove(id, requestId) {
    if (requestId && get(id)?.payload.requestId === requestId) storage.removeItem(key(id));
  }
  return { get, set, remove };
}

export function isUncertain(status) {
  return status === 0 || status === 408 || status >= 500;
}
