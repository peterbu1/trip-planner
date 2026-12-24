import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads its own data files at run time, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
