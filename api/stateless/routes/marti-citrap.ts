import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import TAKServerControl, { profileUid } from '../../common/control/takserver.js';
import CITrap, { CITrapReport, CITrapReportSummary } from '../lib/citrap.js';

// TAK Server validates CI-TRAP search terms as "Marti safe" strings and uses
// keywords as a regular expression, so only plain text is passed through
const SafeText = '^[\\p{L}\\p{N} _.,:@#\\-]*$';
const Coordinate = '-?\\d+(?:\\.\\d+)?';

export default async function router(schema: Schema, config: ConfigStateless) {
    const takserver = new TAKServerControl(config);

    await schema.get('/marti/citrap', {
        name: 'Search Reports',
        group: 'MartiCITrap',
        description: 'Search the CI-TRAP reports (TAK Product Center ATAK "Reports" plugin) that the caller\'s TAK Server groups can see, newest first. Returns report headers only, use Get Report for the full report',
        query: Type.Object({
            keywords: Type.Optional(Type.String({
                pattern: SafeText,
                description: 'Comma separated, any one matching. Matched against title, type, callsign, descriptions, importance and id',
            })),
            bbox: Type.Optional(Type.String({
                pattern: `^${Coordinate},${Coordinate},${Coordinate},${Coordinate}$`,
                description: 'minLon,minLat,maxLon,maxLat',
            })),
            start: Type.Optional(Type.String({ format: 'date-time', description: 'Only reports at or after this time' })),
            end: Type.Optional(Type.String({ format: 'date-time', description: 'Only reports at or before this time' })),
            type: Type.Optional(Type.String({ pattern: SafeText, description: 'Comma separated report types, exact match' })),
            callsign: Type.Optional(Type.String({ pattern: SafeText, description: 'Comma separated callsigns of the reporting user, exact match' })),
            status: Type.Optional(Type.String({ description: 'Comma separated statuses, exact match. Filtered by CloudTAK after the TAK Server search' })),
            limit: Type.Integer({ default: 100, minimum: 1, maximum: 1000 }),
            token: Type.Optional(Type.String()),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(CITrapReportSummary),
        }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const api = await takserver.asUser(user.email);

            let items = await new CITrap(api).search({
                keywords: req.query.keywords,
                bbox: req.query.bbox,
                start: req.query.start,
                end: req.query.end,
                type: req.query.type,
                callsign: req.query.callsign,
                // A status filter is applied after the search, so let TAK Server return everything that matches
                limit: req.query.status ? undefined : req.query.limit,
            });

            if (req.query.status) {
                const statuses = new Set(req.query.status.split(',').map((s) => s.trim()).filter(Boolean));
                items = items.filter((item) => item.status !== null && statuses.has(item.status)).slice(0, req.query.limit);
            }

            res.json({
                total: items.length,
                items,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/marti/citrap/:id', {
        name: 'Get Report',
        group: 'MartiCITrap',
        description: 'Return one CI-TRAP report, parsed, with the XML TAK Server stored. As it does for ATAK, TAK Server subscribes the caller\'s CloudTAK client to the report\'s Mission',
        params: Type.Object({
            id: Type.String({ pattern: SafeText, minLength: 1 }),
        }),
        query: Type.Object({
            token: Type.Optional(Type.String()),
        }),
        res: CITrapReport,
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const api = await takserver.asUser(user.email);

            res.json(await new CITrap(api).get(req.params.id, profileUid(user.email)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/marti/citrap/:id/package', {
        name: 'Download Report',
        group: 'MartiCITrap',
        description: 'Download the Mission Package (zip) holding a CI-TRAP report and its attachments',
        params: Type.Object({
            id: Type.String({ pattern: SafeText, minLength: 1 }),
        }),
        query: Type.Object({
            token: Type.Optional(Type.String()),
        }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const api = await takserver.asUser(user.email);

            const zip = await new CITrap(api).package(req.params.id, profileUid(user.email));

            res.setHeader('Content-Type', 'application/zip');
            res.setHeader('Content-Disposition', `attachment; filename="${req.params.id.replace(/[^\w.-]/g, '_')}.zip"`);

            zip.pipe(res);
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
