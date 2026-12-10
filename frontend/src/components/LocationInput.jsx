import React, {useEffect, useRef, useState} from 'react';
import {api} from '../api';

export default function LocationInput({label, value, onChange, disabled}) {
  const [text, setText] = useState(value?.name || '');
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef();
  useEffect(() => { if (value) setText(value.name); }, [value]);
  useEffect(() => {
    if (!open || text.trim().length < 2 || value?.name === text) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus('Searching locations…');
      try {
        const data = await api(`/api/locations/?q=${encodeURIComponent(text.trim())}`, {signal:controller.signal});
        setResults(data.results); setActive(-1); setStatus(data.results.length ? '' : 'No locations found. Try a nearby city.');
      } catch (e) { if (e.name !== 'AbortError') setStatus(e.message); }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [text, value, open]);
  function choose(place) { onChange(place); setText(place.name); setResults([]); setOpen(false); setStatus(''); }
  return <div className="location-field"><label htmlFor={label}>{label}</label><input ref={input} id={label} disabled={disabled} role="combobox" aria-autocomplete="list" aria-expanded={open && !!results.length} aria-controls={`${label}-list`} aria-activedescendant={active >= 0 ? `${label}-${active}` : undefined} value={text} autoComplete="off" placeholder="Search a city" onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={e => {setText(e.target.value); onChange(null); setOpen(true); setResults([]); setStatus('');}} onKeyDown={e => {if (e.key === 'Escape') setOpen(false); if (e.key === 'ArrowDown') {e.preventDefault();setActive(i => Math.min(i+1,results.length-1));} if (e.key === 'ArrowUp') {e.preventDefault();setActive(i => Math.max(0,i-1));} if (e.key === 'Enter' && active >= 0 && open) {e.preventDefault(); choose(results[active]);}}}/>{open && (results.length > 0 || status) && <div className="suggestions"><ul id={`${label}-list`} role="listbox">{results.map((p,i) => <li key={`${p.lat}:${p.lon}`} id={`${label}-${i}`} role="option" aria-selected={active === i} onMouseDown={e => {e.preventDefault();choose(p);}} className={active === i ? 'active' : ''}>{p.name}</li>)}</ul>{status && <p role="status">{status}</p>}</div>}</div>;
}

