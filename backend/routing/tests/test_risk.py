import math
import pytest
from routing.risk import classify, summarize, recommendation_key

@pytest.mark.parametrize('wind,expected', [(0,0),(24.999,0),(25,1),(34.999,1),(35,2),(44.999,2),(45,3),(54.999,3),(55,4),(70,4)])
def test_wind_boundaries(wind, expected):
    assert classify(wind,0,0,0)['level'] == expected

@pytest.mark.parametrize('rain,expected', [(0,0),(.0999,0),(.1,1),(.2499,1),(.25,2),(.4999,2),(.5,3),(1,3),(1.0001,4)])
def test_rain_boundaries(rain, expected):
    assert classify(0,rain,0,0)['level'] == expected

@pytest.mark.parametrize('snow,expected', [(0,0),(.4999,0),(.5,1),(.9999,1),(1,2),(1.9999,2),(2,3),(3,3),(3.0001,4)])
def test_snow_boundaries(snow, expected):
    assert classify(0,0,snow,0)['level'] == expected

@pytest.mark.parametrize('wind,load,expected', [(45,30000,3),(45,30001,4),(54,30001,4),(35,40000,2),(35,40001,3),(44,40001,3),(34.99,50000,1),(55,0,4),(55,50000,4)])
def test_load_boundaries(wind,load,expected):
    assert classify(wind,0,0,load)['level'] == expected

@pytest.mark.parametrize('values', [(-1,0,0,0),(0,-1,0,0),(0,0,-1,0),(0,0,0,-1),(math.nan,0,0,0),(0,math.inf,0,0)])
def test_invalid_weather(values):
    with pytest.raises(ValueError): classify(*values)

def test_worst_condition_and_missing():
    assert classify(10,.3,2.2,0)['label'] == 'Severe'
    assert classify(None,0,0,0)['level'] is None

def point(mile,level):
    return {'mile':mile,'risk':{'level':level}}

def test_distance_weighting_uses_voronoi_midpoint_ownership():
    # Points at 0 (Low), 25 (High), 50 (Severe), 52 (Low)
    # Midpoints: [0, 12.5] -> 12.5 mi Low; [12.5, 37.5] -> 25.0 mi High; [37.5, 51.0] -> 13.5 mi Severe; [51.0, 52.0] -> 1.0 mi Low
    summary = summarize([point(0, 0), point(25, 2), point(50, 3), point(52, 0)], 100)
    assert summary['risk_miles']['Low'] == pytest.approx(13.5)
    assert summary['risk_miles']['High'] == pytest.approx(25.0)
    assert summary['risk_miles']['Severe'] == pytest.approx(13.5)
    assert sum(summary['risk_miles'].values()) == pytest.approx(52.0)
    assert summary['average_risk'] == pytest.approx((25 * 2 + 13.5 * 3) / 52)

def test_single_bad_checkpoint_is_not_double_counted():
    # Single Severe checkpoint at 10 mi (interval 10) must own 10.0 mi, not 20.0 mi
    summary = summarize([point(0, 0), point(10, 3), point(20, 0), point(30, 0)], 100)
    assert summary['risk_miles']['Severe'] == pytest.approx(10.0)
    assert summary['risk_miles']['Low'] == pytest.approx(20.0)

def test_no_travel_and_unknown_are_ineligible():
    assert not summarize([point(0,0),point(1,4)],100)['eligible']
    summary = summarize([point(0,None),point(2,0)],100)
    assert summary['unknown_miles'] == pytest.approx(1.0)
    assert summary['average_risk'] is None
    assert not summary['eligible']

def test_lexicographic_recommendation_each_tiebreaker():
    def route(no_travel, severe, high, average, duration):
        return {'summary': {'risk_miles': {'No Travel': no_travel, 'Severe': severe, 'High': high}, 'average_risk': average, 'duration_seconds': duration}}
    routes = [route(1, 0, 0, 0, 1), route(0, 1, 0, 0, 1), route(0, 0, 2, 0, 1), route(0, 0, 1, 2, 1), route(0, 0, 1, 1, 200), route(0, 0, 1, 1, 100)]
    assert sorted(routes, key=recommendation_key) == routes[::-1]
