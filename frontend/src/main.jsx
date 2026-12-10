import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { labels, colors, riskColor, duration, localInput, dateTime } from './format';
import LocationInput from './components/LocationInput';
import RouteMap from './components/RouteMap';
import RulesDialog from './components/RulesDialog';
import {api} from './api';

const initialPlaces = [{name:'Chicago, Illinois, United States',lat:41.85,lon:-87.65,timezone:'America/Chicago'}, {name:'Detroit, Michigan, United States',lat:42.33,lon:-83.05,timezone:'America/Detroit'}];


function App() {
  const [origin,setOrigin]=useState(initialPlaces[0]), [destination,setDestination]=useState(initialPlaces[1]);
  const [departure,setDeparture]=useState(localInput(new Date(Date.now()+3600000))), [load,setLoad]=useState('35000'), [interval,setIntervalMiles]=useState(25);
  const [data,setData]=useState(null), [selected,setSelected]=useState(0), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [hour,setHour]=useState(0), [playing,setPlaying]=useState(false), [heat,setHeat]=useState(true), [rules,setRules]=useState(false);
  const requestRef=useRef();
  const fingerprint=JSON.stringify({origin,destination,departure,load,interval});
  const [lastFingerprint,setLastFingerprint]=useState('');
  const stale=data && fingerprint !== lastFingerprint;
  useEffect(() => { api('/api/health/').catch(() => {});return () => requestRef.current?.abort(); },[]);
  useEffect(() => {if (!playing) return;const id=window.setInterval(() => setHour(h => {if (h >= 48) {setPlaying(false);return 48;}return h+1;}),650);return () => window.clearInterval(id);},[playing]);
  async function submit(e) {
    e.preventDefault();setError('');
    if (!origin || !destination) {setError('Choose both cities from the search results.');return;}
    requestRef.current?.abort();const controller=new AbortController();requestRef.current=controller;
    setBusy(true);setPlaying(false);
    try {
      await api('/api/health/',{signal:controller.signal});
      const token=document.cookie.split('; ').find(c => c.startsWith('csrftoken='))?.split('=')[1];
      const result=await api('/api/plan/',{method:'POST',headers:{'Content-Type':'application/json','X-CSRFToken':token || ''},signal:controller.signal,body:JSON.stringify({origin,destination,departure:new Date(departure).toISOString(),load:Number(load),interval})});
      setData(result);setSelected(result.recommended_id ?? 0);setHour(0);setLastFingerprint(fingerprint);
    } catch(e) {if (e.name !== 'AbortError') setError(e.message);} finally {if (!controller.signal.aborted) setBusy(false);}
  }
  const current=data?.routes.find(r => r.id === selected);
  return <div className="app"><header><a className="brand" href="/" aria-label="Spotter dispatch home"><span className="brand-symbol">s<span>›</span></span><b>spotter</b><span className="divider"/>dispatch</a><div className="header-right"><span>Weather-aware route planning</span><button className="text-button" onClick={() => setRules(true)}>Risk rules</button></div></header>
    <main><aside className="sidebar"><div className="sidebar-title"><span className="eyebrow">TRIP WORKSPACE</span><h1>Plan with the weather.</h1><p>Compare the road ahead, mile by mile.</p></div>
      <form onSubmit={submit}><div className="journey"><LocationInput label="Origin" value={origin} onChange={setOrigin} disabled={busy}/><LocationInput label="Destination" value={destination} onChange={setDestination} disabled={busy}/></div>
      <label htmlFor="departure">Departure <span className="field-meta">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span></label><input id="departure" type="datetime-local" value={departure} onChange={e => setDeparture(e.target.value)} required disabled={busy}/>
      <label htmlFor="load">Load weight <span className="field-meta">lb</span></label><input id="load" type="number" min="0" max="200000" step="1" required value={load} disabled={busy} onChange={e => setLoad(e.target.value)}/>
      <fieldset disabled={busy}><legend>Weather checkpoint interval</legend><div className="segmented">{[10,25,50].map(n => <button key={n} type="button" aria-pressed={interval === n} className={interval === n ? 'selected' : ''} onClick={() => setIntervalMiles(n)}>{n} miles</button>)}</div></fieldset>
      <button className="primary" disabled={busy} type="submit">{busy ? 'Analyzing routes & forecasts…' : 'Compare routes'}</button>{busy && <button type="button" className="text-button cancel" onClick={() => {requestRef.current?.abort();setBusy(false);}}>Cancel analysis</button>}
      {error && <p className="error" role="alert">{error}</p>}</form>
      <section className="route-options" aria-live="polite"><div className="section-label"><h2>Route comparison</h2><span>{data ? `${data.routes.length} options` : 'Awaiting analysis'}</span></div>
      {stale && <p className="notice">Trip changed. Compare again to refresh these results.</p>}
      {!data ? <div className="empty-routes"><span className="route-glyph">⌁</span><p>Your route options will appear here.</p><small>Real roads. Forecasts at your arrival time.</small></div> : <><p className="recommendation">{data.explanation}</p>{data.routes.map(r => <button className={`route-option ${selected === r.id ? 'chosen' : ''}`} key={r.id} onClick={() => setSelected(r.id)} aria-pressed={selected === r.id}><div className="option-top"><b>{r.name}</b>{r.id === data.recommended_id ? <span className="recommended">Recommended</span> : !r.summary.eligible ? <span className="blocked">{r.summary.unknown_miles > 0 ? 'Incomplete forecast' : 'No Travel'}</span> : null}</div><div className="option-stats"><strong>{duration(r.duration_seconds)}</strong><span>{Math.round(r.distance_miles).toLocaleString()} mi</span></div><div className="exposure">{labels.map((label,i) => <span key={label} title={`${label}: ${r.summary.risk_miles[label].toFixed(1)} mi`} style={{width:`${r.summary.risk_miles[label]/r.distance_miles*100}%`,background:colors[i]}}/>)}{r.summary.unknown_miles > 0 && <span style={{flex:1,background:'#798593'}}/>}</div><div className="option-risk"><span>{r.summary.risk_miles.Severe.toFixed(1)} mi Severe</span><span>{r.summary.risk_miles.High.toFixed(1)} mi High</span></div></button>)}</>}
      </section><p className="sidebar-note">Planning aid · Confirm conditions and road restrictions before dispatch.</p></aside>
      <section className="map-workspace" aria-label="Trip map"><RouteMap data={data} selected={selected} setSelected={setSelected} hour={hour} heat={heat}/>
      <div className="map-caption"><span className="eyebrow">{data ? `${stale ? 'PREVIOUS ANALYSIS' : 'ROUTE ANALYSIS'} / ${current?.name}` : 'THE ROAD AHEAD'}</span><strong>{data ? `${data.request.origin.name.split(',')[0]} — ${data.request.destination.name.split(',')[0]}` : 'A clearer view of your next trip.'}</strong><span>{data ? `${current?.checkpoints.length} checkpoints · ETA ${dateTime(current.checkpoints.at(-1).eta)}` : 'Choose your cities, departure time and load to begin.'}</span></div>
      <div className="map-tools"><label><input type="checkbox" checked={heat} onChange={e => setHeat(e.target.checked)}/>Corridor weather</label></div>
      {busy && <div className="loading-overlay" role="status"><span className="spinner"/><b>Reading the road ahead</b><p>Routing alternatives and matching hourly forecasts.</p></div>}
      <div className="map-bottom"><div className="legend">{labels.map((label,i) => <span key={label}><i style={{background:colors[i]}}/>{label}</span>)}<span><i style={{background:'#798593'}}/>Unknown</span></div>
      <div className="timeline"><div className="timeline-heading"><div><b>Corridor forecast</b><span>{data ? dateTime(new Date(new Date(data.departure).getTime()+hour*3600000)) : '48-hour outlook from departure'}</span></div><span className="timeline-offset">+{hour}h</span></div><div className="timeline-controls"><button disabled={!data} onClick={() => {if(hour===48)setHour(0);setPlaying(v => !v);}} aria-label={playing ? 'Pause forecast playback' : 'Play forecast playback'}>{playing ? 'Ⅱ' : '▶'}</button><div className="slider-wrap"><input disabled={!data} type="range" min="0" max="48" step="1" value={hour} aria-label="Forecast hours after departure" onChange={e => {setHour(Number(e.target.value));setPlaying(false);}}/><div className="ticks"><span>Departure</span><span>+12h</span><span>+24h</span><span>+36h</span><span>+48h</span></div></div></div><p>Heatmap shows weather at the selected hour. Route colors always show weather at checkpoint ETA.</p></div></div></section>
    </main>{data && <section className="details"><div className="details-heading"><div><span className="eyebrow">CHECKPOINT LOG / {current.name}</span><h2>Conditions when you get there.</h2></div><span>Analysis {dateTime(data.generated_at)} · Times shown in your browser timezone</span></div><div className="table-scroll"><table><thead><tr><th>Checkpoint</th><th>Distance</th><th>Arrival</th><th>Wind / mph</th><th>Rain / in/hr</th><th>Snow / in/hr</th><th>Risk & reason</th></tr></thead><tbody>{current.checkpoints.map((p,i) => <tr key={i}><td>{i === 0 ? 'Origin' : i === current.checkpoints.length-1 ? 'Destination' : `Checkpoint ${i}`}</td><td>{p.mile.toFixed(1)} mi</td><td>{dateTime(p.eta)}</td><td>{p.weather?.wind.toFixed(1) ?? '—'}</td><td>{p.weather?.rain.toFixed(2) ?? '—'}</td><td>{p.weather?.snow.toFixed(2) ?? '—'}</td><td><b style={{color:riskColor(p.risk.level)}}>{p.risk.label}</b><small>{p.risk.reasons.join('; ')}</small></td></tr>)}</tbody></table></div><div className="warnings">{data.warnings.map(w => <p key={w}>{w}</p>)}</div></section>}
    <footer><span>SPOTTER / DISPATCH</span><span>Roads: OSRM & OpenStreetMap · Weather: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · Forecasts are estimates</span></footer>
    {rules && <RulesDialog onClose={() => setRules(false)}/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
