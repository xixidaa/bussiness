// 仅供私人构建。值会进入手机 H5 与微信包，公开部署应留空。
export const loginPrefill = {
  account: import.meta.env.VITE_MOBILE_PREFILL_ACCOUNT || '',
  password: import.meta.env.VITE_MOBILE_PREFILL_PASSWORD || ''
};
