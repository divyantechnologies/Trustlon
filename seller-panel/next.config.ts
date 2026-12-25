import path from "node:path";
import type { NextConfig } from "next";

const apiUrl = process.env.API_URL || 'http://localhost:4000';

const nextConfig: NextConfig = {
  /* The browser calls /api/v1 on this site and Next.js forwards it to the Trustlon API. */
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${apiUrl}/api/v1/:path*` }];
  },
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@trustlon/design-system", "@trustlon/shared"],
  turbopack: {
    root: path.resolve(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
