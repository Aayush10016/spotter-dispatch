import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { localInput, dateTime, HEATMAP_METRICS } from './format';
import LocationInput from './components/LocationInput';
import RouteList from './components/RouteList';
import RouteMap from './components/RouteMap';
import ForecastDock from './components/ForecastDock';
import CheckpointLog from './components/CheckpointLog';
import RulesDialog from './components/RulesDialog';
import { api } from './api';

const PRESETS = [
  {
    label: 'Chicago → Denver',
    origin: { name: 'Chicago, Illinois, United States', lat: 41.85, lon: -87.65, timezone: 'America/Chicago' },
    destination: { name: 'Denver, Colorado, United States', lat: 39.7392, lon: -104.9847, timezone: 'America/Denver' },
    load: '45000',
    interval: 25,
  },
  {
    label: 'Cheyenne → Salt Lake',
    origin: { name: 'Cheyenne, Wyoming, United States', lat: 41.14, lon: -104.8202, timezone: 'America/Denver' },
    destination: { name: 'Salt Lake City, Utah, United States', lat: 40.7608, lon: -111.891, timezone: 'America/Denver' },
    load: '42000',
    interval: 10,
  },
  {
    label: 'Seattle → Miami',
    origin: { name: 'Seattle, Washington, United States', lat: 47.6062, lon: -122.3321, timezone: 'America/Los_Angeles' },
    destination: { name: 'Miami, Florida, United States', lat: 25.7743, lon: -80.1937, timezone: 'America/New_York' },
    load: '38000',
    interval: 50,
  },
];

function shortTimezoneLabel() {
  const full = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    Intl.DateTimeFormat([], { timeZoneName: 'short' })
      .formatToParts(new Date())
      .find(p => p.type === 'timeZoneName')?.value || full
  );
}

function initialTheme() {
  try {
    const saved = window.localStorage.getItem('spotter-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return 'light';
}

function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [origin, setOrigin] = useState(PRESETS[0].origin);
  const [destination, setDestination] = useState(PRESETS[0].destination);
  const [departure, setDeparture] = useState(localInput(new Date(Date.now() + 3600000)));
  const [load, setLoad] = useState('35000');
  const [interval, setIntervalMiles] = useState(25);
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editingForm, setEditingForm] = useState(true);
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [heat, setHeat] = useState(true);
  const [metric, setMetric] = useState('risk');
  const [probe, setProbe] = useState(null);
  const [rules, setRules] = useState(false);
  const [activeCheckpoint, setActiveCheckpoint] = useState(null);
  const [logFilter, setLogFilter] = useState('all');
  const [fitSignal, setFitSignal] = useState(0);

  const requestRef = useRef();
  const originRef = useRef();
  const destRef = useRef();
  const detailsRef = useRef();
  const mapSectionRef = useRef();
  const rowRefs = useRef({});

  const fingerprint = JSON.stringify({ origin, destination, departure, load, interval });
  const [lastFingerprint, setLastFingerprint] = useState('');
  const stale = Boolean(data && fingerprint !== lastFingerprint);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('spotter-theme', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  useEffect(() => {
    api('/api/health/').catch(() => {});
    return () => requestRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setHour(h => {
        if (h >= 48) {
          setPlaying(false);
          return 48;
        }
        return h + 1;
      });
    }, 650);
    return () => window.clearInterval(id);
  }, [playing]);

  useEffect(() => {
    if (activeCheckpoint?.fromMap) {
      rowRefs.current[activeCheckpoint.index]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeCheckpoint]);

  const selectRoute = id => {
    setActiveCheckpoint(null);
    setSelected(id);
  };

  async function runPlan() {
    setError('');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const resolvedOrigin = origin || (await originRef.current?.resolvePending());
    const resolvedDest = destination || (await destRef.current?.resolvePending());
    if (!resolvedOrigin || !resolvedDest) {
      setEditingForm(true);
      setError('Choose both Origin and Destination from the search suggestions.');
      return;
    }

    if (!departure || Number.isNaN(new Date(departure).getTime())) {
      setEditingForm(true);
      setError('Provide a valid departure date and time.');
      return;
    }

    const numericLoad = Number(load);
    if (load === '' || !Number.isFinite(numericLoad) || numericLoad < 0 || numericLoad > 200000) {
      setEditingForm(true);
      setError('Load weight must be between 0 and 200,000 lb.');
      return;
    }

    const nextFingerprint = JSON.stringify({
      origin: resolvedOrigin,
      destination: resolvedDest,
      departure,
      load: String(load),
      interval,
    });

    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setBusy(true);
    setPlaying(false);
    try {
      await api('/api/health/', { signal: controller.signal });
      const token = document.cookie.split('; ').find(c => c.startsWith('csrftoken='))?.split('=')[1];
      const result = await api('/api/plan/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': token || '' },
        signal: controller.signal,
        body: JSON.stringify({
          origin: resolvedOrigin,
          destination: resolvedDest,
          departure: new Date(departure).toISOString(),
          load: numericLoad,
          interval,
        }),
      });
      setData(result);
      setSelected(result.recommended_id ?? 0);
      setActiveCheckpoint(null);
      setHour(0);
      setLastFingerprint(nextFingerprint);
      setEditingForm(false);
      setLogFilter('all');
    } catch (e) {
      if (e.name !== 'AbortError') {
        setEditingForm(true);
        setError(e.message);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function submit(e) {
    e.preventDefault();
    if (document.activeElement?.getAttribute?.('role') === 'combobox') return;
    runPlan();
  }

  function swapLocations() {
    if (busy) return;
    setOrigin(destination);
    setDestination(origin);
    setError('');
  }

  function applyPreset(preset) {
    if (busy) return;
    setOrigin(preset.origin);
    setDestination(preset.destination);
    setLoad(preset.load);
    setIntervalMiles(preset.interval);
    setError('');
  }

  const current = data?.routes.find(r => r.id === selected);
  const fullTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const scrollToLog = () => detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const scrollToMap = () => mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="app">
      <header>
        <a className="brand" href="/" aria-label="Spotter dispatch home">
          <span className="brand-symbol">s<span>›</span></span>
          <b>spotter</b>
          <span className="divider" />
          <span className="brand-sub">dispatch</span>
        </a>
        <div className="header-right">
          <span className="live-pill"><i>●</i> OSRM + Open-Meteo</span>
          {data && (
            <button type="button" className="text-button" onClick={scrollToLog}>
              Checkpoint log ({current?.checkpoints.length ?? 0})
            </button>
          )}
          <button type="button" className="text-button" onClick={() => setRules(true)}>
            Risk rules
          </button>
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <span>{theme === 'dark' ? '☀' : '☾'}</span>
            <span className="theme-label">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      <main>
        <aside className="sidebar">
          {!data || editingForm ? (
            <>
              <div className="sidebar-title">
                <div className="sidebar-title-row">
                  <span className="eyebrow">TRIP WORKSPACE</span>
                  {data && (
                    <button type="button" className="link-chip" onClick={() => setEditingForm(false)}>
                      Done editing
                    </button>
                  )}
                </div>
                <h1>Plan with the weather.</h1>
                <p>Compare 3 routes using ETA-matched forecasts and load rules.</p>
              </div>

              <div className="presets" aria-label="Sample routes">
                {PRESETS.map(p => {
                  const activePreset =
                    origin?.name === p.origin.name &&
                    destination?.name === p.destination.name;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      className={`preset-chip ${activePreset ? 'active' : ''}`}
                      disabled={busy}
                      onClick={() => applyPreset(p)}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={submit} noValidate>
                <div className="journey">
                  <LocationInput ref={originRef} label="Origin" value={origin} onChange={setOrigin} disabled={busy} />
                  <button
                    type="button"
                    className="swap-btn"
                    onClick={swapLocations}
                    disabled={busy}
                    title="Swap origin and destination"
                    aria-label="Swap origin and destination"
                  >
                    ⇅
                  </button>
                  <LocationInput ref={destRef} label="Destination" value={destination} onChange={setDestination} disabled={busy} />
                </div>

                <div className="field-row">
                  <div>
                    <label htmlFor="departure">
                      Departure <span className="field-meta" title={fullTimezone}>{shortTimezoneLabel()}</span>
                    </label>
                    <input
                      id="departure"
                      type="datetime-local"
                      value={departure}
                      onChange={e => setDeparture(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                  <div>
                    <label htmlFor="load">
                      Load weight <span className="field-meta">lb</span>
                    </label>
                    <input
                      id="load"
                      type="number"
                      min="0"
                      max="200000"
                      step="500"
                      value={load}
                      disabled={busy}
                      onChange={e => setLoad(e.target.value)}
                    />
                  </div>
                </div>

                <fieldset disabled={busy}>
                  <legend>Weather checkpoint interval</legend>
                  <div className="segmented">
                    {[10, 25, 50].map(n => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={interval === n}
                        className={interval === n ? 'selected' : ''}
                        onClick={() => setIntervalMiles(n)}
                      >
                        {n} miles
                      </button>
                    ))}
                  </div>
                </fieldset>

                <button className="primary" disabled={busy} type="submit">
                  {busy ? 'Analyzing routes & forecasts…' : stale ? 'Refresh route comparison' : 'Compare routes'}
                </button>
                {busy && (
                  <button
                    type="button"
                    className="text-button cancel"
                    onClick={() => {
                      requestRef.current?.abort();
                      setBusy(false);
                    }}
                  >
                    Cancel analysis
                  </button>
                )}
                {error && <p className="error" role="alert">{error}</p>}
              </form>
            </>
          ) : (
            <div className="trip-pill-card">
              <div className="trip-pill-top">
                <span className="eyebrow">ACTIVE TRIP</span>
                <button type="button" className="link-chip" onClick={() => setEditingForm(true)}>
                  Edit trip
                </button>
              </div>
              <strong className="trip-pill-route">
                {origin?.name.split(',')[0]} → {destination?.name.split(',')[0]}
              </strong>
              <span className="trip-pill-meta">
                {dateTime(departure)} · {Number(load).toLocaleString()} lb · {interval} mi intervals
              </span>
              {stale && (
                <button type="button" className="primary compact-btn" disabled={busy} onClick={runPlan}>
                  Refresh route comparison
                </button>
              )}
            </div>
          )}

          <RouteList
            data={data}
            selected={selected}
            stale={stale}
            load={load}
            onSelectRoute={selectRoute}
            onViewCheckpoints={scrollToLog}
          />

          <p className="sidebar-note">Planning aid · Confirm conditions and road restrictions before dispatch.</p>
        </aside>

        <section className="map-workspace" ref={mapSectionRef} aria-label="Trip map">
          <RouteMap
            data={data}
            selected={selected}
            setSelected={selectRoute}
            hour={hour}
            heat={heat}
            metric={metric}
            theme={theme}
            fitSignal={fitSignal}
            activeCheckpoint={activeCheckpoint}
            onSelectCheckpoint={setActiveCheckpoint}
            onProbe={setProbe}
          />

          <div className="map-caption">
            <span className="eyebrow">
              {data ? `${stale ? 'PREVIOUS ANALYSIS' : 'ROUTE ANALYSIS'} / ${current?.name}` : 'THE ROAD AHEAD'}
            </span>
            <strong>
              {data
                ? `${data.request.origin.name.split(',')[0]} — ${data.request.destination.name.split(',')[0]}`
                : 'A clearer view of your next trip.'}
            </strong>
            <span>
              {data
                ? `${current?.checkpoints.length} checkpoints · ETA ${dateTime(current.checkpoints.at(-1).eta)}`
                : 'Choose your cities, departure time and load to begin.'}
            </span>
          </div>

          <div className="map-tools">
            <div className="map-tools-row">
              <label className="heat-toggle">
                <input type="checkbox" checked={heat} onChange={e => setHeat(e.target.checked)} />
                Corridor weather
              </label>
              {data && (
                <button
                  type="button"
                  className="fit-btn"
                  onClick={() => setFitSignal(s => s + 1)}
                  title="Reset map zoom to show all routes"
                >
                  ⌖ Fit routes
                </button>
              )}
            </div>
            {heat && (
              <div className="metric-pills" role="group" aria-label="Heatmap metric">
                {Object.entries(HEATMAP_METRICS).map(([key, def]) => (
                  <button
                    key={key}
                    type="button"
                    className={metric === key ? 'active' : ''}
                    onClick={() => setMetric(key)}
                    title={def.label}
                  >
                    {key === 'risk' ? 'Risk' : key[0].toUpperCase() + key.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {busy && (
            <div className="loading-overlay" role="status">
              <span className="spinner" />
              <b>Reading the road ahead</b>
              <p>Routing alternatives and matching hourly forecasts.</p>
            </div>
          )}

          <ForecastDock
            data={data}
            hour={hour}
            playing={playing}
            heat={heat}
            metric={metric}
            theme={theme}
            probe={probe}
            onChangeHour={nextHour => {
              setHour(nextHour);
              setPlaying(false);
            }}
            onTogglePlay={() => {
              if (hour === 48) setHour(0);
              setPlaying(v => !v);
            }}
          />
        </section>
      </main>

      {data && current && (
        <CheckpointLog
          ref={detailsRef}
          data={data}
          route={current}
          theme={theme}
          filter={logFilter}
          onChangeFilter={setLogFilter}
          activeCheckpoint={activeCheckpoint}
          rowRefs={rowRefs}
          onBackToMap={scrollToMap}
          onSelectRow={index => {
            setActiveCheckpoint({ index, fromMap: false });
            mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
        />
      )}

      <footer>
        <span>SPOTTER / DISPATCH</span>
        <span>
          Roads: OSRM &amp; OpenStreetMap · Weather:{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Open-Meteo
          </a>{' '}
          · Forecasts are estimates
        </span>
      </footer>

      {rules && <RulesDialog onClose={() => setRules(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
