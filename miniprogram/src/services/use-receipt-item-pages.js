import { shallowRef } from 'vue';

const PAGE_SIZE = 20;

export function useReceiptItemPages(read, getReceiptId, getOwner) {
  const items = shallowRef([]);
  const loading = shallowRef(false);
  const hasMore = shallowRef(false);
  const pageError = shallowRef('');
  let sequence = 0;
  let offset = 0;

  function reset() {
    sequence++;
    offset = 0;
    items.value = [];
    loading.value = false;
    hasMore.value = false;
    pageError.value = '';
  }

  async function readPage() {
    const receiptId = getReceiptId();
    const owner = getOwner();
    if (!owner || !receiptId || loading.value) return;
    const current = ++sequence;
    const active = () => current === sequence && getOwner() === owner && getReceiptId() === receiptId;
    loading.value = true;
    pageError.value = '';
    try {
      const result = await read({ receiptId, offset, limit: PAGE_SIZE });
      if (!active()) return;
      if (result.error) {
        pageError.value = result.error;
        return;
      }
      const page = result.data.items;
      // 兼容旧接口每页 50 笔。其他设备在列表头部新增时，跨页重复的 ID 只显示一次。
      const seen = new Set(items.value.map((item) => item.id));
      items.value = items.value.concat(page.filter((item) => !seen.has(item.id)));
      offset += page.length;
      hasMore.value = page.length > 0 && result.data.hasMore;
    } catch {
      if (active()) pageError.value = '加载逐笔明细失败，请重试';
    } finally {
      if (current === sequence) loading.value = false;
    }
  }

  function reload() {
    reset();
    return readPage();
  }

  function loadMore() {
    if (hasMore.value && !pageError.value) return readPage();
  }

  function retry() {
    if (pageError.value) return readPage();
  }

  return { items, loading, hasMore, pageError, reset, reload, loadMore, retry };
}
