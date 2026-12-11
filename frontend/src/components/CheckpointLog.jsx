import React, { forwardRef, useMemo } from 'react';
import { riskColor, dateTime } from '../format';

/** Filterable checkpoint log synchronized with map markers. */
const CheckpointLog = forwardRef(function CheckpointLog(
  { data, route, filter, onChangeFilter, activeCheckpoint, rowRefs, onSelectRow },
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

  const moderateCount = route.checkpoints.filter(c => c.risk.level == null || c.risk.level >= 1).length;
  const severeCount = route.checkpoints.filter(c => c.risk.level == null || c.risk.level >= 3).length;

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
              Moderate+ ({moderateCount})
            </button>
            <button type="button" className={filter === 'severe' ? 'active' : ''} onClick={() => onChangeFilter('severe')}>
              Severe / No Travel ({severeCount})
            </button>
          </div>
          <span className="details-meta">Analysis {dateTime(data.generated_at)} · Browser timezone</span>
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
                      <b style={{ color: riskColor(p.risk.level) }}>{p.risk.label}</b>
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
