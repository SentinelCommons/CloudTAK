import { Type, Static } from '@sinclair/typebox';
import Err from '@openaddresses/batch-error';
import xmljs from 'xml-js';
import type { TAKAPI } from '@tak-ps/node-tak';
import type { Readable } from 'node:stream';

/** The parts of a raw TAK Server response these calls use */
type RawResponse = {
    status: number;
    text(): Promise<string>;
    body: Readable;
};

/**
 * Read-only access to TAK Server's CI-TRAP report store (`/Marti/api/citrap`),
 * which the TAK Product Center ATAK "Reports" plugin writes to.
 *
 * Every call is made with the caller's own TAK Server credentials so TAK
 * Server's group filtering decides which reports are visible.
 */

export const CITrapPoint = Type.Object({
    type: Type.Literal('Point'),
    coordinates: Type.Array(Type.Number(), { minItems: 2, maxItems: 3 }),
});

export const CITrapReportSummary = Type.Object({
    id: Type.String(),
    title: Type.Union([Type.Null(), Type.String()]),
    type: Type.Union([Type.Null(), Type.String()]),
    status: Type.Union([Type.Null(), Type.String()]),
    importance: Type.Union([Type.Null(), Type.String()]),
    eventScale: Type.Union([Type.Null(), Type.String()]),
    userCallsign: Type.Union([Type.Null(), Type.String()]),
    userDescription: Type.Union([Type.Null(), Type.String()]),
    dateTime: Type.Union([Type.Null(), Type.String({ description: 'ISO 8601, UTC' })]),
    dateTimeDescription: Type.Union([Type.Null(), Type.String()]),
    location: Type.Union([Type.Null(), CITrapPoint]),
    locationDescription: Type.Union([Type.Null(), Type.String()]),
});

export const CITrapField = Type.Object({
    title: Type.Union([Type.Null(), Type.String()]),
    id: Type.Union([Type.Null(), Type.String()]),
    type: Type.Union([Type.Null(), Type.String()]),
    value: Type.Union([Type.Null(), Type.String()]),
    selected: Type.Optional(Type.Boolean({ description: 'Present only when the report sets it' })),
    required: Type.Optional(Type.Boolean({ description: 'Present only when the report sets it' })),
    unitValue: Type.Union([Type.Null(), Type.String()]),
    spinnerValue: Type.Union([Type.Null(), Type.String()]),
    format: Type.Union([Type.Null(), Type.String()]),
    displayType: Type.Union([Type.Null(), Type.String()]),
    uri: Type.Union([Type.Null(), Type.String()]),
    list: Type.Union([Type.Null(), Type.String({ description: 'Title of the list the option belongs to' })]),
});

export const CITrapSection = Type.Object({
    title: Type.Union([Type.Null(), Type.String()]),
    id: Type.Union([Type.Null(), Type.String()]),
    type: Type.Union([Type.Null(), Type.String()]),
    path: Type.Array(Type.String(), { description: 'Titles of the enclosing sections, outermost first, ending with this section' }),
    depth: Type.Integer({ description: '0 for a top level section' }),
    fields: Type.Array(CITrapField),
});

export const CITrapReport = Type.Composite([CITrapReportSummary, Type.Object({
    tags: Type.Array(Type.String()),
    warning: Type.Union([Type.Null(), Type.String()]),
    sections: Type.Array(CITrapSection, { description: 'Sections in document order. Nested sections follow their parent, with a longer path' }),
    xml: Type.String({ description: 'The report XML as stored by TAK Server' }),
})]);

export type CITrapReportSummaryType = Static<typeof CITrapReportSummary>;
export type CITrapReportType = Static<typeof CITrapReport>;
export type CITrapSectionType = Static<typeof CITrapSection>;
export type CITrapFieldType = Static<typeof CITrapField>;

export type CITrapSearch = {
    keywords?: string;
    bbox?: string;
    start?: string;
    end?: string;
    limit?: number;
    type?: string;
    callsign?: string;
};

function str(value: unknown): string | null {
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (typeof value !== 'string') return null;
    return value.length ? value : null;
}

function bool(value: unknown): boolean | null {
    if (typeof value === 'boolean') return value;
    if (typeof value !== 'string' || value === '') return null;
    return value.toLowerCase() === 'true';
}

/**
 * Parse a CI-TRAP location. TAK Server stores it as WKT (`POINT(lon lat)`),
 * a few clients write `lat,lon`
 */
export function parseLocation(value: unknown): Static<typeof CITrapPoint> | null {
    const s = str(value);
    if (!s) return null;

    const wkt = s.match(/^\s*POINT\s*Z?\s*\(\s*(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)(?:\s+(-?[\d.]+(?:e-?\d+)?))?\s*\)\s*$/i);
    if (wkt) {
        const coords = [Number(wkt[1]), Number(wkt[2])];
        if (wkt[3] !== undefined) coords.push(Number(wkt[3]));
        if (coords.every(Number.isFinite)) return { type: 'Point', coordinates: coords };
        return null;
    }

    const pair = s.split(',').map((p) => Number(p.trim()));
    if (pair.length >= 2 && pair.length <= 3 && pair.every(Number.isFinite)) {
        const coords = [pair[1], pair[0]];
        if (pair.length === 3) coords.push(pair[2]);
        return { type: 'Point', coordinates: coords };
    }

    return null;
}

/**
 * Normalise a CI-TRAP time to ISO 8601.
 *
 * TAK Server writes search results with the pattern `yyyy-MM-dd'T'HH:mm:ss.S'Z'`,
 * which prints milliseconds unpadded (5 ms is `.5`), so the fraction is read as
 * a whole number of milliseconds rather than a decimal. Times without a zone
 * are left as they are
 */
export function normaliseTime(value: unknown): string | null {
    const s = str(value);
    if (!s) return null;

    const match = s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/);
    if (match) {
        const ms = match[2] ? Number(match[2]) : 0;
        const date = new Date(`${match[1]}.${String(ms).padStart(3, '0')}Z`);
        if (!isNaN(date.getTime())) return date.toISOString();
    }

    return s;
}

/** Format a time the way TAK Server's CI-TRAP search expects it */
export function formatSearchTime(value: string): string {
    const date = new Date(value);
    if (isNaN(date.getTime())) throw new Err(400, null, `Invalid time: ${value}`);
    return date.toISOString();
}

export function summaryFromJSON(report: Record<string, unknown>): CITrapReportSummaryType {
    return {
        id: str(report.id) || '',
        title: str(report.title),
        type: str(report.type),
        status: str(report.status),
        importance: str(report.importance),
        eventScale: str(report.eventScale),
        userCallsign: str(report.userCallsign),
        userDescription: str(report.userDescription),
        dateTime: normaliseTime(report.dateTime),
        dateTimeDescription: str(report.dateTimeDescription),
        location: parseLocation(report.location),
        locationDescription: str(report.locationDescription),
    };
}

function field(attrs: xmljs.Attributes, list: string | null): CITrapFieldType {
    const selected = bool(attrs.selected);
    const required = bool(attrs.required);

    return {
        ...(selected === null ? {} : { selected }),
        ...(required === null ? {} : { required }),
        title: str(attrs.title),
        id: str(attrs.id),
        type: str(attrs.type),
        value: str(attrs.value),
        unitValue: str(attrs.unitValue),
        spinnerValue: str(attrs.spinnerValue),
        format: str(attrs.format),
        displayType: str(attrs.displayType),
        uri: str(attrs.uri),
        list,
    };
}

function walkSection(
    el: xmljs.Element,
    parentPath: Array<string>,
    depth: number,
    out: Array<CITrapSectionType>,
): void {
    const attrs = el.attributes || {};
    const title = str(attrs.title);
    const section: CITrapSectionType = {
        title,
        id: str(attrs.id),
        type: str(attrs.type),
        path: [...parentPath, title || ''],
        depth,
        fields: [],
    };

    out.push(section);

    const walkChildren = (children: Array<xmljs.Element>, list: string | null) => {
        for (const child of children) {
            if (child.type !== 'element') continue;

            if (child.name === 'option') {
                section.fields.push(field(child.attributes || {}, list));
            } else if (child.name === 'list') {
                walkChildren(child.elements || [], str(child.attributes?.title) || '');
            } else if (child.name === 'section') {
                walkSection(child, section.path, depth + 1, out);
            }
        }
    };

    walkChildren(el.elements || [], null);
}

/**
 * Parse a CI-TRAP report XML document (a `<report>` element, or `<reports>`
 * holding one)
 */
export function parseReport(xml: string): CITrapReportType {
    let doc: xmljs.Element;
    try {
        doc = xmljs.xml2js(xml, { compact: false }) as xmljs.Element;
    } catch {
        throw new Err(502, null, 'TAK Server returned a report that is not valid XML');
    }

    const find = (els: Array<xmljs.Element> | undefined, name: string): xmljs.Element | undefined => {
        return (els || []).find((e) => e.type === 'element' && e.name === name);
    };

    let report = find(doc.elements, 'report');
    if (!report) report = find(find(doc.elements, 'reports')?.elements, 'report');
    if (!report) throw new Err(502, null, 'TAK Server returned a report without a <report> element');

    const attrs = report.attributes || {};
    if (!str(attrs.id)) throw new Err(502, null, 'TAK Server returned a report without an id');

    const sections: Array<CITrapSectionType> = [];
    for (const child of report.elements || []) {
        if (child.type === 'element' && child.name === 'section') {
            walkSection(child, [], 0, sections);
        }
    }

    const tags = str(attrs.tags);

    return {
        ...summaryFromJSON(attrs as Record<string, unknown>),
        tags: tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
        warning: str(attrs.warning),
        sections,
        xml,
    };
}

/** Pull the report id out of a Mission external data URL such as `https://tak.example.com:8443/Marti/api/citrap/<id>` */
export function idFromUrl(url: string): string | null {
    const match = url.match(/\/Marti\/api\/citrap\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
}

export default class CITrap {
    api: TAKAPI;

    constructor(api: TAKAPI) {
        this.api = api;
    }

    async search(query: CITrapSearch): Promise<Array<CITrapReportSummaryType>> {
        const url = new URL('/Marti/api/citrap', this.api.url);

        if (query.keywords) url.searchParams.append('keywords', query.keywords);
        if (query.bbox) url.searchParams.append('bbox', query.bbox);
        if (query.start) url.searchParams.append('startTime', formatSearchTime(query.start));
        if (query.end) url.searchParams.append('endTime', formatSearchTime(query.end));
        if (query.limit !== undefined) url.searchParams.append('maxReportCount', String(query.limit));
        if (query.type) url.searchParams.append('type', query.type);
        if (query.callsign) url.searchParams.append('callsign', query.callsign);

        const res = await this.api.fetch(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
        }, true) as RawResponse;

        const body = await this.#body(res);

        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch {
            throw new Err(502, null, 'TAK Server returned CI-TRAP search results that are not JSON');
        }

        if (!Array.isArray(parsed)) throw new Err(502, null, 'TAK Server returned CI-TRAP search results that are not a list');

        return parsed
            .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null && 'id' in r)
            .map((r) => summaryFromJSON(r));
    }

    /**
     * Fetch and parse one report.
     *
     * TAK Server subscribes `clientUid` to the report's own Mission when a
     * report is read, the same as it does for ATAK
     */
    async get(id: string, clientUid: string): Promise<CITrapReportType> {
        const url = new URL(`/Marti/api/citrap/${encodeURIComponent(id)}`, this.api.url);
        url.searchParams.append('clientUid', clientUid);

        const res = await this.api.fetch(url, {
            method: 'GET',
            headers: { Accept: 'application/xml' },
        }, true) as RawResponse;

        return parseReport(await this.#body(res));
    }

    /** The report's Mission Package (zip): the report XML and any attachments */
    async package(id: string, clientUid: string): Promise<Readable> {
        const url = new URL(`/Marti/api/citrap/${encodeURIComponent(id)}`, this.api.url);
        url.searchParams.append('clientUid', clientUid);

        const res = await this.api.fetch(url, {
            method: 'GET',
            headers: { Accept: 'application/zip' },
        }, true) as RawResponse;

        await this.#check(res);
        return res.body;
    }

    async #check(res: RawResponse): Promise<void> {
        if (res.status === 404) throw new Err(404, null, 'CI-TRAP report not found');
        if (res.status === 400) throw new Err(400, null, 'TAK Server rejected the CI-TRAP request');
        if (res.status < 200 || res.status >= 400) {
            throw new Err(502, null, `TAK Server CI-TRAP request failed with status ${res.status}`);
        }
    }

    async #body(res: RawResponse): Promise<string> {
        await this.#check(res);
        return await res.text();
    }
}
