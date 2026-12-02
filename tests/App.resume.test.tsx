import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';

const authState = vi.hoisted(() => ({
  user: { uid: 'user-1', email: 'planner@example.com' } as { uid: string; email: string } | null,
}));

const workspaceAccessState = vi.hoisted(() => ({
  loading: false,
  blockedFeatures: new Set<string>(),
}));

vi.mock('../components/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: authState.user,
    loading: false,
    signOut: async (): Promise<void> => undefined,
  }),
}));

vi.mock('../components/contexts/TeamContext', () => ({
  TeamProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTeam: () => ({
    team: { id: 'team-1', name: 'Team 1', inviteCode: 'ABC123' },
    teamMember: {
      id: 'user-1',
      userId: 'user-1',
      role: 'member',
      accessLevel: 'planner',
      joinedAt: new Date(),
      displayName: 'Planner',
      email: 'planner@example.com',
    },
    teamRole: 'member',
    accessLevel: 'planner',
    canManageTeam: false,
    loading: false,
    refreshTeam: async (): Promise<void> => undefined,
    hasTeam: true,
  }),
}));

vi.mock('../components/contexts/ToastContext', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../components/modals/AuthModal', () => ({
  AuthModal: (): null => null,
}));

vi.mock('../components/FileManager', () => ({
  FileManager: (): null => null,
}));

vi.mock('../components/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../components/ui/Modal', () => ({
  Modal: Object.assign(
    ({ children }: { children: React.ReactNode }) => <>{children}</>,
    {
      Header: ({ children }: { children: React.ReactNode }) => <>{children}</>,
      Body: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    },
  ),
}));

vi.mock('../components/TeamManagement', () => ({
  TeamManagement: (): null => null,
}));

vi.mock('../components/layout/Header', () => ({
  Header: (): React.ReactElement => React.createElement('div', null, 'Mock Header'),
}));

vi.mock('../hooks/useWorkspaceAccess', () => ({
  useWorkspaceAccess: () => ({
    canAccess: (feature: string) => !workspaceAccessState.blockedFeatures.has(feature),
    loading: workspaceAccessState.loading,
  }),
}));

vi.mock('../utils/lazyWithRetry', () => ({
  lazyWithRetry: (_loader: () => Promise<{ default: React.ComponentType }>, label: string) => {
    if (label === 'planning-data-workspace') {
      return ({ initialView }: { initialView?: string }): React.ReactElement =>
        React.createElement('div', null, `Mock Planning Data Workspace: ${initialView ?? 'none'}`);
    }
    if (label === 'fixed-workspace') {
      return (): React.ReactElement => React.createElement('div', null, 'Mock Fixed Route Workspace');
    }
    if (label === 'ondemand-workspace') {
      return (): React.ReactElement => React.createElement('div', null, 'Mock OnDemand Workspace');
    }
    if (label === 'operations-workspace') {
      return (): React.ReactElement => React.createElement('div', null, 'Mock Operations Workspace');
    }
    return (): null => null;
  },
}));

import App from '../App';
import { ANALYTICS_WORKSPACE_FEATURES } from '../utils/workspaceAccess';

describe('App resume entry', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    authState.user = { uid: 'user-1', email: 'planner@example.com' };
    workspaceAccessState.loading = false;
    workspaceAccessState.blockedFeatures.clear();
    localStorage.clear();
    window.location.hash = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    flushSync(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    window.location.hash = '';
  });

  it('opens Operations Dashboard Ridership from the home quick link', () => {
    flushSync(() => {
      root.render(<App />);
    });

    expect(container.textContent).toContain('Quick links');
    const ridershipButton = Array.from(container.querySelectorAll('button')).find(
      button => button.textContent?.includes('Ridership') && button.textContent?.includes('Operations Dashboard'),
    ) as HTMLButtonElement | undefined;

    flushSync(() => {
      ridershipButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(window.location.hash).toBe('#operations/performance/ridership');
  });

  it('hides the Ridership quick link without Operations workspace access', () => {
    workspaceAccessState.blockedFeatures.add('workspaceOperations');

    flushSync(() => {
      root.render(<App />);
    });

    expect(container.textContent).not.toContain('Quick links');
    expect(container.textContent).not.toContain('Operations Dashboard');
  });

  it('does not show a resume card on the home dashboard', () => {
    localStorage.setItem('scheduler4:fixed-route-resume:user-1', JSON.stringify({
      hash: '#fixed/drafts',
      label: 'Scheduled Transit · My Drafts',
      updatedAt: '2026-04-10T12:00:00.000Z',
    }));

    flushSync(() => {
      root.render(<App />);
    });

    expect(container.textContent).not.toContain('Where you left off');
    expect(container.textContent).not.toContain('Scheduled Transit · My Drafts');
  });

  it('clears the legacy resume entry when signed out', () => {
    authState.user = null;
    localStorage.setItem('scheduler4:fixed-route-resume', JSON.stringify({
      hash: '#fixed/drafts',
      label: 'Scheduled Transit · My Drafts',
      updatedAt: '2026-04-10T12:00:00.000Z',
    }));
    localStorage.setItem('scheduler4:fixed-route-resume:user-1', JSON.stringify({
      hash: '#fixed/drafts',
      label: 'Scheduled Transit · My Drafts',
      updatedAt: '2026-04-10T12:00:00.000Z',
    }));

    flushSync(() => {
      root.render(<App />);
    });

    expect(container.textContent).not.toContain('Where you left off');
    expect(container.textContent).not.toContain('Scheduled Transit · My Drafts');
    expect(localStorage.getItem('scheduler4:fixed-route-resume')).toBeNull();
  });

  it('opens a shared Project Work Plan link after the recipient signs in', async () => {
    authState.user = null;
    ANALYTICS_WORKSPACE_FEATURES.forEach(feature => workspaceAccessState.blockedFeatures.add(feature));
    window.location.hash = '#planning/strategic-plan/work-plan';
    flushSync(() => {
      root.render(<App />);
    });
    await vi.waitFor(() => {
      expect(container.textContent).not.toContain('Mock Planning Data Workspace');
    });
    expect(window.location.hash).toBe('#planning/strategic-plan/work-plan');

    authState.user = { uid: 'user-1', email: 'partner@example.com' };
    workspaceAccessState.blockedFeatures.clear();
    flushSync(() => {
      root.render(<App />);
    });
    expect(window.location.hash).toBe('#planning/strategic-plan/work-plan');
    await vi.waitFor(() => {
      expect(container.textContent).toContain('Mock Planning Data Workspace: strategic-plan');
    });
  });

  it('still clears other restricted links for signed-out visitors', async () => {
    authState.user = null;
    ANALYTICS_WORKSPACE_FEATURES.forEach(feature => workspaceAccessState.blockedFeatures.add(feature));
    workspaceAccessState.blockedFeatures.add('workspaceFixedRoute');

    for (const hash of ['#fixed', '#planning/strategic-plan']) {
      window.location.hash = hash;
      flushSync(() => {
        root.render(<App />);
      });
      await vi.waitFor(() => {
        expect(window.location.hash).toBe('');
      });
    }
  });

  it('keeps a deep link intact while workspace access is loading', () => {
    workspaceAccessState.loading = true;
    window.location.hash = '#operations/performance/ridership';

    flushSync(() => {
      root.render(<App />);
    });

    expect(window.location.hash).toBe('#operations/performance/ridership');
    expect(container.textContent).toContain('Loading...');

    workspaceAccessState.loading = false;
    flushSync(() => {
      root.render(<App />);
    });

    expect(window.location.hash).toBe('#operations/performance/ridership');
    expect(container.textContent).toContain('Mock Operations Workspace');
  });
});
