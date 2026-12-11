import bisect
import math
from datetime import datetime, timedelta, timezone
from . import providers
from .risk import classify, summarize, recommendation_key

METERS_PER_MILE = 1609.344

def haversine(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, [*a, *b])
    return 6371000 * 2 * math.asin(min(1, math.sqrt(math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2)))

def checkpoints(route, interval):
    coordinates = route['geometry']['coordinates']
    distances, times = [0.], [0.]
    for leg in route['legs']:
        annotation = leg['annotation']
        for distance, duration in zip(annotation['distance'], annotation['duration']):
            distances.append(distances[-1] + distance)
            times.append(times[-1] + duration)
    if len(distances) != len(coordinates) or distances[-1] <= 0:
        raise providers.ProviderError('Routing provider returned inconsistent geometry')
    total = distances[-1]
    step = interval * METERS_PER_MILE
    targets = [i * step for i in range(math.ceil(total / step))] + [total]
    result = []
    for target in targets:
        index = min(len(distances) - 2, max(0, bisect.bisect_right(distances, target) - 1))
        span = distances[index + 1] - distances[index]
        ratio = (target - distances[index]) / span if span else 0
        a, b = coordinates[index:index+2]
        result.append({'lon': a[0] + (b[0]-a[0])*ratio, 'lat': a[1] + (b[1]-a[1])*ratio,
                       'mile': target / METERS_PER_MILE, 'seconds': times[index] + ratio * (times[index+1]-times[index]), 'geometry_index': index})
    return result

def weather_at(forecast, arrival):
    hourly = forecast.get('hourly', {})
    times = hourly.get('time', [])
    # Hourly precipitation describes the preceding hour; ceil selects the
    # hour interval containing the ETA, never the current weather by accident.
    target = arrival.astimezone(timezone.utc).replace(tzinfo=None).isoformat(timespec='minutes')
    index = bisect.bisect_left(times, target)
    if not times or index >= len(times) or target < times[0]:
        return None
    try:
        wind, rain, showers, snow = [hourly[k][index] for k in ('wind_speed_10m', 'rain', 'showers', 'snowfall')]
        if any(v is None for v in (wind, rain, showers, snow)):
            return None
        # Open-Meteo snowfall is cm even with precipitation_unit=inch.
        return {'wind': wind, 'rain': rain + showers, 'snow': snow / 2.54, 'forecast_time': times[index] + 'Z'}
    except (KeyError, IndexError, TypeError):
        return None

def risk_at(forecast, arrival, load):
    weather = weather_at(forecast, arrival)
    return weather, classify(weather['wind'], weather['rain'], weather['snow'], load) if weather else classify(None, None, None, load)

def validate(payload, now=None):
    now = now or datetime.now(timezone.utc)
    if not isinstance(payload, dict):
        raise ValueError('Expected a JSON object')
    for name in ('origin', 'destination'):
        p = payload.get(name)
        if not isinstance(p, dict):
            raise ValueError(f'Select an {name} from location search')
        for key, limit in [('lat', 85), ('lon', 180)]:
            value = p.get(key)
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or abs(value) > limit:
                raise ValueError(f'Invalid {name} coordinate')
    if haversine([payload['origin']['lon'], payload['origin']['lat']], [payload['destination']['lon'], payload['destination']['lat']]) < 1000:
        raise ValueError('Origin and destination must be at least one kilometer apart')
    load = payload.get('load')
    if isinstance(load, bool) or not isinstance(load, (int, float)) or not math.isfinite(load) or not 0 <= load <= 200000:
        raise ValueError('Load must be between 0 and 200,000 lb')
    if type(payload.get('interval')) is not int or payload['interval'] not in (10, 25, 50):
        raise ValueError('Checkpoint interval must be 10, 25, or 50 miles')
    try:
        departure = datetime.fromisoformat(payload['departure'].replace('Z', '+00:00'))
    except (KeyError, ValueError, TypeError, AttributeError):
        raise ValueError('Provide an ISO departure time with timezone')
    if departure.tzinfo is None or not now - timedelta(minutes=5) <= departure <= now + timedelta(hours=48):
        raise ValueError('Departure must include a timezone and be within the next 48 hours')
    return departure.astimezone(timezone.utc)

def _perpendicular_offset(points, idx, miles_deg=0.145):
    prev_p = points[max(0, idx - 1)]
    next_p = points[min(len(points) - 1, idx + 1)]
    dlat = next_p['lat'] - prev_p['lat']
    dlon = (next_p['lon'] - prev_p['lon']) * math.cos(math.radians(points[idx]['lat']))
    norm = math.hypot(dlat, dlon)
    if norm < 1e-6:
        return (miles_deg, 0.0)
    # Unit normal rotated 90 deg: (-dlon, dlat) / norm; convert lon component back from cos(lat) scaling
    nlat = -dlon / norm * miles_deg
    cos_lat = max(0.2, math.cos(math.radians(points[idx]['lat'])))
    nlon = (dlat / norm * miles_deg) / cos_lat
    return (nlat, nlon)

def _corridor_sample(forecast, departure, load, route_id, lat, lon, offset, mile):
    levels, winds, rains, snows = [], [], [], []
    for h in range(49):
        weather, risk = risk_at(forecast, departure + timedelta(hours=h), load)
        levels.append(risk['level'])
        if weather:
            winds.append(round(weather['wind'], 1))
            rains.append(round(weather['rain'], 2))
            snows.append(round(weather['snow'], 2))
        else:
            winds.append(None)
            rains.append(None)
            snows.append(None)
    return {
        'route_id': route_id,
        'lat': lat,
        'lon': lon,
        'offset': offset,
        'mile': round(mile, 1),
        'levels': levels,
        'winds': winds,
        'rains': rains,
        'snows': snows,
    }

def _fmt_duration(seconds):
    minutes = round(seconds / 60)
    return f'{minutes // 60}h {minutes % 60:02d}m'

def _build_explanation(routes, eligible, recommended):
    if recommended is None:
        return 'No route can be recommended: all options include No Travel exposure or unavailable forecasts.'
    best = routes[recommended]
    bs = best['summary']
    if len(eligible) == 1:
        return (
            f"{best['name']} is the only eligible option "
            f"({bs['risk_miles']['Severe']:.1f} mi Severe, {bs['risk_miles']['High']:.1f} mi High, "
            f"avg risk {bs['average_risk']:.2f})."
        )
    runner = eligible[1]
    rs = runner['summary']
    if abs(bs['risk_miles']['Severe'] - rs['risk_miles']['Severe']) > 0.05:
        reason = f"fewest Severe miles ({bs['risk_miles']['Severe']:.1f} vs {rs['risk_miles']['Severe']:.1f} mi on {runner['name']})"
    elif abs(bs['risk_miles']['High'] - rs['risk_miles']['High']) > 0.05:
        reason = f"tied on Severe miles ({bs['risk_miles']['Severe']:.1f} mi), fewest High miles ({bs['risk_miles']['High']:.1f} vs {rs['risk_miles']['High']:.1f} mi on {runner['name']})"
    elif abs((bs['average_risk'] or 0) - (rs['average_risk'] or 0)) > 1e-4:
        reason = f"tied on Severe/High miles, lowest average risk ({bs['average_risk']:.2f} vs {rs['average_risk']:.2f} on {runner['name']})"
    else:
        reason = f"tied on weather risk, shortest travel time ({_fmt_duration(bs['duration_seconds'])} vs {_fmt_duration(rs['duration_seconds'])} on {runner['name']})"
    return f"{best['name']} is recommended: {reason}."

def plan_trip(payload):
    departure = validate(payload)
    raw_routes = providers.routes(payload['origin'], payload['destination'])
    if not raw_routes:
        raise providers.ProviderError('No route options found')
    all_points, routes = [], []
    for i, raw in enumerate(raw_routes):
        points = checkpoints(raw, payload['interval'])
        if len(all_points) + len(points) > 1200:
            raise ValueError('Route too long for this interval. Choose 25 or 50 miles, or a shorter trip.')
        all_points.extend(points)
        routes.append({'id': i, 'name': f'Route {i+1}', 'geometry': raw['geometry'], 'distance_miles': raw['distance']/METERS_PER_MILE,
                       'duration_seconds': raw['duration'], 'checkpoints': points})
    # Build lateral corridor grid (~10 mi perpendicular to road bearing) using ~30 longitudinal slices per route.
    corridor_specs = []
    sampled_center_keys = set()
    for route in routes:
        points = route['checkpoints']
        stride = max(1, math.ceil(len(points) / 30))
        indices = list(range(0, len(points), stride))
        if indices[-1] != len(points) - 1:
            indices.append(len(points) - 1)
        for idx in indices:
            p = points[idx]
            sampled_center_keys.add((route['id'], idx))
            dlat, dlon = _perpendicular_offset(points, idx, 0.145)
            for offset in (-1, 0, 1):
                lat = max(-85.0, min(85.0, p['lat'] + dlat * offset))
                lon = max(-180.0, min(180.0, p['lon'] + dlon * offset))
                corridor_specs.append({'route_id': route['id'], 'idx': idx, 'offset': offset, 'mile': p['mile'], 'lat': lat, 'lon': lon})

    forecasts = providers.forecasts(all_points + corridor_specs)
    cp_forecasts = forecasts[:len(all_points)]
    corridor_forecasts = forecasts[len(all_points):]

    cp_offset = 0
    route_cp_forecasts = {}
    for route in routes:
        count = len(route['checkpoints'])
        route_cp_forecasts[route['id']] = cp_forecasts[cp_offset:cp_offset + count]
        for p, forecast in zip(route['checkpoints'], route_cp_forecasts[route['id']]):
            arrival = departure + timedelta(seconds=p['seconds'])
            p['eta'] = arrival.isoformat()
            p['weather'], p['risk'] = risk_at(forecast, arrival, payload['load'])
        cp_offset += count
        route['summary'] = summarize(route['checkpoints'], route['duration_seconds'])

    eligible = sorted((r for r in routes if r['summary']['eligible']), key=recommendation_key)
    recommended = eligible[0]['id'] if eligible else None

    corridor = [
        _corridor_sample(forecast, departure, payload['load'], spec['route_id'], spec['lat'], spec['lon'], spec['offset'], spec['mile'])
        for spec, forecast in zip(corridor_specs, corridor_forecasts)
    ]
    # Also ensure any escalated checkpoint skipped by stride is represented in the corridor at zero extra API cost.
    for route in routes:
        for idx, (p, forecast) in enumerate(zip(route['checkpoints'], route_cp_forecasts[route['id']])):
            if (route['id'], idx) not in sampled_center_keys and (p['risk']['level'] or 0) >= 1:
                corridor.append(_corridor_sample(forecast, departure, payload['load'], route['id'], p['lat'], p['lon'], 0, p['mile']))
    # Keep corridor points ordered monotonically along each route & lateral lane so ribbons never draw backward.
    corridor.sort(key=lambda item: (item['route_id'], item['offset'], item['mile']))

    warnings = ['Driving routes use OSRM’s car profile; bridge heights, axle limits, HOS breaks and live traffic are not modeled.']
    if len(routes) < 3:
        warnings.append(f'Provider found {len(routes)} distinct route option(s); no duplicate alternatives were fabricated.')
    max_duration_hours = max(r['duration_seconds'] for r in routes) / 3600
    if max_duration_hours > 48:
        warnings.append(f'Longest route ETA ({max_duration_hours:.0f}h) extends past the 48-hour corridor slider; route checkpoints still use extended hourly forecasts.')
    explanation = _build_explanation(routes, eligible, recommended)
    return {'routes': routes, 'recommended_id': recommended, 'explanation': explanation, 'corridor': corridor,
            'departure': departure.isoformat(), 'generated_at': datetime.now(timezone.utc).isoformat(), 'warnings': warnings,
            'sources': ['OSRM / OpenStreetMap', 'Open-Meteo'], 'request': payload}
