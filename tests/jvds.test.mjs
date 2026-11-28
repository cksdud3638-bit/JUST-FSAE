import test from 'node:test';
import assert from 'node:assert/strict';
import { G, toSI, fromSI } from '../simulator/physics/units.mjs';
import { prepareVehicle, sanitizeVehicle, newVehicle, exampleVehicle, available } from '../simulator/physics/vehicle.mjs';
import { ratio, gearState, speedAt, interpolate, shifts } from '../simulator/physics/drivetrain.mjs';
import { environment, loads, contact, allowable, braking, stopDistance, dynamicsAnalysis, accelLimit } from '../simulator/physics/dynamics.mjs';
import { topSpeed, straightLine } from '../simulator/physics/performance.mjs';
import { makeTrack, simulateLap, projectGps, exampleTrack } from '../simulator/physics/lap.mjs';
import { engineFromCSV, engineToCSV, parseCSV, writeCSV, hardpointsFromCSV, lapToCSV } from '../simulator/io.mjs';
import { exampleHardpoints, solveSuspension } from '../simulator/physics/suspension.mjs';
import { telemetryData, compareTrace } from '../simulator/telemetry.mjs';
import { sweep } from '../simulator/physics/optimization.mjs';
import { runTask } from '../simulator/worker.mjs';

function close(actual, expected, tolerance = 1e-6) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `expected ${expected} ± ${tolerance}, got ${actual}`);
}
function fixture(extra = {}, engineTorque = 50) {
  return {
    ...newVehicle('수계산 검증용'),
    params: { mass: 220, driver: 80, front: 0.5, height: 0, wheelbase: 1.5, drive: 'AWD',
      idle: toSI(1000,'RPM'), limit: toSI(4000,'RPM'), primary: 1, gears: [1], final: 1,
      efficiency: 1, shiftTime: 0, radius: 0.25, mux: 1, muy: 1, crr: 0, cd: 0,
      cl: 0, area: 1, rho: 1.2, bias: 0.5, ...extra },
    engine: [[1000,engineTorque],[4000,engineTorque]].map(([rpm,torque]) => ({ omega: toSI(rpm,'RPM'), torque })),
  };
}
test('SI conversion reproduces mm, spring-rate, angular speed, PS and pressure definitions', () => {
  close(toSI(1660, 'mm'), 1.66);
  close(toSI(450, 'lb/in') / 1e3, 78.8070758607);
  close(toSI(18, 'km/h'), 5);
  close(toSI(6000, 'RPM'), 200 * Math.PI);
  close(toSI(2, 'PS'), 1470.9975);
  close(toSI(2, 'bar'), toSI(200, 'kPa'));
  close(fromSI(toSI(-12, 'deg'), 'deg'), -12);
  assert.throws(() => toSI('', 'mm'), /숫자/);
});
test('incomplete inputs stay missing, and invalid, divergent or inconsistent geometry is rejected', () => {
  assert.ok(available(prepareVehicle(newVehicle()), 'performance').length > 10);
  assert.throws(() => sanitizeVehicle(fixture({ mass: -1 })), /질량/);
  assert.throws(() => sanitizeVehicle(fixture({ mass: 1e100 })), /질량/);
  assert.throws(() => sanitizeVehicle(fixture({ gears: [2, 2] })), /기어비/);
  assert.throws(() => prepareVehicle(fixture({ cgX: 0.6 })), /일치/);
  assert.throws(() => prepareVehicle(fixture({ cgX: 2 })), /사이/);
  assert.throws(() => prepareVehicle(fixture({ driverTeeth: 15, drivenTeeth: 46 })), /잇수/);
  const missingRpm = fixture({ limit: toSI(5000, 'RPM') });
  assert.ok(available(prepareVehicle(missingRpm), 'performance').includes('아이들~최대 RPM 엔진 데이터'));
  const incomplete = runTask('overview', { vehicle: newVehicle() });
  assert.ok(incomplete.performance.error && incomplete.power.missing.length);
});
test('CSV torque/power imports use P=Tω and reject mismatches and duplicated RPM', () => {
  const rows = engineFromCSV('rpm,power_ps\r\n1000,10\r\n2000,20\r\n');
  close(rows[0].torque, 7354.9875 / (100 * Math.PI / 3));
  close(rows[1].torque, rows[0].torque);
  const roundTrip = engineFromCSV(engineToCSV(rows));
  close(roundTrip[0].omega, rows[0].omega);
  close(roundTrip[1].torque, rows[1].torque);
  assert.throws(() => engineFromCSV('rpm,torque_nm,power_kw\n1000,100,100'), /일치/);
  assert.throws(() => engineFromCSV('rpm,torque_nm\n1000,50\n1000,40'), /오름차순/);
});
test('CSV supports BOM, CRLF, escaped quotes and detects malformed columns', () => {
  const data = parseCSV('\uFEFFname,value\r\n"a,b","he said ""yes"""\r\n');
  assert.deepEqual(data.rows, [{ name: 'a,b', value: 'he said "yes"' }]);
  assert.throws(() => parseCSV('a,b\n1'), /열 개수/);
  assert.throws(() => parseCSV('a,b\n"a,b'), /닫히지/);
  assert.match(writeCSV(['text'],[{ text: '=1+1' }]), /'=1\+1/);
});
test('force, speed and power in each gear agree with the transmission equations', () => {
  const v = prepareVehicle(fixture({ primary: 2, final: 3, gears: [2, 1], efficiency: 0.8 }));
  const omega = toSI(3000,'RPM');
  close(ratio(v, 0), 12);
  close(speedAt(v, 0, omega), omega * 0.25 / 12);
  const state = gearState(v, 0, speedAt(v, 0, omega));
  close(state.force, 1920);
  close(state.loss, 0.2 * 50 * omega);
  close(state.force * speedAt(v, 0, omega) + state.loss, 50 * omega);
  assert.equal(gearState(v, 1, 0), null);
  assert.equal(gearState(v, 0, 0).slipping, true);
  assert.equal(interpolate(v.engine, v.limit + 1), null);
});
test('adjacent-gear crossover uses equal road speed and chooses the calculated torque crossover', () => {
  const data = fixture({ gears: [2, 1] });
  data.engine = [[1000,30],[2000,50],[3000,45],[4000,10]].map(([rpm,torque]) => ({ omega: toSI(rpm,'RPM'), torque }));
  const v = prepareVehicle(data);
  const [point] = shifts(v);
  const rpm = fromSI(point.omega,'RPM');
  // Initial gear above 3000 RPM: T=45−0.035(rpm−3000). Next gear: T=30+0.02(rpm/2−1000).
  close(rpm, 3625, 1e-4);
  close(gearState(v, 0, point.speed).force, gearState(v, 1, point.speed).force, 1e-5);
});
test('static wheel loads, longitudinal transfer, aero and lateral moments balance', () => {
  const v = prepareVehicle(fixture({ height: 0.3, trackF: 1.2, trackR: 1.0, rollFront: 0.6, cl: 1, cd: 0.5, aeroFront: 0.4 }));
  const staticLoad = loads(v, 0, 0);
  close(staticLoad.front, 1470.9975);
  close(staticLoad.wheels[0], 735.49875);
  const env = environment(v, 20);
  assert.deepEqual(env, { down: 240, drag: 120, rolling: 0 });
  const moving = loads(v, 20, 4, 6);
  close(moving.transfer, 264);
  close(moving.front, 1302.9975);
  close(moving.front + moving.rear, 3181.995);
  close(moving.wheels.reduce((sum,n) => sum + n,0), moving.total);
  close((moving.wheels[1] - moving.wheels[0]) * v.trackF / 2 +
    (moving.wheels[3] - moving.wheels[2]) * v.trackR / 2, v.total * 6 * v.height);
});
test('driven-axle adhesion includes longitudinal mass transfer and combined grip', () => {
  const v = prepareVehicle(fixture({ height: 0.3, drive: 'RWD' }));
  close(allowable(v, 0, 0, 'drive').force, 300 * G * 0.5 / (1 - 0.3 / 1.5), 0.001);
  const flat = prepareVehicle(fixture());
  const limit = allowable(flat, 15, 0.6 * G, 'drive');
  close(limit.force / flat.total, 0.8 * G, 0.0001);
  const c = contact(flat, 15, 0.6 * G, limit.force);
  close(c.front + c.rear, limit.force, 0.001);
});
test('brake distance equals v²/(2g) for constant deceleration and reports rear-limited bias', () => {
  const v = prepareVehicle(fixture());
  close(braking(v,20).ax, -G);
  close(stopDistance(v,20), 400 / (2 * G));
  assert.equal(braking(v,20).locking, '전·후륜 동시 한계');
  const rear = prepareVehicle(fixture({ bias: 0.25 }));
  assert.equal(braking(rear,20).locking, '후륜 먼저');
  const hydraulic = prepareVehicle(fixture({ brakeMax: 400 }));
  close(braking(hydraulic,20).ax, -4 / 3);
  close(stopDistance(hydraulic,20), 150);
});
test('hydraulic piston, lever and wheel radius give the physical brake force limit', () => {
  const v = prepareVehicle(fixture({ pad: 0.4, pistonF: 0.0005, pistonR: 0.0005,
    rotorF: 0.1, rotorR: 0.1, pressure: 1e6 }));
  close(v.hydraulicLimit, 320);
  close(braking(v, 10).force, 320);
  assert.equal(braking(v,10).locking, '접지 한계 미도달');
});
test('straight-line integration matches constant-force acceleration and drag equilibrium', () => {
  const v = prepareVehicle(fixture());
  const r = straightLine(v);
  close(r.time75, 15, 0.001);
  close(r.time100, 125 / 3, 0.001);
  close(topSpeed(v), toSI(4000,'RPM') * 0.25);
  const drag = prepareVehicle(fixture({ cd: 1 }));
  close(topSpeed(drag), Math.sqrt(200 / 0.6), 0.0001);
  const zeroTorque = prepareVehicle(fixture({}, 0));
  const unpowered = straightLine(zeroTorque);
  assert.equal(topSpeed(zeroTorque), null);
  assert.equal(unpowered.time100, null);
  assert.equal(unpowered.time75, null);
});
test('torque interruption increases acceleration time for the example and is represented in the trace', () => {
  const vehicle = exampleVehicle();
  const base = straightLine(prepareVehicle({ ...vehicle, params: { ...vehicle.params, shiftTime: 0 } }));
  const changed = straightLine(prepareVehicle({ ...vehicle, params: { ...vehicle.params, shiftTime: 0.2 } }));
  assert.ok(changed.time100 > base.time100);
  assert.ok(changed.trace.some(r => r.omega === null && r.ax < 0));
});
test('periodic constant-radius lap matches energy/speed equilibrium and chord-based length', () => {
  const v = prepareVehicle(fixture()), radius = 20, n = 128;
  const points = Array.from({ length: n }, (_, i) => ({ x: radius * Math.cos(i * 2 * Math.PI / n),
    y: radius * Math.sin(i * 2 * Math.PI / n) }));
  const track = makeTrack(points, true, 2);
  const result = simulateLap(v, track);
  const speed = Math.sqrt(G * radius);
  close(result.distance, n * 2 * radius * Math.sin(Math.PI / n));
  close(result.time, result.distance / speed, 1e-6);
  close(result.trace[0].speed, speed, 1e-6);
  assert.equal(result.trace[0].speed, result.trace.at(-1).speed);
  assert.match(lapToCSV(result), /^time_s,distance_m/);
});
test('standing-start open straight lap matches constant force and checks opposing edges', () => {
  const v = prepareVehicle(fixture());
  const t = makeTrack([{ x: 0,y: 0 }, { x: 25,y: 0 }, { x: 75,y: 0 }], false, 2);
  const r = simulateLap(v, t, { start: 0 });
  close(r.time, 15, 0.0001);
  assert.throws(() => simulateLap(v,t,{start:120}), /시작 속도/);
  assert.throws(() => makeTrack([{x:0,y:0},{x:1,y:0},{x:0,y:0}], false), /즉시 반전/);
  assert.throws(() => makeTrack([{x:0,y:0},{x:1,y:0},{x:1,y:0}], false), /간격/);
});
test('example lap converges and every segment obeys signed driving and braking force limits', () => {
  const v = prepareVehicle(exampleVehicle());
  const t = exampleTrack();
  const r = simulateLap(v, makeTrack(t.points,t.closed,t.step));
  assert.ok(r.iterations <= 10);
  assert.ok(r.trace.some(r => r.brake > 0.25));
  assert.ok(r.trace.some(r => r.throttle > 0.25));
  r.trace.slice(0,-1).forEach((a,i) => {
    const b = r.trace[i+1];
    close(b.speed ** 2 - a.speed ** 2, 2 * a.ax * (b.distance-a.distance), 1e-6);
    assert.ok(a.ax <= accelLimit(v, a.speed, a.speed ** 2 * a.curvature).ax + 0.016);
    assert.ok(a.ax >= braking(v, b.speed, b.speed ** 2 * a.curvature).ax - 0.016);
  });
});
test('GPS local projection handles longitude wraps and rejects implausible domains', () => {
  const xy = projectGps([{lat:0,lon:179.999},{lat:0,lon:-179.999}]);
  close(xy[1].x, 222.390160467, 1e-5);
  assert.throws(() => projectGps([{lat:90,lon:5}]), /위도/);
});
test('suspension solver preserves hard link lengths and computes nonzero steering and wheel rate', () => {
  const points = hardpointsFromCSV(exampleHardpoints);
  const zero = solveSuspension(points,{radius:0.23,spring:55000});
  close(zero.toe, 0);
  close(zero.camber, 0);
  const r = solveSuspension(points,{ bump:0.025, rack:0.008, radius:0.23, spring:55000 });
  close(r.points.wheel[2] - points.wheel[2], 0.025);
  close(r.points.rack[1] - points.rack[1], 0.008);
  assert.ok(r.residual < 1e-8 && r.toe !== 0 && r.camber !== 0);
  close(r.wheelRate, 55000 * r.motion ** 2);
  const a = r.points.upper_ball, b = r.points.lower_ball;
  close(Math.hypot(...a.map((v,i) => v - b[i])),
    Math.hypot(...points.upper_ball.map((v,i) => v-points.lower_ball[i])));
  assert.throws(() => solveSuspension({ ...points, upper_front: points.upper_ball }), /링크 길이/);
  assert.throws(() => hardpointsFromCSV('name,x,y,z\na,0,0,0\na,1,1,1'), /중복/);
});
test('telemetry preserves gaps, converts units and reports known speed RMSE across overlapping axes only', () => {
  const log = telemetryData('t,v,ax\n1000,36,1\n1100,,0\n1300,72,2', {
    time:{column:'t',unit:'ms'},speed:{column:'v',unit:'km/h'},ax:{column:'ax',unit:'G'},
  }, 0.2);
  close(log.samples[0].time, 0.2);
  close(log.samples[0].speed,10);
  close(log.samples[2].ax,2*G);
  assert.equal(log.samples[1].speed, null);
  assert.equal(log.missing.speed,1);
  const comparison=compareTrace(log.samples,[{time:0,speed:8},{time:0.3,speed:8}], 'time');
  close(comparison.rmse,2);
  assert.equal(comparison.pairs.length,1);
  assert.throws(() => telemetryData('t\n0\n0',{time:{column:'t',unit:'s'}}), /오름차순/);
});
test('bounded sweeps retain infeasible rows and return only constraint-compliant solutions', () => {
  const v = fixture();
  const r = sweep(v,{ variable:'mass',min:100,max:300,steps:3,target:'time75',constraint:'time75',floor:13 });
  assert.ok(r.rows[0].error);
  assert.equal(r.best.x,200);
  assert.throws(() => sweep(v, {variable:'springF',min:1,max:2,steps:3,target:'lap'}), /범위/);
});
test('linear steering reports angle and yaw only in supported lateral acceleration range', () => {
  const v = prepareVehicle(fixture({ cornerF: 30000, cornerR: 50000 }));
  const d = dynamicsAnalysis(v, { speed: 5, radius: 10 });
  close(d.linear.yawRate, 0.5);
  close(d.linear.frontSlip, 0.0125);
  assert.ok(d.linear.gradient > 0);
  assert.equal(dynamicsAnalysis(v,{speed:20,radius:10}).linear,undefined);
});
