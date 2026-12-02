/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['jsdom', '@mozilla/readability', 'tesseract.js'],
  env: {
    NEXT_PUBLIC_SH_MAX_PAGES: process.env.SH_MAX_PAGES || '15',
    NEXT_PUBLIC_SH_PAGE_WORD_DENSITY: process.env.SH_PAGE_WORD_DENSITY || '500',
  },
  async redirects() {
    return [
      { source: '/manuscripts', destination: '/documents', permanent: true },
      { source: '/manuscripts/:id', destination: '/documents/:id', permanent: true },
      { source: '/history', destination: '/documents', permanent: true },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

module.exports = nextConfig;
