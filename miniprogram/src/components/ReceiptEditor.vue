<script setup>
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { useDialog, useToast } from '@wot-ui/ui';
import { createEntrySession, receiptPayload } from '../../../client/src/utils/entry-session.js';
import { pendingWrites, isUncertain } from '../../../shared/pending-write.js';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import DailyProfitEditor from './DailyProfitEditor.vue';
import ReceiptPeriodPicker from './ReceiptPeriodPicker.vue';
import ReceiptChannelChoice from './ReceiptChannelChoice.vue';
import CategoryIcon from './CategoryIcon.vue';
import CategoryPickerSheet from './CategoryPickerSheet.vue';
import { receiptApi, sessionUser, storage } from '../services/merchant.js';
import { money, todayPeriod } from '../services/period.js';
import {
  categoriesError, categoriesLoading, loadProductCategories, productCategories,
  rememberRecentCategory
} from '../services/product-categories.js';

defineOptions({ options: { styleIsolation: 'shared' } });

const props = defineProps({
  userId: { type: String, required: true },
  refresh: Number,
  record: { type: Object, default: null },
  newPeriod: { type: String, default: '' }
});
const emit = defineEmits(['saved', 'view-ledger']);

const today = ref(todayPeriod());
const granularities = [{ value: 'day', payload: '日度' }, { value: 'month', payload: '月度' }];
// 看板快捷录入与台账编辑均为独立页面，不读写录入 Tab 的选择和草稿。
const standalone = Boolean(props.record || props.newPeriod);
if (!standalone) granularities.push({ value: 'profit', payload: '全天毛利' });
const profitMode = ref(false);
const profitBusy = ref(false);
const dialogSelector = standalone ? 'receipt-edit-dialog' : 'receipt-create-dialog';
const dialog = useDialog(dialogSelector);
const toast = useToast('receipt-create-toast');
const entrySession = createEntrySession({
  storage, userId: standalone ? null : props.userId,
  defaults: { granularity: 'day', period: props.newPeriod || today.value, channel: 'wechat' }
});
const restored = props.record ? null : entrySession.restore();
const form = reactive(props.record ? { ...props.record, categoryId: props.record.categoryId || null } : restored.form);
const draftRestored = ref(restored?.restored === true);
const saving = ref(false);
const error = ref('');
const fieldError = ref(null);
const categoryPickerVisible = ref(false);
const selectedCategory = computed(() => form.categoryId
  ? productCategories.value.find((item) => item.id === form.categoryId) || null : null);
const showCategoryHint = computed(() => form.granularity === 'month' || Number(form.people) > 1);
const writes = pendingWrites(storage, standalone ? 'edit-' + (props.record?.id || props.newPeriod) : 'entry');
const pendingWrite = shallowRef(null);
const owner = props.userId;
const requiresReview = ref(false);
function matchesForm(write) {
  return (write.recordId || '') === (props.record?.id || '') && write.snapshot === JSON.stringify(receiptPayload(form));
}
try {
  const previous = writes.get(owner);
  if (previous && matchesForm(previous)) {
    pendingWrite.value = previous;
    error.value = '上次保存结果待确认，请核对台账或重试原提交。';
  }
} catch (failure) {
  error.value = failure.message;
  requiresReview.value = true;
}
const busy = computed(() => saving.value || Boolean(pendingWrite.value) || requiresReview.value);

if (!standalone) watch(form, () => entrySession.saveDraft(form));
// 录入页常驻不销毁，回到页面或跨天后刷新可选的日期上限。
watch(() => props.refresh, () => { today.value = todayPeriod(); });
// 回到录入页时刷新品类，确保在商品管理里改名、新增后立即生效。
watch([() => props.userId, () => props.refresh], () => {
  loadProductCategories({ force: true });
}, { immediate: true });

function changeGranularity(granularity) {
  if (busy.value || profitBusy.value) return;
  profitMode.value = granularity === 'profit';
  if (profitMode.value || granularity === form.granularity) return;
  updateField('period', entrySession.changeGranularity(granularity, form.period));
  form.granularity = granularity;
}

function confirmAppend(record, payload) {
  const total = Math.round((record.amount + payload.amount) * 100) / 100;
  return dialog.confirm({
    title: '确认累计到现有汇总',
    msg: `原有 ¥${money(record.amount)} / ${record.people} 笔，本次 ¥${money(payload.amount)} / ${payload.people} 笔。确认后累计为 ¥${money(total)} / ${record.people + payload.people} 笔。`,
    confirmButtonProps: { text: '确认累计' }
  }).then(() => true, () => false);
}

function updateField(key, value) {
  form[key] = value;
  if (fieldError.value?.key === key) fieldError.value = null;
}

function validate() {
  const periodDate = form.granularity === 'month' ? `${form.period}-01` : form.period;
  if (periodDate < '2020-01-01' || periodDate > today.value) {
    return { key: 'period', message: '请选择有效的收款日期' };
  }
  if (!Number.isFinite(Number(form.amount)) || Number(form.amount) <= 0) {
    return { key: 'amount', message: '金额必须大于 0' };
  }
  if (form.people === null || !Number.isInteger(Number(form.people)) || Number(form.people) < 0) {
    return { key: 'people', message: '请输入收款笔数，无笔数时填写 0' };
  }
  return null;
}

async function prepareWrite() {
  error.value = '';
  fieldError.value = validate();
  if (fieldError.value) return null;
  const payload = { ...receiptPayload(form), requestId: createReceiptRequestId() };
  if (props.record) {
    return { id: props.record.id, payload: { ...payload, expectedUpdatedAt: props.record.updatedAt } };
  }
  if (props.newPeriod) return { payload };

  const { channel, granularity, period } = payload;
  const { data, error: lookupError } = await receiptApi.single({ channel, granularity, period });
  if (lookupError) {
    error.value = lookupError;
    return null;
  }
  if (data.length === 0) return { payload };
  const [record] = data;
  if (!await confirmAppend(record, payload)) return null;
  return { payload: { ...payload, appendToExisting: true, existingId: record.id, expectedUpdatedAt: record.updatedAt } };
}

async function submit() {
  if (saving.value || requiresReview.value) return;
  saving.value = true;
  try {
    if (!standalone && entrySession.hasConflict()) {
      error.value = '其他页面已修改草稿，请刷新后核对';
      return;
    }
    const old = writes.get(owner);
    if (old && !pendingWrite.value) {
      if (matchesForm(old)) pendingWrite.value = old;
      else {
        const checked = await dialog.confirm({ title: '上次保存结果待确认', msg: '请先到台账核对，上次记录已确认后再保存新内容。', confirmButtonText: '已核对' }).then(() => true, () => false);
        if (!checked) return;
        writes.remove(owner, old.payload.requestId);
      }
    }
    const retrying = Boolean(pendingWrite.value);
    const write = pendingWrite.value || await prepareWrite();
    if (!write || sessionUser.value?.id !== props.userId) return;
    if (!retrying) {
      write.snapshot = JSON.stringify(receiptPayload(form));
      write.recordId = write.id || '';
    }
    writes.set(owner, write);
    const result = write.recordId
      ? await receiptApi.update(write.recordId, write.payload)
      : await receiptApi.create(write.payload);
    if (sessionUser.value?.id !== props.userId) return;
    if (!result.error || !isUncertain(result.status)) writes.remove(owner, write.payload.requestId);
    if (result.error) {
      if (isUncertain(result.status)) {
        pendingWrite.value = write;
        error.value = '保存结果待确认。重试将使用同一份提交内容。';
      } else {
        pendingWrite.value = null;
        requiresReview.value = (retrying || standalone) && [404, 409].includes(result.status);
        error.value = requiresReview.value ? '请到台账核对最新记录后再处理。' : result.error;
      }
      return;
    }

    pendingWrite.value = null;
    error.value = '';
    draftRestored.value = false;
    rememberRecentCategory(write.payload.categoryId);
    if (standalone) emit('saved', result.data);
    else {
      Object.assign(form, entrySession.saved(write.payload));
      toast.success('已保存');
    }
  } catch (failure) {
    error.value = failure.message || '请先到台账核对保存结果';
  } finally {
    saving.value = false;
  }
}

async function clearEntry() {
  if (busy.value) return;
  const confirmed = await dialog.confirm({ title: '确认清空当前填写内容吗？' }).then(() => true, () => false);
  if (!confirmed || busy.value || sessionUser.value?.id !== props.userId) return;
  Object.assign(form, entrySession.clear());
  fieldError.value = null;
  draftRestored.value = false;
  error.value = '';
}

function viewLedger() {
  emit('view-ledger', form);
}

function resumeAfterReview() {
  requiresReview.value = false;
  error.value = '';
}

function openCategoryPicker() {
  if (busy.value) return;
  if (!productCategories.value.length || categoriesError.value) loadProductCategories({ force: true });
  categoryPickerVisible.value = true;
}

function chooseCategory(categoryId) {
  updateField('categoryId', categoryId || null);
  categoryPickerVisible.value = false;
}

function manageCategories() {
  categoryPickerVisible.value = false;
  if (busy.value) return;
  uni.navigateTo({ url: '/pages/categories/index' });
}
</script>

<template>
  <view class="receipt-editor">
    <wd-dialog :selector="dialogSelector" />
    <wd-toast v-if="!standalone" selector="receipt-create-toast" />

    <view class="entry-mode">
      <wd-segmented custom-class="receipt-segmented" :options="granularities" :value="profitMode ? 'profit' : form.granularity" :disabled="busy || profitBusy" @change="changeGranularity($event.value)">
        <template #label="{ option }">{{ option.payload }}</template>
      </wd-segmented>
    </view>
    <daily-profit-editor v-if="profitMode" :user-id="userId" :refresh="refresh" @busy="profitBusy = $event" />
    <template v-else>
      <view v-if="draftRestored" class="receipt-hint receipt-hint-box">已恢复草稿</view>

      <view class="panel entry-card">
        <view class="entry-pickers">
          <view class="entry-field" :class="{ 'has-error': fieldError?.key === 'period' }">
            <text class="field-label">收款日期</text>
            <receipt-period-picker :model-value="form.period" :precision="form.granularity" :today="today" :disabled="busy"
              title="收款日期" @update:model-value="updateField('period', $event)" />
            <text v-if="fieldError?.key === 'period'" class="entry-error error" role="alert">{{ fieldError.message }}</text>
          </view>
          <view class="entry-field">
            <text class="field-label">收款渠道</text>
            <receipt-channel-choice :model-value="form.channel" :disabled="busy" @update:model-value="updateField('channel', $event)" />
          </view>
        </view>

        <view class="entry-field entry-amount" :class="{ 'has-error': fieldError?.key === 'amount' }">
          <text class="field-label">收款金额</text>
          <wd-input type="digit" :disabled="busy" :error="fieldError?.key === 'amount'" :model-value="form.amount ?? ''"
            placeholder="0.00" custom-class="receipt-input" @update:model-value="updateField('amount', $event === '' ? null : $event)">
            <template #prefix><text class="entry-currency">¥</text></template>
          </wd-input>
          <text v-if="fieldError?.key === 'amount'" class="entry-error error" role="alert">{{ fieldError.message }}</text>
        </view>

        <view class="entry-field" :class="{ 'has-error': fieldError?.key === 'people' }">
          <text class="field-label">收款笔数</text>
          <wd-input type="number" :disabled="busy" :error="fieldError?.key === 'people'" :model-value="form.people ?? ''"
            placeholder="0" custom-class="receipt-input" @update:model-value="updateField('people', $event === '' ? null : $event)">
            <template #suffix><text class="entry-unit">笔</text></template>
          </wd-input>
          <text v-if="fieldError?.key === 'people'" class="entry-error error" role="alert">{{ fieldError.message }}</text>
        </view>

        <view class="entry-field entry-category-field">
          <view class="entry-field-head">
            <text class="field-label">商品品类<span class="entry-optional">（选填）</span></text>
          </view>
          <view class="entry-category-row">
            <view class="entry-category-trigger" :class="{ 'is-placeholder': !selectedCategory }" role="button"
              :aria-label="selectedCategory ? '商品品类：' + selectedCategory.name : '选择商品品类'" @tap="openCategoryPicker">
              <view class="entry-category-value">
                <template v-if="selectedCategory">
                  <CategoryIcon :icon-key="selectedCategory.iconKey" size="40rpx" />
                  <text class="entry-category-name">{{ selectedCategory.name }}</text>
                </template>
                <text v-else class="entry-category-placeholder">请选择品类</text>
              </view>
              <wd-icon name="down" size="26rpx" color="var(--app-text-muted)" />
            </view>
            <view class="entry-category-manage" role="button" @tap="manageCategories">
              <wd-icon name="settings" size="28rpx" color="var(--app-brand-strong)" />
              <text>管理</text>
            </view>
          </view>
          <view v-if="showCategoryHint" class="entry-category-hint" role="status">
            <view class="entry-category-hint-icon">!</view>
            <text>多笔收款含不同品类时，请留空</text>
          </view>
        </view>

        <view class="entry-field">
          <text class="field-label">备注</text>
          <wd-textarea v-model="form.remark" custom-class="receipt-input" :disabled="busy" :maxlength="200" auto-height
            placeholder="可填写活动、退款、异常波动等说明" />
        </view>
      </view>

      <view v-if="error" :class="pendingWrite || requiresReview ? 'receipt-hint receipt-hint-box' : 'entry-alert error'" role="alert">{{ error }}</view>
      <view v-if="pendingWrite" class="entry-actions">
        <wd-button type="info" variant="plain" custom-class="entry-secondary" :round="false" block :disabled="saving" @click="viewLedger">
          查看台账
        </wd-button>
        <wd-button custom-class="entry-primary" :round="false" block :loading="saving" :disabled="saving" @click="submit">
          重试保存
        </wd-button>
      </view>
      <view v-else-if="requiresReview" class="entry-actions" :class="{ 'is-single': record }">
        <wd-button v-if="!record" type="info" variant="plain" custom-class="entry-secondary" :round="false" block @click="resumeAfterReview">
          返回修改
        </wd-button>
        <wd-button custom-class="entry-primary" :round="false" block @click="viewLedger">查看台账</wd-button>
      </view>
      <view v-else class="entry-actions" :class="{ 'is-single': record }">
        <wd-button v-if="!record" type="info" variant="plain" custom-class="entry-secondary" :round="false" block :disabled="saving" @click="clearEntry">
          清空
        </wd-button>
        <wd-button custom-class="entry-primary" :round="false" block :loading="saving" :disabled="saving" @click="submit">保存</wd-button>
      </view>
    </template>
    <category-picker-sheet v-model:visible="categoryPickerVisible" :model-value="form.categoryId || ''"
      :categories="productCategories" :loading="categoriesLoading" :error="categoriesError"
      @select="chooseCategory" @manage="manageCategories" @retry="loadProductCategories({ force: true })" />
  </view>
</template>

<style scoped lang="scss">
.receipt-editor {
  .entry-mode { margin-bottom: var(--receipt-control-gap); }
  .entry-card {
    display: flex;
    flex-direction: column;
    gap: 22rpx;
  }
  .entry-pickers { display: grid; gap: 20rpx; }
  .entry-field { min-width: 0; }
  .entry-amount {
    :deep(.receipt-input) {
      border-color: var(--app-brand-border-2);
      --receipt-control-font-size: 18px;
      --wot-input-bg: var(--app-brand-bg-2);
      --wot-input-inner-color: var(--app-text-green);
      --wot-input-inner-placeholder-color: var(--app-placeholder-green);
    }
    :deep(.wd-input__inner) { font-weight: 700; font-variant-numeric: tabular-nums; }
  }
  .entry-currency { color: var(--app-text-green); font-size: var(--receipt-control-font-size); font-weight: 600; }
  .entry-unit { margin-left: 10rpx; color: var(--app-text-muted-2); font-size: var(--receipt-control-font-size); }
  .entry-error { display: block; margin-top: 8rpx; font-size: 25rpx; line-height: 1.45; }
  .entry-field-head { display: flex; align-items: center; justify-content: space-between; gap: 8rpx; }
  .entry-optional { color: var(--app-text-muted); font-size: 24rpx; font-weight: 400; }
  .entry-category-row { display: grid; grid-template-columns: minmax(0, 1fr) 132rpx; gap: 14rpx; }
  .entry-category-trigger {
    box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 10rpx;
    min-width: 0; height: var(--receipt-control-height); padding: 0 20rpx;
    border: 1rpx solid var(--app-border-input); border-radius: var(--receipt-control-radius); background: var(--app-surface);
  }
  .entry-category-trigger.is-placeholder { color: var(--app-text-muted); }
  .entry-category-value { display: flex; align-items: center; gap: 10rpx; min-width: 0; }
  .entry-category-name { overflow: hidden; color: var(--app-text); font-size: var(--receipt-control-font-size); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
  .entry-category-placeholder { color: var(--app-text-muted); font-size: var(--receipt-control-font-size); }
  .entry-category-manage {
    display: flex; align-items: center; justify-content: center; gap: 8rpx; box-sizing: border-box; height: var(--receipt-control-height);
    border: 1rpx solid var(--app-brand-border); border-radius: var(--receipt-control-radius); background: var(--app-brand-bg-2);
    color: var(--app-brand-strong); font-size: 27rpx; font-weight: 700;
  }
  .entry-category-hint {
    display: flex; align-items: center; gap: 8rpx; margin-top: 10rpx; padding: 10rpx 12rpx;
    border-radius: 12rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 23rpx; line-height: 1.35;
  }
  .entry-category-hint-icon {
    display: flex; align-items: center; justify-content: center; flex: none; width: 24rpx; height: 24rpx;
    border-radius: 50%; background: var(--app-warn-light); color: var(--app-warn-text-2); font-size: 17rpx; font-weight: 800;
  }

  .entry-field.has-error :deep(.receipt-input),
  .entry-field.has-error :deep(.picker-trigger) {
    border-color: var(--app-danger-soft);
    background: var(--app-danger-bg-3);
  }

  .entry-alert {
    margin: 0 0 16rpx;
    padding: 15rpx 20rpx;
    border: 1rpx solid var(--app-danger-border);
    border-radius: 16rpx;
    background: var(--app-danger-bg-3);
    font-size: 26rpx;
    line-height: 1.5;
  }
  .entry-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2.3fr);
    gap: 16rpx;

    &.is-single { grid-template-columns: minmax(0, 1fr); }

    :deep(.entry-primary), :deep(.entry-secondary) {
      width: 100%;
      min-height: 48px;
      padding: 0 16rpx;
      border-radius: 16rpx;
      font-size: 29rpx;
      font-weight: 600;
      --wot-button-radius-main: 16rpx;
    }
    :deep(.entry-primary) {
      background-color: var(--app-brand-btn);
      color: var(--app-white);
    }
    :deep(.entry-primary.wd-button--active) { background-color: var(--app-brand-btn-active); }
    :deep(.entry-secondary) {
      --wot-button-info-plain-bg: var(--app-card);
      --wot-button-info-color: var(--app-text-soft);
      --wot-button-info-plain-border: var(--app-border-soft-2);
    }
  }
}
</style>
