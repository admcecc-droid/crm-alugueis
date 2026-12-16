import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '10mb' } },
  webpack: (config) => {
    config.resolve.alias['@'] = raiz;
    return config;
  },
};
export default nextConfig;
