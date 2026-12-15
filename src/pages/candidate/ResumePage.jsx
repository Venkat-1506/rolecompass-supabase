import React, { useEffect, useRef, useState } from 'react';
import { PageContainer } from '../../components/layout/PageContainer.jsx';
import { Section } from '../../components/layout/Section.jsx';
import { Stack } from '../../components/layout/Stack.jsx';
import { Grid } from '../../components/layout/Grid.jsx';
import { Cluster } from '../../components/layout/Cluster.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { useApp } from '../../app/providers/AppProviders.jsx';
import {
  EMPTY_RESUME,
  deleteResume,
  getResumeDownloadUrl,
  getUserResumes,
  parseResume,
  replaceResume,
  uploadResume,
  validateResumeFile,
} from '../../services/resume/resumeStorageService.js';
import {
  normalizeResumeExtraction,
  summarizeResumeExtraction,
} from '../../services/resume/resumeExtractionService.js';
import {
  CheckCircle2,
  Download,
  FileText,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import '../../styles/glass.css';

const panelStyle = {
  background: 'rgba(255, 255, 255, 0.48)',
  backdropFilter: 'blur(22px)',
  WebkitBackdropFilter: 'blur(22px)',
  borderRadius: '20px',
  padding: '26px',
  border: '1px solid rgba(255, 255, 255, 0.75)',
  boxShadow: '0 10px 30px 0 rgba(15, 23, 42, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
};

const uploadLabelStyle = {
  background: '#059669',
  color: '#ffffff',
  fontWeight: 700,
  fontSize: '0.84rem',
  padding: '9px 16px',
  borderRadius: '10px',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  boxShadow: '0 4px 12px rgba(5, 150, 105, 0.25)',
};

function formatUploadedAt(value) {
  if (!value) return 'Upload date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Upload date unavailable';
  return date.toLocaleDateString();
}

export function ResumePage() {
  const { currentUser, setResumeData, showToast } = useApp();
  const fileInputRef = useRef(null);
  const replaceInputRef = useRef(null);
  const [resumes, setResumes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [parsingId, setParsingId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    const loadResumes = async () => {
      setLoading(true);
      setError('');
      try {
        const items = await getUserResumes();
        if (!cancelled) setResumes(items);
      } catch (loadError) {
        if (!cancelled) setError(loadError?.message || 'Unable to load your resumes.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadResumes();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const activeResume = resumes.find((resume) => resume.isActive) || resumes[0] || null;
  const extracted = activeResume
    ? normalizeResumeExtraction(activeResume.extractedData)
    : normalizeResumeExtraction(null);
  const extractionSummary = summarizeResumeExtraction(extracted);
  const hasExtractedData = Boolean(
    extractionSummary.fullName ||
    extractionSummary.headline ||
    extractionSummary.skills ||
    extractionSummary.experience ||
    extractionSummary.education ||
    extractionSummary.projects,
  );

  const refreshResumes = async () => {
    const items = await getUserResumes();
    setResumes(items);
  };

  const persistFile = async (file, previousResumeId) => {
    if (!file) return;
    setError('');

    const validation = validateResumeFile(file);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setBusy(true);
    try {
      const saved = previousResumeId
        ? await replaceResume(file, previousResumeId)
        : await uploadResume(file);
      setResumeData(saved);
      await refreshResumes();
      showToast('success', `${saved.originalFileName || saved.fileName} uploaded securely.`);
    } catch (uploadError) {
      const message = uploadError?.message || 'Unable to save your resume.';
      setError(message);
      showToast('error', message);
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (replaceInputRef.current) replaceInputRef.current.value = '';
    }
  };

  const handleDownload = async (resume) => {
    setError('');
    try {
      const result = await getResumeDownloadUrl(resume.id);
      const link = document.createElement('a');
      link.href = result.signedUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (downloadError) {
      const message = downloadError?.message || 'Unable to prepare a secure download link.';
      setError(message);
      showToast('error', message);
    }
  };

  const handleParse = async (resume) => {
    setError('');
    setParsingId(resume.id);
    try {
      const result = await parseResume(resume.id);
      const items = await getUserResumes();
      setResumes(items);
      const updated = items.find((item) => item.id === resume.id);
      if (updated && activeResume?.id === resume.id) setResumeData(updated);
      showToast(
        'success',
        `${updated?.originalFileName || resume.originalFileName || resume.fileName} parsed successfully.`,
      );
      return result;
    } catch (parseError) {
      const message = parseError?.message || 'Unable to extract details from this resume.';
      setError(message);
      showToast('error', message);
      return null;
    } finally {
      setParsingId(null);
    }
  };

  const handleDelete = async (resume) => {
    setError('');
    setBusy(true);
    try {
      await deleteResume(resume.id);
      if (activeResume?.id === resume.id) setResumeData({ ...EMPTY_RESUME });
      await refreshResumes();
      showToast('success', `${resume.originalFileName || resume.fileName} removed.`);
    } catch (deleteError) {
      const message = deleteError?.message || 'Unable to remove this resume.';
      setError(message);
      showToast('error', message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section py="8">
      <PageContainer size="lg">
        <Stack gap="6">
          <div className="rc-candidate-header-banner">
            <div>
              <span className="rc-candidate-eyebrow">PRIVATE SECURE STORAGE</span>
              <h1 className="rc-candidate-h1">Candidate Resume Hub</h1>
              <p className="rc-candidate-subtitle">
                Upload, replace, download, parse, and remove resume files stored privately in
                Supabase. Extracted details are suggestions that you review before saving.
              </p>
            </div>
            <Badge variant="success" icon={<ShieldCheck size={14} />}>
              Supabase Storage
            </Badge>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                background: 'rgba(254, 242, 242, 0.95)',
                border: '1px solid rgba(248, 113, 113, 0.8)',
                borderRadius: '12px',
                padding: '12px 16px',
                color: '#991b1b',
                fontSize: '0.88rem',
                fontWeight: 700,
              }}
            >
              {error}
            </div>
          )}

          <Grid cols="responsive-3" gap="6">
            <div className="rc-col-span-2-desktop">
              <Stack gap="6">
                <div style={panelStyle}>
                  <Stack gap="4">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <FileText size={20} color="#059669" />
                        <h2 className="rc-h3" style={{ margin: 0 }}>
                          Primary Resume
                        </h2>
                      </div>
                      {activeResume && <Badge variant="success">Active Document</Badge>}
                    </div>

                    {loading ? (
                      <Cluster gap="2" align="center">
                        <Loader2 className="rc-animate-spin" size={20} color="#059669" />
                        <span style={{ color: '#64748b', fontWeight: 600 }}>
                          Loading your resumes...
                        </span>
                      </Cluster>
                    ) : activeResume ? (
                      <div
                        style={{
                          background:
                            'linear-gradient(135deg, rgba(248, 250, 252, 0.95), rgba(241, 245, 249, 0.85))',
                          border: '1px solid #cbd5e1',
                          borderRadius: '16px',
                          padding: '20px 24px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '16px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                          <div
                            style={{
                              padding: '14px',
                              background: 'linear-gradient(135deg, #ecfdf5, #d1fae5)',
                              borderRadius: '14px',
                              color: '#059669',
                              display: 'flex',
                            }}
                          >
                            <FileText size={32} />
                          </div>
                          <div>
                            <h3
                              style={{
                                fontSize: '1.05rem',
                                fontWeight: 800,
                                color: '#0f172a',
                                margin: 0,
                              }}
                            >
                              {activeResume.originalFileName || activeResume.fileName}
                            </h3>
                            <p
                              style={{
                                fontSize: '0.8rem',
                                color: '#64748b',
                                fontWeight: 600,
                                margin: '4px 0 0',
                              }}
                            >
                              {activeResume.mimeType || 'Resume file'} • {activeResume.fileSize} •{' '}
                              Uploaded {formatUploadedAt(activeResume.uploadedAt)}
                            </p>
                          </div>
                        </div>

                        <Cluster gap="2">
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<Download size={15} />}
                            onClick={() => handleDownload(activeResume)}
                            isDisabled={busy}
                          >
                            Download
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<Sparkles size={15} />}
                            onClick={() => handleParse(activeResume)}
                            isDisabled={busy || parsingId === activeResume.id}
                          >
                            {parsingId === activeResume.id
                              ? 'Extracting...'
                              : activeResume.extractedData
                                ? 'Extract again'
                                : 'Extract details'}
                          </Button>
                          <label style={uploadLabelStyle}>
                            <RefreshCw size={14} /> Replace File
                            <input
                              ref={replaceInputRef}
                              type="file"
                              accept=".pdf,.docx"
                              onChange={(event) =>
                                persistFile(event.target.files?.[0], activeResume.id)
                              }
                              style={{ display: 'none' }}
                            />
                          </label>
                        </Cluster>
                      </div>
                    ) : (
                      <div
                        style={{
                          border: '2px dashed #94a3b8',
                          borderRadius: '16px',
                          padding: '36px 20px',
                          textAlign: 'center',
                          background: 'rgba(248, 250, 252, 0.7)',
                        }}
                      >
                        <Stack gap="3" align="center">
                          <div
                            style={{
                              padding: '18px',
                              background: 'linear-gradient(135deg, #ecfdf5, #d1fae5)',
                              borderRadius: '50%',
                              color: '#059669',
                            }}
                          >
                            <UploadCloud size={40} />
                          </div>
                          <div>
                            <h3
                              style={{
                                fontSize: '1.25rem',
                                fontWeight: 800,
                                color: '#0f172a',
                                margin: 0,
                              }}
                            >
                              Upload your first resume
                            </h3>
                            <p
                              style={{
                                color: '#64748b',
                                fontSize: '0.9rem',
                                margin: '6px 0 0',
                              }}
                            >
                              PDF or DOCX only • Maximum 10 MB
                            </p>
                          </div>
                          <label style={uploadLabelStyle}>
                            <UploadCloud size={15} /> Choose Resume
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept=".pdf,.docx"
                              onChange={(event) => persistFile(event.target.files?.[0], null)}
                              style={{ display: 'none' }}
                            />
                          </label>
                        </Stack>
                      </div>
                    )}
                  </Stack>
                </div>

                <div style={panelStyle}>
                  <Stack gap="4">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <FileText size={18} color="#059669" />
                      <h2 className="rc-h3" style={{ margin: 0 }}>
                        Stored Resumes
                      </h2>
                    </div>

                    {resumes.length === 0 ? (
                      <p className="rc-small" style={{ color: '#64748b', margin: 0 }}>
                        No resumes have been uploaded to your Supabase account yet.
                      </p>
                    ) : (
                      <Stack gap="3">
                        {resumes.map((resume) => (
                          <div
                            key={resume.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              padding: '14px 16px',
                              borderRadius: '12px',
                              border: '1px solid #e2e8f0',
                              background: '#ffffff',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontWeight: 800,
                                  color: '#0f172a',
                                  overflowWrap: 'anywhere',
                                }}
                              >
                                {resume.originalFileName || resume.fileName}
                              </div>
                              <div
                                style={{
                                  fontSize: '0.78rem',
                                  color: '#64748b',
                                  fontWeight: 600,
                                  marginTop: '2px',
                                }}
                              >
                                {resume.fileSize} • {formatUploadedAt(resume.uploadedAt)} •{' '}
                                {resume.isActive ? 'Active' : resume.status} • Parse:{' '}
                                {resume.parseStatus || 'pending'}
                              </div>
                            </div>
                            <Cluster gap="2">
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<Sparkles size={14} />}
                                onClick={() => handleParse(resume)}
                                isDisabled={busy || parsingId === resume.id}
                              >
                                {parsingId === resume.id ? 'Parsing...' : 'Extract'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<Download size={14} />}
                                onClick={() => handleDownload(resume)}
                                isDisabled={busy}
                              >
                                Download
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<Trash2 size={14} />}
                                onClick={() => handleDelete(resume)}
                                isDisabled={busy}
                              >
                                Delete
                              </Button>
                            </Cluster>
                          </div>
                        ))}
                      </Stack>
                    )}
                  </Stack>
                </div>
              </Stack>
            </div>

            <Stack gap="6">
              <div style={panelStyle}>
                <Stack gap="3">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Info size={18} color="#059669" />
                    <h2 className="rc-h3" style={{ margin: 0, fontSize: '1.1rem' }}>
                      Parsing Status
                    </h2>
                  </div>
                  <p className="rc-small" style={{ color: '#64748b', margin: 0 }}>
                    {activeResume
                      ? `Current status: ${activeResume.parseStatus || 'pending'}. Structured extraction runs server-side and returns suggested profile fields only.`
                      : 'Upload a resume to enable structured extraction.'}
                  </p>
                  {hasExtractedData ? (
                    <div
                      style={{
                        display: 'grid',
                        gap: '4px',
                        color: '#047857',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <CheckCircle2 size={16} /> Structured details available
                      </div>
                      <span>{extractionSummary.skills} skills</span>
                      <span>{extractionSummary.experience} roles</span>
                      <span>{extractionSummary.education} education entries</span>
                      <span>{extractionSummary.projects} projects</span>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        color: '#047857',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                      }}
                    >
                      <Info size={16} /> No extracted details yet
                    </div>
                  )}
                  {activeResume?.parseError && (
                    <p className="rc-small" style={{ color: '#991b1b', margin: 0 }}>
                      {activeResume.parseError}
                    </p>
                  )}
                </Stack>
              </div>

              <div style={panelStyle}>
                <Stack gap="3">
                  <h2 className="rc-h3" style={{ margin: 0, fontSize: '1.1rem' }}>
                    Storage Rules
                  </h2>
                  <p className="rc-small" style={{ color: '#64748b', margin: 0 }}>
                    Accepted formats: PDF and DOCX. Maximum file size: 10 MB. Downloads use short
                    lived signed URLs instead of public links.
                  </p>
                </Stack>
              </div>
            </Stack>
          </Grid>
        </Stack>
      </PageContainer>
    </Section>
  );
}
