import test from 'node:test';
import assert from 'node:assert';
import { parseLocation, normaliseTime, idFromUrl, parseReport } from '../stateless/lib/citrap.js';

test('CITrap: parseLocation', () => {
    assert.deepEqual(parseLocation('POINT(-104.99 39.74)'), { type: 'Point', coordinates: [-104.99, 39.74] });
    assert.deepEqual(parseLocation('POINT Z (-104.99 39.74 1600)'), { type: 'Point', coordinates: [-104.99, 39.74, 1600] });
    assert.deepEqual(parseLocation('39.74, -104.99'), { type: 'Point', coordinates: [-104.99, 39.74] });
    assert.equal(parseLocation(''), null);
    assert.equal(parseLocation('somewhere'), null);
    assert.equal(parseLocation(undefined), null);
});

test('CITrap: normaliseTime', () => {
    // TAK Server prints milliseconds unpadded
    assert.equal(normaliseTime('2026-12-18T15:00:00.5Z'), '2026-12-18T15:00:00.005Z');
    assert.equal(normaliseTime('2026-12-18T15:00:00.50Z'), '2026-12-18T15:00:00.050Z');
    assert.equal(normaliseTime('2026-12-18T15:00:00.123Z'), '2026-12-18T15:00:00.123Z');
    assert.equal(normaliseTime('2026-12-18T15:00:00Z'), '2026-12-18T15:00:00.000Z');
    assert.equal(normaliseTime('2026-12-18T15:00:00.000'), '2026-12-18T15:00:00.000');
    assert.equal(normaliseTime(null), null);
});

test('CITrap: idFromUrl', () => {
    assert.equal(idFromUrl('https://tak.example.com:8443/Marti/api/citrap/abc-123'), 'abc-123');
    assert.equal(idFromUrl('https://tak.example.com:8443/Marti/api/citrap/abc-123?clientUid=x'), 'abc-123');
    assert.equal(idFromUrl('https://tak.example.com:8443/Marti/api/files/abc'), null);
});

test('CITrap: parseReport - <reports> wrapper and missing id', () => {
    const report = parseReport('<reports><report id="r1" title="T"><section title="A"><option title="F" value="V"/></section></report></reports>');
    assert.equal(report.id, 'r1');
    assert.deepEqual(report.tags, []);
    assert.equal(report.sections[0].fields[0].value, 'V');
    assert.equal(report.sections[0].fields[0].selected, undefined);

    assert.throws(() => parseReport('<report title="T"/>'), /without an id/);
    assert.throws(() => parseReport('<nope/>'), /without a <report>/);
    assert.throws(() => parseReport('not xml <'), /not valid XML/);
});
