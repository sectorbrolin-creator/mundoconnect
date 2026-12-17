// Inicia la conexión de Instagram: verifica al usuario y devuelve la URL de Meta.
const crypto = require("crypto");

const {
  META_APP_ID, META_APP_SECRET, META_CONFIG_ID,
  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
  IG_API_VERSION = "v27.0",
} = process.env;
const SITE = (process.env.SITE_URL || "https://mundoconnect.vercel.app").replace(/\/$/, "");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  const need = { META_APP_ID, META_APP_SECRET, META_CONFIG_ID, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY };
  const missing = Object.keys(need).filter(k => !need[k]);
  if (missing.length) {
    console.error("start: faltan variables de entorno:", missing.join(", "));
    return res.status(500).json({ error: "config", missing });
  }

  const jwt = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!jwt) return res.status(401).json({ error: "auth" });

  // Confirmar quién es el usuario con Supabase
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!r.ok) {
    console.error("start: Supabase /auth/v1/user respondió", r.status, (await r.text()).slice(0, 300));
    return res.status(401).json({ error: "auth" });
  }
  const user = await r.json();
  if (!user.id) return res.status(401).json({ error: "auth" });

  // "state" firmado: ata el regreso de Meta a este usuario (vale 10 min)
  const body = Buffer.from(JSON.stringify({ u: user.id, t: Date.now() })).toString("base64url");
  const sig = crypto.createHmac("sha256", META_APP_SECRET).update(body).digest("base64url");

  const params = new URLSearchParams({
    client_id: META_APP_ID,
    redirect_uri: `${SITE}/api/instagram/callback`,
    response_type: "code",
    config_id: META_CONFIG_ID,
    override_default_response_type: "true",
    state: `${body}.${sig}`,
  });
  return res.status(200).json({ url: `https://www.facebook.com/${IG_API_VERSION}/dialog/oauth?${params}` });
};
