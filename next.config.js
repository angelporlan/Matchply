/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  outputFileTracingIncludes: { '/*': ['./src/assets/fonts/**/*', './dist/workers/pdf-worker.js', './node_modules/pdfkit/js/data/**/*', './node_modules/pdfjs-dist/build/pdf.worker.min.mjs'] },
  serverExternalPackages: ['pdfkit'],
  experimental: {
    middlewareClientMaxBodySize: '17mb',
    optimizePackageImports: ['lucide-react'],
  },
  env: {
    MATCHPLY_GATE_DIGEST: process.env.MATCHPLY_PRIVATE_BUILD === '1'
      ? process.env.PREVIEW_AUTH_SHA256 || 'locked'
      : '',
    AI_PROMPT_DEBUG: process.env.AI_PROMPT_DEBUG || process.env.AI_PROMPTS_DEBUG || process.env.NEXT_PUBLIC_AI_PROMPT_DEBUG || process.env.NEXT_PUBLIC_AI_PROMPTS_DEBUG || '',
    AI_PROMPTS_DEBUG: process.env.AI_PROMPTS_DEBUG || process.env.AI_PROMPT_DEBUG || process.env.NEXT_PUBLIC_AI_PROMPTS_DEBUG || process.env.NEXT_PUBLIC_AI_PROMPT_DEBUG || '',
  },
  async redirects() {
    return [
      { source: '/dashboard/kanban', destination: '/dashboard/applications', permanent: true },
      { source: '/dashboard/kanban/archived', destination: '/dashboard/applications?view=archived', permanent: true },
      { source: '/dashboard/applications/archived', destination: '/dashboard/applications?view=archived', permanent: true },
      { source: '/dashboard/kanban/offer/:id', destination: '/dashboard/applications/offer/:id', permanent: true },
    ];
  },
};

module.exports = nextConfig;
