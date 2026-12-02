import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { createSharedWorkplanServices, SHARED_WORKPLAN_EDITOR_ID } from '../../utils/strategic-plan/workplanShareService';
import { StrategicWorkplanWorkspace } from './StrategicWorkplanWorkspace';

const NAME_STORAGE_KEY = 'scheduler4:shared-workplan-name';

function readStoredName(): string {
    try {
        return window.localStorage.getItem(NAME_STORAGE_KEY) ?? '';
    } catch {
        return '';
    }
}

/** The Project Work Plan on its own, for anyone who has the share link. No sign-in. */
export const SharedWorkplanPage: React.FC<{ token: string }> = ({ token }) => {
    const services = useMemo(() => createSharedWorkplanServices(token), [token]);
    const [teamId, setTeamId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [name, setName] = useState(readStoredName);

    useEffect(() => {
        let active = true;
        setError(null);
        services.load()
            .then(workplan => { if (active) setTeamId(workplan.teamId); })
            .catch(loadError => { if (active) setError((loadError as Error).message); });
        return () => { active = false; };
    }, [attempt, services]);

    const changeName = (value: string) => {
        setName(value);
        try {
            window.localStorage.setItem(NAME_STORAGE_KEY, value);
        } catch {
            // Storage unavailable; the name lasts until the page closes.
        }
    };

    if (error) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
                <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm" role="alert">
                    <h1 className="text-lg font-black text-slate-950">The work plan did not open</h1>
                    <p className="mt-2 text-sm text-slate-600">{error}</p>
                    <button type="button" onClick={() => setAttempt(current => current + 1)} className="mt-4 rounded-lg bg-[#001C80] px-4 py-2 text-sm font-black text-white hover:bg-blue-900">Try again</button>
                </div>
            </main>
        );
    }

    if (!teamId) {
        return (
            <div className="flex min-h-screen items-center justify-center gap-3 bg-slate-50 text-slate-600" role="status">
                <Loader2 className="animate-spin text-[#001C80]" size={24} />
                <span className="text-sm font-semibold">Opening the project work plan...</span>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50">
            <div className="bg-[#001C80] px-4 py-2.5 text-white sm:px-6">
                <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <span className="text-sm font-black">Barrie Transit Strategic Plan</span>
                    <label className="flex items-center gap-2 text-xs font-bold">
                        Your name
                        <input
                            value={name}
                            onChange={event => changeName(event.target.value)}
                            maxLength={80}
                            autoComplete="name"
                            placeholder="Shown in History"
                            className="w-48 rounded-lg border border-white/40 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900"
                        />
                    </label>
                </div>
            </div>
            <StrategicWorkplanWorkspace
                teamId={teamId}
                userId={SHARED_WORKPLAN_EDITOR_ID}
                userLabel={name.trim() || 'Guest'}
                services={services}
            />
        </div>
    );
};
