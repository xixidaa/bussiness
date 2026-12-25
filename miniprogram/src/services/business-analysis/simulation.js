import { roundDiv } from './money.js';

export const MARGIN_PRESETS = [1372, 1800, 2000, 2500];

export function simulateMargin({ S, C, marginBps, monthlyAverage = false }) {
  const goodsProfitCents = S == null ? null : roundDiv(S * marginBps, 10000);
  const profitCents = goodsProfitCents == null ? null : goodsProfitCents - (C || 0);
  return {
    S,
    C,
    marginBps,
    goodsProfitCents,
    profitCents,
    profitRate: profitCents == null || !S ? null : profitCents / S,
    monthlyAverageProfitCents: profitCents == null ? null : monthlyAverage ? roundDiv(profitCents, 12) : profitCents
  };
}

export function targetProfit({
  C,
  targetProfitCents,
  marginBps,
  businessDays,
  averageTicketCents,
  currentS
}) {
  const required = (C || 0) + (targetProfitCents || 0);
  if (!(marginBps > 0)) {
    if (required === 0) {
      return {
        available: true, targetRevenueCents: 0, dailyRevenueCents: 0,
        dailyTransactions: 0, differenceCents: currentS == null ? null : -(currentS || 0)
      };
    }
    return { available: false, reason: '毛利率为 0，无法反推目标营业额' };
  }
  const targetRevenueCents = roundDiv(required * 10000, marginBps);
  const dailyRevenueCents = roundDiv(targetRevenueCents, businessDays);
  const dailyTransactions = averageTicketCents > 0 && businessDays > 0
    ? Math.ceil(targetRevenueCents / (businessDays * averageTicketCents))
    : null;
  return {
    available: true,
    targetRevenueCents,
    dailyRevenueCents,
    dailyTransactions,
    differenceCents: currentS == null ? null : targetRevenueCents - currentS
  };
}

export function breakEven({ C, marginBps, businessDays, averageTicketCents, currentS }) {
  const required = C || 0;
  if (!(marginBps > 0)) {
    if (required > 0) return { available: false, reason: '毛利率为 0 且成本大于 0，无法保本' };
    return {
      available: true, monthlyRevenueCents: 0, dailyRevenueCents: 0,
      dailyTransactions: 0, completionRate: null
    };
  }
  const monthlyRevenueCents = roundDiv(required * 10000, marginBps);
  const dailyRevenueCents = roundDiv(monthlyRevenueCents, businessDays);
  const dailyTransactions = averageTicketCents > 0 && businessDays > 0
    ? Math.ceil(monthlyRevenueCents / (businessDays * averageTicketCents))
    : null;
  const completionRate = monthlyRevenueCents > 0 && currentS != null ? currentS / monthlyRevenueCents : null;
  return {
    available: true,
    monthlyRevenueCents,
    dailyRevenueCents,
    dailyTransactions,
    completionRate
  };
}
