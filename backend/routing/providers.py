"""Bounded, cached HTTP adapters. Provider failures never produce invented data."""
import os
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
import requests
from django.core.cache import cache

class ProviderError(Exception):
    pass

def fetch(url, params, ttl=600):
    key = hashlib.sha256(json.dumps([url, params], sort_keys=True).encode()).hexdigest()
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        response = requests.get(url, params=params, timeout=(5, 35), headers={'User-Agent': 'SpotterDispatchAssessment/1.0'})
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
    if len(candidates) < 3:
        dx, dy = destination['lon'] - origin['lon'], destination['lat'] - origin['lat']
        for sign in (1, -1):
            via = {'lon': (origin['lon'] + destination['lon']) / 2 - dy * .15 * sign,
                   'lat': (origin['lat'] + destination['lat']) / 2 + dx * .15 * sign}
            if not (-180 <= via['lon'] <= 180 and -85 <= via['lat'] <= 85):
                continue
            try:
                candidates.extend(route([origin, via, destination], 'false'))
            except ProviderError:
                pass
    unique = []
    for r in candidates:
        if not any(abs(r['distance'] - u['distance']) < 1609.344 and abs(r['duration'] - u['duration']) < 60 for u in unique):
            unique.append(r)
    return unique[:3]

def forecasts(points):
    def chunk(batch):
        data = fetch('https://api.open-meteo.com/v1/forecast', {
            'latitude': ','.join(str(round(p['lat'], 4)) for p in batch),
            'longitude': ','.join(str(round(p['lon'], 4)) for p in batch),
            'hourly': 'wind_speed_10m,rain,showers,snowfall', 'wind_speed_unit': 'mph',
            'precipitation_unit': 'inch', 'timezone': 'GMT', 'forecast_days': 7,
        })
        items = data if isinstance(data, list) else [data]
        if len(items) != len(batch):
            raise ProviderError('Forecast provider returned an incomplete batch')
        return items
    batches = [points[i:i + 30] for i in range(0, len(points), 30)]
    results = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for batch in pool.map(chunk, batches):
            results.extend(batch)
    return results
