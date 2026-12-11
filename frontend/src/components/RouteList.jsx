import React from 'react';
import { labels, colors, duration } from '../format';

/** Route comparison list with full tie-breaker metrics and checkpoint jump action. */
export default function RouteList({
  data,
  selected,
  stale,
  load,
  onSelectRoute,
  onViewCheckpoints,
}) {
  const numericLoad = Number(load);
  const loadRuleHint =
    numericLoad > 40000
      ? 'Heavy load (>40,000 lb): ≥35 mph wind → Severe · ≥45 mph → No Travel'
      : numericLoad > 30000
      ? 'Medium-heavy load (>30,000 lb): ≥45 mph wind → No Travel'
      : '';

  return (
    <section className="route-options" aria-live="polite">
      <div className="section-label">
        <h2>Route comparison</h2>
        <span>{data ? `${data.routes.length} options` : 'Awaiting analysis'}</span>
      </div>

      {loadRuleHint && <p className="load-rule-badge">{loadRuleHint}</p>}
      {stale && <p className="notice">Trip changed. Refresh to update routes and risk calculations.</p>}

      {!data ? (
        <div className="empty-routes">
          <span className="route-glyph">⌁</span>
          <p>Your route options will appear here.</p>
          <small>Real roads. Forecasts at each checkpoint ETA.</small>
        </div>
      ) : (
        <>
          <p className="recommendation">{data.explanation}</p>
          {data.routes.map(r => {
            const rm = r.summary.risk_miles;
            const avgRisk = r.summary.average_risk != null ? r.summary.average_risk.toFixed(2) : 'N/A';
            const isChosen = selected === r.id;
            return (
              <article key={r.id} className={`route-option ${isChosen ? 'chosen' : ''}`}>
                <button
                  type="button"
                  className="route-select-btn"
                  onClick={() => onSelectRoute(r.id)}
                  aria-pressed={isChosen}
                >
                  <div className="option-top">
                    <b>{r.name}</b>
                    {r.id === data.recommended_id ? (
                      <span className="recommended">Recommended</span>
                    ) : !r.summary.eligible ? (
                      <span className="blocked">
                        {r.summary.unknown_miles > 0 ? 'Incomplete forecast' : 'No Travel'}
                      </span>
                    ) : null}
                  </div>

                  <div className="option-stats">
                    <strong>{duration(r.duration_seconds)}</strong>
                    <span>{Math.round(r.distance_miles).toLocaleString()} mi</span>
                    <span className="avg-risk" title="Distance-weighted average risk score (0 = Low, 4 = No Travel)">
                      Avg risk {avgRisk}
                    </span>
                  </div>

                  <div className="exposure">
                    {labels.map((label, i) => (
                      <span
                        key={label}
                        title={`${label}: ${rm[label].toFixed(1)} mi`}
                        style={{
                          width: `${(rm[label] / Math.max(1, r.distance_miles)) * 100}%`,
                          background: colors[i],
                        }}
                      />
                    ))}
                    {r.summary.unknown_miles > 0 && <span style={{ flex: 1, background: '#798593' }} />}
                  </div>

                  <div className="option-risk">
                    {rm['No Travel'] > 0 && (
                      <span className="risk-chip no-travel">{rm['No Travel'].toFixed(1)} mi No Travel</span>
                    )}
                    <span className={rm.Severe > 0 ? 'risk-chip severe' : ''}>
                      {rm.Severe.toFixed(1)} mi Severe
                    </span>
                    <span className={rm.High > 0 ? 'risk-chip high' : ''}>
                      {rm.High.toFixed(1)} mi High
                    </span>
                    <span>{rm.Moderate.toFixed(1)} mi Mod</span>
                  </div>
                </button>

                {isChosen && (
                  <div className="option-actions">
                    <button type="button" className="link-chip" onClick={onViewCheckpoints}>
                      View {r.checkpoints.length} checkpoints ↓
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
