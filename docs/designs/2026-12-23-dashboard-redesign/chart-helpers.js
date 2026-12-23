function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function renderTrend(el, opts) {
  const w = opts.width || 338, h = opts.height || 168;
  const pad = { l: 34, r: 8, t: 12, b: 24 };
  const vals = opts.values;
  const maxY = opts.maxY || Math.ceil(Math.max(...vals) / 500) * 500;
  const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  const x = i => pad.l + pw * i / (vals.length - 1);
  const y = v => pad.t + ph - (v / maxY) * ph;
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const solidCount = pts.length - 2; // 最后一段（今日）画虚线
  const solidPts = pts.slice(0, solidCount + 1);
  const todayPts = pts.slice(solidCount);
  const lineColor = opts.color || '#0f766e';
  const uid = opts.uid || 'g1';
  const ticks = opts.ticks || [0, 500, 1000, 1500];
  const labelIdx = opts.labels ? opts.labels : [0, 6, 12, 18, vals.length - 1].filter((v, i, a) => a.indexOf(v) === i);

  let svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;overflow:visible">`;
  svg += `<defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${lineColor}" stop-opacity="${opts.areaOpacity ?? 0.2}"/><stop offset="100%" stop-color="${lineColor}" stop-opacity="0.01"/></linearGradient></defs>`;
  ticks.forEach(t => {
    if (t > maxY) return;
    svg += `<line x1="${pad.l}" y1="${y(t)}" x2="${w - pad.r}" y2="${y(t)}" stroke="#e7efec" stroke-width="1" ${t === 0 ? '' : 'stroke-dasharray="3 3"'}/>`;
    svg += `<text x="${pad.l - 6}" y="${y(t) + 3}" text-anchor="end" font-size="9" fill="#7d8f98">${t >= 1000 ? (t / 1000) + 'k' : t}</text>`;
  });
  if (!opts.noArea) {
    const areaD = smoothPath(pts) + ` L${pts[pts.length - 1][0].toFixed(1)},${y(0)} L${pts[0][0].toFixed(1)},${y(0)} Z`;
    svg += `<path d="${areaD}" fill="url(#${uid})"/>`;
  }
  if (opts.secondValues) {
    const spts = opts.secondValues.map((v, i) => [x(i), y(v)]);
    svg += `<path d="${smoothPath(spts)}" fill="none" stroke="${opts.secondColor || '#a3b5bd'}" stroke-width="1.8" stroke-dasharray="4 4" stroke-linecap="round"/>`;
  }
  svg += `<path d="${smoothPath(solidPts)}" fill="none" stroke="${lineColor}" stroke-width="2.4" stroke-linecap="round"/>`;
  svg += `<path d="${smoothPath(todayPts)}" fill="none" stroke="${lineColor}" stroke-width="2.4" stroke-dasharray="4 3" stroke-linecap="round"/>`;

  if (opts.selectedIndex != null && opts.selectedIndex >= 0) {
    const sx = x(opts.selectedIndex), sy = y(vals[opts.selectedIndex]);
    svg += `<line x1="${sx}" y1="${pad.t}" x2="${sx}" y2="${y(0)}" stroke="#9fb8b2" stroke-width="1" stroke-dasharray="3 3"/>`;
    svg += `<circle cx="${sx}" cy="${sy}" r="5" fill="#fff" stroke="${lineColor}" stroke-width="2.5"/>`;
  }
  // 今日点
  const tx = pts[pts.length - 1][0], ty = pts[pts.length - 1][1];
  svg += `<circle cx="${tx}" cy="${ty}" r="4" fill="${lineColor}"/>`;

  (opts.xLabels || []).forEach(({ index, text }) => {
    svg += `<text x="${x(index)}" y="${h - 5}" text-anchor="middle" font-size="9" fill="${text === '今日' ? lineColor : '#7d8f98'}" font-weight="${text === '今日' ? 600 : 400}">${text}</text>`;
  });
  svg += '</svg>';
  el.innerHTML = svg;
}

function renderDonut(el, slices, opts = {}) {
  const size = opts.size || 112;
  const stroke = opts.stroke || 16;
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  let offset = 0;
  let circles = '';
  slices.forEach(s => {
    const len = (s.percent / 100) * c;
    circles += `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${stroke}" stroke-dasharray="${(len - 1.6).toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
    offset += len;
  });
  el.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${circles}</svg>`;
}
