import { mockRoles } from '../../data/roles.js';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.js';

function toText(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function toList(value, limit = 20) {
  if (!Array.isArray(value)) return [];
  return value.map(toText).filter(Boolean).slice(0, limit);
}

function uniqueList(values = [], limit = 20) {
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

function catalogRoles(roles) {
  const source = Array.isArray(roles) && roles.length > 0 ? roles : mockRoles;
  return source.map((role) => ({
    id: toText(role?.id),
    title: toText(role?.title),
    category: toText(role?.category),
    description: toText(role?.description || role?.overview),
    coreSkills: toList(role?.coreSkills, 12),
    relatedSkills: toList(role?.relatedSkills, 12),
  }));
}

export function normalizeRoleMatchInsights(value, roles = mockRoles) {
  const raw = value && typeof value === 'object' ? value : {};
  const allowed = catalogRoles(roles);
  const seen = new Set();
  const matches = [];

  for (const item of Array.isArray(raw.matches) ? raw.matches : []) {
    const roleId = toText(item?.roleId);
    const title = toText(item?.title);
    if (!roleId && !title) continue;
    const canonical =
      allowed.find((role) => role.id === roleId) ||
      allowed.find((role) => Boolean(title) && role.title.toLowerCase() === title.toLowerCase()) ||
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
      reason: toText(item?.reason).slice(0, 500),
      matchedSkills: uniqueList(toList(item?.matchedSkills, 20)),
      missingSkills: uniqueList(toList(item?.missingSkills, 20)),
    });
    if (matches.length >= 5) break;
  }

  matches.sort((a, b) => b.fitScore - a.fitScore);

  const prefs = raw.preferences && typeof raw.preferences === 'object' ? raw.preferences : {};
  const suggestedRoles = toList(prefs.desiredRoles, 20);
  const fallbackRoles = matches.map((match) => match.title);

  return {
    matches,
    preferences: {
      desiredRoles: uniqueList(suggestedRoles.length ? suggestedRoles : fallbackRoles),
      preferredLocations: uniqueList(toList(prefs.preferredLocations, 20)),
      workMode: toText(prefs.workMode).slice(0, 80),
      employmentType: toText(prefs.employmentType).slice(0, 80),
      targetSalaryRange: toText(prefs.targetSalaryRange).slice(0, 120),
    },
    summary: toText(raw.summary).slice(0, 1000),
    matchedAt: toText(raw.matchedAt),
    source: toText(raw.source) || 'groq-structured',
  };
}

function invokeErrorMessage(error) {
  const message = toText(error?.message);
  if (/failed to send a request|functionsfetcherror|fetch failed|network/i.test(message)) {
    return 'Role matching is not available. Deploy the match-roles Edge Function in Supabase, then reload the page.';
  }
  return message || 'Unable to match roles from your resume.';
}

export async function requestRoleMatches(extraction, roles = mockRoles) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured for role matching.');
  }

  const { data, error } = await supabase.functions.invoke('match-roles', {
    body: {
      extraction,
      roles: catalogRoles(roles),
    },
  });

  if (error) throw new Error(invokeErrorMessage(error));
  if (data?.error) throw new Error(toText(data.error));

  return normalizeRoleMatchInsights(data, roles);
}
