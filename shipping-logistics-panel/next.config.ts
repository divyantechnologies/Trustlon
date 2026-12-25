import type { NextConfig } from 'next';

const apiUrl = process.env.API_URL || 'http://localhost:4000';

/** Warehouse and Logistics panel (logistics.trustlon.com). The browser calls /api/v1 here and Next.js forwards it. */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@trustlon/design-system', '@trustlon/shared'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${apiUrl}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Never indexed, never framed by another site.
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
