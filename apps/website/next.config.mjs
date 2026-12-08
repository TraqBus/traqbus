// Static export: the site is plain files on any CDN, deployed separately from the product.
/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  images: { unoptimized: true },
  poweredByHeader: false,
  reactStrictMode: true,
};
export default config;
