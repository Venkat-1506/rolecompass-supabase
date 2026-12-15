export const EMPTY_RESUME_EXTRACTION = Object.freeze({
  fullName: '',
  email: '',
  phone: '',
  location: '',
  headline: '',
  summary: '',
  skills: [],
  experience: [],
  education: [],
  projects: [],
  preferredRoles: [],
  preferredLocations: [],
  workMode: '',
  employmentType: '',
  targetSalaryRange: '',
  links: { portfolio: '', linkedin: '', github: '' },
  extractionMode: '',
  extractedAt: '',
  sourceResumeId: '',
});

function toText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function toList(value, limit = 50) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => toText(item) || toText(item?.name) || toText(item?.value))
    .filter(Boolean)
    .slice(0, limit);
}

function uniqueStrings(values) {
  const seen = new Set();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseJson(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function itemId(prefix, index) {
  return `${prefix}-extracted-${index + 1}`;
}

export function normalizeResumeExtraction(input) {
  const raw = parseJson(input);
  const source = raw && typeof raw === 'object' ? raw : {};
  const personal = source.personal && typeof source.personal === 'object' ? source.personal : {};
  const links = source.links && typeof source.links === 'object' ? source.links : {};

  const experience = Array.isArray(source.experience)
    ? source.experience.slice(0, 40).map((item, index) => {
        const entry = item && typeof item === 'object' ? item : {};
        const endDate = toText(entry.endDate);
        return {
          id: toText(entry.id) || itemId('exp', index),
          company: toText(entry.company),
          role: toText(entry.role || entry.title),
          location: toText(entry.location),
          startDate: toText(entry.startDate),
          endDate,
          current: entry.current === true || /present|current|ongoing/i.test(endDate),
          description: toText(entry.description),
        };
      })
    : [];

  const education = Array.isArray(source.education)
    ? source.education.slice(0, 30).map((item, index) => {
        const entry = item && typeof item === 'object' ? item : {};
        return {
          id: toText(entry.id) || itemId('edu', index),
          institution: toText(entry.institution || entry.school),
          degree: toText(entry.degree),
          field: toText(entry.field || entry.fieldOfStudy),
          startYear: toText(entry.startYear),
          endYear: toText(entry.endYear),
          score: toText(entry.score),
        };
      })
    : [];

  const projects = Array.isArray(source.projects)
    ? source.projects.slice(0, 30).map((item, index) => {
        const entry = item && typeof item === 'object' ? item : {};
        return {
          id: toText(entry.id) || itemId('proj', index),
          name: toText(entry.name || entry.title),
          description: toText(entry.description),
          technologies: toText(entry.technologies || entry.techStack),
          url: toText(entry.url || entry.link),
        };
      })
    : [];

  return {
    fullName: toText(source.fullName || personal.fullName),
    email: toText(source.email || personal.email),
    phone: toText(source.phone || personal.phone),
    location: toText(source.location || personal.location),
    headline: toText(source.headline || personal.headline || personal.title),
    summary: toText(source.summary),
    skills: uniqueStrings(toList(source.skills, 80)),
    experience,
    education,
    projects,
    preferredRoles: uniqueStrings(
      toList(source.preferredRoles || source.desiredRoles || source.targetRoles, 20),
    ),
    preferredLocations: uniqueStrings(
      toList(source.preferredLocations || source.workLocations, 20),
    ),
    workMode: toText(source.workMode),
    employmentType: toText(source.employmentType),
    targetSalaryRange: toText(source.targetSalaryRange),
    links: {
      portfolio: toText(links.portfolio || links.website),
      linkedin: toText(links.linkedin || links.linkedIn),
      github: toText(links.github),
    },
    extractionMode: toText(source.extractionMode) || 'groq-structured',
    extractedAt: toText(source.extractedAt),
    sourceResumeId: toText(source.sourceResumeId),
  };
}

export function hasResumeExtraction(value) {
  const extraction = normalizeResumeExtraction(value);
  return Boolean(
    extraction.fullName ||
    extraction.email ||
    extraction.headline ||
    extraction.summary ||
    extraction.skills.length ||
    extraction.experience.length ||
    extraction.education.length ||
    extraction.projects.length,
  );
}

export function summarizeResumeExtraction(value) {
  const extraction = normalizeResumeExtraction(value);
  return {
    fullName: extraction.fullName,
    headline: extraction.headline,
    skills: extraction.skills.length,
    experience: extraction.experience.length,
    education: extraction.education.length,
    projects: extraction.projects.length,
  };
}

function fillText(current, next) {
  return toText(current) || toText(next);
}

function isPlaceholderText(value) {
  const text = toText(value);
  if (!text) return true;
  return /^(fresher|student|candidate|engineer|developer)?\s*candidate$/i.test(text);
}

function fillList(current, next) {
  return Array.isArray(current) && current.length > 0 ? current : next;
}

function mergeItems(existingItems, extractedItems, matchKeys) {
  const result = Array.isArray(existingItems) ? [...existingItems] : [];
  extractedItems.forEach((item) => {
    const duplicate = result.some((existing) =>
      matchKeys.some((key) => {
        const currentValue = toText(existing?.[key]).toLowerCase();
        const nextValue = toText(item[key]).toLowerCase();
        return Boolean(currentValue && nextValue && currentValue === nextValue);
      }),
    );
    if (!duplicate) result.push(item);
  });
  return result;
}

export function buildProfileFromExtraction(value, profile = {}) {
  const extraction = normalizeResumeExtraction(value);
  const existing = profile && typeof profile === 'object' ? profile : {};
  const personal =
    existing.personal && typeof existing.personal === 'object' ? existing.personal : {};
  const preferences =
    existing.preferences && typeof existing.preferences === 'object' ? existing.preferences : {};
  const links = existing.links && typeof existing.links === 'object' ? existing.links : {};

  const nextPersonal = { ...personal };
  // Autogenerated defaults such as "Fresher Candidate" are placeholders, not user data.
  if (isPlaceholderText(nextPersonal.headline)) nextPersonal.headline = '';
  if (isPlaceholderText(nextPersonal.title)) nextPersonal.title = '';
  [
    ['fullName', extraction.fullName],
    ['email', extraction.email],
    ['phone', extraction.phone],
    ['location', extraction.location],
    ['headline', extraction.headline || extraction.summary],
    // The profile editor reads these two fields, so mirror the extracted text there too.
    ['title', extraction.headline],
    ['bio', extraction.summary],
  ].forEach(([key, extractedValue]) => {
    const filled = fillText(nextPersonal[key], extractedValue);
    if (filled) nextPersonal[key] = filled;
  });

  const nextPreferences = { ...preferences };
  const preferredRoles = fillList(preferences.preferredRoles, extraction.preferredRoles);
  const preferredLocations = fillList(
    preferences.preferredLocations,
    extraction.preferredLocations,
  );
  nextPreferences.preferredRoles = preferredRoles;
  nextPreferences.desiredRoles = fillList(preferences.desiredRoles, extraction.preferredRoles);
  nextPreferences.preferredLocations = preferredLocations;
  nextPreferences.workMode = fillText(preferences.workMode, extraction.workMode);
  nextPreferences.workModes = uniqueStrings([
    ...(Array.isArray(preferences.workModes) ? preferences.workModes : []),
    ...(extraction.workMode ? [extraction.workMode] : []),
  ]);
  nextPreferences.employmentType = fillText(preferences.employmentType, extraction.employmentType);
  nextPreferences.targetSalaryRange = fillText(
    preferences.targetSalaryRange,
    extraction.targetSalaryRange,
  );

  const nextLinks = { ...links };
  Object.entries(extraction.links).forEach(([key, extractedValue]) => {
    const filled = fillText(nextLinks[key], extractedValue);
    if (filled) nextLinks[key] = filled;
  });
  // Supabase contact sync reads these personal fields, so mirror extracted links there.
  [
    ['githubUrl', extraction.links.github],
    ['linkedinUrl', extraction.links.linkedin],
    ['portfolioUrl', extraction.links.portfolio],
  ].forEach(([key, extractedValue]) => {
    if (extractedValue && !toText(nextPersonal[key])) nextPersonal[key] = extractedValue;
  });

  return {
    personal: nextPersonal,
    skills: uniqueStrings([
      ...(Array.isArray(existing.skills) ? existing.skills : []),
      ...extraction.skills,
    ]),
    experience: mergeItems(existing.experience, extraction.experience, ['company', 'role']),
    education: mergeItems(existing.education, extraction.education, ['institution', 'degree']),
    projects: mergeItems(existing.projects, extraction.projects, ['name']),
    preferences: nextPreferences,
    links: nextLinks,
  };
}
