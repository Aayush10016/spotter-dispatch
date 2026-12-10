import {describe,it,expect} from 'vitest';
import {duration,segmentPositions,riskColor,blendRiskColor,localInput} from './format';
describe('dispatch presentation',() => {
  it('rounds duration before splitting hours',() => {expect(duration(3599)).toBe('1h 00m');expect(duration(7380)).toBe('2h 03m');});
  it('keeps road vertices between interpolated checkpoints',() => {
    expect(segmentPositions({geometry:{coordinates:[[0,0],[1,2],[3,4],[5,6]]}},{lat:1,lon:.5,geometry_index:0},{lat:5,lon:4,geometry_index:2})).toEqual([[1,.5],[2,1],[4,3],[5,4]]);
  });
  it('never colors unavailable forecasts low risk',() => {expect(riskColor(null)).toBe('#798593');expect(riskColor(0)).toBe('#25816c');});
  it('interpolates known hourly colors and preserves missing-data color',() => {expect(blendRiskColor(0,3,0)).toBe(riskColor(0));expect(blendRiskColor(0,3,1)).toBe(riskColor(3));expect(blendRiskColor(null,0,.5)).toBe(riskColor(null));});
  it('produces a local date-time input',() => {expect(localInput(new Date(2026,11,10,12,30))).toBe('2026-12-10T12:30');});
});
