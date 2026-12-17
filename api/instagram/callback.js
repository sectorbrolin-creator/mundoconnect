// Meta redirige aquí tras autorizar. Guarda el token en ig_accounts (solo servidor).
const crypto = require("crypto");

const {
  META_APP_ID, META_APP_SECRET,
  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
  IG_API_VERSION = "v27.0",
} = process.env;
const SITE = (process.env.SITE_URL || "https://mundoconnect.vercel.app").replace(/\/$/, "");
const G = `https://graph.facebook.com/${IG_API_VERSION}`;

const back = (res, qs) => { res.setHeader("Location", `/panel.html?${qs}`); return res.status(302).end(); };
const fail = (res, reason) => back(res, `ig=error&reason=${reason}`);

async function gget(path, params) {
  const r = await fetch(`${G}/${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} ${r.status}: ${JSON.stringify(j.error || j)}`);
  return j;
}

function readState(state) {
  const [body, sig] = String(state || "").split(".");
  if (!body || !sig) return null;
  const exp = crypto.createHmac("sha256", META_APP_SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(exp);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return Date.now() - p.t < 10 * 60 * 1000 ? p : null;
  } catch { return null; }
}

const dbHeaders = {
  apikey: SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
};

module.exports = async (req, res) => {
  try {
    const { code, state, error } = req.query || {};
    if (error) return fail(res, "cancelled");
    const st = readState(state);
    if (!st || !code) return fail(res, "state");

    // 1) Canjear el código por un token de usuario
    const redirect_uri = `${SITE}/api/instagram/callback`;
    const t = await gget("oauth/access_token", {
      client_id: META_APP_ID, client_secret: META_APP_SECRET, redirect_uri, code,
    });
    let userToken = t.access_token;

    // 2) Intentar token de larga duración (si no aplica, seguimos con el actual)
    try {
      const ll = await gget("oauth/access_token", {
        grant_type: "fb_exchange_token", client_id: META_APP_ID,
        client_secret: META_APP_SECRET, fb_exchange_token: userToken,
      });
      if (ll.access_token) userToken = ll.access_token;
    } catch (e) { console.log("sin token largo:", e.message); }

    // 3) Encontrar la cuenta de Instagram (y la página vinculada)
    let igId = null, igUser = null, pageId = null, token = userToken;
    try {
      const pg = await gget("me/accounts", {
        fields: "id,name,access_token,instagram_business_account{id,username}",
        limit: "50", access_token: userToken,
      });
      const hit = (pg.data || []).find(p => p.instagram_business_account);
      if (hit) {
        igId = hit.instagram_business_account.id;
        igUser = hit.instagram_business_account.username || null;
        pageId = hit.id;
        token = hit.access_token || userToken; // el token de página no caduca
      }
    } catch (e) { console.log("me/accounts:", e.message); }

    if (!igId) {
      try {
        const as = await gget("me/assigned_instagram_accounts", {
          fields: "id,username", access_token: userToken,
        });
        const a = (as.data || [])[0];
        if (a) { igId = a.id; igUser = a.username || null; }
      } catch (e) { console.log("assigned_instagram_accounts:", e.message); }
    }
    if (!igId) return fail(res, "no_account");

    // 4) Buscar la tienda del usuario
    const sr = await fetch(`${SUPABASE_URL}/rest/v1/stores?owner_id=eq.${st.u}&select=id`, { headers: dbHeaders });
    const stores = await sr.json();
    if (!stores || !stores[0]) return fail(res, "save");
    const storeId = stores[0].id;

    // 5) Guardar el token (tabla que el navegador no puede leer)
    const up = await fetch(`${SUPABASE_URL}/rest/v1/ig_accounts?on_conflict=store_id`, {
      method: "POST",
      headers: { ...dbHeaders, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ store_id: storeId, ig_user_id: String(igId), access_token: token, page_id: pageId, token_expires_at: null }),
    });
    if (!up.ok) {
      const txt = await up.text();
      console.error("guardar token:", txt);
      return fail(res, txt.includes("23505") ? "already_used" : "save");
    }
    await fetch(`${SUPABASE_URL}/rest/v1/stores?id=eq.${storeId}`, {
      method: "PATCH", headers: dbHeaders,
      body: JSON.stringify({ ig_connected: true, ig_username: igUser }),
    });

    // 6) Suscribir la cuenta a los comentarios (si Meta no lo permite, no pasa nada)
    try {
      await fetch(`${G}/${igId}/subscribed_apps?subscribed_fields=comments`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      });
    } catch (e) { console.log("subscribed_apps:", e.message); }

    return back(res, "ig=ok");
  } catch (e) {
    console.error("callback:", e.message);
    return fail(res, "other");
  }
};
