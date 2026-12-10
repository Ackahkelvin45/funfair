import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Ticket images for emails read these fonts at runtime
  outputFileTracingIncludes: { '/**': ['./asserts/fonts/*.ttf'] },
  async headers() {
    return [
      {
        // Phones must always fetch the newest service worker
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
      {
        // The order link is the key to the tickets: never pass it on to other sites, never cache it in shared caches
        source: '/order/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex' },
        ],
      },
    ];
  },
};

export default nextConfig;
