import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import pdfParse from 'npm:pdf-parse@1.1.4/lib/pdf-parse.js';
import mammoth from 'npm:mammoth@1.10.0';
import { Buffer } from 'node:buffer';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const USER_ID_CANDIDATES = ['user_id', 'candidate_id', 'owner_id', 'auth_user_id'];
const STORAGE_PATH_CANDIDATES = ['storage_path', 'file_path', 'object_path', 'path'];
const FILE_NAME_CANDIDATES = [
  'original_file_name',
  'original_filename',
  'file_name',
  'filename',
  'name',
];
const MIME_TYPE_CANDIDATES = ['mime_type', 'content_type', 'file_type'];
const BUCKET_CANDIDATES = ['storage_bucket', 'bucket', 'bucket_name'];
const PARSE_STATUS_CANDIDATES = ['parse_status', 'processing_status'];
const PARSED_AT_CANDIDATES = ['parsed_at', 'processed_at'];
const EXTRACTED_DATA_CANDIDATES = ['extracted_data', 'parsed_data'];
const PARSE_ERROR_CANDIDATES = ['parse_error', 'processing_error'];

const RESUME_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'fullName',
    'email',
    'phone',
    'location',
    'headline',
    'summary',
    'skills',
    'experience',
    'education',
    'projects',
    'preferredRoles',
    'preferredLocations',
    'workMode',
    'employmentType',
    'targetSalaryRange',
    'links',
  ],
  properties: {
    fullName: { type: 'string' },
    email: { type: 'string' },
    phone: { type: 'string' },
    location: { type: 'string' },
    headline: { type: 'string' },
    summary: { type: 'string' },
    skills: { type: 'array', items: { type: 'string' } },
    experience: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['company', 'role', 'location', 'startDate', 'endDate', 'current', 'description'],
        properties: {
          company: { type: 'string' },
          role: { type: 'string' },
          location: { type: 'string' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          current: { type: 'boolean' },
          description: { type: 'string' },
        },
      },
    },
    education: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['institution', 'degree', 'field', 'startYear', 'endYear', 'score'],
        properties: {
          institution: { type: 'string' },
          degree: { type: 'string' },
          field: { type: 'string' },
          startYear: { type: 'string' },
          endYear: { type: 'string' },
          score: { type: 'string' },
        },
      },
    },
    projects: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'description', 'technologies', 'url'],
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          technologies: { type: 'string' },
          url: { type: 'string' },
        },
      },
    },
    preferredRoles: { type: 'array', items: { type: 'string' } },
    preferredLocations: { type: 'array', items: { type: 'string' } },
    workMode: { type: 'string' },
    employmentType: { type: 'string' },
    targetSalaryRange: { type: 'string' },
    links: {
      type: 'object',
      additionalProperties: false,
      required: ['portfolio', 'linkedin', 'github'],
      properties: {
        portfolio: { type: 'string' },
        linkedin: { type: 'string' },
        github: { type: 'string' },
      },
    },
  },
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function asList(value, limit) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim()).slice(0, limit);
}

function pickColumn(row, candidates) {
  return (
    candidates.find((candidate) => Object.prototype.hasOwnProperty.call(row || {}, candidate)) ||
    null
  );
}

function keyFromMap(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const value = Object.values(parsed)[0];
      return typeof value === 'string' && value ? value : null;
    }
  } catch {
    return null;
  }
  return null;
}

function getEnv(names) {
  for (const name of names) {
    const direct = Deno.env.get(name);
    if (direct) return direct;
  }
  return null;
}

function getSupabaseCredentials() {
  const url = getEnv(['SUPABASE_URL', 'URL']);
  const serviceRoleKey =
    getEnv(['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY']) ||
    keyFromMap(Deno.env.get('SUPABASE_SECRET_KEYS'));
  const publishableKey =
    getEnv(['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY']) ||
    keyFromMap(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')) ||
    serviceRoleKey;
  return { url, serviceRoleKey, publishableKey };
}

function normalizeExtraction(value) {
  const source = value && typeof value === 'object' ? value : {};
  const links = source.links && typeof source.links === 'object' ? source.links : {};
  return {
    fullName: asText(source.fullName),
    email: asText(source.email),
    phone: asText(source.phone),
    location: asText(source.location),
    headline: asText(source.headline),
    summary: asText(source.summary),
    skills: asList(source.skills, 80),
    experience: Array.isArray(source.experience)
      ? source.experience.slice(0, 40).map((item) => ({
          company: asText(item?.company),
          role: asText(item?.role),
          location: asText(item?.location),
          startDate: asText(item?.startDate),
          endDate: asText(item?.endDate),
          current: item?.current === true,
          description: asText(item?.description).slice(0, 2000),
        }))
      : [],
    education: Array.isArray(source.education)
      ? source.education.slice(0, 30).map((item) => ({
          institution: asText(item?.institution),
          degree: asText(item?.degree),
          field: asText(item?.field),
          startYear: asText(item?.startYear),
          endYear: asText(item?.endYear),
          score: asText(item?.score),
        }))
      : [],
    projects: Array.isArray(source.projects)
      ? source.projects.slice(0, 30).map((item) => ({
          name: asText(item?.name),
          description: asText(item?.description).slice(0, 2000),
          technologies: asText(item?.technologies),
          url: asText(item?.url),
        }))
      : [],
    preferredRoles: asList(source.preferredRoles, 20),
    preferredLocations: asList(source.preferredLocations, 20),
    workMode: asText(source.workMode),
    employmentType: asText(source.employmentType),
    targetSalaryRange: asText(source.targetSalaryRange),
    links: {
      portfolio: asText(links.portfolio),
      linkedin: asText(links.linkedin),
      github: asText(links.github),
    },
  };
}

function responseText(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return asText(content);
  if (Array.isArray(content)) {
    const part = content.find((item) => typeof item?.text === 'string' && item.text);
    if (part) return asText(part.text);
  }
  return '';
}

function decodePdfString(value) {
  return asText(value)
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\([()\\])/g, '$1');
}

function decodePdfHex(value) {
  const hex = asText(value).replace(/\s+/g, '');
  if (!hex || hex.length % 2 !== 0) return '';
  let decoded = '';
  for (let index = 0; index < hex.length; index += 2) {
    decoded += String.fromCharCode(Number.parseInt(hex.slice(index, index + 2), 16));
  }
  return asText(decoded);
}

function extractPdfUris(buffer) {
  const raw = buffer.toString('latin1');
  const found = new Set();
  const addUri = (value) => {
    const uri = asText(value);
    if (/^https?:\/\//i.test(uri)) found.add(uri);
  };

  for (const match of raw.matchAll(/\/URI\s*\(([^)]+)\)/g)) {
    addUri(decodePdfString(match[1]));
  }
  for (const match of raw.matchAll(/\/URI\s*<([0-9a-fA-F\s]+)>/g)) {
    addUri(decodePdfHex(match[1]));
  }

  return Array.from(found).slice(0, 20);
}

function fillLinksFromUris(extraction, uris) {
  const links = extraction?.links && typeof extraction.links === 'object' ? { ...extraction.links } : {};
  for (const uri of Array.isArray(uris) ? uris : []) {
    const lower = uri.toLowerCase();
    if (!links.github && lower.includes('github')) links.github = uri;
    else if (!links.linkedin && lower.includes('linkedin')) links.linkedin = uri;
    else if (!links.portfolio) links.portfolio = uri;
  }
  return { ...extraction, links };
}

async function extractText(mimeType, fileName, buffer) {
  const mime = asText(mimeType).toLowerCase();
  const name = asText(fileName).toLowerCase();

  if (mime.includes('pdf') || name.endsWith('.pdf')) {
    const result = await pdfParse(buffer);
    return asText(result?.text);
  }

  if (mime.includes('wordprocessingml.document') || name.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ buffer });
    return asText(result?.value);
  }

  throw new Error('Only PDF and DOCX resumes can be parsed.');
}

async function requestExtraction(resumeText, linkUris = []) {
  const apiKey = Deno.env.get('GROQ_API_KEY');
  if (!apiKey) {
    throw new Error('Resume parsing is not configured. Add the GROQ_API_KEY Supabase secret.');
  }

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: Deno.env.get('GROQ_MODEL') || 'openai/gpt-oss-20b',
      max_completion_tokens: 4096,
      messages: [
        {
          role: 'system',
          content:
            'Extract only information explicitly present in the resume. Do not infer, embellish, or guess. Use an empty string or empty arrays when information is absent. Preserve dates and organization names as written. Detected PDF hyperlink targets count as explicit resume information; use them for links even when only an icon is visible.',
        },
        {
          role: 'user',
          content: `Resume text:\n${resumeText.slice(0, 24000)}${
            linkUris.length
              ? `\n\nDetected hyperlink targets:\n${linkUris.map((uri) => `- ${uri}`).join('\n')}`
              : ''
          }`,
        },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'resume_profile',
          strict: true,
          schema: RESUME_SCHEMA,
        },
      },
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(asText(payload?.error?.message) || 'Structured extraction failed.');
  }

  const text = responseText(payload);
  if (!text) throw new Error('Structured extraction returned no text.');

  try {
    return normalizeExtraction(JSON.parse(text));
  } catch {
    throw new Error('Structured extraction returned invalid JSON.');
  }
}

async function markFailed(admin, row, message) {
  if (!admin) return;
  const update = {};
  const statusColumn = pickColumn(row, PARSE_STATUS_CANDIDATES);
  const errorColumn = pickColumn(row, PARSE_ERROR_CANDIDATES);
  if (statusColumn) update[statusColumn] = 'failed';
  if (errorColumn) update[errorColumn] = message.slice(0, 1000);
  if (!Object.keys(update).length || !row?.id) return;
  await admin.from('resumes').update(update).eq('id', row.id);
}

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return jsonResponse({ ok: true });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

    let row = null;
    try {
      const authHeader = asText(req.headers.get('Authorization'));
      const accessToken = authHeader.replace(/^Bearer\s+/i, '');
      if (!accessToken) return jsonResponse({ error: 'A signed-in session is required.' }, 401);

      const { url, serviceRoleKey, publishableKey } = getSupabaseCredentials();
      if (!url || !serviceRoleKey) {
        return jsonResponse({ error: 'Server credentials are not configured.' }, 500);
      }

      const body = await req.json().catch(() => ({}));
      const resumeId = asText(body?.resumeId);
      if (!resumeId) return jsonResponse({ error: 'A resumeId is required.' }, 400);

      const userClient = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });
      const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
      if (userError || !userData?.user?.id) {
        return jsonResponse({ error: 'The session is invalid or has expired.' }, 401);
      }

      const admin = createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: resumeRow, error: resumeError } = await admin
        .from('resumes')
        .select('*')
        .eq('id', resumeId)
        .maybeSingle();
      if (resumeError) throw new Error(resumeError.message);
      if (!resumeRow) return jsonResponse({ error: 'Resume not found.' }, 404);

      row = resumeRow;
      const ownerColumn = pickColumn(row, USER_ID_CANDIDATES);
      if (!ownerColumn || asText(row[ownerColumn]) !== userData.user.id) {
        return jsonResponse({ error: 'You do not have access to this resume.' }, 403);
      }

      const pathColumn = pickColumn(row, STORAGE_PATH_CANDIDATES);
      const mimeColumn = pickColumn(row, MIME_TYPE_CANDIDATES);
      const nameColumn = pickColumn(row, FILE_NAME_CANDIDATES);
      const bucketColumn = pickColumn(row, BUCKET_CANDIDATES);
      const statusColumn = pickColumn(row, PARSE_STATUS_CANDIDATES);
      const parsedAtColumn = pickColumn(row, PARSED_AT_CANDIDATES);
      const extractedDataColumn = pickColumn(row, EXTRACTED_DATA_CANDIDATES);
      const errorColumn = pickColumn(row, PARSE_ERROR_CANDIDATES);

      if (!pathColumn || !asText(row[pathColumn])) {
        throw new Error('Resume storage path is missing.');
      }
      if (!statusColumn || !parsedAtColumn || !extractedDataColumn) {
        throw new Error('Resume parsing columns are missing. Run the resume parsing migration.');
      }

      const processingUpdate = { [statusColumn]: 'processing' };
      if (errorColumn) processingUpdate[errorColumn] = null;
      const { error: processingError } = await admin
        .from('resumes')
        .update(processingUpdate)
        .eq('id', resumeId);
      if (processingError) throw new Error(processingError.message);

      const bucket = asText(row[bucketColumn]) || 'resumes';
      const { data: storedFile, error: downloadError } = await admin.storage
        .from(bucket)
        .download(asText(row[pathColumn]));
      if (downloadError || !storedFile) {
        throw new Error(asText(downloadError?.message) || 'Unable to download the stored resume.');
      }

      const buffer = Buffer.from(await storedFile.arrayBuffer());
      const resumeText = await extractText(row[mimeColumn], row[nameColumn], buffer);
      const linkUris = extractPdfUris(buffer);
      if (!resumeText && linkUris.length === 0) {
        throw new Error('No readable text was found in this resume.');
      }
      if (resumeText.length < 40 && linkUris.length === 0) {
        throw new Error('The resume text is too short to parse reliably.');
      }

      const extraction = fillLinksFromUris(await requestExtraction(resumeText, linkUris), linkUris);
      const parsedAt = new Date().toISOString();
      const finishedUpdate = {
        [statusColumn]: 'parsed',
        [parsedAtColumn]: parsedAt,
        [extractedDataColumn]: {
          ...extraction,
          extractionMode: 'groq-structured',
          extractedAt: parsedAt,
          sourceResumeId: resumeId,
        },
      };
      if (errorColumn) finishedUpdate[errorColumn] = null;

      const { error: finishedError } = await admin
        .from('resumes')
        .update(finishedUpdate)
        .eq('id', resumeId);
      if (finishedError) throw new Error(finishedError.message);

      return jsonResponse({
        resumeId,
        parseStatus: 'parsed',
        parsedAt,
        extraction: finishedUpdate[extractedDataColumn],
      });
    } catch (error) {
      const message = asText(error?.message) || 'Unable to parse this resume.';
      if (row) await markFailed(adminFromScope(), row, message);
      return jsonResponse({ error: message }, 500);
    }
  },
};

function adminFromScope() {
  const { url, serviceRoleKey } = getSupabaseCredentials();
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
