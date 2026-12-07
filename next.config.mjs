/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Files the bot reads from disk at runtime: label font and the sample photo.
  outputFileTracingIncludes: {
    '/api/telegram/webhook': ['./lib/server/fonts/**/*', './public/test-photo.webp'],
  },
}

export default nextConfig
