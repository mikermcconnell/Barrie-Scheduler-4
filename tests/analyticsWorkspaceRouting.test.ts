import { describe, expect, it } from 'vitest';
import {
    buildAnalyticsWorkspaceHash,
    buildStrategicWorkplanHash,
    getAnalyticsWorkspaceViewLabel,
    isStrategicWorkplanHash,
    parseAnalyticsWorkspaceViewFromHash,
} from '../utils/workspaces/analyticsWorkspaceRouting';

describe('analytics workspace routing', () => {
    it('deep-links to Fare Programs from both analytics shells', () => {
        expect(buildAnalyticsWorkspaceHash('planning', 'fare-programs')).toBe('#planning/fare-programs');
        expect(parseAnalyticsWorkspaceViewFromHash('#planning/fare-programs', 'planning')).toBe('fare-programs');
        expect(buildAnalyticsWorkspaceHash('fixed/analytics', 'fare-programs')).toBe('#fixed/analytics/fare-programs');
        expect(getAnalyticsWorkspaceViewLabel('fare-programs')).toBe('Fare Programs');
    });

    it('deep-links to the 2027–2032 Strategic Plan workspace', () => {
        expect(buildAnalyticsWorkspaceHash('planning', 'strategic-plan')).toBe('#planning/strategic-plan');
        expect(parseAnalyticsWorkspaceViewFromHash('#planning/strategic-plan', 'planning')).toBe('strategic-plan');
        expect(getAnalyticsWorkspaceViewLabel('strategic-plan')).toBe('2027–2032 Strategic Plan');
    });

    it('deep-links straight to the Strategic Plan Project Work Plan', () => {
        const hash = buildStrategicWorkplanHash('planning');
        expect(hash).toBe('#planning/strategic-plan/work-plan');
        expect(parseAnalyticsWorkspaceViewFromHash(hash, 'planning')).toBe('strategic-plan');
        expect(isStrategicWorkplanHash(hash, 'planning')).toBe(true);
        expect(isStrategicWorkplanHash('#planning/strategic-plan', 'planning')).toBe(false);
    });

    it('deep-links to Ridership Trends', () => {
        expect(buildAnalyticsWorkspaceHash('planning', 'ridership-trends')).toBe('#planning/ridership-trends');
        expect(parseAnalyticsWorkspaceViewFromHash('#planning/ridership-trends', 'planning')).toBe('ridership-trends');
        expect(getAnalyticsWorkspaceViewLabel('ridership-trends')).toBe('Ridership Trends');
    });

    it('falls back to Planning Data for a retired Council Intelligence deep link', () => {
        expect(parseAnalyticsWorkspaceViewFromHash('#planning/council-intelligence', 'planning'))
            .toBe('dashboard');
        expect(parseAnalyticsWorkspaceViewFromHash('#fixed/analytics/council-intelligence', 'fixed/analytics'))
            .toBe('dashboard');
    });
});
