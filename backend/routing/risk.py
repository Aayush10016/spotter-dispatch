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
        reasons.append('Wind ≥45 mph with load >30,000 lb')
    elif wind >= 35 and load > 40000:
        w = max(w, 3)
        reasons.append('Wind ≥35 mph with load >40,000 lb')
    level = max(w, r, s)
    for category, value, unit, severity in [('Wind', wind, 'mph', w), ('Rain', rain, 'in/hr', r), ('Snow', snow, 'in/hr', s)]:
        if severity == level and severity > 0:
            reasons.append(f'{category} {value:.2f} {unit}')
    return {'level': level, 'label': LEVELS[level], 'reasons': reasons or ['Below all risk thresholds']}

def summarize(checkpoints, duration):
    miles = [0.] * 5
    unknown = 0.
    # Conservative segment exposure: worse endpoint owns the entire interval.
    for a, b in zip(checkpoints, checkpoints[1:]):
        length = b['mile'] - a['mile']
        if a['risk']['level'] is None or b['risk']['level'] is None:
            unknown += length
        else:
            miles[max(a['risk']['level'], b['risk']['level'])] += length
    total = sum(miles) + unknown
    return {'risk_miles': dict(zip(LEVELS, miles)), 'unknown_miles': unknown,
            'average_risk': sum(i * n for i, n in enumerate(miles)) / total if total and not unknown else None,
            'eligible': unknown == 0 and miles[4] == 0, 'duration_seconds': duration}

def recommendation_key(route):
    s = route['summary']
    return (s['risk_miles']['Severe'], s['risk_miles']['High'], s['average_risk'] if s['average_risk'] is not None else math.inf, s['duration_seconds'])
