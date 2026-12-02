import { beforeEach, describe, expect, it } from 'vitest';
import { handleStrategicWorkplanShareRequest, hashShareToken } from '../functions/src/strategicWorkplanShare';
import { createStrategicWorkplanBaseline } from '../utils/strategic-plan/workplanBaseline';
import { parseSharedWorkplanToken } from '../utils/strategic-plan/workplanShareService';
import type { StrategicWorkplanDocument } from '../utils/strategic-plan/workplanTypes';

const TOKEN = 'a'.repeat(43);
const LINK_PATH = `strategicWorkplanShareLinks/${hashShareToken(TOKEN)}`;
const PLAN_PATH = 'teams/barrie/strategicPlanWorkplans/default';
const NOW = () => new Date('2026-12-02T16:00:00.000Z');

type Data = Record<string, any>;

/** Minimal in-memory Firestore covering only the calls the handler makes. */
function fakeDb(store: Map<string, Data>): any {
    const snapshot = (path: string) => ({
        exists: store.has(path),
        data: () => store.get(path),
        get: (field: string) => store.get(path)?.[field],
    });
    const docRef = (path: string): any => ({
        path,
        get: async () => snapshot(path),
        collection: (name: string) => collectionRef(`${path}/${name}`),
    });
    const collectionRef = (path: string): any => ({
        doc: (id: string) => docRef(`${path}/${id}`),
        orderBy: () => ({
            limit: (count: number) => ({
                get: async () => ({
                    docs: [...store.keys()]
                        .filter(key => key.startsWith(`${path}/`))
                        .map(snapshot)
                        .sort((a, b) => b.get('revision') - a.get('revision'))
                        .slice(0, count),
                }),
            }),
        }),
    });
    return {
        collection: collectionRef,
        runTransaction: async (run: (transaction: any) => Promise<unknown>) => {
            const writes: Array<() => void> = [];
            const result = await run({
                get: async (ref: any) => snapshot(ref.path),
                set: (ref: any, data: Data) => writes.push(() => { store.set(ref.path, data); }),
                create: (ref: any, data: Data) => writes.push(() => {
                    if (store.has(ref.path)) throw new Error('already exists');
                    store.set(ref.path, data);
                }),
                update: (ref: any, data: Data) => writes.push(() => { store.set(ref.path, { ...store.get(ref.path), ...data }); }),
            });
            writes.forEach(write => write());
            return result;
        },
    };
}

describe('strategic work plan share link', () => {
    let store: Map<string, Data>;
    let db: any;
    const call = (body: Data) => handleStrategicWorkplanShareRequest(db, { token: TOKEN, ...body }, NOW);
    const load = async () => structuredClone((await call({ action: 'load' })).workplan as StrategicWorkplanDocument);

    beforeEach(() => {
        const plan = { ...createStrategicWorkplanBaseline('barrie', 'uid-owner'), revision: 4 };
        store = new Map<string, Data>([
            [LINK_PATH, { teamId: 'barrie', enabled: true }],
            [PLAN_PATH, plan],
            [`${PLAN_PATH}/versions/4`, {
                ...structuredClone(plan),
                audit: { editedByUid: 'uid-owner', editedByName: 'planner@example.com', editedAt: plan.updatedAt, summary: 'Saved.', changes: [] },
            }],
        ]);
        db = fakeDb(store);
    });

    it('reads the token only from a share link', () => {
        expect(parseSharedWorkplanToken(`#shared-plan/${TOKEN}`)).toBe(TOKEN);
        expect(parseSharedWorkplanToken('#shared-plan/short')).toBeNull();
        expect(parseSharedWorkplanToken('#planning/strategic-plan/work-plan')).toBeNull();
    });

    it('rejects missing, unknown and turned-off links for every action', async () => {
        for (const action of ['load', 'versions', 'save']) {
            await expect(call({ action, token: undefined })).rejects.toMatchObject({ status: 404 });
            await expect(call({ action, token: 'b'.repeat(43) })).rejects.toMatchObject({ status: 404 });
        }
        store.set(LINK_PATH, { teamId: 'barrie', enabled: false });
        for (const action of ['load', 'versions', 'save']) {
            await expect(call({ action })).rejects.toMatchObject({ status: 404 });
        }
    });

    it('withholds account IDs and email addresses from link visitors', async () => {
        const responses = JSON.stringify([await call({ action: 'load' }), await call({ action: 'versions' })]);
        expect(responses).not.toContain('uid-owner');
        expect(responses).not.toContain('@example.com');
    });

    it('saves task changes as a new immutable version with the visitor name', async () => {
        const plan = await load();
        plan.tasks[0].title = 'Kickoff';
        const result = await call({ action: 'save', workplan: plan, editorName: '  Alex\n  ' });
        expect(result.workplan).toMatchObject({ revision: 5 });
        expect(store.get(PLAN_PATH)).toMatchObject({ revision: 5, createdBy: 'uid-owner', updatedBy: 'shared-link' });
        expect(store.get(`${PLAN_PATH}/versions/5`)?.audit).toMatchObject({
            editedByUid: 'shared-link',
            editedByName: 'Alex (shared link)',
            summary: 'Changed 1 task across 1 field.',
        });
        expect(store.get(`${PLAN_PATH}/versions/4`)?.tasks[0].title).not.toBe('Kickoff');
    });

    it('lets a link change tasks only', async () => {
        const plan = await load();
        const before = store.get(PLAN_PATH);
        await call({
            action: 'save',
            workplan: { ...plan, name: 'Renamed', scheduleEnd: '2030-01-01', createdBy: 'x', source: { ...plan.source, note: 'changed' } },
        });
        expect(store.get(PLAN_PATH)).toMatchObject({
            name: before?.name,
            scheduleEnd: before?.scheduleEnd,
            createdBy: 'uid-owner',
            source: before?.source,
        });
    });

    it('refuses stale, empty, invalid, other-team and over-limit saves without writing', async () => {
        const plan = await load();
        const save = (workplan: unknown) => call({ action: 'save', workplan });
        await expect(save({ ...plan, revision: 3 })).rejects.toMatchObject({ status: 409 });
        await expect(save({ ...plan, tasks: [] })).rejects.toMatchObject({ status: 400 });
        await expect(save({ ...plan, teamId: 'other' })).rejects.toMatchObject({ status: 400 });
        await expect(save(null)).rejects.toMatchObject({ status: 400 });
        store.set(LINK_PATH, { teamId: 'barrie', enabled: true, savesDay: '2026-12-02', savesCount: 200 });
        await expect(save(plan)).rejects.toMatchObject({ status: 429 });
        expect(store.get(PLAN_PATH)?.revision).toBe(4);
        expect(store.has(`${PLAN_PATH}/versions/5`)).toBe(false);
    });
});
