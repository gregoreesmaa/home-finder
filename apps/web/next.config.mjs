/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@home-finder/shared"],
  compress: true,
  poweredByHeader: false,
};

export default nextConfig;
