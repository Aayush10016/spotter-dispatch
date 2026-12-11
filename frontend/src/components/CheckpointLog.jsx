import React, { forwardRef, useMemo } from 'react';
import { riskTextColor, dateTime } from '../format';

/** Filterable checkpoint log synchronized with map markers. */
const CheckpointLog = forwardRef(function CheckpointLog(
  { data, route, theme, filter, onChangeFilter, activeCheckpoint, rowRefs, onSelectRow, onBackToMap },
  ref
) {
  const filteredCheckpoints = useMemo(() => {
    if (!route) return [];
    return route.checkpoints
      .map((cp, index) => ({ cp, index }))
      .filter(({ cp }) => {
        const lvl = cp.risk.level;
        if (filter === 'moderate') return lvl == null || lvl >= 1;
        if (filter === 'severe') return lvl == null || lvl >= 3;
        return true;
      });
  }, [route, filter]);

  const stats = useMemo(() => {
    let peakWind = 0;
    let peakRain = 0;
    let peakSnow = 0;
    let moderateCount = 0;
    let severeCount = 0;
    for (const c of route.checkpoints) {
      if (c.weather) {
        peakWind = Math.max(peakWind, c.weather.wind ?? 0);
        peakRain = Math.max(peakRain, c.weather.rain ?? 0);
        peakSnow = Math.max(peakSnow, c.weather.snow ?? 0);
      }
      if (c.risk.level == null || c.risk.level >= 1) moderateCount += 1;
      if (c.risk.level == null || c.risk.level >= 3) severeCount += 1;
    }
    return { peakWind, peakRain, peakSnow, moderateCount, severeCount };
  }, [route]);

  return (
    <section className="details" ref={ref}>
      <div className="details-heading">
        <div>
          <span className="eyebrow">CHECKPOINT LOG / {route.name}</span>
          <h2>Conditions when you get there.</h2>
        </div>
        <div className="details-controls">
          <div className="filter-pills" role="group" aria-label="Filter checkpoints">
            <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => onChangeFilter('all')}>
              All ({route.checkpoints.length})
            </button>
            <button type="button" className={filter === 'moderate' ? 'active' : ''} onClick={() => onChangeFilter('moderate')}>
              Moderate+ ({stats.moderateCount})
            </button>
            <button type="button" className={filter === 'severe' ? 'active' : ''} onClick={() => onChangeFilter('severe')}>
              Severe / No Travel ({stats.severeCount})
            </button>
          </div>
          <span className="details-meta">Analysis {dateTime(data.generated_at)}</span>
          <button type="button" className="link-chip" onClick={onBackToMap}>
            ↑ Back to map
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <span>Peak Wind</span>
          <strong>{stats.peakWind.toFixed(1)} mph</strong>
        </div>
        <div className="kpi-card">
          <span>Max Rain</span>
          <strong>{stats.peakRain.toFixed(2)} in/hr</strong>
        </div>
        <div className="kpi-card">
          <span>Max Snow</span>
          <strong>{stats.peakSnow.toFixed(2)} in/hr</strong>
        </div>
        <div className="kpi-card">
          <span>Escalated Points</span>
          <strong>{stats.moderateCount} / {route.checkpoints.length}</strong>
        </div>
      </div>

      <div className="table-scroll">
        <table className="checkpoint-table">
          <thead>
            <tr>
              <th>Checkpoint</th>
              <th>Distance</th>
              <th>Arrival</th>
              <th>Wind</th>
              <th>Rain</th>
              <th>Snow</th>
              <th>Risk &amp; reason</th>
            </tr>
          </thead>
          <tbody>
            {filteredCheckpoints.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty-filter">
                  No checkpoints match this filter on {route.name}.
                </td>
              </tr>
            ) : (
              filteredCheckpoints.map(({ cp: p, index: i }) => {
                const label = i === 0 ? 'Origin' : i === route.checkpoints.length - 1 ? 'Destination' : `Checkpoint ${i}`;
                const isSelected = activeCheckpoint?.index === i;
                return (
                  <tr
                    key={i}
                    ref={el => {
                      if (el) rowRefs.current[i] = el;
                    }}
                    className={`checkpoint-row ${isSelected ? 'selected-row' : ''}`}
                    onClick={() => onSelectRow(i)}
                    title="Click to locate checkpoint on map"
                  >
                    <td data-label="Checkpoint">{label}</td>
                    <td data-label="Distance">{p.mile.toFixed(1)} mi</td>
                    <td data-label="Arrival">{dateTime(p.eta)}</td>
                    <td data-label="Wind">{p.weather ? `${p.weather.wind.toFixed(1)} mph` : '—'}</td>
                    <td data-label="Rain">{p.weather ? `${p.weather.rain.toFixed(2)} in/hr` : '—'}</td>
                    <td data-label="Snow">{p.weather ? `${p.weather.snow.toFixed(2)} in/hr` : '—'}</td>
                    <td data-label="Risk & reason" className="reason-cell">
                      <b style={{ color: riskTextColor(p.risk.level, theme) }}>{p.risk.label}</b>
                      <small>{p.risk.reasons.join('; ')}</small>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="warnings">
        {data.warnings.map(w => (
          <p key={w}>{w}</p>
        ))}
      </div>
    </section>
  );
});

export default CheckpointLog;
