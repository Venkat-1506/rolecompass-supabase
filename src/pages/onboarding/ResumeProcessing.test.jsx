import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResumeProcessing } from './ResumeProcessing.jsx';

const mocks = vi.hoisted(() => ({
  updateOnboardingStep: vi.fn(),
  applyResumeExtraction: vi.fn(),
  setResumeData: vi.fn(),
  parseResume: vi.fn(),
  getUserResumes: vi.fn(),
  getActiveResume: vi.fn(),
}));

vi.mock('../../app/providers/AppProviders.jsx', () => ({
  useApp: () => ({
    currentUser: {
      id: 'auth-user-1',
      resume: {
        id: 'resume-id',
        fileName: 'resume.pdf',
        fileSize: '12 KB',
        status: 'uploaded',
        parseStatus: 'pending',
      },
    },
    setResumeData: mocks.setResumeData,
    applyResumeExtraction: mocks.applyResumeExtraction,
    updateOnboardingStep: mocks.updateOnboardingStep,
  }),
}));

vi.mock('../../services/resume/resumeStorageService.js', () => ({
  formatResumeFileSize: (bytes) => `${bytes} B`,
  getActiveResume: mocks.getActiveResume,
  getUserResumes: mocks.getUserResumes,
  parseResume: mocks.parseResume,
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/onboarding/resume-processing']}>
      <Routes>
        <Route path="/onboarding/resume-processing" element={<ResumeProcessing />} />
        <Route path="/onboarding/review-profile" element={<div>Review screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ResumeProcessing', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('parses the stored resume and continues to profile review', async () => {
    const extraction = { fullName: 'Ada Lovelace', headline: 'Engineer', skills: ['React'] };
    mocks.parseResume.mockResolvedValue({
      resumeId: 'resume-id',
      parseStatus: 'parsed',
      parsedAt: '2026-11-21T11:00:00.000Z',
      extraction,
    });
    mocks.getUserResumes.mockResolvedValue([
      {
        id: 'resume-id',
        fileName: 'resume.pdf',
        fileSize: '12 KB',
        status: 'uploaded',
        parseStatus: 'parsed',
        extractedData: extraction,
      },
    ]);

    renderPage();

    expect(screen.getByRole('heading', { name: /reading your resume/i })).toBeInTheDocument();
    expect(await screen.findByText('Resume Details Extracted')).toBeInTheDocument();
    expect(mocks.parseResume).toHaveBeenCalledWith('resume-id');
    expect(mocks.applyResumeExtraction).toHaveBeenCalledWith(
      expect.objectContaining(extraction),
      expect.objectContaining({
        parseStatus: 'parsed',
        extractedData: expect.objectContaining(extraction),
      }),
    );
    expect(screen.getByText(/suggested profile details/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /continue to profile review/i }));

    expect(mocks.updateOnboardingStep).toHaveBeenCalledWith('review');
    expect(screen.getByText('Review screen')).toBeInTheDocument();
  });

  it('allows manual review when extraction fails', async () => {
    mocks.parseResume.mockRejectedValue(new Error('Parser unavailable'));

    renderPage();

    expect(await screen.findByText('Extraction Could Not Finish')).toBeInTheDocument();
    expect(screen.getByText('Parser unavailable')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /continue to profile review/i }));

    await waitFor(() => {
      expect(mocks.updateOnboardingStep).toHaveBeenCalledWith('review');
    });
    expect(screen.getByText('Review screen')).toBeInTheDocument();
  });
});
