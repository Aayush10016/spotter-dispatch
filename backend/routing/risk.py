"""Assignment thresholds in mph, inches/hour, and pounds. No network or Django."""
import math

LEVELS = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

def classify(wind, rain, snow, load):
    if any(v is None for v in (wind, rain, snow)):
        return {'level': None, 'label': 'Unknown', 'reasons': ['Forecast unavailable']}
    if any(not math.isfinite(v) or v < 0 for v in (wind, rain, snow, load)):
        raise ValueError('Weather and load must be finite, non-negative numbers')
    # Shared boundaries in the PDF belong to the higher category (except the
    # explicitly strict >1 rain and >3 snow No Travel thresholds).
    w = 4 if wind >= 55 else 3 if wind >= 45 else 2 if wind >= 35 else 1 if wind >= 25 else 0
    r = 4 if rain > 1 else 3 if rain >= .5 else 2 if rain >= .25 else 1 if rain >= .1 else 0
    s = 4 if snow > 3 else 3 if snow >= 2 else 2 if snow >= 1 else 1 if snow >= .5 else 0
    reasons = []
    if wind >= 45 and load > 30000:
        w = 4
        reasons.append(f'Wind {wind:.1f} mph (≥45 mph with load >30,000 lb)')
    elif wind >= 35 and load > 40000:
        w = max(w, 3)
        reasons.append(f'Wind {wind:.1f} mph (≥35 mph with load >40,000 lb)')
    level = max(w, r, s)
    for category, value, unit, severity, fmt in [
        ('Wind', wind, 'mph', w, '.1f'),
        ('Rain', rain, 'in/hr', r, '.2f'),
        ('Snow', snow, 'in/hr', s, '.2f'),
    ]:
        if severity == level and severity > 0:
            if category == 'Wind' and reasons:
                continue
            reasons.append(f'{category} {value:{fmt}} {unit}')
    return {'level': level, 'label': LEVELS[level], 'reasons': reasons or ['Below all risk thresholds']}

def summarize(checkpoints, duration):
    miles = [0.] * 5
    unknown = 0.
    n = len(checkpoints)
    # Voronoi/midpoint ownership: each checkpoint owns half the distance to each neighbor,
    # so segment weights sum to total route distance without double-counting single points.
    for i, cp in enumerate(checkpoints):
        if n <= 1:
            length = 0.
        elif i == 0:
            length = max(0., (checkpoints[1]['mile'] - cp['mile']) / 2)
        elif i == n - 1:
            length = max(0., (cp['mile'] - checkpoints[i - 1]['mile']) / 2)
        else:
            length = max(0., (checkpoints[i + 1]['mile'] - checkpoints[i - 1]['mile']) / 2)
        level = cp['risk']['level']
        if level is None:
            unknown += length
        else:
            miles[level] += length
    total = sum(miles) + unknown
    return {'risk_miles': dict(zip(LEVELS, miles)), 'unknown_miles': unknown,
            'average_risk': sum(i * n for i, n in enumerate(miles)) / total if total and not unknown else None,
            'eligible': unknown == 0 and miles[4] == 0, 'duration_seconds': duration}

def recommendation_key(route):
    s = route['summary']
    return (
        s['risk_miles']['No Travel'],
        s['risk_miles']['Severe'],
        s['risk_miles']['High'],
        s['average_risk'] if s['average_risk'] is not None else math.inf,
        s['duration_seconds'],
    )
