import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

const REPORT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<report type="RFI Response" title="RFI-2026-0042 response" userCallsign="UNIT-12" userDescription="Patrol"
    dateTime="2026-12-18T15:00:00.000" dateTimeDescription="On scene" location="POINT(-104.99 39.74)"
    locationDescription="Main St" tags="rfi, RFI-2026-0042" eventScale="Small" importance="Routine"
    status="Submitted" id="b1f6c3a0-1111-2222-3333-444455556666">
    <section title="Details">
        <option title="RFI number" type="text" value="RFI-2026-0042"/>
        <list title="Vehicle seen" type="checkbox">
            <option title="Yes" selected="true"/>
            <option title="No" selected="false"/>
        </list>
        <section title="Notes">
            <option title="Narrative" type="multiline" value="Nothing further"/>
        </section>
    </section>
</report>`;

function mockSearch(onUrl: (url: URL) => void, body: unknown) {
    flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
        if (request.method === 'GET' && request.url && new URL(request.url, 'http://localhost').pathname === '/Marti/api/citrap') {
            onUrl(new URL(request.url, 'http://localhost'));
            assert.equal(request.headers.accept, 'application/json');
            response.setHeader('Content-Type', 'text/plain');
            response.write(JSON.stringify(body));
            response.end();
            return true;
        }
        return false;
    });
}

const SEARCH = [{
    id: 'b1f6c3a0-1111-2222-3333-444455556666',
    type: 'RFI Response',
    title: 'RFI-2026-0042 response',
    userCallsign: 'UNIT-12',
    userDescription: 'Patrol',
    dateTime: '2026-12-18T15:00:00.5Z',
    dateTimeDescription: 'On scene',
    location: 'POINT(-104.99 39.74)',
    locationDescription: 'Main St',
    eventScale: 'Small',
    importance: 'Routine',
    status: 'Submitted',
}, {
    id: 'other',
    type: 'Surveillance',
    title: 'Other',
    userCallsign: 'UNIT-3',
    dateTime: '2026-12-17T01:02:03.123Z',
    location: 'POINT(-105 40)',
}];

test('GET: api/marti/citrap - search', async () => {
    try {
        let seen: URL | undefined;
        mockSearch((url) => { seen = url; }, SEARCH);

        const res = await flight.fetch('/api/marti/citrap?keywords=RFI-2026-0042&bbox=-106,39,-104,41&start=2026-12-17T00:00:00Z&type=RFI%20Response&limit=10', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.ok(seen);
        assert.equal(seen.searchParams.get('keywords'), 'RFI-2026-0042');
        assert.equal(seen.searchParams.get('bbox'), '-106,39,-104,41');
        assert.equal(seen.searchParams.get('startTime'), '2026-12-17T00:00:00.000Z');
        assert.equal(seen.searchParams.get('type'), 'RFI Response');
        assert.equal(seen.searchParams.get('maxReportCount'), '10');

        assert.equal(res.body.total, 2);
        assert.deepEqual(res.body.items[0], {
            id: 'b1f6c3a0-1111-2222-3333-444455556666',
            title: 'RFI-2026-0042 response',
            type: 'RFI Response',
            status: 'Submitted',
            importance: 'Routine',
            eventScale: 'Small',
            userCallsign: 'UNIT-12',
            userDescription: 'Patrol',
            dateTime: '2026-12-18T15:00:00.005Z',
            dateTimeDescription: 'On scene',
            location: { type: 'Point', coordinates: [-104.99, 39.74] },
            locationDescription: 'Main St',
        });
        assert.equal(res.body.items[1].status, null);
        assert.equal(res.body.items[1].dateTime, '2026-12-17T01:02:03.123Z');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('GET: api/marti/citrap - status filter', async () => {
    try {
        let seen: URL | undefined;
        mockSearch((url) => { seen = url; }, SEARCH);

        const res = await flight.fetch('/api/marti/citrap?status=Submitted', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.ok(seen);
        assert.equal(seen.searchParams.get('maxReportCount'), null);
        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, 'b1f6c3a0-1111-2222-3333-444455556666');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('GET: api/marti/citrap - rejects regex keywords', async () => {
    try {
        const res = await flight.fetch('/api/marti/citrap?keywords=.*', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/marti/citrap/:id', async () => {
    try {
        let seen: URL | undefined;
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (request.method === 'GET' && request.url && request.url.startsWith('/Marti/api/citrap/b1f6c3a0-1111-2222-3333-444455556666?')) {
                seen = new URL(request.url, 'http://localhost');
                assert.equal(request.headers.accept, 'application/xml');
                response.write(REPORT_XML);
                response.end();
                return true;
            }
            return false;
        });

        const res = await flight.fetch('/api/marti/citrap/b1f6c3a0-1111-2222-3333-444455556666', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.ok(seen);
        assert.equal(seen.searchParams.get('clientUid'), 'ANDROID-CloudTAK-admin@example.com');

        assert.equal(res.body.id, 'b1f6c3a0-1111-2222-3333-444455556666');
        assert.equal(res.body.title, 'RFI-2026-0042 response');
        assert.equal(res.body.status, 'Submitted');
        assert.equal(res.body.dateTime, '2026-12-18T15:00:00.000');
        assert.deepEqual(res.body.location, { type: 'Point', coordinates: [-104.99, 39.74] });
        assert.deepEqual(res.body.tags, ['rfi', 'RFI-2026-0042']);
        assert.equal(res.body.xml, REPORT_XML);

        assert.deepEqual(res.body.sections.map((s: { path: string[]; depth: number }) => [s.path, s.depth]), [
            [['Details'], 0],
            [['Details', 'Notes'], 1],
        ]);

        const details = res.body.sections[0].fields;
        assert.equal(details.length, 3);
        assert.equal(details[0].title, 'RFI number');
        assert.equal(details[0].value, 'RFI-2026-0042');
        assert.equal(details[0].list, null);
        assert.equal(details[1].list, 'Vehicle seen');
        assert.equal(details[1].selected, true);
        assert.equal(details[2].selected, false);
        assert.equal(res.body.sections[1].fields[0].value, 'Nothing further');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('GET: api/marti/citrap/:id - not found', async () => {
    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (request.method === 'GET' && request.url && request.url.startsWith('/Marti/api/citrap/missing?')) {
                response.statusCode = 404;
                response.end();
                return true;
            }
            return false;
        });

        const res = await flight.fetch('/api/marti/citrap/missing', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, false);

        assert.equal(res.status, 404);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('GET: api/marti/citrap/:id/package', async () => {
    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (request.method === 'GET' && request.url && request.url.startsWith('/Marti/api/citrap/b1f6c3a0-1111-2222-3333-444455556666?')) {
                assert.equal(request.headers.accept, 'application/zip');
                response.setHeader('Content-Type', 'application/zip');
                response.write(Buffer.from('PK-fake-zip'));
                response.end();
                return true;
            }
            return false;
        });

        const res = await flight.fetch('/api/marti/citrap/b1f6c3a0-1111-2222-3333-444455556666/package', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, { verify: false, json: false });

        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), 'application/zip');
        assert.equal(res.body, 'PK-fake-zip');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

flight.landing();
