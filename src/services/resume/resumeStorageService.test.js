import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  storageFrom: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  createSignedUrl: vi.fn(),
  invoke: vi.fn(),
  from: vi.fn(),
  insertPayloads: [],
  updatePayloads: [],
  eqPayloads: [],
  deleteCalls: [],
}));

vi.mock('../../lib/supabase.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: { getUser: mocks.getUser },
    storage: { from: mocks.storageFrom },
    functions: { invoke: mocks.invoke },
    from: mocks.from,
  },
}));

import {
  MAX_RESUME_BYTES,
  SIGNED_URL_EXPIRY_SECONDS,
  deleteResume,
  formatResumeFileSize,
  getActiveResume,
  getResumeDownloadUrl,
  getUserResumes,
  parseResume,
  replaceResume,
  sanitizeResumeFileName,
  uploadResume,
  validateResumeFile,
} from './resumeStorageService.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const state = {
  rows: [],
  selectError: null,
  insertError: null,
  updateError: null,
  deleteError: null,
};

function createMutationQuery(error) {
  const query = {
    eq: vi.fn((column, value) => {
      mocks.eqPayloads.push([column, value]);
      return query;
    }),
    then: (resolve, reject) => Promise.resolve({ error }).then(resolve, reject),
  };
  return query;
}

function createSelectQuery(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn((column, value) => {
      mocks.eqPayloads.push([column, value]);
      return query;
    }),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    insert: vi.fn((payload) => {
      mocks.insertPayloads.push(payload);
      return Promise.resolve({ error: state.insertError });
    }),
    update: vi.fn((payload) => {
      mocks.updatePayloads.push(payload);
      return createMutationQuery(state.updateError);
    }),
    delete: vi.fn(() => {
      mocks.deleteCalls.push(true);
      return createMutationQuery(state.deleteError);
    }),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

function row(overrides = {}) {
  return {
    id: 'resume-id',
    user_id: 'auth-user-1',
    storage_path: 'auth-user-1/resume-id/My_Resume.pdf',
    file_name: 'My_Resume.pdf',
    original_file_name: 'My Resume.pdf',
    file_size_bytes: 2048,
    mime_type: 'application/pdf',
    status: 'uploaded',
    is_active: true,
    storage_bucket: 'resumes',
    uploaded_at: '2026-11-21T10:00:00.000Z',
    ...overrides,
  };
}

describe('resumeStorageService', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', { randomUUID: () => 'resume-id' });
    state.rows = [];
    state.selectError = null;
    state.insertError = null;
    state.updateError = null;
    state.deleteError = null;
    mocks.insertPayloads.length = 0;
    mocks.updatePayloads.length = 0;
    mocks.eqPayloads.length = 0;
    mocks.deleteCalls.length = 0;

    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'auth-user-1' } },
      error: null,
    });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.remove.mockResolvedValue({ error: null });
    mocks.createSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://supabase.example/signed' },
      error: null,
    });
    mocks.invoke.mockResolvedValue({ data: null, error: null });
    mocks.storageFrom.mockReturnValue({
      upload: mocks.upload,
      remove: mocks.remove,
      createSignedUrl: mocks.createSignedUrl,
    });
    mocks.from.mockImplementation(() =>
      createSelectQuery({ data: state.rows, error: state.selectError }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('formats and sanitizes resume metadata', () => {
    expect(formatResumeFileSize(2048)).toBe('2.0 KB');
    expect(formatResumeFileSize(0)).toBe('0 KB');
    expect(sanitizeResumeFileName('My Resume/2026?.pdf')).toBe('My_Resume_2026_.pdf');
  });

  it('validates accepted PDF and DOCX files', () => {
    expect(
      validateResumeFile({ name: 'My Resume.PDF', size: 2048, type: 'application/pdf' }),
    ).toMatchObject({ ok: true, mimeType: 'application/pdf', size: 2048 });
    expect(validateResumeFile({ name: 'resume.docx', size: 2048, type: DOCX_MIME })).toMatchObject({
      ok: true,
      mimeType: DOCX_MIME,
    });
  });

  it('rejects unsupported, empty, oversized, and mismatched files', () => {
    expect(
      validateResumeFile({ name: 'resume.doc', size: 2048, type: 'application/msword' }),
    ).toMatchObject({ ok: false });
    expect(
      validateResumeFile({ name: 'resume.pdf', size: 0, type: 'application/pdf' }),
    ).toMatchObject({
      ok: false,
    });
    expect(
      validateResumeFile({
        name: 'resume.pdf',
        size: MAX_RESUME_BYTES + 1,
        type: 'application/pdf',
      }),
    ).toMatchObject({ ok: false });
    expect(validateResumeFile({ name: 'resume.pdf', size: 2048, type: 'image/png' })).toMatchObject(
      { ok: false, error: expect.stringContaining('file type does not match') },
    );
  });

  it('uploads to an authenticated user-scoped path and inserts resume metadata', async () => {
    const result = await uploadResume({
      name: 'My Resume.pdf',
      size: 2048,
      type: 'application/pdf',
    });

    expect(mocks.storageFrom).toHaveBeenCalledWith('resumes');
    expect(mocks.upload).toHaveBeenCalledWith(
      'auth-user-1/resume-id/My_Resume.pdf',
      expect.any(Object),
      expect.objectContaining({ contentType: 'application/pdf', upsert: false }),
    );
    expect(mocks.insertPayloads[0]).toMatchObject({
      id: 'resume-id',
      user_id: 'auth-user-1',
      storage_path: 'auth-user-1/resume-id/My_Resume.pdf',
      file_name: 'My_Resume.pdf',
      original_file_name: 'My Resume.pdf',
      file_size_bytes: 2048,
      mime_type: 'application/pdf',
      status: 'uploaded',
      storage_bucket: 'resumes',
      is_active: true,
    });
    expect(result).toMatchObject({
      id: 'resume-id',
      userId: 'auth-user-1',
      storagePath: 'auth-user-1/resume-id/My_Resume.pdf',
      status: 'uploaded',
      isActive: true,
      analysisType: 'supabase-storage',
    });
  });

  it('removes the uploaded object when metadata persistence fails', async () => {
    state.insertError = { message: 'insert failed' };

    await expect(
      uploadResume({ name: 'resume.docx', size: 2048, type: DOCX_MIME }),
    ).rejects.toThrow('Your resume was uploaded, but we could not save its details. Please try again.');

    expect(mocks.remove).toHaveBeenCalledWith([expect.stringContaining('auth-user-1/resume-id/')]);
  });

  it('reports cleanup failure when metadata persistence and object cleanup both fail', async () => {
    state.insertError = { message: 'insert failed' };
    mocks.remove.mockResolvedValue({ error: { message: 'cleanup failed' } });

    await expect(
      uploadResume({ name: 'resume.pdf', size: 2048, type: 'application/pdf' }),
    ).rejects.toThrow('Cleanup also failed: cleanup failed');
  });

  it('lists and normalizes only the authenticated user resumes', async () => {
    state.rows = [row()];

    const resumes = await getUserResumes();

    expect(mocks.eqPayloads).toContainEqual(['user_id', 'auth-user-1']);
    expect(resumes[0]).toMatchObject({
      id: 'resume-id',
      fileName: 'My_Resume.pdf',
      originalFileName: 'My Resume.pdf',
      fileSize: '2.0 KB',
      fileSizeBytes: 2048,
      status: 'uploaded',
      isActive: true,
    });
  });

  it('returns no active resume when the user has none', async () => {
    await expect(getActiveResume()).resolves.toBeNull();
  });

  it('creates a short-lived signed URL for an owned resume', async () => {
    state.rows = [row()];

    const result = await getResumeDownloadUrl('resume-id');

    expect(mocks.eqPayloads).toContainEqual(['user_id', 'auth-user-1']);
    expect(mocks.eqPayloads).toContainEqual(['id', 'resume-id']);
    expect(mocks.createSignedUrl).toHaveBeenCalledWith(
      'auth-user-1/resume-id/My_Resume.pdf',
      SIGNED_URL_EXPIRY_SECONDS,
    );
    expect(result.signedUrl).toBe('https://supabase.example/signed');
    expect(result.resume.id).toBe('resume-id');
  });

  it('does not create a signed URL for an inaccessible resume', async () => {
    state.rows = [];

    await expect(getResumeDownloadUrl('missing-id')).rejects.toThrow(
      'Resume not found or you do not have access to it.',
    );
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it('deletes the stored object and owned metadata row', async () => {
    state.rows = [row()];

    const result = await deleteResume('resume-id');

    expect(mocks.remove).toHaveBeenCalledWith(['auth-user-1/resume-id/My_Resume.pdf']);
    expect(mocks.eqPayloads).toContainEqual(['id', 'resume-id']);
    expect(mocks.eqPayloads).toContainEqual(['user_id', 'auth-user-1']);
    expect(result).toEqual({ ok: true, id: 'resume-id' });
  });

  it('does not delete metadata when object removal fails', async () => {
    state.rows = [row()];
    mocks.remove.mockResolvedValue({ error: { message: 'storage failed' } });

    await expect(deleteResume('resume-id')).rejects.toThrow('storage failed');
    expect(mocks.deleteCalls).toEqual([]);
  });

  it('retires the previous active resume only after replacement succeeds', async () => {
    state.rows = [row({ id: 'old-resume-id' })];

    const result = await replaceResume(
      { name: 'New Resume.pdf', size: 4096, type: 'application/pdf' },
      'old-resume-id',
    );

    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.updatePayloads).toEqual([{ is_active: false }]);
    expect(result.fileName).toBe('New_Resume.pdf');
  });

  it('does not touch the previous resume when replacement upload fails', async () => {
    state.rows = [row()];

    await expect(
      replaceResume({ name: 'resume.txt', size: 10, type: 'text/plain' }, 'resume-id'),
    ).rejects.toThrow('Only PDF and DOCX files are supported.');

    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.updatePayloads).toEqual([]);
  });

  it('requires authentication before reading resumes', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(getUserResumes()).rejects.toThrow('You must be signed in to manage resumes.');
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('invokes the server parser and normalizes structured extraction', async () => {
    mocks.invoke.mockResolvedValue({
      data: {
        resumeId: 'resume-id',
        parseStatus: 'parsed',
        parsedAt: '2026-11-21T11:00:00.000Z',
        extraction: { fullName: 'Ada Lovelace', skills: ['React', 'react', 'Node.js'] },
      },
      error: null,
    });

    const result = await parseResume('resume-id');

    expect(mocks.invoke).toHaveBeenCalledWith('parse-resume', {
      body: { resumeId: 'resume-id' },
    });
    expect(result).toMatchObject({
      resumeId: 'resume-id',
      parseStatus: 'parsed',
      extraction: { fullName: 'Ada Lovelace', skills: ['React', 'Node.js'] },
    });
  });

  it('surfaces parser errors from the Edge Function response', async () => {
    mocks.invoke.mockResolvedValue({ data: { error: 'No readable text was found.' }, error: null });

    await expect(parseResume('resume-id')).rejects.toThrow('No readable text was found.');
  });

  it('normalizes stored parse metadata when listing resumes', async () => {
    state.rows = [
      row({
        parse_status: 'parsed',
        parsed_at: '2026-11-21T11:00:00.000Z',
        extracted_data: { fullName: 'Ada Lovelace', skills: ['React'] },
      }),
    ];

    const [resume] = await getUserResumes();

    expect(resume.parseStatus).toBe('parsed');
    expect(resume.parsedAt).toBe('2026-11-21T11:00:00.000Z');
    expect(resume.extractedData.fullName).toBe('Ada Lovelace');
    expect(resume.analysisType).toBe('supabase-storage-groq');
  });
});
