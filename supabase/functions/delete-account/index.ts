import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

function getEnv(names) {
  for (const name of names) {
    const direct = Deno.env.get(name);
    if (direct) return direct;
  }
  return null;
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

async function listBucketPaths(admin, bucket, prefix) {
  const paths = [];
  const folders = [prefix.replace(/\/$/, '')].filter(Boolean);

  while (folders.length > 0) {
    const folder = folders.pop();
    let offset = 0;

    while (true) {
      const { data, error } = await admin.storage
        .from(bucket)
        .list(folder, { limit: 200, offset });
      if (error) return paths;
      if (!data || data.length === 0) break;

      for (const item of data) {
        const name = asText(item?.name);
        if (!name || name === '.' || name === '..') continue;
        const path = folder ? `${folder}/${name}` : name;
        if (item?.id) paths.push(path);
        else folders.push(path);
      }

      offset += data.length;
      if (data.length < 200) break;
    }
  }

  return [...new Set(paths)];
}

async function deleteRows(admin, table, column, value) {
  const { error } = await admin.from(table).delete().eq(column, value);
  if (!error) return;

  const message = asText(error.message);
  if (
    /does not exist|not found|invalid table|42703|42P01|PGRST204|PGRST205/i.test(message)
  ) {
    return;
  }
  throw new Error(message || `Unable to delete rows from ${table}.`);
}

async function removeStoredFiles(admin, pathsByBucket) {
  for (const [bucket, paths] of pathsByBucket.entries()) {
    const uniquePaths = [...new Set(paths)].filter(Boolean);
    for (let index = 0; index < uniquePaths.length; index += 100) {
      const batch = uniquePaths.slice(index, index + 100);
      const { error } = await admin.storage.from(bucket).remove(batch);
      if (error) {
        const message = asText(error.message);
        if (!/not found|does not exist|404/i.test(message)) {
          throw new Error(message || `Unable to delete files from ${bucket}.`);
        }
      }
    }
  }
}

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return jsonResponse({ ok: true });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

    try {
      const authHeader = asText(req.headers.get('Authorization'));
      const accessToken = authHeader.replace(/^Bearer\s+/i, '');
      if (!accessToken) return jsonResponse({ error: 'A signed-in session is required.' }, 401);

      const { url, serviceRoleKey, publishableKey } = getSupabaseCredentials();
      if (!url || !serviceRoleKey) {
        return jsonResponse({ error: 'Server credentials are not configured.' }, 500);
      }

      const userClient = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });
      const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
      if (userError || !userData?.user?.id) {
        return jsonResponse({ error: 'The session is invalid or has expired.' }, 401);
      }

      const userId = userData.user.id;
      const admin = createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const pathsByBucket = new Map();
      const addPath = (bucket, path) => {
        const normalizedBucket = asText(bucket) || 'resumes';
        const normalizedPath = asText(path);
        if (!normalizedPath) return;
        if (!pathsByBucket.has(normalizedBucket)) pathsByBucket.set(normalizedBucket, []);
        pathsByBucket.get(normalizedBucket).push(normalizedPath);
      };

      const { data: resumeRows, error: resumeFetchError } = await admin
        .from('resumes')
        .select('storage_path, storage_bucket')
        .eq('user_id', userId);
      if (!resumeFetchError) {
        for (const row of resumeRows || []) {
          addPath(row?.storage_bucket, row?.storage_path);
        }
      }
      for (const path of await listBucketPaths(admin, 'resumes', userId)) {
        addPath('resumes', path);
      }

      await removeStoredFiles(admin, pathsByBucket);

      await deleteRows(admin, 'resumes', 'user_id', userId);
      await deleteRows(admin, 'user_preferences', 'user_id', userId);
      await deleteRows(admin, 'applications', 'candidate_id', userId);
      await deleteRows(admin, 'saved_jobs', 'user_id', userId);
      await deleteRows(admin, 'profiles', 'id', userId);

      const { error: deleteUserError } = await admin.auth.admin.deleteUser(userId);
      if (deleteUserError) {
        throw new Error(deleteUserError.message || 'Unable to delete the account.');
      }

      return jsonResponse({ ok: true });
    } catch (error) {
      const message = asText(error?.message) || 'Unable to delete this profile.';
      return jsonResponse({ error: message }, 500);
    }
  },
};
