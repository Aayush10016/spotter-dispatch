export const labels = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'];
export const colors = ['#25816c', '#c18c25', '#dd7337', '#c34549', '#762b49'];
export const darkTextColors = ['#3fc49a', '#eab33a', '#f28b50', '#f0686d', '#e574a4'];
export const riskColor = level => level == null ? '#798593' : colors[level];
export const riskTextColor = (level, theme = 'light') =>
  level == null ? (theme === 'dark' ? '#9aa8b8' : '#657481') : theme === 'dark' ? darkTextColors[level] : colors[level];

export const HEATMAP_METRICS = {
  risk: {
    label: 'Load-adjusted risk',
    items: labels.map((label, i) => ({ label, color: colors[i] })),
  },
  wind: {
    label: 'Wind (mph)',
    items: [
      { label: '<25', color: colors[0] },
      { label: '25–<35', color: colors[1] },
      { label: '35–<45', color: colors[2] },
      { label: '45–<55', color: colors[3] },
      { label: '≥55 mph', color: colors[4] },
    ],
  },
  rain: {
    label: 'Rain (in/hr)',
    items: [
      { label: '<0.10', color: colors[0] },
      { label: '0.10–<0.25', color: colors[1] },
      { label: '0.25–<0.50', color: colors[2] },
      { label: '0.50–1.00', color: colors[3] },
      { label: '>1.00 in/hr', color: colors[4] },
    ],
  },
  snow: {
    label: 'Snow (in/hr)',
    items: [
      { label: '<0.5', color: colors[0] },
      { label: '0.5–<1.0', color: colors[1] },
      { label: '1.0–<2.0', color: colors[2] },
      { label: '2.0–3.0', color: colors[3] },
      { label: '>3.0 in/hr', color: colors[4] },
    ],
  },
};

export function metricLevel(metric, point, hourIdx) {
  if (!point) return null;
  if (metric === 'wind') {
    const v = point.winds?.[hourIdx];
    if (v == null) return null;
    return v >= 55 ? 4 : v >= 45 ? 3 : v >= 35 ? 2 : v >= 25 ? 1 : 0;
  }
  if (metric === 'rain') {
    const v = point.rains?.[hourIdx];
    if (v == null) return null;
    return v > 1 ? 4 : v >= 0.5 ? 3 : v >= 0.25 ? 2 : v >= 0.1 ? 1 : 0;
  }
  if (metric === 'snow') {
    const v = point.snows?.[hourIdx];
    if (v == null) return null;
    return v > 3 ? 4 : v >= 2 ? 3 : v >= 1 ? 2 : v >= 0.5 ? 1 : 0;
  }
  return point.levels?.[hourIdx] ?? null;
}

export function blendRiskColor(first, second, fraction) {
  if (first == null || second == null) return riskColor(null);
  const a = riskColor(first), b = riskColor(second);
  return '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - fraction) + parseInt(b.slice(i, i + 2), 16) * fraction).toString(16).padStart(2, '0')).join('');
}

export function blendMetricColor(metric, point, frame) {
  const lo = Math.floor(frame), hi = Math.min(48, Math.ceil(frame));
  return blendRiskColor(metricLevel(metric, point, lo), metricLevel(metric, point, hi), frame - lo);
}

export function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export function segmentPositions(route, a, b) {
  return [[a.lat, a.lon], ...route.geometry.coordinates.slice(a.geometry_index + 1, b.geometry_index + 1).map(([lon, lat]) => [lat, lon]), [b.lat, b.lon]];
}

function splitAtMidpoint(pts) {
  if (pts.length < 2) return [pts, pts];
  let total = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    const midLat = ((pts[i][0] + pts[i - 1][0]) * Math.PI) / 360;
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * Math.cos(midLat));
    total += d;
    cum.push(total);
  }
  const half = total / 2;
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] >= half) {
      const span = cum[i] - cum[i - 1];
      const ratio = span > 0 ? (half - cum[i - 1]) / span : 0.5;
      const mid = [
        pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * ratio,
        pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * ratio,
      ];
      return [
        [...pts.slice(0, i), mid],
        [mid, ...pts.slice(i)],
      ];
    }
  }
  return [pts, [pts[pts.length - 1]]];
}

// Builds Voronoi-matched polyline runs so colored miles on the map match summary risk_miles 1:1.
export function voronoiSegments(route) {
  const cps = route?.checkpoints || [];
  if (cps.length < 2) return [];
  const rawRuns = [];
  for (let i = 0; i < cps.length - 1; i++) {
    const a = cps[i], b = cps[i + 1];
    const [firstHalf, secondHalf] = splitAtMidpoint(segmentPositions(route, a, b));
    rawRuns.push({ positions: firstHalf, level: a.risk.level });
    rawRuns.push({ positions: secondHalf, level: b.risk.level });
  }
  const merged = [];
  for (const run of rawRuns) {
    const prev = merged[merged.length - 1];
    if (prev && prev.level === run.level) {
      prev.positions.push(...run.positions.slice(1));
    } else {
      merged.push({ positions: [...run.positions], level: run.level });
    }
  }
  return merged;
}

export function localInput(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const dateTime = value => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
