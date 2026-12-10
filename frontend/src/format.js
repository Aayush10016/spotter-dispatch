export const labels = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'];
export const colors = ['#25816c', '#c18c25', '#dd7337', '#c34549', '#762b49'];
export const riskColor = level => level == null ? '#798593' : colors[level];
export function blendRiskColor(first, second, fraction) {
  if (first == null || second == null) return riskColor(null);
  const a = riskColor(first), b = riskColor(second);
  return '#' + [1,3,5].map(i => Math.round(parseInt(a.slice(i,i+2),16)*(1-fraction) + parseInt(b.slice(i,i+2),16)*fraction).toString(16).padStart(2,'0')).join('');
}
export function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}
export function segmentPositions(route, a, b) {
  return [[a.lat, a.lon], ...route.geometry.coordinates.slice(a.geometry_index + 1, b.geometry_index + 1).map(([lon, lat]) => [lat, lon]), [b.lat, b.lon]];
}
export function localInput(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const dateTime = value => new Date(value).toLocaleString([], {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});
