import test from 'node:test';
import assert from 'node:assert/strict';
import { clockAngles, observatoryClock, observatoryGauge } from '../modules/observatory-art.js';

test('clock hands follow story time with fractional hour movement', () => {
    assert.deepEqual(clockAngles('21:45'), { hour: 292.5, minute: 270 });
    assert.deepEqual(clockAngles('00:00'), { hour: 0, minute: 0 });
    assert.deepEqual(clockAngles('12:30'), { hour: 15, minute: 180 });
    assert.match(observatoryClock('21:45'), /rotate\(292.5 60 60\)/);
    assert.match(observatoryClock('21:45'), /rotate\(270 60 60\)/);
});
test('unknown or invalid time has no hands, and is never guessed', () => {
    for (const value of ['', undefined, '24:00', '10:60', '<svg>', 'night']) {
        assert.equal(clockAngles(value), null);
        assert.doesNotMatch(observatoryClock(value), /mnema-obs-hands/);
    }
});
test('gauge angles and arc lengths stay within the instrument', () => {
    assert.match(observatoryGauge(-15), /stroke-dasharray="0 100"/);
    assert.match(observatoryGauge(160), /stroke-dasharray="100 100"/);
    assert.match(observatoryGauge(76), /stroke-dasharray="76 100"/);
    assert.match(observatoryGauge(50), /rotate\(0 60 60\)/);
});
