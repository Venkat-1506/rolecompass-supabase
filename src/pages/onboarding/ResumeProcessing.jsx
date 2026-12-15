import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageContainer } from '../../components/layout/PageContainer.jsx';
import { Section } from '../../components/layout/Section.jsx';
import { OnboardingProgress } from '../../components/onboarding/OnboardingProgress.jsx';
import { useApp } from '../../app/providers/AppProviders.jsx';
import {
  formatResumeFileSize,
  getActiveResume,
  getUserResumes,
  parseResume,
} from '../../services/resume/resumeStorageService.js';
import {
  normalizeResumeExtraction,
  summarizeResumeExtraction,
} from '../../services/resume/resumeExtractionService.js';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

const EMPTY_RESUME = {};

export function ResumeProcessing() {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, applyResumeExtraction, updateOnboardingStep } = useApp();
  const resume = useMemo(() => currentUser?.resume || EMPTY_RESUME, [currentUser?.resume]);
  const routeResumeId = location.state?.resumeId;
  const resumeId = routeResumeId || resume.id || null;
  const mountedRef = useRef(true);
  const startedRef = useRef(null);

  const [phase, setPhase] = useState(resume.extractedData ? 'done' : 'parsing');
  const [extraction, setExtraction] = useState(() =>
    normalizeResumeExtraction(resume.extractedData),
  );
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runParsing = useCallback(async () => {
    if (!resumeId) {
      setPhase('missing');
      return;
    }

    setPhase('parsing');
    setErrorMsg('');

    try {
      const result = await parseResume(resumeId);
      const parsedExtraction = normalizeResumeExtraction(result.extraction);
      let storedResume = null;
      try {
        const items = await getUserResumes();
        storedResume = items.find((item) => item.id === resumeId) || null;
      } catch {
        storedResume = await getActiveResume().catch(() => null);
      }

      const nextResume = {
        ...(storedResume || resume),
        parseStatus: 'parsed',
        parsedAt: result.parsedAt || new Date().toISOString(),
        extractedData: parsedExtraction,
        parseError: '',
        extractionAppliedAt: new Date().toISOString(),
        analysisType: 'supabase-storage-groq',
      };

      if (!mountedRef.current) return;
      setExtraction(parsedExtraction);
      applyResumeExtraction(parsedExtraction, nextResume);
      setPhase('done');
    } catch (error) {
      if (!mountedRef.current) return;
      setErrorMsg(error?.message || 'Unable to extract details from this resume.');
      setPhase('error');
    }
  }, [resumeId, resume, applyResumeExtraction]);

  useEffect(() => {
    if (!currentUser?.id || !resumeId) {
      setPhase('missing');
      return undefined;
    }
    if (startedRef.current === resumeId) return undefined;
    startedRef.current = resumeId;
    runParsing();
    return undefined;
  }, [currentUser?.id, resumeId, runParsing]);

  const continueToReview = () => {
    updateOnboardingStep('review');
    navigate('/onboarding/review-profile', { replace: true });
  };

  const retryParsing = () => {
    startedRef.current = null;
    runParsing();
  };

  const summary = summarizeResumeExtraction(extraction);
  const statusLabel =
    phase === 'done'
      ? 'PARSE COMPLETE'
      : phase === 'error'
        ? 'PARSE NEEDS ATTENTION'
        : phase === 'missing'
          ? 'RESUME NOT FOUND'
          : 'EXTRACTING DETAILS';

  return (
    <Section py="8" className="rc-onboarding-page">
      <PageContainer size="md">
        <OnboardingProgress currentStep="processing" variant="resume" />

        <div className="rc-resume-processing-card">
          <div className="rc-resume-processing-heading">
            <span className="rc-resume-processing-badge">{statusLabel}</span>
            <h1>
              {phase === 'done'
                ? 'Resume Details Extracted'
                : phase === 'error'
                  ? 'Extraction Could Not Finish'
                  : phase === 'missing'
                    ? 'No Resume Selected'
                    : 'Reading Your Resume'}
            </h1>
            <p>
              {phase === 'done'
                ? 'We extracted structured details from your resume. Review and correct them before they are saved to your profile.'
                : phase === 'error'
                  ? 'Your resume is still stored securely. You can retry extraction or continue and complete your profile manually.'
                  : phase === 'missing'
                    ? 'Return to the upload step and choose the resume you want to use.'
                    : 'The secure parser is reading your resume and preparing suggested profile fields.'}
            </p>
          </div>

          <div className="rc-resume-step-list">
            <div className="rc-resume-step is-done">
              <span className="rc-resume-step-icon">
                <CheckCircle2 size={18} />
              </span>
              <span>Resume uploaded to secure storage</span>
            </div>
            <div className="rc-resume-step is-done">
              <span className="rc-resume-step-icon">
                <CheckCircle2 size={18} />
              </span>
              <span>Upload metadata saved</span>
            </div>
            <div
              className={`rc-resume-step ${
                phase === 'done' ? 'is-done' : phase === 'error' ? 'is-error' : 'is-current'
              }`}
            >
              <span className="rc-resume-step-icon">
                {phase === 'parsing' ? (
                  <Loader2 className="rc-animate-spin" size={18} />
                ) : phase === 'error' ? (
                  <AlertCircle size={18} />
                ) : (
                  <Sparkles size={18} />
                )}
              </span>
              <span>
                {phase === 'done'
                  ? 'Structured resume details ready for review'
                  : phase === 'error'
                    ? 'Structured extraction needs attention'
                    : 'Extracting structured resume details'}
              </span>
            </div>
          </div>

          <div
            style={{
              marginTop: '24px',
              background: 'rgba(248, 250, 252, 0.8)',
              border: '1px solid rgba(203, 213, 225, 0.9)',
              borderRadius: '16px',
              padding: '18px 20px',
              textAlign: 'left',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <FileText size={18} color="#059669" />
              <span style={{ fontSize: '0.92rem', fontWeight: '800', color: '#0f172a' }}>
                {resume.originalFileName || resume.fileName || 'Uploaded resume'}
              </span>
            </div>
            <div
              style={{
                marginTop: '6px',
                fontSize: '0.82rem',
                color: '#64748b',
                fontWeight: '600',
              }}
            >
              {resume.fileSize || formatResumeFileSize(resume.fileSizeBytes)} • Status:{' '}
              {phase === 'done' ? 'parsed' : resume.parseStatus || resume.status || 'pending'}
            </div>
          </div>

          {phase === 'done' && (
            <div
              style={{
                marginTop: '18px',
                background: 'rgba(236, 253, 245, 0.85)',
                border: '1px solid rgba(167, 243, 208, 0.9)',
                borderRadius: '16px',
                padding: '18px 20px',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  color: '#047857',
                  fontWeight: '800',
                  fontSize: '0.9rem',
                }}
              >
                <Sparkles size={16} /> Suggested profile details
              </div>
              <div
                style={{
                  marginTop: '10px',
                  display: 'grid',
                  gap: '6px',
                  color: '#065f46',
                  fontSize: '0.84rem',
                  fontWeight: '600',
                }}
              >
                {summary.fullName && <span>Name: {summary.fullName}</span>}
                {summary.headline && <span>Headline: {summary.headline}</span>}
                <span>{summary.skills} skills found</span>
                <span>{summary.experience} roles found</span>
                <span>{summary.education} education entries found</span>
                <span>{summary.projects} projects found</span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              style={{
                marginTop: '18px',
                background: 'rgba(254, 242, 242, 0.95)',
                border: '1px solid rgba(248, 113, 113, 0.8)',
                borderRadius: '16px',
                padding: '14px 18px',
                color: '#991b1b',
                fontSize: '0.86rem',
                fontWeight: '700',
                textAlign: 'left',
              }}
            >
              {errorMsg}
            </div>
          )}

          <div
            style={{
              marginTop: '28px',
              display: 'flex',
              justifyContent: 'center',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              onClick={() => navigate('/onboarding/resume-upload', { replace: true })}
              style={{
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                color: '#475569',
                fontWeight: '800',
                fontSize: '0.95rem',
                padding: '12px 22px',
                borderRadius: '12px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <ArrowLeft size={18} /> Upload a different resume
            </button>
            {(phase === 'error' || phase === 'done') && (
              <button
                type="button"
                onClick={retryParsing}
                disabled={phase === 'parsing'}
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  color: '#475569',
                  fontWeight: '800',
                  fontSize: '0.95rem',
                  padding: '12px 22px',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <RefreshCw size={18} /> Extract again
              </button>
            )}
            <button
              type="button"
              onClick={continueToReview}
              disabled={phase === 'parsing'}
              style={{
                background: phase === 'parsing' ? '#94a3b8' : '#059669',
                border: 'none',
                color: '#ffffff',
                fontWeight: '800',
                fontSize: '0.95rem',
                padding: '12px 26px',
                borderRadius: '12px',
                cursor: phase === 'parsing' ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              Continue to profile review <ArrowRight size={18} />
            </button>
          </div>

          <div className="rc-resume-processing-note">
            <Info size={14} /> Extracted values are suggestions only; you confirm every profile
            field.
          </div>
        </div>
      </PageContainer>
    </Section>
  );
}
