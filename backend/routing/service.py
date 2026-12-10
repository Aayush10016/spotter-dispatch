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

def plan_trip(payload):
    departure = validate(payload)
    raw_routes = providers.routes(payload['origin'], payload['destination'])
    if not raw_routes:
        raise providers.ProviderError('No route options found')
    all_points, routes = [], []
    for i, raw in enumerate(raw_routes):
        points = checkpoints(raw, payload['interval'])
        if len(all_points) + len(points) > 450:
            raise ValueError('Route too long for this interval. Choose 25 or 50 miles, or a shorter trip.')
        all_points.extend(points)
        routes.append({'id': i, 'name': f'Route {i+1}', 'geometry': raw['geometry'], 'distance_miles': raw['distance']/METERS_PER_MILE,
                       'duration_seconds': raw['duration'], 'checkpoints': points})
    # Corridor grid: route samples plus lateral samples about 10 miles away.
    corridor = []
    for route in routes:
        points = route['checkpoints']
        stride = max(1, math.ceil(len(points)/12))
        for p in points[::stride]:
            for offset in (-.145, 0, .145):
                corridor.append({'lat': max(-85, min(85, p['lat'] + offset)), 'lon': p['lon']})
    forecasts = providers.forecasts(all_points + corridor)
    for p, forecast in zip(all_points, forecasts):
        arrival = departure + timedelta(seconds=p['seconds'])
        p['eta'] = arrival.isoformat()
        p['weather'], p['risk'] = risk_at(forecast, arrival, payload['load'])
    for route in routes:
        route['summary'] = summarize(route['checkpoints'], route['duration_seconds'])
    eligible = sorted((r for r in routes if r['summary']['eligible']), key=recommendation_key)
    recommended = eligible[0]['id'] if eligible else None
    for p, forecast in zip(corridor, forecasts[len(all_points):]):
        p['levels'] = [risk_at(forecast, departure + timedelta(hours=h), payload['load'])[1]['level'] for h in range(49)]
    warnings = ['Driving routes use OSRM’s car profile; bridge heights, axle limits, HOS breaks and live traffic are not modeled.']
    if len(routes) < 3:
        warnings.append(f'Provider found {len(routes)} distinct route option(s); no duplicate alternatives were fabricated.')
    if recommended is None:
        explanation = 'No route can be recommended: all options include No Travel exposure or unavailable forecasts.'
    else:
        best = routes[recommended]
        explanation = f"{best['name']} has the best eligible risk profile: {best['summary']['risk_miles']['Severe']:.1f} Severe miles, {best['summary']['risk_miles']['High']:.1f} High miles. Ties use average risk, then travel time."
    return {'routes': routes, 'recommended_id': recommended, 'explanation': explanation, 'corridor': corridor,
            'departure': departure.isoformat(), 'generated_at': datetime.now(timezone.utc).isoformat(), 'warnings': warnings,
            'sources': ['OSRM / OpenStreetMap', 'Open-Meteo'], 'request': payload}
