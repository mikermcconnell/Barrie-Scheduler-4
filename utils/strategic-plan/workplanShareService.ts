import type { StrategicWorkplanDocument, StrategicWorkplanVersion } from './workplanTypes';
import {
    isRecord,
    normalizeStrategicWorkplan,
    normalizeStrategicWorkplanVersion,
    workplanError,
    type StrategicWorkplanErrorCode,
} from './workplanValidation';

export const SHARED_WORKPLAN_EDITOR_ID = 'shared-link';

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'barrie-scheduler-7844a';
const SHARE_URL = import.meta.env.VITE_STRATEGIC_WORKPLAN_SHARE_URL
    || `https://us-central1-${PROJECT_ID}.cloudfunctions.net/strategicWorkplanShare`;

/** The token sits after `#`, so browsers never send it in page requests or referrers. */
export function parseSharedWorkplanToken(hash: string): string | null {
    return hash.match(/^#?\/?shared-plan\/([A-Za-z0-9_-]{43})\/?$/)?.[1] ?? null;
}

function errorCodeForStatus(status: number): StrategicWorkplanErrorCode {
    if (status === 409) return 'conflict';
    if (status === 400 || status === 413) return 'invalid';
    if (status === 404) return 'permission';
    return 'unknown';
}

async function requestShare(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    let response: Response;
    try {
        response = await fetch(SHARE_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throw workplanError('The work plan could not be reached. Check your connection and try again.', 'network');
    }
    const result: unknown = await response.json().catch((): null => null);
    if (!response.ok || !isRecord(result)) {
        throw workplanError(
            isRecord(result) && typeof result.error === 'string' ? result.error : 'The work plan is not available right now. Try again.',
            errorCodeForStatus(response.status),
        );
    }
    return result;
}

function readWorkplan(result: Record<string, unknown>): StrategicWorkplanDocument {
    const teamId = isRecord(result.workplan) ? String(result.workplan.teamId) : '';
    return normalizeStrategicWorkplan(result.workplan, teamId);
}

export function createSharedWorkplanServices(token: string) {
    return {
        load: async (_teamId?: string): Promise<StrategicWorkplanDocument> => (
            readWorkplan(await requestShare({ action: 'load', token }))
        ),
        save: async (
            _teamId: string,
            workplan: StrategicWorkplanDocument,
            _userId: string,
            userLabel: string,
        ): Promise<StrategicWorkplanDocument> => (
            readWorkplan(await requestShare({ action: 'save', token, workplan, editorName: userLabel }))
        ),
        listVersions: async (teamId: string): Promise<StrategicWorkplanVersion[]> => {
            const result = await requestShare({ action: 'versions', token });
            return (Array.isArray(result.versions) ? result.versions : [])
                .map(version => normalizeStrategicWorkplanVersion(version, teamId));
        },
    };
}
