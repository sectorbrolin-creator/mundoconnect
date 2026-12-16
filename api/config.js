export default function handler(req, res) {
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    videoUrl: process.env.VIDEO_URL || '',
    metaAppId: process.env.META_APP_ID || '',
    metaConfigId: process.env.META_CONFIG_ID || ''
  });
}
