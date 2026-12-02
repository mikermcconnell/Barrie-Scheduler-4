import * as admin from 'firebase-admin';
import { createHash } from 'node:crypto';
import { onRequest } from 'firebase-functions/v2/https';
import { buildStrategicWorkplanAudit } from '../../utils/strategic-plan/workplanAudit';
import type { StrategicWorkplanDocument, StrategicWorkplanVersion } from '../../utils/strategic-plan/workplanTypes';
import {
  normalizeStrategicWorkplan,
  normalizeStrategicWorkplanVersion,
} from '../../utils/strategic-plan/workplanValidation';

/**
 * "Anyone with the link can edit" access to one Strategic Plan Project Work Plan.
 *
 * Links look like `/#shared-plan/TOKEN` and open `components/Analytics/SharedWorkplanPage.tsx`.
 * The link holds a random 256-bit token. Firestore stores only its SHA-256 hash, in
 * `strategicWorkplanShareLinks/{hash}`, a collection no client can read or write.
 * Turn a link off by setting `enabled` to false.
 */
export const SHARE_LINK_COLLECTION = 'strategicWorkplanShareLinks';
export const SHARE_LINK_EDITOR_ID = 'shared-link';
const SIGNED_IN_EDITOR_ID = 'signed-in-user';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_BODY_BYTES = 900_000;
const MAX_SAVES_PER_DAY = 200;
const VERSION_LIMIT = 20;

class ShareRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function editorName(value: unknown): string {
  // Control characters are stripped so a name cannot break the history list.
  const name = typeof value === 'string' ? value.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return `${name || 'Guest'} (shared link)`;
}

function publicEditorId(id: string): string {
  return id === SHARE_LINK_EDITOR_ID ? id : SIGNED_IN_EDITOR_ID;
}

/** Link visitors are anonymous, so account IDs and email addresses stay on the server. */
function toPublicWorkplan(workplan: StrategicWorkplanDocument): StrategicWorkplanDocument {
  return {
    ...workplan,
    createdBy: publicEditorId(workplan.createdBy),
    updatedBy: publicEditorId(workplan.updatedBy),
  };
}

function toPublicVersion(version: StrategicWorkplanVersion): StrategicWorkplanVersion {
  const { audit, ...workplan } = version;
  return {
    ...toPublicWorkplan(workplan),
    audit: {
      ...audit,
      editedByUid: publicEditorId(audit.editedByUid),
      // Records saved before display names were logged fall back to the raw account ID.
      editedByName: audit.editedByName === audit.editedByUid
        ? 'Project team member'
        : audit.editedByName.replace(/@\S+/g, ''),
    },
  };
}

export async function handleStrategicWorkplanShareRequest(
  db: admin.firestore.Firestore,
  body: unknown,
  now: () => Date = () => new Date(),
): Promise<Record<string, unknown>> {
  const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof payload.token !== 'string' || !TOKEN_PATTERN.test(payload.token)) {
    throw new ShareRequestError('This link is not valid.', 404);
  }

  const linkRef = db.collection(SHARE_LINK_COLLECTION).doc(hashShareToken(payload.token));
  const readTeamId = (snapshot: admin.firestore.DocumentSnapshot): string => {
    const link = snapshot.data();
    if (!link || link.enabled !== true || typeof link.teamId !== 'string' || !link.teamId) {
      throw new ShareRequestError('This link is not valid or has been turned off.', 404);
    }
    return link.teamId;
  };
  const planRef = (teamId: string) => db.collection('teams').doc(teamId).collection('strategicPlanWorkplans').doc('default');

  if (payload.action === 'load') {
    const teamId = readTeamId(await linkRef.get());
    const snapshot = await planRef(teamId).get();
    if (!snapshot.exists) throw new ShareRequestError('The work plan has not been published yet.', 404);
    return { workplan: toPublicWorkplan(normalizeStrategicWorkplan(snapshot.data(), teamId)) };
  }

  if (payload.action === 'versions') {
    const teamId = readTeamId(await linkRef.get());
    const snapshot = await planRef(teamId).collection('versions').orderBy('revision', 'desc').limit(VERSION_LIMIT).get();
    return { versions: snapshot.docs.map(version => toPublicVersion(normalizeStrategicWorkplanVersion(version.data(), teamId))) };
  }

  if (payload.action === 'save') {
    const saved = await db.runTransaction(async transaction => {
      const linkSnapshot = await transaction.get(linkRef);
      const teamId = readTeamId(linkSnapshot);
      const reference = planRef(teamId);
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw new ShareRequestError('The work plan has not been published yet.', 404);

      const savedAt = now().toISOString();
      const day = savedAt.slice(0, 10);
      const savesToday = linkSnapshot.get('savesDay') === day ? Number(linkSnapshot.get('savesCount')) || 0 : 0;
      if (savesToday >= MAX_SAVES_PER_DAY) {
        throw new ShareRequestError('This link has reached its daily save limit. Try again tomorrow.', 429);
      }

      const existing = normalizeStrategicWorkplan(snapshot.data(), teamId);
      let proposed: StrategicWorkplanDocument;
      try {
        proposed = normalizeStrategicWorkplan(payload.workplan, teamId);
      } catch (error) {
        throw new ShareRequestError(error instanceof Error ? error.message : 'The work plan is invalid.', 400);
      }
      if (proposed.tasks.length === 0) throw new ShareRequestError('The work plan must keep at least one task.', 400);
      if (proposed.revision !== existing.revision) {
        throw new ShareRequestError('This work plan was updated by someone else. Reload it before saving your changes.', 409);
      }

      // Only tasks can change through the link. Everything else comes from the stored plan.
      const next: StrategicWorkplanDocument = {
        ...existing,
        tasks: proposed.tasks,
        revision: existing.revision + 1,
        updatedAt: savedAt,
        updatedBy: SHARE_LINK_EDITOR_ID,
      };
      const audit = buildStrategicWorkplanAudit(
        existing,
        next,
        { uid: SHARE_LINK_EDITOR_ID, name: editorName(payload.editorName) },
        savedAt,
      );
      const stamp = admin.firestore.FieldValue.serverTimestamp();
      transaction.set(reference, { ...next, updatedAtServer: stamp });
      transaction.create(reference.collection('versions').doc(String(next.revision)), { ...next, audit, savedAtServer: stamp });
      transaction.update(linkRef, { savesDay: day, savesCount: savesToday + 1, lastSavedAt: stamp });
      return next;
    });
    return { workplan: toPublicWorkplan(saved) };
  }

  throw new ShareRequestError('Unknown request.', 400);
}

export const strategicWorkplanShare = onRequest(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 30, maxInstances: 5, invoker: 'public' },
  async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }
    if ((req.rawBody?.length ?? 0) > MAX_BODY_BYTES) {
      res.status(413).json({ error: 'The work plan is too large to save.' });
      return;
    }

    try {
      res.status(200).json(await handleStrategicWorkplanShareRequest(admin.firestore(), req.body));
    } catch (error) {
      if (error instanceof ShareRequestError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      console.error('Strategic work plan share request failed:', error);
      res.status(500).json({ error: 'The work plan is not available right now. Try again.' });
    }
  },
);
