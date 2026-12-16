// Entrega la URL del video de presentación desde una variable de entorno de Vercel.
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  res.status(200).json({
    videoUrl: process.env.VIDEO_URL || process.env.NEXT_PUBLIC_VIDEO_URL || "",
  });
};
