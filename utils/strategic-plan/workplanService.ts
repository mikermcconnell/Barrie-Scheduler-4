import {
    collection,
    doc,
    getDoc,
    getDocs,
    limit,
    orderBy,
    query,
    runTransaction,
    serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { StrategicWorkplanDocument, StrategicWorkplanVersion } from './workplanTypes';
import { buildStrategicWorkplanAudit } from './workplanAudit';
import { createStrategicWorkplanBaseline } from './workplanBaseline';
import {
    isRecord,
    normalizeStrategicWorkplan,
    normalizeStrategicWorkplanVersion,
    workplanError,
    type StrategicWorkplanError,
} from './workplanValidation';

export { normalizeStrategicWorkplan } from './workplanValidation';
export type { StrategicWorkplanError } from './workplanValidation';

function workplanRef(teamId: string) {
    return doc(db, 'teams', teamId, 'strategicPlanWorkplans', 'default');
}

function workplanVersionRef(teamId: string, revision: number) {
    return doc(db, 'teams', teamId, 'strategicPlanWorkplans', 'default', 'versions', String(revision));
}

function normalizeFirebaseError(error: unknown, action: 'load' | 'save'): StrategicWorkplanError {
    if (isRecord(error) && typeof error.strategicWorkplanCode === 'string') {
        return error as unknown as StrategicWorkplanError;
    }
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : '';
    if (code === 'permission-denied') {
        return workplanError(
            action === 'save'
                ? 'You do not have permission to update this Strategic Plan work plan.'
                : 'You do not have permission to open this Strategic Plan work plan.',
            'permission',
        );
    }
    if (code === 'unavailable' || code === 'deadline-exceeded') {
        return workplanError('The shared work plan could not reach Firebase. Check your connection and try again.', 'network');
    }
    return workplanError(
        action === 'save' ? 'The shared work plan could not be saved.' : 'The shared work plan could not be loaded.',
        'unknown',
    );
}

export async function loadStrategicWorkplan(teamId: string): Promise<StrategicWorkplanDocument | null> {
    try {
        const snapshot = await getDoc(workplanRef(teamId));
        return snapshot.exists() ? normalizeStrategicWorkplan(snapshot.data(), teamId) : null;
    } catch (error) {
        throw normalizeFirebaseError(error, 'load');
    }
}

export async function listStrategicWorkplanVersions(
    teamId: string,
    maximum = 20,
): Promise<StrategicWorkplanVersion[]> {
    try {
        const versions = collection(db, 'teams', teamId, 'strategicPlanWorkplans', 'default', 'versions');
        const snapshot = await getDocs(query(versions, orderBy('revision', 'desc'), limit(Math.min(50, Math.max(1, maximum)))));
        return snapshot.docs.map(version => normalizeStrategicWorkplanVersion(version.data(), teamId));
    } catch (error) {
        throw normalizeFirebaseError(error, 'load');
    }
}

export async function saveStrategicWorkplan(
    teamId: string,
    workplan: StrategicWorkplanDocument,
    userId: string,
    userLabel: string,
): Promise<StrategicWorkplanDocument> {
    try {
        const normalized = normalizeStrategicWorkplan(workplan, teamId);
        const now = new Date().toISOString();

        return await runTransaction(db, async transaction => {
            const reference = workplanRef(teamId);
            const snapshot = await transaction.get(reference);
            const currentRevision = snapshot.exists() ? Number(snapshot.data().revision) || 0 : 0;
            if (currentRevision !== normalized.revision) {
                throw workplanError(
                    'This work plan was updated by someone else. Reload it before saving your changes.',
                    'conflict',
                );
            }

            const existing = snapshot.exists() ? normalizeStrategicWorkplan(snapshot.data(), teamId) : null;
            const nextRevision = currentRevision + 1;
            const saved: StrategicWorkplanDocument = {
                ...normalized,
                revision: nextRevision,
                createdAt: existing?.createdAt ?? normalized.createdAt,
                createdBy: existing?.createdBy ?? userId,
                updatedAt: now,
                updatedBy: userId,
            };
            const auditBefore = existing ?? createStrategicWorkplanBaseline(teamId, normalized.createdBy);
            const audit = buildStrategicWorkplanAudit(auditBefore, saved, { uid: userId, name: userLabel }, now);
            const persisted = { ...saved, updatedAtServer: serverTimestamp() };
            transaction.set(reference, persisted);
            transaction.set(workplanVersionRef(teamId, nextRevision), {
                ...saved,
                audit,
                savedAtServer: serverTimestamp(),
            });
            return saved;
        });
    } catch (error) {
        throw normalizeFirebaseError(error, 'save');
    }
}
