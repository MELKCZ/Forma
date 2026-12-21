import {
  base64ToBytes,
  hashPassword,
  randomId,
  sha256Hex,
  signJwt,
  signMediaToken,
  verifyJwt,
  verifyMediaToken,
  verifyPassword,
} from './crypto';
import type {
  AuthUser,
  Env,
  JournalEntryRow,
  MediaRow,
  PublicProfileRow,
  WorkoutRow,
} from './types';

const R2_FREE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024;
const R2_SAFETY_CAP_BYTES = Math.floor(9.5 * 1024 * 1024 * 1024);
const MAX_UPLOAD_PHOTO_BYTES = 4 * 1024 * 1024;
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const ACCESS_TTL_SEC = 3600;
const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function errRes(message: string, status = 400, code?: string): Response {
  return json({ error: message, message, ...(code ? { code } : {}) }, status);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function htmlRes(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJson<T>(req: Request): Promise<T> {
  const txt = await req.text();
  if (!txt.trim()) return {} as T;
  return JSON.parse(txt) as T;
}

function sanitizeHandle(raw: string, seed?: string): string {
  const clean = (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
  if (HANDLE_RE.test(clean)) return clean;
  if (seed) {
    const s = seed
      .split('@')[0]
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 18);
    const candidate = s.length >= 3 ? s : `${s || 'atlet'}_cz`;
    if (HANDLE_RE.test(candidate)) return candidate;
  }
  return `atlet_${randomId(4).toLowerCase().replace(/[^a-z0-9]/g, 'x').slice(0, 6)}`;
}

async function issueSession(env: Env, user: AuthUser) {
  const accessToken = await signJwt(
    { sub: user.id, email: user.email, provider: user.provider },
    env.JWT_SECRET,
    ACCESS_TTL_SEC,
  );
  const refreshToken = randomId(32);
  const refreshHash = await sha256Hex(refreshToken);
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO sessions (id, user_id, refresh_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), user.id, refreshHash, now + SESSION_TTL_MS, now)
    .run();

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: ACCESS_TTL_SEC,
    user: { id: user.id, email: user.email, provider: user.provider },
  };
}

async function getAuthUser(req: Request, env: Env): Promise<AuthUser | null> {
  const header = req.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return null;
  const tok = header.slice(7).trim();
  if (!tok) return null;
  const payload = await verifyJwt(tok, env.JWT_SECRET);
  if (!payload) return null;
  return {
    id: payload.sub,
    email: payload.email,
    provider: payload.provider === 'google' ? 'google' : 'email',
  };
}

async function ensureDefaultProfile(env: Env, userId: string, email: string): Promise<void> {
  const existing = await env.DB.prepare('SELECT id FROM public_profiles WHERE id = ?')
    .bind(userId)
    .first<{ id: string }>();
  if (existing) return;

  const baseHandle = sanitizeHandle('', email);
  const displayName = (email.split('@')[0] || 'Atlet').slice(0, 48);
  const nowIso = new Date().toISOString();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate =
      attempt === 0
        ? baseHandle
        : `${baseHandle.slice(0, 19)}_${randomId(3).toLowerCase().replace(/[^a-z0-9]/g, 'a').slice(0, 4)}`;
    try {
      await env.DB.prepare(
        'INSERT INTO public_profiles (id, handle, display_name, bio, avatar_style, level, rarity_summary, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
        .bind(userId, candidate, displayName, '', 'ice', 1, '{}', nowIso)
        .run();
      return;
    } catch {
      // retry unique handle collision
    }
  }
}

async function areFriends(env: Env, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const row = await env.DB.prepare(
    `SELECT id FROM friendships
     WHERE status = 'accepted'
       AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
     LIMIT 1`,
  )
    .bind(a, b, b, a)
    .first<{ id: string }>();
  return Boolean(row);
}

function serializeProfile(row: PublicProfileRow) {
  let rarity: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.rarity_summary || '{}');
    if (parsed && typeof parsed === 'object') rarity = parsed as Record<string, unknown>;
  } catch {
    rarity = {};
  }
  return {
    id: row.id,
    handle: row.handle,
    display_name: row.display_name,
    bio: row.bio,
    avatar_style: row.avatar_style,
    avatar_url: row.avatar_url ?? undefined,
    level: row.level,
    rarity_summary: rarity,
    updated_at: row.updated_at,
  };
}

function serializeWorkout(row: WorkoutRow) {
  let moves: string[] = [];
  try {
    const parsed = JSON.parse(row.moves_json || '[]');
    if (Array.isArray(parsed)) moves = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    moves = [];
  }
  return {
    id: row.id,
    author_id: row.author_id,
    title: row.title,
    day: row.day,
    duration_min: row.duration_min ?? undefined,
    volume_kg: row.volume_kg,
    sets_count: row.sets_count,
    category: row.category ?? undefined,
    difficulty: row.difficulty ?? undefined,
    difficulty_num: row.difficulty_num ?? undefined,
    public_text: row.public_text ?? undefined,
    moves_json: moves,
    photo_url: row.photo_url ?? undefined,
    visibility: row.visibility,
    created_at: row.created_at,
  };
}

async function handleRequest(req: Request, env: Env): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const origin = url.origin;

  if (path === '/health' && req.method === 'GET') {
    return json({
      ok: true,
      service: 'forma-api',
      storage: 'cloudflare-d1-r2',
      quotaBytes: R2_FREE_QUOTA_BYTES,
      googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    });
  }

  // ---------------- AUTH ----------------
  if (path === '/v1/auth/signup' && req.method === 'POST') {
    const body = await readJson<{ email?: string; password?: string }>(req);
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    if (!email || !email.includes('@')) return errRes('Zadej platný e-mail.', 400);
    if (password.length < 8) return errRes('Heslo musí mít alespoň 8 znaků.', 400);

    const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
    if (exists) return errRes('Účet s tímto e-mailem už existuje.', 409);

    const userId = crypto.randomUUID();
    const pwHash = await hashPassword(password);
    await env.DB.prepare(
      'INSERT INTO users (id, email, password_hash, provider, created_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(userId, email, pwHash, 'email', Date.now())
      .run();
    await ensureDefaultProfile(env, userId, email);
    const session = await issueSession(env, { id: userId, email, provider: 'email' });
    return json(session, 201);
  }

  if (path === '/v1/auth/login' && req.method === 'POST') {
    const body = await readJson<{ email?: string; password?: string }>(req);
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    if (!email || !password) return errRes('Zadej e-mail a heslo.', 400);

    const user = await env.DB.prepare(
      'SELECT id, email, password_hash, provider FROM users WHERE email = ?',
    )
      .bind(email)
      .first<{ id: string; email: string; password_hash: string | null; provider: string }>();
    if (!user || !user.password_hash) {
      return errRes('Nesprávný e-mail nebo heslo.', 401);
    }
    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) return errRes('Nesprávný e-mail nebo heslo.', 401);

    await ensureDefaultProfile(env, user.id, user.email);
    const session = await issueSession(env, { id: user.id, email: user.email, provider: 'email' });
    return json(session);
  }

  if (path === '/v1/auth/refresh' && req.method === 'POST') {
    const body = await readJson<{ refresh_token?: string }>(req);
    const rt = (body.refresh_token ?? '').trim();
    if (!rt) return errRes('Chybí obnovovací token.', 400);

    const rtHash = await sha256Hex(rt);
    const row = await env.DB.prepare(
      `SELECT s.id, s.user_id, s.expires_at, u.email, u.provider
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.refresh_hash = ?
       LIMIT 1`,
    )
      .bind(rtHash)
      .first<{ id: string; user_id: string; expires_at: number; email: string; provider: string }>();
    if (!row || row.expires_at <= Date.now()) {
      return errRes('Přihlášení vypršelo — přihlas se prosím znovu.', 401);
    }
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(row.id).run();
    const session = await issueSession(env, {
      id: row.user_id,
      email: row.email,
      provider: row.provider === 'google' ? 'google' : 'email',
    });
    return json(session);
  }

  if (path === '/v1/auth/logout' && req.method === 'POST') {
    const body = await readJson<{ refresh_token?: string }>(req);
    if (body.refresh_token) {
      const rtHash = await sha256Hex(body.refresh_token);
      await env.DB.prepare('DELETE FROM sessions WHERE refresh_hash = ?').bind(rtHash).run();
    } else {
      const user = await getAuthUser(req, env);
      if (user) {
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
      }
    }
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (path === '/v1/auth/me' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    return json({ id: user.id, email: user.email, provider: user.provider });
  }

  if (path === '/v1/auth/google/start' && req.method === 'GET') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return htmlRes(
        `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forma · Google přihlášení</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#080a0c;color:#f3f6fb;font-family:system-ui,-apple-system,sans-serif;padding:24px}.card{max-width:420px;width:100%;background:#12161c;border:1px solid #262d38;border-radius:20px;padding:24px;box-sizing:border-box}h1{margin:0 0 10px;font-size:20px}p{margin:0 0 12px;color:#aab4c0;line-height:1.5;font-size:14px}code{display:block;background:#0a0d11;border:1px solid #262d38;border-radius:10px;padding:10px;color:#7bcbff;font-size:12px;word-break:break-all;margin:10px 0}</style></head><body><div class="card"><h1>Google přihlášení čeká na nastavení</h1><p>Na Cloudflare Workeru <strong>forma-api</strong> ještě nejsou přidané tajné proměnné <code>GOOGLE_CLIENT_ID</code> a <code>GOOGLE_CLIENT_SECRET</code>.</p><p>Redirect URI pro Google Cloud Console:</p><code>${escapeHtml(`${origin}/v1/auth/google/callback`)}</code><p>Po jejich přidání v <strong>Cloudflare → forma-api → Settings → Variables and Secrets</strong> začne přihlášení přes Google fungovat okamžitě bez nového APK.</p></div></body></html>`,
        503,
      );
    }
    const redirectBack = `${origin}/v1/auth/google/callback`;
    const state = url.searchParams.get('redirect_to') || env.APP_REDIRECT_URI || 'forma://auth-callback';
    const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    googleUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
    googleUrl.searchParams.set('redirect_uri', redirectBack);
    googleUrl.searchParams.set('response_type', 'code');
    googleUrl.searchParams.set('scope', 'openid email profile');
    googleUrl.searchParams.set('state', state);
    googleUrl.searchParams.set('prompt', 'select_account');
    return Response.redirect(googleUrl.toString(), 302);
  }

  if (path === '/v1/auth/google/callback' && req.method === 'GET') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return errRes('Google OAuth není nakonfigurován.', 503);
    }
    const code = url.searchParams.get('code');
    const rawState = url.searchParams.get('state') || env.APP_REDIRECT_URI || 'forma://auth-callback';
    const safeRedirect = rawState.startsWith('forma://auth-callback')
      ? rawState
      : env.APP_REDIRECT_URI || 'forma://auth-callback';
    if (!code) return errRes('Chybí autorizační kód od Googlu.', 400);

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${origin}/v1/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) return errRes('Google ověření selhalo.', 401);
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) return errRes('Chybí Google access token.', 401);

    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!infoRes.ok) return errRes('Nepodařilo se načíst Google profil.', 401);
    const info = (await infoRes.json()) as { sub?: string; email?: string };
    if (!info.sub || !info.email) return errRes('Google účet nevrátil e-mail.', 400);

    const email = info.email.toLowerCase();
    let user = await env.DB.prepare('SELECT id, email FROM users WHERE google_sub = ? OR email = ? LIMIT 1')
      .bind(info.sub, email)
      .first<{ id: string; email: string }>();
    if (!user) {
      const uid = crypto.randomUUID();
      await env.DB.prepare(
        'INSERT INTO users (id, email, google_sub, provider, created_at) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(uid, email, info.sub, 'google', Date.now())
        .run();
      user = { id: uid, email };
    } else {
      await env.DB.prepare('UPDATE users SET google_sub = ? WHERE id = ?').bind(info.sub, user.id).run();
    }
    await ensureDefaultProfile(env, user.id, user.email);
    const session = await issueSession(env, { id: user.id, email: user.email, provider: 'google' });
    const hash = new URLSearchParams({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: String(session.expires_in),
      provider: 'google',
    }).toString();
    const appDeepLink = `${safeRedirect}#${hash}`;
    const intentUrl = `intent://auth-callback#${hash};scheme=forma;package=cz.forma.denik;end`;
    const escapedDeep = escapeHtml(appDeepLink);
    const escapedIntent = escapeHtml(intentUrl);
    return htmlRes(
      `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forma · Přihlášení dokončeno</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#080a0c;color:#f3f6fb;font-family:system-ui,-apple-system,sans-serif;padding:24px}.card{max-width:400px;width:100%;background:#12161c;border:1px solid #262d38;border-radius:20px;padding:24px;text-align:center;box-sizing:border-box}h1{margin:0 0 8px;font-size:21px}p{margin:0 0 18px;color:#aab4c0;font-size:14px;line-height:1.45}.btn{display:block;width:100%;box-sizing:border-box;padding:13px 16px;border-radius:14px;text-decoration:none;font-weight:800;font-size:15px;margin-top:10px}.primary{background:#aef45d;color:#080a0c}.secondary{background:#1b222c;color:#f3f6fb;border:1px solid #2f3846}</style></head><body><div class="card"><h1>Přihlášení přes Google hotovo</h1><p>Pokud se aplikace Forma neotevřela automaticky, klepni na tlačítko níže.</p><a class="btn primary" href="${escapedDeep}">Otevřít aplikaci Forma</a><a class="btn secondary" href="${escapedIntent}">Otevřít přes Android Intent</a></div><script>setTimeout(function(){window.location.href=${JSON.stringify(appDeepLink)};},60);</script></body></html>`,
      200,
    );
  }

  // ---------------- MEDIA (R2 · 10 GB) ----------------
  if (path === '/v1/media/usage' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const [own, total] = await Promise.all([
      env.DB.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS cnt FROM media_objects WHERE owner_id = ?')
        .bind(user.id)
        .first<{ bytes: number; cnt: number }>(),
      env.DB.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM media_objects')
        .first<{ bytes: number }>(),
    ]);
    return json({
      userBytes: own?.bytes ?? 0,
      userCount: own?.cnt ?? 0,
      bucketBytes: total?.bytes ?? 0,
      quotaBytes: R2_FREE_QUOTA_BYTES,
    });
  }

  if (path === '/v1/media/upload' && req.method === 'POST') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const body = await readJson<{
      base64?: string;
      kind?: string;
      visibility?: string;
      contentType?: string;
    }>(req);

    const kind =
      body.kind === 'workout' || body.kind === 'avatar' || body.kind === 'progress' || body.kind === 'food'
        ? body.kind
        : 'workout';
    const visibility =
      body.visibility === 'public' || body.visibility === 'friends' || body.visibility === 'private'
        ? body.visibility
        : kind === 'avatar'
          ? 'public'
          : 'private';
    const contentType = body.contentType === 'image/png' || body.contentType === 'image/webp'
      ? body.contentType
      : 'image/jpeg';
    const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';

    if (!body.base64 || body.base64.length < 32) {
      return errRes('Chybí obrazová data.', 400);
    }

    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(body.base64);
    } catch {
      return errRes('Neplatný formát fotky (base64).', 400);
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_PHOTO_BYTES) {
      return errRes('Fotka je příliš velká (max 4 MB).', 413);
    }

    const total = await env.DB.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM media_objects')
      .first<{ bytes: number }>();
    if ((total?.bytes ?? 0) + bytes.byteLength > R2_SAFETY_CAP_BYTES) {
      return errRes('Úložiště R2 dosáhlo bezpečnostního limitu 9,5 GB / 10 GB.', 507);
    }

    const mediaId = randomId(16);
    const r2Key = `${user.id}/${kind}/${mediaId}.${ext}`;
    await env.MEDIA.put(r2Key, bytes, { httpMetadata: { contentType } });
    await env.DB.prepare(
      'INSERT INTO media_objects (id, owner_id, r2_key, kind, visibility, content_type, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(mediaId, user.id, r2Key, kind, visibility, contentType, bytes.byteLength, Date.now())
      .run();

    const sig = await signMediaToken(mediaId, env.JWT_SECRET);
    const mediaUrl = `${origin}/v1/media/${mediaId}?k=${sig}`;
    return json({ id: mediaId, url: mediaUrl, sizeBytes: bytes.byteLength }, 201);
  }

  const mediaMatch = path.match(/^\/v1\/media\/([a-zA-Z0-9_-]{8,80})$/);
  if (mediaMatch) {
    const mediaId = mediaMatch[1];
    if (req.method === 'GET') {
      const meta = await env.DB.prepare('SELECT * FROM media_objects WHERE id = ?')
        .bind(mediaId)
        .first<MediaRow>();
      if (!meta) return errRes('Fotka nebyla nalezena.', 404);

      const sig = url.searchParams.get('k') ?? '';
      let allowed = false;
      if (sig && (await verifyMediaToken(mediaId, sig, env.JWT_SECRET))) {
        allowed = true;
      } else if (meta.visibility === 'public') {
        allowed = true;
      } else {
        const user = await getAuthUser(req, env);
        if (user) {
          if (user.id === meta.owner_id) {
            allowed = true;
          } else if (meta.visibility === 'friends') {
            allowed = await areFriends(env, user.id, meta.owner_id);
          }
        }
      }
      if (!allowed) return errRes('Nemáš oprávnění zobrazit tuto fotku.', 403);

      const obj = await env.MEDIA.get(meta.r2_key);
      if (!obj) return errRes('Soubor v R2 chybí.', 404);
      const headers = new Headers(CORS_HEADERS);
      headers.set('Content-Type', meta.content_type || 'image/jpeg');
      headers.set('Cache-Control', 'private, max-age=31536000, immutable');
      if (obj.etag) headers.set('ETag', obj.etag);
      return new Response(obj.body, { status: 200, headers });
    }

    if (req.method === 'DELETE') {
      const user = await getAuthUser(req, env);
      if (!user) return errRes('Nejsi přihlášen.', 401);
      const meta = await env.DB.prepare('SELECT * FROM media_objects WHERE id = ?')
        .bind(mediaId)
        .first<MediaRow>();
      if (!meta) return new Response(null, { status: 204, headers: CORS_HEADERS });
      if (meta.owner_id !== user.id) return errRes('Nemůžeš smazat cizí fotku.', 403);
      await env.MEDIA.delete(meta.r2_key);
      await env.DB.prepare('DELETE FROM media_objects WHERE id = ?').bind(mediaId).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  // ---------------- PRIVATE JOURNAL SYNC (D1) ----------------
  if (path === '/v1/journal/pull' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const since = Math.max(0, Number(url.searchParams.get('since') ?? 0) || 0);
    const { results } = await env.DB.prepare(
      `SELECT id, day, kind, created, updated, body, deleted, revision
       FROM journal_entries
       WHERE user_id = ? AND updated >= ?
       ORDER BY updated ASC`,
    )
      .bind(user.id, since)
      .all<Omit<JournalEntryRow, 'user_id'>>();
    return json({ entries: results ?? [], serverTime: Date.now() });
  }

  if (path === '/v1/journal/push' && req.method === 'POST') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const body = await readJson<{
      entries?: {
        id: string;
        day: string;
        kind: string;
        created: number;
        updated: number;
        body: string;
        deleted: number | null;
      }[];
    }>(req);
    const items = Array.isArray(body.entries) ? body.entries.slice(0, 500) : [];
    let applied = 0;

    if (items.length > 0) {
      const stmt = env.DB.prepare(
        `INSERT INTO journal_entries (user_id, id, day, kind, created, updated, body, deleted, revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(user_id, id) DO UPDATE SET
           day = excluded.day,
           kind = excluded.kind,
           body = excluded.body,
           updated = excluded.updated,
           deleted = excluded.deleted,
           revision = revision + 1
         WHERE excluded.updated > journal_entries.updated
            OR (excluded.updated = journal_entries.updated AND excluded.deleted IS NOT NULL AND journal_entries.deleted IS NULL)`,
      );
      const batch = items
        .filter((e) => e && typeof e.id === 'string' && typeof e.body === 'string' && e.body.length <= 200_000)
        .map((e) =>
          stmt.bind(
            user.id,
            e.id.slice(0, 128),
            String(e.day || '').slice(0, 32),
            String(e.kind || '').slice(0, 32),
            Math.round(Number(e.created) || Date.now()),
            Math.round(Number(e.updated) || Date.now()),
            e.body,
            e.deleted !== null && e.deleted !== undefined ? Math.round(Number(e.deleted)) : null,
          ),
        );
      if (batch.length > 0) {
        const res = await env.DB.batch(batch);
        applied = res.reduce((acc, r) => acc + (r.meta?.changes ?? 0), 0);
      }
    }
    return json({ applied, serverTime: Date.now() });
  }

  // ---------------- PROFILES ----------------
  if (path === '/v1/profiles/search' && req.method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
    if (q.length < 2) return json([]);
    const like = `%${q}%`;
    const { results } = await env.DB.prepare(
      'SELECT * FROM public_profiles WHERE lower(handle) LIKE ? OR lower(display_name) LIKE ? LIMIT 20',
    )
      .bind(like, like)
      .all<PublicProfileRow>();
    return json((results ?? []).map(serializeProfile));
  }

  const handleMatch = path.match(/^\/v1\/profiles\/by-handle\/([^/]+)$/);
  if (handleMatch && req.method === 'GET') {
    const h = decodeURIComponent(handleMatch[1]).trim().toLowerCase().replace(/^@+/, '');
    const row = await env.DB.prepare('SELECT * FROM public_profiles WHERE lower(handle) = ? LIMIT 1')
      .bind(h)
      .first<PublicProfileRow>();
    return json(row ? serializeProfile(row) : null);
  }

  if (path === '/v1/profiles/batch' && req.method === 'POST') {
    const body = await readJson<{ ids?: string[] }>(req);
    const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x) => typeof x === 'string' && x.length > 0).slice(0, 50);
    if (ids.length === 0) return json([]);
    const placeholders = ids.map(() => '?').join(',');
    const { results } = await env.DB.prepare(`SELECT * FROM public_profiles WHERE id IN (${placeholders})`)
      .bind(...ids)
      .all<PublicProfileRow>();
    return json((results ?? []).map(serializeProfile));
  }

  if (path === '/v1/profiles/me' && req.method === 'PUT') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const body = await readJson<{
      handle?: string;
      display_name?: string;
      bio?: string;
      avatar_style?: string;
      avatar_url?: string | null;
      level?: number;
      rarity_summary?: Record<string, unknown>;
    }>(req);

    const cleanHandle = sanitizeHandle(body.handle ?? '', user.email);
    const taken = await env.DB.prepare('SELECT id FROM public_profiles WHERE lower(handle) = ? AND id <> ?')
      .bind(cleanHandle, user.id)
      .first<{ id: string }>();
    if (taken) {
      return errRes(`Přezdívka @${cleanHandle} už je obsazená. Zvol jinou.`, 409, '23505');
    }

    const displayName = (body.display_name || 'Můj profil').trim().slice(0, 48) || 'Můj profil';
    const bio = (body.bio || '').trim().slice(0, 280);
    const avatarStyle = (body.avatar_style || 'ice').slice(0, 24);
    const avatarUrl = typeof body.avatar_url === 'string' && body.avatar_url.startsWith(`${origin}/v1/media/`)
      ? body.avatar_url
      : null;
    const level = Math.max(1, Math.round(body.level || 1));
    const rarityJson = JSON.stringify(body.rarity_summary ?? {});
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO public_profiles (id, handle, display_name, bio, avatar_style, avatar_url, level, rarity_summary, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         handle = excluded.handle,
         display_name = excluded.display_name,
         bio = excluded.bio,
         avatar_style = excluded.avatar_style,
         avatar_url = COALESCE(excluded.avatar_url, public_profiles.avatar_url),
         level = excluded.level,
         rarity_summary = excluded.rarity_summary,
         updated_at = excluded.updated_at`,
    )
      .bind(user.id, cleanHandle, displayName, bio, avatarStyle, avatarUrl, level, rarityJson, nowIso)
      .run();

    // Clear avatar_url explicitly if caller passed empty string or null
    if (body.avatar_url === null || body.avatar_url === '') {
      await env.DB.prepare('UPDATE public_profiles SET avatar_url = NULL WHERE id = ?').bind(user.id).run();
    }

    return json({ handle: cleanHandle });
  }

  // ---------------- FRIENDSHIPS ----------------
  if (path === '/v1/friendships' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const { results } = await env.DB.prepare(
      'SELECT * FROM friendships WHERE requester_id = ? OR addressee_id = ? ORDER BY created_at DESC',
    )
      .bind(user.id, user.id)
      .all();
    return json(results ?? []);
  }

  if (path === '/v1/friendships' && req.method === 'POST') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const body = await readJson<{ addressee_id?: string }>(req);
    const targetId = (body.addressee_id ?? '').trim();
    if (!targetId || targetId === user.id) return errRes('Neplatný uživatel.', 400);

    await ensureDefaultProfile(env, user.id, user.email);
    const existing = await env.DB.prepare(
      'SELECT id, status FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?) LIMIT 1',
    )
      .bind(user.id, targetId, targetId, user.id)
      .first<{ id: string; status: string }>();
    if (existing) return errRes('Žádost tomuto uživateli už existuje.', 409, '23505');

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(id, user.id, targetId, 'pending', nowIso, nowIso)
      .run();
    return json({ id, status: 'pending' }, 201);
  }

  const friendMatch = path.match(/^\/v1\/friendships\/([^/]+)$/);
  if (friendMatch) {
    const fid = decodeURIComponent(friendMatch[1]);
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);

    if (req.method === 'PATCH') {
      const body = await readJson<{ status?: string }>(req);
      if (body.status !== 'accepted' && body.status !== 'declined') {
        return errRes('Neplatný stav žádosti.', 400);
      }
      await env.DB.prepare(
        'UPDATE friendships SET status = ?, updated_at = ? WHERE id = ? AND addressee_id = ?',
      )
        .bind(body.status, new Date().toISOString(), fid, user.id)
        .run();
      return json({ id: fid, status: body.status });
    }
    if (req.method === 'DELETE') {
      await env.DB.prepare(
        'DELETE FROM friendships WHERE id = ? AND (requester_id = ? OR addressee_id = ?)',
      )
        .bind(fid, user.id, user.id)
        .run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  // ---------------- WORKOUTS & FEED ----------------
  if (path === '/v1/workouts/feed' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
    if (user) {
      const { results } = await env.DB.prepare(
        `SELECT w.* FROM public_workouts w
         WHERE (w.category IS NULL OR w.category <> 'LIVE')
           AND (
             w.visibility = 'public'
             OR w.author_id = ?
             OR (
               w.visibility = 'friends'
               AND EXISTS (
                 SELECT 1 FROM friendships f
                 WHERE f.status = 'accepted'
                   AND ((f.requester_id = ? AND f.addressee_id = w.author_id)
                     OR (f.addressee_id = ? AND f.requester_id = w.author_id))
               )
             )
           )
         ORDER BY w.created_at DESC
         LIMIT ?`,
      )
        .bind(user.id, user.id, user.id, limit)
        .all<WorkoutRow>();
      return json((results ?? []).map(serializeWorkout));
    }
    const { results } = await env.DB.prepare(
      `SELECT * FROM public_workouts
       WHERE (category IS NULL OR category <> 'LIVE') AND visibility = 'public'
       ORDER BY created_at DESC LIMIT ?`,
    )
      .bind(limit)
      .all<WorkoutRow>();
    return json((results ?? []).map(serializeWorkout));
  }

  if (path === '/v1/workouts/own' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit') ?? 40) || 40));
    const { results } = await env.DB.prepare(
      `SELECT * FROM public_workouts
       WHERE author_id = ? AND (category IS NULL OR category <> 'LIVE')
       ORDER BY created_at DESC LIMIT ?`,
    )
      .bind(user.id, limit)
      .all<WorkoutRow>();
    return json((results ?? []).map(serializeWorkout));
  }

  if (path === '/v1/workouts' && req.method === 'POST') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    await ensureDefaultProfile(env, user.id, user.email);
    const body = await readJson<Record<string, unknown>>(req);
    const id = crypto.randomUUID();
    const title = String(body.title ?? 'Trénink').trim().slice(0, 96) || 'Trénink';
    const day = String(body.day ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
    const durRaw = Number(body.duration_min);
    const durationMin = Number.isFinite(durRaw) && durRaw > 0 ? Math.min(720, Math.round(durRaw)) : null;
    const volumeKg = Math.max(0, Math.round(Number(body.volume_kg) || 0));
    const setsCount = Math.max(0, Math.round(Number(body.sets_count) || 0));
    const category = typeof body.category === 'string' ? body.category.slice(0, 32) : null;
    const difficulty = typeof body.difficulty === 'string' ? body.difficulty.slice(0, 32) : null;
    const diffRaw = Number(body.difficulty_num);
    const difficultyNum = Number.isFinite(diffRaw) && diffRaw >= 1 ? Math.min(10, Math.round(diffRaw)) : null;
    const publicText = typeof body.public_text === 'string' ? body.public_text.trim().slice(0, 2000) : null;
    const movesJson = JSON.stringify(Array.isArray(body.moves_json) ? body.moves_json : []);
    const photoUrl = typeof body.photo_url === 'string' && body.photo_url.startsWith(`${origin}/v1/media/`)
      ? body.photo_url
      : null;
    const visibility = body.visibility === 'public' ? 'public' : 'friends';
    const createdAt = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO public_workouts
        (id, author_id, title, day, duration_min, volume_kg, sets_count, category, difficulty, difficulty_num, public_text, moves_json, photo_url, visibility, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        user.id,
        title,
        day,
        durationMin,
        volumeKg,
        setsCount,
        category,
        difficulty,
        difficultyNum,
        publicText,
        movesJson,
        photoUrl,
        visibility,
        createdAt,
      )
      .run();
    return json({ id }, 201);
  }

  if (path === '/v1/workouts/by-match' && req.method === 'DELETE') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const day = url.searchParams.get('day') ?? '';
    const title = url.searchParams.get('title') ?? '';
    if (!day || !title) return new Response(null, { status: 204, headers: CORS_HEADERS });
    await env.DB.prepare('DELETE FROM public_workouts WHERE author_id = ? AND day = ? AND title = ?')
      .bind(user.id, day, title)
      .run();
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (path === '/v1/workouts/live' && req.method === 'POST') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    await ensureDefaultProfile(env, user.id, user.email);
    const body = await readJson<Record<string, unknown>>(req);
    const id = crypto.randomUUID();
    const title = String(body.title ?? 'Trénink').trim().slice(0, 96) || 'Trénink';
    const day = String(body.day ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
    await env.DB.prepare(
      `INSERT INTO public_workouts (id, author_id, title, day, volume_kg, sets_count, category, public_text, moves_json, visibility, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'LIVE', ?, ?, 'friends', ?)`,
    )
      .bind(
        id,
        user.id,
        title,
        day,
        Math.max(0, Math.round(Number(body.volume_kg) || 0)),
        Math.max(0, Math.round(Number(body.sets_count) || 0)),
        typeof body.public_text === 'string' ? body.public_text.slice(0, 2000) : null,
        JSON.stringify(Array.isArray(body.moves_json) ? body.moves_json : []),
        new Date().toISOString(),
      )
      .run();
    return json({ id }, 201);
  }

  const liveUpdateMatch = path.match(/^\/v1\/workouts\/live\/([^/]+)$/);
  if (liveUpdateMatch && req.method === 'PATCH') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const wid = decodeURIComponent(liveUpdateMatch[1]);
    const body = await readJson<Record<string, unknown>>(req);
    await env.DB.prepare(
      `UPDATE public_workouts
       SET title = ?, volume_kg = ?, sets_count = ?, public_text = ?, moves_json = ?, category = 'LIVE', visibility = 'friends'
       WHERE id = ? AND author_id = ?`,
    )
      .bind(
        String(body.title ?? 'Trénink').trim().slice(0, 96) || 'Trénink',
        Math.max(0, Math.round(Number(body.volume_kg) || 0)),
        Math.max(0, Math.round(Number(body.sets_count) || 0)),
        typeof body.public_text === 'string' ? body.public_text.slice(0, 2000) : null,
        JSON.stringify(Array.isArray(body.moves_json) ? body.moves_json : []),
        wid,
        user.id,
      )
      .run();
    return json({ id: wid });
  }

  if (path === '/v1/workouts/live/friends' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const sinceIso = new Date(Date.now() - 4 * 3600_000).toISOString();
    const { results } = await env.DB.prepare(
      `SELECT w.* FROM public_workouts w
       WHERE w.category = 'LIVE'
         AND w.created_at >= ?
         AND w.author_id <> ?
         AND EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.status = 'accepted'
             AND ((f.requester_id = ? AND f.addressee_id = w.author_id)
               OR (f.addressee_id = ? AND f.requester_id = w.author_id))
         )
       ORDER BY w.created_at DESC
       LIMIT 12`,
    )
      .bind(sinceIso, user.id, user.id, user.id)
      .all<WorkoutRow>();
    return json((results ?? []).map(serializeWorkout));
  }

  if (path === '/v1/workouts/live/room' && req.method === 'GET') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const sinceIso = new Date(Date.now() - 6 * 3600_000).toISOString();
    const { results } = await env.DB.prepare(
      `SELECT w.* FROM public_workouts w
       WHERE w.category = 'LIVE'
         AND w.created_at >= ?
         AND (
           w.author_id = ?
           OR EXISTS (
             SELECT 1 FROM friendships f
             WHERE f.status = 'accepted'
               AND ((f.requester_id = ? AND f.addressee_id = w.author_id)
                 OR (f.addressee_id = ? AND f.requester_id = w.author_id))
           )
         )
       ORDER BY w.created_at DESC
       LIMIT 30`,
    )
      .bind(sinceIso, user.id, user.id, user.id)
      .all<WorkoutRow>();
    return json((results ?? []).map(serializeWorkout));
  }

  if (path === '/v1/workouts/reactions/batch' && req.method === 'POST') {
    const body = await readJson<{ workout_ids?: string[] }>(req);
    const ids = (Array.isArray(body.workout_ids) ? body.workout_ids : [])
      .filter((x) => typeof x === 'string' && x.length > 0)
      .slice(0, 60);
    if (ids.length === 0) return json([]);
    const placeholders = ids.map(() => '?').join(',');
    const { results } = await env.DB.prepare(
      `SELECT workout_id, user_id, kind FROM workout_reactions WHERE workout_id IN (${placeholders})`,
    )
      .bind(...ids)
      .all();
    return json(results ?? []);
  }

  const workoutCommentsMatch = path.match(/^\/v1\/workouts\/([^/]+)\/comments$/);
  if (workoutCommentsMatch) {
    const wid = decodeURIComponent(workoutCommentsMatch[1]);
    if (req.method === 'GET') {
      const { results } = await env.DB.prepare(
        'SELECT id, workout_id, author_id, body, created_at FROM workout_comments WHERE workout_id = ? ORDER BY created_at ASC LIMIT 50',
      )
        .bind(wid)
        .all();
      return json(results ?? []);
    }
    if (req.method === 'POST') {
      const user = await getAuthUser(req, env);
      if (!user) return errRes('Nejsi přihlášen.', 401);
      await ensureDefaultProfile(env, user.id, user.email);
      const body = await readJson<{ body?: string }>(req);
      const clean = (body.body ?? '').trim().slice(0, 500);
      if (!clean) return errRes('Prázdný komentář.', 400);
      const id = crypto.randomUUID();
      await env.DB.prepare(
        'INSERT INTO workout_comments (id, workout_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(id, wid, user.id, clean, new Date().toISOString())
        .run();
      return json({ id }, 201);
    }
  }

  const workoutReactMatch = path.match(/^\/v1\/workouts\/([^/]+)\/reactions$/);
  if (workoutReactMatch) {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const wid = decodeURIComponent(workoutReactMatch[1]);
    if (req.method === 'POST') {
      await ensureDefaultProfile(env, user.id, user.email);
      await env.DB.prepare(
        `INSERT INTO workout_reactions (workout_id, user_id, kind, created_at)
         VALUES (?, ?, 'like', ?)
         ON CONFLICT(workout_id, user_id) DO NOTHING`,
      )
        .bind(wid, user.id, new Date().toISOString())
        .run();
      return json({ ok: true });
    }
    if (req.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM workout_reactions WHERE workout_id = ? AND user_id = ?')
        .bind(wid, user.id)
        .run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  const workoutIdMatch = path.match(/^\/v1\/workouts\/([^/]+)$/);
  if (workoutIdMatch && req.method === 'DELETE') {
    const user = await getAuthUser(req, env);
    if (!user) return errRes('Nejsi přihlášen.', 401);
    const wid = decodeURIComponent(workoutIdMatch[1]);
    await env.DB.prepare('DELETE FROM public_workouts WHERE id = ? AND author_id = ?')
      .bind(wid, user.id)
      .run();
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  return errRes('Endpoint nenalezen.', 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(req, env);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Neočekávaná chyba serveru.';
      return errRes(msg, 500);
    }
  },
};
