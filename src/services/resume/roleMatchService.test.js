import { describe, expect, it } from 'vitest';
import { mockRoles } from '../../data/roles.js';
import { normalizeRoleMatchInsights } from './roleMatchService.js';

describe('normalizeRoleMatchInsights', () => {
  const response = {
    matches: [
      {
        roleId: 'frontend-engineer',
        title: 'Frontend Engineer',
        fitScore: 82,
        reason: 'Resume shows React and JavaScript experience.',
        matchedSkills: ['React', 'JavaScript', 'react'],
        missingSkills: ['Web Performance'],
      },
      {
        roleId: 'not-in-catalogue',
        title: 'Unknown Role',
        fitScore: 95,
        reason: 'Ignored because it is not in the catalogue.',
        matchedSkills: [],
        missingSkills: [],
      },
    ],
    preferences: {
      desiredRoles: ['Frontend Engineer'],
      preferredLocations: ['Bengaluru', 'Remote'],
      workMode: 'Hybrid',
      employmentType: 'Full-time',
      targetSalaryRange: '₹10 - ₹15 LPA',
    },
    summary: 'Strongest fit is frontend engineering.',
  };

  it('keeps only catalogue roles and normalizes scores and skills', () => {
    const result = normalizeRoleMatchInsights(response, mockRoles);

    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]).toMatchObject({
      roleId: 'frontend-engineer',
      title: 'Frontend Engineer',
      fitScore: 82,
      category: 'Engineering',
    });
    expect(result.matches[0].matchedSkills).toEqual(['React', 'JavaScript']);
  });

  it('falls back to matched role titles when desired roles are missing', () => {
    const result = normalizeRoleMatchInsights(
      {
        matches: response.matches,
        preferences: { desiredRoles: [] },
      },
      mockRoles,
    );

    expect(result.preferences.desiredRoles).toEqual(['Frontend Engineer']);
  });

  it('clamps scores and handles empty responses safely', () => {
    const result = normalizeRoleMatchInsights(
      {
        matches: [
          {
            roleId: mockRoles[0].id,
            title: mockRoles[0].title,
            fitScore: 340,
            matchedSkills: [],
            missingSkills: [],
          },
        ],
      },
      mockRoles,
    );

    expect(result.matches[0].fitScore).toBe(100);
    expect(normalizeRoleMatchInsights(null, mockRoles).matches).toEqual([]);
  });
});
