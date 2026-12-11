import React from 'react';
import { labels, riskTextColor, dateTime, HEATMAP_METRICS } from '../format';

/** Map bottom legend, 0-48h corridor forecast slider, and inline hover probe. */
export default function ForecastDock({
  data,
  hour,
  playing,
  heat,
  metric,
  theme,
  probe,
  onChangeHour,
  onTogglePlay,
}) {
  const activeMetric = HEATMAP_METRICS[metric];

  return (
    <div className="map-bottom">
      <div className="legend" aria-label={`${activeMetric.label} legend`}>
        <span className="legend-title">{activeMetric.label}:</span>
        {activeMetric.items.map(item => (
          <span key={item.label}>
            <i style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
        <span>
          <i style={{ background: '#798593' }} />
          Unknown
        </span>
      </div>

      {heat ? (
        <div className="timeline">
          <div className="timeline-heading">
            <div>
              <b>Corridor forecast</b>
              <span>
                {data
                  ? dateTime(new Date(new Date(data.departure).getTime() + hour * 3600000))
                  : '48-hour outlook from departure'}
              </span>
            </div>
            <span className="timeline-offset">+{hour}h</span>
          </div>

          <div className="timeline-controls">
            <div className="playback-btns">
              <button
                type="button"
                className="step-btn"
                disabled={!data || hour <= 0}
                onClick={() => onChangeHour(Math.max(0, hour - 1))}
                aria-label="Previous forecast hour"
                title="Previous hour"
              >
                ‹
              </button>
              <button
                type="button"
                className="play-btn"
                disabled={!data}
                onClick={onTogglePlay}
                aria-label={playing ? 'Pause forecast playback' : 'Play forecast playback'}
              >
                {playing ? 'Ⅱ' : '▶'}
              </button>
              <button
                type="button"
                className="step-btn"
                disabled={!data || hour >= 48}
                onClick={() => onChangeHour(Math.min(48, hour + 1))}
                aria-label="Next forecast hour"
                title="Next hour"
              >
                ›
              </button>
            </div>
            <div className="slider-wrap">
              <input
                disabled={!data}
                type="range"
                min="0"
                max="48"
                step="1"
                value={hour}
                aria-label="Forecast hours after departure"
                onChange={e => onChangeHour(Number(e.target.value))}
              />
              <div className="ticks">
                <span>Departure</span>
                <span>+12h</span>
                <span>+24h</span>
                <span>+36h</span>
                <span>+48h</span>
              </div>
            </div>
          </div>

          <div className="timeline-status">
            {probe ? (
              <span className="probe-inline">
                <strong>Corridor +{hour}h:</strong>{' '}
                {probe.wind != null ? `Wind ${probe.wind.toFixed(1)} mph` : 'Wind —'} ·{' '}
                {probe.rain != null ? `Rain ${probe.rain.toFixed(2)} in/hr` : 'Rain —'} ·{' '}
                {probe.snow != null ? `Snow ${probe.snow.toFixed(2)} in/hr` : 'Snow —'} ·{' '}
                <b style={{ color: riskTextColor(probe.riskLevel, theme) }}>
                  {probe.riskLevel != null ? labels[probe.riskLevel] : 'Unknown'}
                </b>
              </span>
            ) : (
              <span>
                Heatmap: +{hour}h {metric === 'risk' ? 'risk' : metric}. Hover corridor to inspect; route shows ETA weather.
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="timeline timeline-hidden">
          <span>
            Corridor heatmap hidden — enable <b>Corridor weather</b> to scrub the 0–48h forecast. Route line shows checkpoint ETA weather.
          </span>
        </div>
      )}
    </div>
  );
}
