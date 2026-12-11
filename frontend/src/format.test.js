import {describe,it,expect} from 'vitest';
import {duration,segmentPositions,voronoiSegments,riskColor,riskTextColor,blendRiskColor,metricLevel,localInput} from './format';
describe('dispatch presentation',() => {
  it('rounds duration before splitting hours',() => {expect(duration(3599)).toBe('1h 00m');expect(duration(7380)).toBe('2h 03m');});
  it('keeps road vertices between interpolated checkpoints',() => {
    expect(segmentPositions({geometry:{coordinates:[[0,0],[1,2],[3,4],[5,6]]}},{lat:1,lon:.5,geometry_index:0},{lat:5,lon:4,geometry_index:2})).toEqual([[1,.5],[2,1],[4,3],[5,4]]);
  });
  it('splits segments at midpoint and merges matching Voronoi risk runs',() => {
    const route={geometry:{coordinates:[[0,0],[2,0],[4,0]]},checkpoints:[{lat:0,lon:0,geometry_index:0,risk:{level:0}},{lat:0,lon:2,geometry_index:1,risk:{level:3}},{lat:0,lon:4,geometry_index:2,risk:{level:0}}]};
    const runs=voronoiSegments(route);
    expect(runs.map(r => r.level)).toEqual([0,3,0]);
    expect(runs[1].positions[0]).toEqual([0,1]);
    expect(runs[1].positions.at(-1)).toEqual([0,3]);
  });
  it('maps metric levels for wind, rain, snow and risk',() => {
    const pt={levels:[3],winds:[35.3],rains:[0.5],snows:[2.5]};
    expect(metricLevel('risk',pt,0)).toBe(3);
    expect(metricLevel('wind',pt,0)).toBe(2);
    expect(metricLevel('rain',pt,0)).toBe(3);
    expect(metricLevel('snow',pt,0)).toBe(3);
  });
  it('never colors unavailable forecasts low risk',() => {expect(riskColor(null)).toBe('#798593');expect(riskColor(0)).toBe('#25816c');expect(riskTextColor(4,'dark')).toBe('#e574a4');});
  it('interpolates known hourly colors and preserves missing-data color',() => {expect(blendRiskColor(0,3,0)).toBe(riskColor(0));expect(blendRiskColor(0,3,1)).toBe(riskColor(3));expect(blendRiskColor(null,0,.5)).toBe(riskColor(null));});
  it('produces a local date-time input',() => {expect(localInput(new Date(2026,11,10,12,30))).toBe('2026-12-10T12:30');});
});
