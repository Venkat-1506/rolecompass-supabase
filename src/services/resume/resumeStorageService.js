import { isSupabaseConfigured, supabase } from '../../lib/supabase.js';
import { normalizeResumeExtraction } from './resumeExtractionService.js';

export const RESUMES_BUCKET = 'resumes';
export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
export const SIGNED_URL_EXPIRY_SECONDS = 60;

export const ALLOWED_RESUME_MIME_TYPES = Object.freeze([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const EMPTY_RESUME = Object.freeze({
  fileName: '',
  fileType: '',
  fileSize: '',
  fileSizeBytes: 0,
  mimeType: '',
  uploadedAt: '',
  status: 'none',
  parseStatus: 'none',
  parsedAt: '',
  extractedData: null,
  parseError: '',
  isActive: false,
});

const ALLOWED_EXTENSIONS = ['pdf', 'docx'];

const MIME_BY_EXTENSION = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const COLUMN_CANDIDATES = {
  id: ['id'],
  userId: ['user_id', 'candidate_id', 'owner_id', 'auth_user_id'],
  storagePath: ['storage_path', 'file_path', 'object_path', 'path'],
  fileName: ['file_name', 'filename', 'name'],
  originalFileName: ['original_file_name', 'original_filename'],
  fileSize: ['file_size_bytes', 'file_size', 'size_bytes', 'size'],
  mimeType: ['mime_type', 'content_type', 'file_type'],
  status: ['status', 'upload_status'],
  isActive: ['is_active', 'active'],
  bucket: ['storage_bucket', 'bucket', 'bucket_name'],
  uploadedAt: ['uploaded_at', 'created_at'],
  parseStatus: ['parse_status', 'processing_status'],
  parsedAt: ['parsed_at', 'processed_at'],
  extractedData: ['extracted_data', 'parsed_data'],
  parseError: ['parse_error', 'processing_error'],
};

const FALLBACK_COLUMNS = {
  id: 'id',
  userId: 'user_id',
  storagePath: 'storage_path',
  fileName: 'file_name',
};

const ROW_COLUMN_KEYS = [
  'id',
  'userId',
  'storagePath',
  'fileName',
  'originalFileName',
  'fileSize',
  'mimeType',
  'status',
  'isActive',
  'bucket',
  'uploadedAt',
  'parseStatus',
  'parsedAt',
  'extractedData',
  'parseError',
];

function getExtension(fileName) {
  return String(fileName || '')
    .split('.')
    .pop()
    .toLowerCase();
}

function createResumeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `resume-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function toFriendlyResumeError(error, fallback) {
  const raw = String(error?.message || error?.details || '').trim();
  const message = raw.toLowerCase();
  const code = String(error?.code || '');

  // Keep clear validation messages as-is.
  if (
    /only pdf and docx|file size must be less than 10mb|file is empty|file type does not match/.test(
      message,
    )
  ) {
    return raw;
  }

  if (code === '23505' || /duplicate key|unique constraint/.test(message)) {
    return 'This resume could not be saved because an older resume record is still linked to your account. Please refresh the page and try uploading again.';
  }
  if (/row-level security|rls|permission denied|not authorized|jwt/.test(message)) {
    return 'You do not have permission to save this resume. Please sign in again and try.';
  }
  if (/failed to fetch|network|fetch/.test(message)) {
    return 'Could not connect right now. Please check your internet connection and try again.';
  }
  if (/bucket|storage/.test(message) && /not found|does not exist/.test(message)) {
    return 'Resume storage is not ready yet. Please contact support.';
  }
  if (/signed in|session|auth/.test(message)) {
    return 'Please sign in again, then upload your resume.';
  }

  return fallback;
}

function getErrorMessage(error, fallback) {
  return toFriendlyResumeError(error, null) || error?.message || fallback;
}

function withCleanupError(message, cleanupError) {
  const detail = getErrorMessage(cleanupError, null);
  return detail ? `${message} Cleanup also failed: ${detail}` : message;
}

export function formatResumeFileSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 KB';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB'];
  let scaled = value / 1024;
  let unitIndex = 0;
  while (scaled >= 1024 && unitIndex < units.length - 1) {
    scaled /= 1024;
    unitIndex += 1;
  }
  return `${scaled.toFixed(1)} ${units[unitIndex]}`;
}

export function sanitizeResumeFileName(fileName) {
  const sanitized = String(fileName || 'resume')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return sanitized || 'resume';
}

export function validateResumeFile(file) {
  const extension = getExtension(file?.name);
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return { ok: false, error: 'Only PDF and DOCX files are supported.' };
  }

  const size = Number(file?.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: 'Resume file is empty.' };
  }
  if (size > MAX_RESUME_BYTES) {
    return { ok: false, error: 'File size must be less than 10MB.' };
  }

  const expectedMimeType = MIME_BY_EXTENSION[extension];
  if (!file?.type || file.type !== expectedMimeType) {
    return { ok: false, error: 'The file type does not match the file extension.' };
  }

  return { ok: true, mimeType: expectedMimeType, size };
}

async function requireSupabase() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured for this workspace.');
  }
  return supabase;
}

export async function getAuthenticatedUserId() {
  const client = await requireSupabase();
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error) throw new Error(error.message);
  if (!user?.id) throw new Error('You must be signed in to manage resumes.');
  return user.id;
}

async function columnExists(columnName) {
  if (!columnName) return false;
  const client = await requireSupabase();
  const { error } = await client.from('resumes').select(columnName).limit(1);
  return !error;
}

async function resolveResumeColumns() {
  const entries = await Promise.all(
    Object.entries(COLUMN_CANDIDATES).map(async ([key, candidates]) => {
      for (const candidate of candidates) {
        if (await columnExists(candidate)) return [key, candidate];
      }
      return [key, null];
    }),
  );

  const columns = Object.fromEntries(entries);
  Object.keys(FALLBACK_COLUMNS).forEach((key) => {
    if (!columns[key]) columns[key] = FALLBACK_COLUMNS[key];
  });
  return columns;
}

function buildSelectColumns(columns) {
  return [...new Set(ROW_COLUMN_KEYS.map((key) => columns[key]).filter(Boolean))].join(',');
}

function buildMetadataPayload(columns, values) {
  const metadata = {
    [columns.id]: values.resumeId,
    [columns.userId]: values.userId,
    [columns.storagePath]: values.storagePath,
    [columns.fileName]: values.fileName,
    [columns.originalFileName]: values.originalFileName,
    [columns.fileSize]: values.fileSizeBytes,
    [columns.mimeType]: values.mimeType,
    [columns.status]: 'uploaded',
    [columns.bucket]: RESUMES_BUCKET,
    [columns.isActive]: true,
    [columns.uploadedAt]: values.uploadedAt,
  };

  return Object.fromEntries(
    Object.entries(metadata).filter(
      ([key, value]) => Boolean(key) && value !== undefined && value !== null,
    ),
  );
}

function normalizeResumeRow(row, columns) {
  const fileSizeBytes = Number(row?.[columns.fileSize]) || 0;
  const isActive = columns.isActive
    ? Boolean(row?.[columns.isActive])
    : ['uploaded', 'parsed'].includes(row?.[columns.status]);
  const rawExtraction = columns.extractedData ? row?.[columns.extractedData] : null;
  const extractedData = rawExtraction ? normalizeResumeExtraction(rawExtraction) : null;

  return {
    id: row?.[columns.id],
    userId: row?.[columns.userId],
    bucket: row?.[columns.bucket] || RESUMES_BUCKET,
    storagePath: row?.[columns.storagePath] || '',
    fileName: row?.[columns.fileName] || '',
    originalFileName: row?.[columns.originalFileName] || row?.[columns.fileName] || '',
    fileSizeBytes,
    fileSize: formatResumeFileSize(fileSizeBytes),
    mimeType: row?.[columns.mimeType] || '',
    status: row?.[columns.status] || 'uploaded',
    parseStatus:
      row?.[columns.parseStatus] || (row?.[columns.status] === 'parsed' ? 'parsed' : 'pending'),
    parsedAt: row?.[columns.parsedAt] || '',
    extractedData,
    parseError: row?.[columns.parseError] || '',
    isActive,
    uploadedAt: row?.[columns.uploadedAt] || '',
    analysisType: extractedData ? 'supabase-storage-groq' : 'supabase-storage',
    isDemoExtraction: false,
  };
}

async function fetchResumeRows({ resumeId = null, userId = null, limit = null } = {}) {
  const client = await requireSupabase();
  const ownerId = userId || (await getAuthenticatedUserId());
  const columns = await resolveResumeColumns();
  const selectColumns = buildSelectColumns(columns);

  let query = client.from('resumes').select(selectColumns).eq(columns.userId, ownerId);
  if (resumeId) query = query.eq(columns.id, resumeId);
  if (columns.uploadedAt || columns.id) {
    query = query.order(columns.uploadedAt || columns.id, { ascending: false });
  }
  if (limit) query = query.limit(limit);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  return { rows: data || [], columns, ownerId };
}

async function getResumeRecord(resumeId) {
  if (!resumeId) throw new Error('A resume ID is required.');
  const { rows, columns, ownerId } = await fetchResumeRows({ resumeId, limit: 1 });
  const row = rows[0];
  if (!row) throw new Error('Resume not found or you do not have access to it.');
  return { row, columns, ownerId };
}

function isUniqueViolation(error) {
  return error?.code === '23505' || /duplicate key|unique constraint/i.test(error?.message || '');
}

function uniqueViolationText(error) {
  return `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
}

export async function uploadResume(file) {
  const client = await requireSupabase();
  const userId = await getAuthenticatedUserId();
  const validation = validateResumeFile(file);
  if (!validation.ok) throw new Error(validation.error);

  const resumeId = createResumeId();
  const fileName = sanitizeResumeFileName(file.name);
  const storagePath = `${userId}/${resumeId}/${fileName}`;
  const uploadedAt = new Date().toISOString();

  const { error: uploadError } = await client.storage
    .from(RESUMES_BUCKET)
    .upload(storagePath, file, {
      contentType: validation.mimeType,
      upsert: false,
      cacheControl: '3600',
    });
  if (uploadError) {
    throw new Error(getErrorMessage(uploadError, 'Unable to upload resume.'));
  }

  const columns = await resolveResumeColumns();
  const payload = buildMetadataPayload(columns, {
    resumeId,
    userId,
    storagePath,
    fileName,
    originalFileName: file.name,
    fileSizeBytes: validation.size,
    mimeType: validation.mimeType,
    uploadedAt,
  });

  const { error: insertError } = await client.from('resumes').insert(payload);
  if (insertError) {
    if (isUniqueViolation(insertError)) {
      const detail = uniqueViolationText(insertError);

      // Rare client-side id collision: retry once with a fresh id.
      if (detail.includes('(id)') || detail.includes('resumes_pkey')) {
        const retryId = createResumeId();
        const retryPath = `${userId}/${retryId}/${fileName}`;
        const { error: retryUploadError } = await client.storage
          .from(RESUMES_BUCKET)
          .upload(retryPath, file, {
            contentType: validation.mimeType,
            upsert: false,
            cacheControl: '3600',
          });
        if (!retryUploadError) {
          const retryPayload = buildMetadataPayload(columns, {
            resumeId: retryId,
            userId,
            storagePath: retryPath,
            fileName,
            originalFileName: file.name,
            fileSizeBytes: validation.size,
            mimeType: validation.mimeType,
            uploadedAt,
          });
          const { error: retryInsertError } = await client.from('resumes').insert(retryPayload);
          if (!retryInsertError) {
            await client.storage.from(RESUMES_BUCKET).remove([storagePath]);
            return {
              id: retryId,
              userId,
              bucket: RESUMES_BUCKET,
              storagePath: retryPath,
              fileName,
              originalFileName: file.name,
              fileSizeBytes: validation.size,
              fileSize: formatResumeFileSize(validation.size),
              mimeType: validation.mimeType,
              status: 'uploaded',
              parseStatus: 'pending',
              parsedAt: '',
              extractedData: null,
              parseError: '',
              isActive: true,
              uploadedAt,
              analysisType: 'supabase-storage',
              isDemoExtraction: false,
            };
          }
          await client.storage.from(RESUMES_BUCKET).remove([retryPath]);
        }
      }

      // Some projects use a one-resume-per-user schema (unique/PK on user_id).
      // Update that existing row so upload still works.
      const { data: updatedRows, error: updateError } = await client
        .from('resumes')
        .update(payload)
        .eq(columns.userId, userId)
        .select(buildSelectColumns(columns))
        .limit(1);
      const updatedRow = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
      if (!updateError && updatedRow) {
        return normalizeResumeRow(updatedRow, columns);
      }
    }

    const { error: cleanupError } = await client.storage.from(RESUMES_BUCKET).remove([storagePath]);
    throw new Error(
      withCleanupError(
        toFriendlyResumeError(
          insertError,
          'Your resume was uploaded, but we could not save its details. Please try again.',
        ),
        cleanupError,
      ),
    );
  }

  return {
    id: resumeId,
    userId,
    bucket: RESUMES_BUCKET,
    storagePath,
    fileName,
    originalFileName: file.name,
    fileSizeBytes: validation.size,
    fileSize: formatResumeFileSize(validation.size),
    mimeType: validation.mimeType,
    status: 'uploaded',
    parseStatus: 'pending',
    parsedAt: '',
    extractedData: null,
    parseError: '',
    isActive: true,
    uploadedAt,
    analysisType: 'supabase-storage',
    isDemoExtraction: false,
  };
}

export async function getUserResumes() {
  const { rows, columns } = await fetchResumeRows();
  return rows.map((row) => normalizeResumeRow(row, columns));
}

export async function getActiveResume() {
  const resumes = await getUserResumes();
  return (
    resumes.find((resume) => resume.isActive) ||
    resumes.find((resume) => resume.status === 'uploaded') ||
    resumes[0] ||
    null
  );
}

export async function getResumeDownloadUrl(resumeId, expiresIn = SIGNED_URL_EXPIRY_SECONDS) {
  const client = await requireSupabase();
  const { row, columns } = await getResumeRecord(resumeId);
  const storagePath = row?.[columns.storagePath];
  if (!storagePath) throw new Error('Resume storage path is missing.');
  const bucket = row?.[columns.bucket] || RESUMES_BUCKET;

  const { data, error } = await client.storage.from(bucket).createSignedUrl(storagePath, expiresIn);
  if (error || !data?.signedUrl) {
    throw new Error(getErrorMessage(error, 'Unable to create a resume download link.'));
  }

  return {
    signedUrl: data.signedUrl,
    expiresIn,
    resume: normalizeResumeRow(row, columns),
  };
}

export async function parseResume(resumeId) {
  if (!resumeId) throw new Error('A resume ID is required.');
  const client = await requireSupabase();
  const { data, error } = await client.functions.invoke('parse-resume', {
    body: { resumeId },
  });
  if (error) throw new Error(getErrorMessage(error, 'Unable to parse this resume.'));
  if (data?.error) throw new Error(data.error);

  return {
    resumeId: data?.resumeId || resumeId,
    parseStatus: data?.parseStatus || 'parsed',
    parsedAt: data?.parsedAt || '',
    extraction: data?.extraction ? normalizeResumeExtraction(data.extraction) : null,
  };
}

export async function deleteResume(resumeId) {
  const client = await requireSupabase();
  const { row, columns, ownerId } = await getResumeRecord(resumeId);
  const storagePath = row?.[columns.storagePath];
  const bucket = row?.[columns.bucket] || RESUMES_BUCKET;

  const { error: storageError } = await client.storage
    .from(bucket)
    .remove([storagePath].filter(Boolean));
  if (storageError) {
    throw new Error(getErrorMessage(storageError, 'Unable to remove the stored resume file.'));
  }

  const { error: databaseError } = await client
    .from('resumes')
    .delete()
    .eq(columns.id, resumeId)
    .eq(columns.userId, ownerId);
  if (databaseError) {
    throw new Error(
      withCleanupError(
        getErrorMessage(databaseError, 'Resume file removed but metadata could not be deleted.'),
        null,
      ),
    );
  }

  return { ok: true, id: resumeId };
}

export async function replaceResume(file, previousResumeId) {
  let uploaded;
  try {
    uploaded = await uploadResume(file);
  } catch (error) {
    throw new Error(
      toFriendlyResumeError(error, 'We could not replace your resume. Please try again.'),
    );
  }

  if (!previousResumeId || uploaded?.id === previousResumeId) return uploaded;

  try {
    const { columns, ownerId } = await getResumeRecord(previousResumeId);
    if (columns.isActive) {
      const client = await requireSupabase();
      const { error } = await client
        .from('resumes')
        .update({ [columns.isActive]: false })
        .eq(columns.id, previousResumeId)
        .eq(columns.userId, ownerId);
      if (error) throw new Error(error.message);
    } else {
      await deleteResume(previousResumeId);
    }
  } catch {
    // The new resume is already saved. Don't show a scary technical error.
    return uploaded;
  }

  return uploaded;
}
