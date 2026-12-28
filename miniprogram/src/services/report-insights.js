import { formatMoney } from './period.js';

export const REPORT_INSIGHT_THRESHOLDS = {
  flatPercent: 3,
  concentrationShare: 70,
  lowCoveragePercent: 80,
  marginPoint: 1
};

const hasValue = (value) => typeof value === 'number' && Number.isFinite(value);

function signedPercent(value) {
  if (!hasValue(value)) return '—';
  if (value === 0) return '持平';
  return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}%`;
}

function marginPercent(total) {
  return total && total.coveredAmountCents > 0
    ? total.profitCents / total.coveredAmountCents * 100
    : null;
}

function hasMissingPeriods(report) {
  const points = report.trend?.series?.[0]?.points;
  return Array.isArray(points) && points.length > 0 && report.trend.recorded < points.length;
}

function makeInsight({ key, tag, direction = '', tone = 'info', headline, meaning = '', action = '', priority }) {
  return {
    key,
    direction,
    tag,
    tone,
    headline,
    meaning,
    action,
    text: [headline, meaning, action ? `建议：${action}` : ''].filter(Boolean).join(' '),
    priority
  };
}

function summaryInsight(report, thresholds) {
  const { current, previous, change } = report;
  if (!current?.hasData) return null;
  const amountChange = change?.amount;
  const hasComparison = hasValue(amountChange);
  const significant = hasComparison && Math.abs(amountChange) >= thresholds.flatPercent;
  const growth = significant && amountChange > 0;
  const decline = significant && amountChange < 0;
  const flat = hasComparison && !significant;
  let tone = 'info';
  let headline;
  if (growth) {
    tone = 'good';
    headline = `收款较上期增长 ${Math.abs(amountChange).toFixed(1)}%，多收 ${formatMoney(Math.abs(current.amount - previous.amount))}`;
  } else if (decline) {
    tone = 'bad';
    headline = `收款较上期下降 ${Math.abs(amountChange).toFixed(1)}%，少收 ${formatMoney(Math.abs(current.amount - previous.amount))}`;
  } else if (flat) {
    headline = '收款较上期基本持平';
  } else {
    headline = `本期收款 ${formatMoney(current.amount)}`;
  }

  let meaning = '';
  let action = '';
  if (hasComparison) {
    const peopleDelta = current.people - previous.people;
    const hasAverage = hasValue(current.average) && hasValue(previous.average);
    const averageDelta = hasAverage ? current.average - previous.average : null;
    const averagePercent = change?.average;
    const peoplePercent = change?.people;
    if (!significant) {
      meaning = `本期收款 ${formatMoney(current.amount)}，笔数 ${current.people} 笔（${signedPercent(peoplePercent)}），客单价 ${hasValue(current.average) ? formatMoney(current.average) : '暂无'}（${signedPercent(averagePercent)}）`;
    } else if (peopleDelta > 0) {
      if (averageDelta !== null && averagePercent <= -thresholds.flatPercent) {
        meaning = `笔数多 ${peopleDelta} 笔（${signedPercent(peoplePercent)}），但客单价下降 ${Math.abs(averagePercent).toFixed(1)}%，${growth ? '增长主要靠笔数增加' : '客单价下降拖累了收款'}`;
      } else if (averageDelta !== null && averagePercent >= thresholds.flatPercent) {
        meaning = `笔数多 ${peopleDelta} 笔（${signedPercent(peoplePercent)}），客单价也提高 ${averagePercent.toFixed(1)}%，量价齐升`;
      } else {
        meaning = `笔数多 ${peopleDelta} 笔（${signedPercent(peoplePercent)}）${growth ? '，是收款增长的主要原因' : '，但客单价基本持平'}`;
      }
    } else if (peopleDelta < 0) {
      if (averageDelta !== null && averagePercent >= thresholds.flatPercent) {
        meaning = growth
          ? `笔数少 ${Math.abs(peopleDelta)} 笔（${signedPercent(peoplePercent)}），但客单价提高 ${averagePercent.toFixed(1)}%，带动收款增长`
          : `笔数少 ${Math.abs(peopleDelta)} 笔（${signedPercent(peoplePercent)}），客单价虽提高 ${averagePercent.toFixed(1)}%，但没能抵消单量下滑`;
      } else if (averageDelta !== null && averagePercent <= -thresholds.flatPercent) {
        meaning = `笔数少 ${Math.abs(peopleDelta)} 笔（${signedPercent(peoplePercent)}），客单价也下降 ${Math.abs(averagePercent).toFixed(1)}%，量价齐跌`;
      } else {
        meaning = `笔数少 ${Math.abs(peopleDelta)} 笔（${signedPercent(peoplePercent)}），是收款${growth ? '变化' : '下降'}的主要原因`;
      }
    } else if (hasAverage && Math.abs(averagePercent) >= thresholds.flatPercent) {
      meaning = `笔数基本不变（${current.people} 笔），收款变化主要来自客单价${averageDelta > 0 ? '提高' : '下降'}（${signedPercent(averagePercent)}）`;
    } else {
      meaning = `笔数与客单价都和上期接近（${current.people} 笔，客单价 ${hasValue(current.average) ? formatMoney(current.average) : '暂无'}）`;
    }
    if (decline) {
      if (peopleDelta < 0) {
        action = hasMissingPeriods(report)
          ? '本期有缺录，建议先核对数据完整性，再重点看笔数减少的原因。'
          : '建议重点看笔数减少的原因（日期或渠道）。';
      }
      else if (averageDelta !== null && averageDelta < 0) action = '建议关注客单价下降，核对是否折扣或低价单增多。';
      else {
        action = hasMissingPeriods(report)
          ? '本期有缺录，建议先核对数据完整性，再重点排查下降最多的渠道。'
          : '建议重点排查下降最多的渠道。';
      }
    } else if (growth && peopleDelta < 0) {
      action = '建议关注笔数下滑趋势，别只靠客单价增长。';
    } else if (growth && averageDelta !== null && averageDelta < 0 && averagePercent <= -thresholds.flatPercent) {
      action = '客单价在下降，留意是否低价单或折扣变多。';
    }
  } else {
    meaning = `笔数 ${current.people} 笔${hasValue(current.average) ? `，客单价 ${formatMoney(current.average)}` : ''}`;
  }
  return makeInsight({
    key: 'summary',
    direction: growth ? 'up' : decline ? 'down' : '',
    tag: '总评',
    tone,
    headline,
    meaning: meaning ? meaning + '。' : '',
    action: action,
    priority: 10
  });
}

function channelInsight(report, thresholds) {
  const { current, previous, slices, change } = report;
  if (!current?.hasData || !(current.amount > 0) || !Array.isArray(slices) || !slices.length) return null;
  const top = slices[0];
  if (!hasValue(top.share)) return null;
  const comparable = hasValue(change?.amount) && previous?.amount > 0;
  const concentrated = top.share >= thresholds.concentrationShare;
  const details = [];
  let largest = null;
  let drop = null;
  if (comparable && hasValue(top.before)) {
    const beforeShare = top.before / previous.amount * 100;
    const delta = top.share - beforeShare;
    if (Math.abs(delta) >= 0.05) {
      details.push(`${top.label}占比较上期${delta > 0 ? '提升' : '下降'} ${Math.abs(delta).toFixed(1)} 个百分点`);
    }
  }
  if (comparable) {
    for (const row of slices) {
      if (!hasValue(row.before)) continue;
      const delta = row.value - row.before;
      if (!largest || Math.abs(delta) > Math.abs(largest.delta)) largest = { row, delta };
      if (delta < 0 && (!drop || delta < drop.delta)) drop = { row, delta };
    }
    if (largest && largest.delta !== 0) {
      details.push(`${largest.row.label}${largest.delta > 0 ? '多收' : '少收'} ${formatMoney(Math.abs(largest.delta))}，变化最大`);
    }
  }
  if (concentrated) {
    if (slices.length > 1) details.push(`其他渠道合计只占 ${Math.max(0, 100 - top.share).toFixed(1)}%`);
    else details.push('本期仅该渠道有收款');
  }
  const headline = concentrated
    ? `${top.label}占 ${top.share.toFixed(1)}%，收入高度依赖单一渠道`
    : `${top.label}仍是第一大渠道，占 ${top.share.toFixed(1)}%`;
  let action = '';
  if (concentrated && drop) {
    action = `建议核对${drop.row.label}收款是否漏录，并关注单一渠道集中度。`;
  } else if (concentrated) {
    action = '建议关注单一渠道收款稳定性，核对其他渠道是否有漏录。';
  } else if (drop) {
    action = `建议核对${drop.row.label}收款是否漏录或客户付款方式变化。`;
  }
  return makeInsight({
    key: 'channel',
    tag: '渠道',
    tone: concentrated ? 'warn' : 'info',
    headline,
    meaning: details.length ? details.join('；') + '。' : '',
    action,
    priority: 20
  });
}

function lossPeriods(rows, start, end, type) {
  if (!Array.isArray(rows)) return { count: 0, totalCents: 0 };
  if (type === 'year') {
    const months = new Map();
    for (const row of rows) {
      if (row.period < start || row.period > end || !hasValue(row.profitCents)) continue;
      const month = row.period.slice(0, 7);
      months.set(month, (months.get(month) || 0) + row.profitCents);
    }
    const negative = [...months.values()].filter((value) => value < 0);
    return { count: negative.length, totalCents: negative.reduce((total, value) => total + value, 0) };
  }
  const negative = rows.filter((row) =>
    row.period >= start && row.period <= end && hasValue(row.profitCents) && row.profitCents < 0);
  return {
    count: negative.length,
    totalCents: negative.reduce((total, row) => total + row.profitCents, 0)
  };
}

function profitInsight(report, profit, thresholds) {
  if (!report?.current?.hasData || !profit?.current?.hasData) return null;
  const current = profit.current;
  const previous = profit.previous;
  const rate = marginPercent(current);
  const previousRate = marginPercent(previous);
  const comparable = Boolean(previous?.hasData) && hasValue(report.change?.amount);
  const difference = comparable ? current.profitCents - previous.profitCents : null;
  const rateDelta = rate !== null && previousRate !== null ? rate - previousRate : null;
  const loss = lossPeriods(profit.rows, report.current.start, report.current.end, report.current.type);
  const profitDown = comparable && difference < 0;
  const marginDown = comparable && rateDelta !== null && rateDelta <= -thresholds.marginPoint;
  const revenueUp = comparable && report.change.amount > 0;
  const notGrowingProfit = revenueUp && (profitDown || marginDown);
  const profitPercent = comparable && previous.profitCents > 0
    ? difference / previous.profitCents * 100
    : null;
  let tone = 'info';
  let headline;
  let interpretation = '';
  let action = '';
  if (notGrowingProfit) {
    tone = 'warn';
    headline = `收款增长但${profitDown ? '毛利额' : '毛利率'}下降，需关注`;
    interpretation = '新增收款的盈利质量偏弱';
    action = '建议核对低毛利商品、折扣让利或渠道结构变化。';
  } else if (current.profitCents < 0) {
    tone = 'bad';
    headline = `本期毛利 ${formatMoney(current.profitCents / 100)}，仍在亏损`;
    action = '建议核对亏损来源，优先排查高成本或低毛利商品。';
  } else if (comparable && difference > 0) {
    tone = 'good';
    headline = `毛利较上期多赚 ${formatMoney(difference / 100)}`;
    if (rateDelta !== null && rateDelta > 0) interpretation = '毛利率提升，盈利效率改善';
    else if (rateDelta !== null && rateDelta < -0.05) interpretation = '毛利增加但毛利率下降，主要靠规模带动';
  } else if (comparable && difference < 0) {
    tone = 'bad';
    headline = `毛利较上期少赚 ${formatMoney(Math.abs(difference) / 100)}`;
    if (profitPercent !== null && hasValue(report.change.amount)) {
      interpretation = profitPercent < report.change.amount
        ? '毛利降幅大于收款降幅，盈利效率变差'
        : '毛利与收款同步下降';
    }
    action = '建议关注成本或让利变化，核对高毛利商品销售。';
  } else if (comparable) {
    headline = '毛利与上期持平';
    interpretation = '毛利额与上期基本持平';
  } else {
    headline = `本期毛利 ${formatMoney(current.profitCents / 100)}`;
  }
  if (loss.count > 0) {
    tone = tone === 'bad' ? 'bad' : 'warn';
    if (!action) action = `建议核对负毛利${report.current.type === 'year' ? '月份' : '日期'}的记录。`;
  }
  const details = [];
  if (headline.startsWith('本期毛利')) {
    if (rate !== null) details.push(`毛利率 ${rate.toFixed(2)}%`);
  } else {
    details.push(`本期毛利 ${formatMoney(current.profitCents / 100)}${rate !== null ? `，毛利率 ${rate.toFixed(2)}%` : ''}`);
  }
  if (comparable) {
    const comparison = [];
    const skipDifference = headline.startsWith('毛利较上期') || headline === '毛利与上期持平';
    if (!skipDifference) {
      comparison.push(difference === 0
        ? '与上期持平'
        : `较上期${difference > 0 ? '多赚' : '少赚'} ${formatMoney(Math.abs(difference) / 100)}`);
    }
    if (rateDelta !== null && Math.abs(rateDelta) >= 0.05) {
      comparison.push(`毛利率${rateDelta > 0 ? '提升' : '下降'} ${Math.abs(rateDelta).toFixed(1)} 个百分点`);
    }
    if (comparison.length) details.push(comparison.join('，'));
  }
  if (interpretation) details.push(interpretation);
  if (loss.count > 0) {
    const unit = report.current.type === 'year' ? '个月' : '天';
    details.push(`其中 ${loss.count} ${unit}毛利为负，合计亏损 ${formatMoney(Math.abs(loss.totalCents) / 100)}`);
  }
  return makeInsight({
    key: 'profit',
    direction: notGrowingProfit || current.profitCents < 0 ? '' : difference > 0 ? 'up' : difference < 0 ? 'down' : '',
    tag: '毛利',
    tone,
    headline,
    meaning: details.length ? details.join('；') + '。' : '',
    action,
    priority: 25
  });
}

function rhythmInsight(report, type, thresholds) {
  const trend = report.trend;
  const points = trend?.series?.[0]?.points;
  if (!Array.isArray(points) || !points.length) return null;
  const peak = points[trend.peak];
  if (!peak?.hasData) return null;
  const value = (point) => point.hasData ? point.value : 0;
  let headline;
  let meaning = '';
  let action = '';

  if (type === 'week') {
    headline = `最高日为 ${peak.period.slice(5)}（${formatMoney(peak.value)}）`;
    if (trend.recorded === points.length) {
      const weekdayAverage = points.slice(0, 5).reduce((total, point) => total + value(point), 0) / 5;
      const weekendAverage = points.slice(5, 7).reduce((total, point) => total + value(point), 0) / 2;
      const difference = weekdayAverage > 0 ? (weekendAverage - weekdayAverage) / weekdayAverage * 100 : null;
      if (difference === null) {
        meaning = `周末日均 ${formatMoney(weekendAverage)}，工作日日均 ${formatMoney(weekdayAverage)}`;
      } else if (Math.abs(difference) < thresholds.flatPercent) {
        meaning = `周末日均 ${formatMoney(weekendAverage)}，和工作日日均 ${formatMoney(weekdayAverage)} 接近`;
      } else if (difference > 0) {
        meaning = `周末日均 ${formatMoney(weekendAverage)}，比工作日（${formatMoney(weekdayAverage)}）高 ${difference.toFixed(1)}%，周末收款更好`;
      } else {
        meaning = `周末日均 ${formatMoney(weekendAverage)}，比工作日（${formatMoney(weekdayAverage)}）低 ${Math.abs(difference).toFixed(1)}%，周末收款偏弱`;
        action = '周末收款明显偏低，建议核对周末是否有漏录或客流减少。';
      }
    }
  } else if (type === 'month') {
    headline = `最高日为 ${peak.period.slice(5)}（${formatMoney(peak.value)}）`;
    const segments = [0, 0, 0];
    for (const point of points) {
      if (!point.hasData) continue;
      const day = Number(point.period.slice(8));
      segments[day <= 10 ? 0 : day <= 20 ? 1 : 2] += point.value;
    }
    const total = segments.reduce((sum, item) => sum + item, 0);
    if (total > 0) {
      const shares = segments.map((item) => item / total * 100);
      const labels = ['上旬', '中旬', '下旬'];
      const maxIndex = shares.reduce((best, share, index) => share > shares[best] ? index : best, 0);
      const spread = Math.max(...shares) - Math.min(...shares);
      const shareText = shares.map((share) => `${share.toFixed(1)}%`).join('/');
      meaning = spread < 5
        ? `上旬/中旬/下旬分别占 ${shareText}，分布较均匀`
        : `上旬/中旬/下旬分别占 ${shareText}，收款主要集中在${labels[maxIndex]}`;
      if (shares[maxIndex] >= 50) action = `收款集中在${labels[maxIndex]}，建议留意其他时段的收款情况。`;
    }
  } else {
    const month = Number(peak.period.slice(5));
    headline = `最高月为 ${month} 月（${formatMoney(peak.value)}${report.current.amount > 0
      ? `，占全年 ${(peak.value / report.current.amount * 100).toFixed(1)}%` : ''}）`;
    const firstHalf = points.slice(0, 6).reduce((total, point) => total + value(point), 0);
    const secondHalf = points.slice(6, 12).reduce((total, point) => total + value(point), 0);
    if (firstHalf + secondHalf > 0) {
      if (firstHalf > 0) {
        const halfDelta = (secondHalf - firstHalf) / firstHalf * 100;
        meaning = Math.abs(halfDelta) < thresholds.flatPercent
          ? `上半年 ${formatMoney(firstHalf)}、下半年 ${formatMoney(secondHalf)}，基本持平`
          : `上半年 ${formatMoney(firstHalf)}、下半年 ${formatMoney(secondHalf)}，下半年比上半年${halfDelta > 0 ? '高' : '低'} ${Math.abs(halfDelta).toFixed(1)}%`;
      } else {
        meaning = `上半年 ${formatMoney(firstHalf)}、下半年 ${formatMoney(secondHalf)}`;
      }
    }
    let up = 0;
    let down = 0;
    let comparisons = 0;
    for (let index = 1; index < points.length; index += 1) {
      if (!points[index].hasData || !points[index - 1].hasData) continue;
      comparisons += 1;
      if (points[index].value > points[index - 1].value) up += 1;
      else if (points[index].value < points[index - 1].value) down += 1;
    }
    if (comparisons >= 3) {
      const trendText = up > down
        ? `增长月份多于下降月份（${up} 增 ${down} 降），整体偏上升`
        : down > up
          ? `下降月份多于增长月份（${up} 增 ${down} 降），整体偏下降`
          : `增长和下降月份数量相同（各 ${up} 个）`;
      meaning += `${meaning ? '；' : ''}相邻有记录月份中，${trendText}`;
      if (down > up) action = '建议重点复盘环比下降月份的原因。';
    }
  }
  return makeInsight({
    key: 'rhythm',
    tag: '节奏',
    tone: 'info',
    headline,
    meaning: meaning ? meaning + '。' : '',
    action,
    priority: 30
  });
}

function buildNotes(report, profit, thresholds, type) {
  const notes = [];
  const points = report.trend?.series?.[0]?.points;
  if (Array.isArray(points) && points.length && report.trend.recorded < points.length) {
    const unit = type === 'year' ? '个月' : '天';
    notes.push(`本期有 ${points.length - report.trend.recorded} ${unit}未录入，相关结论以已录入数据为准。`);
  }
  if (type === 'month' && report.unsplit) {
    notes.push('上/中/下旬占比仅按日明细计算，不含仅有月汇总的渠道。');
  }
  if (profit?.current?.hasData) {
    if (profit.current.fullDays > 0) notes.push(`毛利含 ${profit.current.fullDays} 天全店毛利。`);
    if (report.current.people > 0) {
      const coverage = profit.current.covered / report.current.people * 100;
      if (coverage < 100) {
        notes.push(`毛利已覆盖 ${profit.current.covered} / ${report.current.people} 笔（${coverage.toFixed(0)}%）${coverage < thresholds.lowCoveragePercent ? '，结论仅代表已填毛利的记录。' : '。'}`);
      }
    }
    if (report.unsplit) notes.push('毛利仅统计日明细部分，不含仅有月汇总的渠道。');
  } else if (profit) {
    notes.push('本期暂无毛利记录，未生成毛利结论。');
  }
  return notes;
}

export function buildReportInsights({ type, report, profit = null, thresholds = REPORT_INSIGHT_THRESHOLDS }) {
  if (!report?.current?.hasData) return { insights: [], notes: [] };
  const reportType = type || report.current.type;
  const candidates = [
    summaryInsight(report, thresholds),
    channelInsight(report, thresholds),
    profitInsight(report, profit, thresholds),
    rhythmInsight(report, reportType, thresholds)
  ].filter(Boolean).sort((left, right) => left.priority - right.priority);
  return {
    insights: candidates.slice(0, 4),
    notes: buildNotes(report, profit, thresholds, reportType)
  };
}
