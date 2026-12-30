import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

const baseCspDirectives = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ['upgrade-insecure-requests']),
];

const cspDirectives = [...baseCspDirectives, "connect-src 'self'"];
const iaCspDirectives = [
  ...baseCspDirectives,
  "connect-src 'self' http://localhost:* http://127.0.0.1:* https:",
];

const commonSecurityHeaders = [
  ...(isDev
    ? []
    : [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
      ]),
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
];

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: cspDirectives.join('; '),
  },
  ...commonSecurityHeaders,
];

const iaSecurityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: iaCspDirectives.join('; '),
  },
  ...commonSecurityHeaders,
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        source: '/ia',
        headers: iaSecurityHeaders,
      },
    ];
  },
};

export default nextConfig;
