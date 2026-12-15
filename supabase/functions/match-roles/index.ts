const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['matches', 'preferences', 'summary'],
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['roleId', 'title', 'fitScore', 'reason', 'matchedSkills', 'missingSkills'],
        properties: {
          roleId: { type: 'string' },
          title: { type: 'string' },
          fitScore: { type: 'number' },
          reason: { type: 'string' },
          matchedSkills: { type: 'array', items: { type: 'string' } },
          missingSkills: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    preferences: {
      type: 'object',
      additionalProperties: false,
      required: [
        'desiredRoles',
        'preferredLocations',
        'workMode',
        'employmentType',
        'targetSalaryRange',
      ],
      properties: {
        desiredRoles: { type: 'array', items: { type: 'string' } },
        preferredLocations: { type: 'array', items: { type: 'string' } },
        workMode: { type: 'string' },
        employmentType: { type: 'string' },
        targetSalaryRange: { type: 'string' },
      },
    },
    summary: { type: 'string' },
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

function asList(value, limit = 20) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim())
    .slice(0, limit);
}

function uniqueList(values, limit = 20) {
  const seen = new Set();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}

function clampScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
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

function publicRole(role) {
  return {
    id: asText(role?.id),
    title: asText(role?.title),
    category: asText(role?.category),
    overview: asText(role?.overview || role?.description).slice(0, 500),
    coreSkills: asList(role?.coreSkills, 12),
    relatedSkills: asList(role?.relatedSkills, 12),
  };
}

function publicProfile(extraction) {
  const source = extraction && typeof extraction === 'object' ? extraction : {};
  return {
    fullName: asText(source.fullName),
    headline: asText(source.headline),
    summary: asText(source.summary).slice(0, 1500),
    location: asText(source.location),
    skills: asList(source.skills, 80),
    experience: Array.isArray(source.experience)
      ? source.experience.slice(0, 25).map((item) => ({
          role: asText(item?.role),
          company: asText(item?.company),
          description: asText(item?.description).slice(0, 600),
        }))
      : [],
    education: Array.isArray(source.education)
      ? source.education.slice(0, 15).map((item) => ({
          degree: asText(item?.degree),
          field: asText(item?.field),
          institution: asText(item?.institution),
        }))
      : [],
    projects: Array.isArray(source.projects)
      ? source.projects.slice(0, 15).map((item) => ({
          name: asText(item?.name),
          description: asText(item?.description).slice(0, 600),
          technologies: asText(item?.technologies),
        }))
      : [],
    preferredRoles: asList(source.preferredRoles, 20),
    preferredLocations: asList(source.preferredLocations, 20),
    workMode: asText(source.workMode),
    employmentType: asText(source.employmentType),
    targetSalaryRange: asText(source.targetSalaryRange),
  };
}

function normalizeInsights(value, roles) {
  const raw = value && typeof value === 'object' ? value : {};
  const allowedRoles = Array.isArray(roles) ? roles : [];
  const seen = new Set();
  const matches = [];

  for (const item of Array.isArray(raw.matches) ? raw.matches : []) {
    const roleId = asText(item?.roleId);
    const title = asText(item?.title);
    if (!roleId && !title) continue;
    const canonical =
      allowedRoles.find((role) => role.id === roleId) ||
      allowedRoles.find(
        (role) => role.title.toLowerCase() === title.toLowerCase() && Boolean(title),
      ) ||
      null;
    if (!canonical) continue;
    const resolvedId = canonical.id;
    const resolvedTitle = canonical.title;
    if (seen.has(resolvedId)) continue;
    seen.add(resolvedId);

    matches.push({
      roleId: resolvedId,
      title: resolvedTitle,
      category: canonical?.category || '',
      fitScore: clampScore(item?.fitScore),
      reason: asText(item?.reason).slice(0, 500),
      matchedSkills: uniqueList(asList(item?.matchedSkills, 20), 20),
      missingSkills: uniqueList(asList(item?.missingSkills, 20), 20),
    });
    if (matches.length >= 5) break;
  }

  matches.sort((a, b) => b.fitScore - a.fitScore);

  const prefs = raw.preferences && typeof raw.preferences === 'object' ? raw.preferences : {};
  return {
    matches,
    preferences: {
      desiredRoles: uniqueList(
        asList(prefs.desiredRoles, 20).length
          ? asList(prefs.desiredRoles, 20)
          : matches.map((match) => match.title),
        20,
      ),
      preferredLocations: uniqueList(asList(prefs.preferredLocations, 20), 20),
      workMode: asText(prefs.workMode).slice(0, 80),
      employmentType: asText(prefs.employmentType).slice(0, 80),
      targetSalaryRange: asText(prefs.targetSalaryRange).slice(0, 120),
    },
    summary: asText(raw.summary).slice(0, 1000),
  };
}

async function requestInsights(profile, roles) {
  const apiKey = Deno.env.get('GROQ_API_KEY');
  if (!apiKey) {
    throw new Error('Role matching is not configured. Add the GROQ_API_KEY Supabase secret.');
  }

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: Deno.env.get('GROQ_MODEL') || 'openai/gpt-oss-20b',
      max_completion_tokens: 2048,
      messages: [
        {
          role: 'system',
          content:
            'You recommend career roles from a fixed catalogue using only evidence in the supplied profile. You may judge which role fits best, but never invent skills, experience, locations, salary, or preferences. Use the exact roleId and title from the catalogue. Return at most 3 roles ordered by fit, with fitScore from 0 to 100. Keep each reason to one short sentence.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            profile,
            roles: roles.map(publicRole),
          }).slice(0, 30000),
        },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'role_match_insights',
          strict: true,
          schema: MATCH_SCHEMA,
        },
      },
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(asText(payload?.error?.message) || 'Role matching request failed.');
  }

  const text = responseText(payload);
  if (!text) throw new Error('Role matching returned no text.');

  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Role matching returned invalid JSON.');
  }
}

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return jsonResponse({ ok: true });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

    try {
      const authHeader = asText(req.headers.get('Authorization'));
      if (!authHeader) return jsonResponse({ error: 'A signed-in session is required.' }, 401);

      const body = await req.json().catch(() => ({}));
      const roles = Array.isArray(body?.roles) ? body.roles : [];
      if (roles.length === 0) return jsonResponse({ error: 'No roles were supplied.' }, 400);

      const profile = publicProfile(body?.extraction || body?.profile);
      const raw = await requestInsights(profile, roles);
      const insights = normalizeInsights(raw, roles);

      return jsonResponse({
        ...insights,
        matchedAt: new Date().toISOString(),
        source: 'groq-structured',
      });
    } catch (error) {
      return jsonResponse(
        { error: asText(error?.message) || 'Unable to match roles from this profile.' },
        500,
      );
    }
  },
};
