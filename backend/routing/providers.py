"""Bounded, cached HTTP adapters. Provider failures never produce invented data."""
import os
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
import requests
from requests.adapters import HTTPAdapter
from django.core.cache import cache

class ProviderError(Exception):
    pass

_session = requests.Session()
_adapter = HTTPAdapter(pool_connections=16, pool_maxsize=16)
_session.mount('https://', _adapter)
_session.mount('http://', _adapter)
_session.headers.update({'User-Agent': 'SpotterDispatchAssessment/1.0'})

def _cache_key(prefix, obj):
    return hashlib.sha256(json.dumps([prefix, obj], sort_keys=True).encode()).hexdigest()

def fetch(url, params, ttl=600):
    key = _cache_key(url, params)
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        response = _session.get(url, params=params, timeout=(5, 35))
        response.raise_for_status()
        data = response.json()
        if isinstance(data, dict) and data.get('error'):
            raise ProviderError('Forecast provider rejected the request')
    except (requests.RequestException, ValueError) as exc:
        raise ProviderError('External data service unavailable. Please retry shortly.') from exc
    cache.set(key, data, ttl)
    return data

def geocode(query):
    data = fetch('https://geocoding-api.open-meteo.com/v1/search', {'name': query, 'count': 7, 'language': 'en', 'format': 'json'}, 86400)
    return [{'name': ', '.join(filter(None, [p['name'], p.get('admin1'), p.get('country')])), 'lat': p['latitude'], 'lon': p['longitude'], 'timezone': p.get('timezone', 'UTC')} for p in data.get('results', [])]

def routes(origin, destination):
    base = os.getenv('OSRM_URL', 'https://router.project-osrm.org').rstrip('/')
    def route(points, alternatives):
        coords = ';'.join(f"{p['lon']},{p['lat']}" for p in points)
        data = fetch(f'{base}/route/v1/driving/{coords}', {'alternatives': alternatives, 'overview': 'full', 'geometries': 'geojson', 'annotations': 'duration,distance', 'steps': 'false'})
        if data.get('code') != 'Ok':
            raise ProviderError('No drivable route found between these locations')
        return data.get('routes', [])
    candidates = route([origin, destination], '3')
    # OSRM can return fewer alternatives. Request real via-point routes rather
    # than duplicate a geometry or pretend three distinct routes always exist.
    def is_unique(candidate, existing):
        return not any(abs(candidate['distance'] - u['distance']) < 1609.344 and abs(candidate['duration'] - u['duration']) < 60 for u in existing)
    def dedup(items):
        unique = []
        for r in items:
            if is_unique(r, unique):
                unique.append(r)
        return unique
    unique = dedup(candidates)
    if len(unique) < 3:
        dx, dy = destination['lon'] - origin['lon'], destination['lat'] - origin['lat']
        via_requests = []
        for scale in (0.15, 0.08, 0.24):
            for sign in (1, -1):
                via = {'lon': (origin['lon'] + destination['lon']) / 2 - dy * scale * sign,
                       'lat': (origin['lat'] + destination['lat']) / 2 + dx * scale * sign}
                if -180 <= via['lon'] <= 180 and -85 <= via['lat'] <= 85:
                    via_requests.append([origin, via, destination])
        def try_via(pts):
            try:
                return route(pts, 'false')
            except ProviderError:
                return []
        with ThreadPoolExecutor(max_workers=4) as pool:
            for extra in pool.map(try_via, via_requests[:4]):
                candidates.extend(extra)
            unique = dedup(candidates)
            if len(unique) < 3 and len(via_requests) > 4:
                for extra in pool.map(try_via, via_requests[4:]):
                    candidates.extend(extra)
                unique = dedup(candidates)
    return unique[:3]

def forecasts(points):
    if not points:
        return []
    # Open-Meteo grid resolution is ~0.1 deg (~6-7 mi). Deduplicating by 0.1 deg
    # and caching each cell cuts cross-country request volume by 3-5x.
    cell_keys = [(round(p['lat'], 1), round(p['lon'], 1)) for p in points]
    unique_cells = list(dict.fromkeys(cell_keys))
    cell_forecasts = {}
    missing = []
    for cell in unique_cells:
        ck = _cache_key('om_forecast_v1', cell)
        cached = cache.get(ck)
        if cached is not None:
            cell_forecasts[cell] = cached
        else:
            missing.append(cell)

    def chunk(batch):
        data = fetch('https://api.open-meteo.com/v1/forecast', {
            'latitude': ','.join(str(c[0]) for c in batch),
            'longitude': ','.join(str(c[1]) for c in batch),
            'hourly': 'wind_speed_10m,rain,showers,snowfall',
            'wind_speed_unit': 'mph',
            'precipitation_unit': 'inch',
            'timezone': 'GMT',
            'forecast_days': 7,
        })
        items = data if isinstance(data, list) else [data]
        if len(items) != len(batch):
            raise ProviderError('Forecast provider returned an incomplete batch')
        for cell, item in zip(batch, items):
            cache.set(_cache_key('om_forecast_v1', cell), item, 600)
        return list(zip(batch, items))

    if missing:
        batches = [missing[i:i + 80] for i in range(0, len(missing), 80)]
        with ThreadPoolExecutor(max_workers=6) as pool:
            for pairs in pool.map(chunk, batches):
                for cell, item in pairs:
                    cell_forecasts[cell] = item
    return [cell_forecasts[cell] for cell in cell_keys]
