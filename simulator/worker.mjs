import { prepareVehicle } from './physics/vehicle.mjs';
import { powerAnalysis } from './physics/drivetrain.mjs';
import { performanceAnalysis } from './physics/performance.mjs';
import { dynamicsAnalysis } from './physics/dynamics.mjs';
import { makeTrack, simulateLap } from './physics/lap.mjs';
import { metric, sweep } from './physics/optimization.mjs';

function result(fn) {
  try { return fn(); }
  catch (error) { return { error: error.message }; }
}
export function runTask(operation, payload) {
  const { vehicle, track, input } = payload;
  const v = vehicle && prepareVehicle(vehicle);
  const readTrack = () => makeTrack(track.points, track.closed, track.step);
  switch (operation) {
    case 'overview':
      return {
        power: result(() => powerAnalysis(v)),
        performance: result(() => performanceAnalysis(v)),
        dynamics: result(() => dynamicsAnalysis(v, { speed: 100 / 3.6 })),
      };
    case 'dynamics': return dynamicsAnalysis(v, input);
    case 'lap': return simulateLap(v, readTrack(), { start: track.start });
    case 'sweep': return sweep(vehicle, input, track ? readTrack() : null, track?.start);
    case 'compare': {
      const model = prepareVehicle(input.other);
      const path = track ? readTrack() : null;
      return ['lap', 'time75', 'time100', 'top', 'stopping', 'lateral'].map(key => ({
        key, current: result(() => metric(v, key, path, track?.start)),
        baseline: result(() => metric(model, key, path, track?.start)),
      }));
    }
    default: throw new Error('지원하지 않는 계산 요청입니다.');
  }
}
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = ({ data }) => {
    try { self.postMessage({ value: runTask(data.operation, data.payload) }); }
    catch (error) { self.postMessage({ error: error.message }); }
  };
}
