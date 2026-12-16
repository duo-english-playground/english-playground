/** @type {import('next').NextConfig} */
// Default (Netlify / local): full Next server with app/api routes.
// STATIC_EXPORT=1 (Cloudflare Pages, via scripts/build-cloudflare.sh):
// static export to out/; the two APIs run as Pages Functions instead.
const staticExport = process.env.STATIC_EXPORT === '1';

export default {
  ...(staticExport
    ? { output: 'export', images: { unoptimized: true } }
    : {}),
};
