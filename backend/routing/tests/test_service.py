from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import pytest
from django.test import Client
from routing import providers
from routing.service import checkpoints, weather_at, validate, plan_trip

def raw_route(distance=52*1609.344, duration=1000):
    return {'distance':distance,'duration':duration,'geometry':{'type':'LineString','coordinates':[[-87,41],[-86,41],[-85,41]]},'legs':[{'annotation':{'distance':[distance/2,distance/2],'duration':[duration*.25,duration*.75]}}]}

@pytest.mark.parametrize('interval', [10,25,50])
def test_checkpoints_interpolate_real_segment_time_and_terminal(interval):
    result=checkpoints(raw_route(),interval)
    assert result[0]['mile'] == 0
    assert result[-1]['mile'] == pytest.approx(52)
    assert result[-1]['seconds'] == pytest.approx(1000)
    assert all(b['mile']-a['mile'] == pytest.approx(interval) for a,b in zip(result[:-2],result[1:-1]))
    if interval == 25:
        assert result[1]['seconds'] == pytest.approx(250*25/26)

def forecast(wind=10):
    return {'hourly':{'time':['2026-12-10T00:00','2026-12-10T01:00','2026-12-10T02:00'],'wind_speed_10m':[wind]*3,'rain':[.1,.2,.3],'showers':[.01]*3,'snowfall':[2.54]*3}}

def test_forecast_ceil_time_rain_showers_and_snow_conversion():
    weather=weather_at(forecast(),datetime(2026,12,10,0,30,tzinfo=timezone.utc))
    assert weather['rain'] == pytest.approx(.21)
    assert weather['snow'] == 1
    assert weather['forecast_time'] == '2026-12-10T01:00Z'
    assert weather_at(forecast(),datetime(2026,12,9,23,tzinfo=timezone.utc)) is None
    assert weather_at(forecast(),datetime(2026,12,10,3,tzinfo=timezone.utc)) is None

def test_missing_field_is_unknown():
    f=forecast();f['hourly']['rain'][1]=None
    assert weather_at(f,datetime(2026,12,10,1,tzinfo=timezone.utc)) is None

def payload():
    return {'origin':{'lat':41,'lon':-87},'destination':{'lat':41,'lon':-85},'load':35000,'interval':25,'departure':(datetime.now(timezone.utc)+timedelta(hours=1)).isoformat()}

@pytest.mark.parametrize('field,value', [('load',True),('load',-1),('load',float('nan')),('interval',20),('interval',True),('departure','2026-12-10T01:00'),('origin',{'lat':99,'lon':0}),('destination',None)])
def test_invalid_input(field,value):
    p=payload();p[field]=value
    with pytest.raises(ValueError): validate(p)

def test_invalid_json_shape_and_same_location():
    with pytest.raises(ValueError): validate([])
    p=payload();p['destination']=p['origin']
    with pytest.raises(ValueError): validate(p)

def dynamic_forecasts(points,wind=10):
    start=datetime.now(timezone.utc).replace(hour=0,minute=0,second=0,microsecond=0)
    times=[(start+timedelta(hours=h)).strftime('%Y-%m-%dT%H:%M') for h in range(168)]
    return [{'hourly':{'time':times,'wind_speed_10m':[wind]*168,'rain':[0]*168,'showers':[0]*168,'snowfall':[0]*168}} for _ in points]

@patch('routing.providers.forecasts',side_effect=dynamic_forecasts)
@patch('routing.providers.routes',return_value=[raw_route()])
def test_plan_complete_contract(routes,weather):
    result=plan_trip(payload())
    assert result['recommended_id'] == 0
    assert len(result['corridor'][0]['levels']) == 49
    assert len(result['corridor'][0]['winds']) == 49
    assert len(result['corridor'][0]['rains']) == 49
    assert len(result['corridor'][0]['snows']) == 49
    route=result['routes'][0]
    assert all(p['weather'] for p in route['checkpoints'])
    assert route['summary']['eligible']
    assert any('distinct' in w for w in result['warnings'])

@patch('routing.providers.forecasts',side_effect=lambda p:dynamic_forecasts(p,36))
@patch('routing.providers.routes',return_value=[raw_route()])
def test_corridor_respects_load_weight_rules(routes,weather):
    p=payload()
    p['load']=45000
    result=plan_trip(p)
    # 36 mph wind with 45,000 lb must escalate both checkpoints AND corridor heatmap to Severe (level 3)
    assert result['routes'][0]['checkpoints'][0]['risk']['level'] == 3
    assert all(level == 3 for item in result['corridor'] for level in item['levels'])

def test_provider_forecasts_deduplicates_nearby_grid_cells():
    from django.core.cache import cache
    cache.clear()
    calls=[]
    def fake_fetch(url, params, ttl=600):
        lats=params['latitude'].split(',')
        calls.append(len(lats))
        return [{'hourly':{'time':[],'wind_speed_10m':[],'rain':[],'showers':[],'snowfall':[]}} for _ in lats]
    with patch('routing.providers.fetch', side_effect=fake_fetch):
        pts=[{'lat':41.851,'lon':-87.651},{'lat':41.852,'lon':-87.652},{'lat':42.331,'lon':-83.051}]
        res=providers.forecasts(pts)
        assert len(res) == 3
        assert calls == [2]  # first two points share rounded cell (41.9, -87.7)

@patch('routing.providers.forecasts',side_effect=lambda p:dynamic_forecasts(p,55))
@patch('routing.providers.routes',return_value=[raw_route()])
def test_all_blocked_has_no_recommendation(routes,weather):
    result=plan_trip(payload())
    assert result['recommended_id'] is None
    assert result['routes'][0]['summary']['risk_miles']['No Travel'] == pytest.approx(52)

def test_api_errors_and_csrf():
    c=Client()
    assert c.get('/api/health/').json()['status'] == 'ok'
    assert c.post('/api/plan/',data='[]',content_type='application/json').status_code == 400
    assert c.get('/api/plan/').status_code == 405
    assert c.get('/api/locations/?q=a').status_code == 400
    secure=Client(enforce_csrf_checks=True)
    assert secure.post('/api/plan/',data=payload(),content_type='application/json').status_code == 403

@patch('routing.providers.geocode', side_effect=providers.ProviderError('offline'))
def test_upstream_error_visible(mock):
    # Patch where imported by view, not its original module.
    with patch('routing.views.geocode',side_effect=providers.ProviderError('offline')):
        response=Client().get('/api/locations/?q=Chicago')
        assert response.status_code == 502
        assert response.json()['error'] == 'offline'
