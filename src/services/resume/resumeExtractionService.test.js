import { describe, expect, it } from 'vitest';
import {
  buildProfileFromExtraction,
  hasResumeExtraction,
  normalizeResumeExtraction,
  summarizeResumeExtraction,
} from './resumeExtractionService.js';

describe('resumeExtractionService', () => {
  const extractionInput = {
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0958',
    location: 'London, UK',
    headline: 'Software Engineer',
    summary: 'Engineer focused on analytical machines.',
    skills: ['React', 'react', 'Node.js', ''],
    experience: [
      {
        company: 'Analytical Engines Ltd',
        role: 'Engineer',
        startDate: '1842',
        endDate: 'Present',
        description: 'Built analytical systems.',
      },
    ],
    education: [
      {
        institution: 'University of London',
        degree: 'BSc',
        field: 'Mathematics',
      },
    ],
    projects: [
      {
        name: 'Note G',
        description: 'Published algorithm.',
        technologies: 'Mathematics',
      },
    ],
    preferredRoles: ['Software Engineer'],
    preferredLocations: ['London'],
    workMode: 'Hybrid',
    links: {
      github: 'https://github.com/ada',
    },
  };

  it('normalizes extracted fields without inventing missing values', () => {
    const result = normalizeResumeExtraction(extractionInput);

    expect(result.fullName).toBe('Ada Lovelace');
    expect(result.skills).toEqual(['React', 'Node.js']);
    expect(result.experience[0]).toMatchObject({
      company: 'Analytical Engines Ltd',
      role: 'Engineer',
      current: true,
    });
    expect(result.education[0]).toMatchObject({ institution: 'University of London' });
    expect(result.projects[0]).toMatchObject({ name: 'Note G' });
    expect(result.links).toEqual({ portfolio: '', linkedin: '', github: 'https://github.com/ada' });
  });

  it('reports whether extraction contains usable data', () => {
    expect(hasResumeExtraction(extractionInput)).toBe(true);
    expect(hasResumeExtraction(null)).toBe(false);
    expect(hasResumeExtraction({ fullName: '', skills: [] })).toBe(false);
  });

  it('summarizes extracted sections', () => {
    expect(summarizeResumeExtraction(extractionInput)).toEqual({
      fullName: 'Ada Lovelace',
      headline: 'Software Engineer',
      skills: 2,
      experience: 1,
      education: 1,
      projects: 1,
    });
  });

  it('fills empty profile fields without overwriting user-entered values', () => {
    const result = buildProfileFromExtraction(extractionInput, {
      personal: { fullName: 'User Entered Name', email: '' },
      skills: ['Python'],
      experience: [],
      education: [],
      projects: [],
      preferences: { desiredRoles: [], preferredRoles: ['Existing Role'] },
      links: {},
    });

    expect(result.personal.fullName).toBe('User Entered Name');
    expect(result.personal.email).toBe('ada@example.com');
    expect(result.personal.title).toBe('Software Engineer');
    expect(result.personal.bio).toBe('Engineer focused on analytical machines.');
    expect(result.skills).toContain('Python');
    expect(result.skills).toContain('React');
    expect(result.preferences.preferredRoles).toEqual(['Existing Role']);
    expect(result.preferences.desiredRoles).toEqual(['Software Engineer']);
    expect(result.preferences.workModes).toEqual(['Hybrid']);
    expect(result.links.github).toBe('https://github.com/ada');
  });

  it('replaces placeholder headlines but keeps user-entered headlines', () => {
    const withPlaceholder = buildProfileFromExtraction(extractionInput, {
      personal: { headline: 'Fresher Candidate', title: 'Fresher Candidate' },
    });
    expect(withPlaceholder.personal.headline).toBe('Software Engineer');
    expect(withPlaceholder.personal.title).toBe('Software Engineer');

    const withUserHeadline = buildProfileFromExtraction(extractionInput, {
      personal: { headline: 'Backend Developer' },
    });
    expect(withUserHeadline.personal.headline).toBe('Backend Developer');
  });

  it('mirrors extracted links into personal fields for Supabase contact sync', () => {
    const result = buildProfileFromExtraction(
      {
        links: {
          github: 'https://github.com/ada',
          linkedin: 'https://linkedin.com/in/ada',
          portfolio: 'https://ada.dev',
        },
      },
      { personal: {}, links: {} },
    );

    expect(result.personal.githubUrl).toBe('https://github.com/ada');
    expect(result.personal.linkedinUrl).toBe('https://linkedin.com/in/ada');
    expect(result.personal.portfolioUrl).toBe('https://ada.dev');
  });
});
