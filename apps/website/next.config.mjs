// Static export: the site is plain files on any CDN, deployed separately from the product.
/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  // /hi/ is written as hi/index.html, so any static host serves it without rewrites.
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  reactStrictMode: true,
};
export default config;
