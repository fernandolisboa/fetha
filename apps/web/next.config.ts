import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

import { legacyHostRedirects } from "./src/lib/production-host";
import {
  nonDocumentSources,
  securityHeaders,
  staticContentSecurityPolicy,
} from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  experimental: {
    // Next's default, pinned: it is the only body cap a Server Action gets (there is no
    // per-action one), and the strategy actions rely on it as the outer bound before the
    // contracts' own caps.
    serverActions: { bodySizeLimit: "1mb" },
  },
  headers() {
    return Promise.resolve([
      { source: "/:path*", headers: securityHeaders },
      ...nonDocumentSources.map((source) => ({ source, headers: [staticContentSecurityPolicy] })),
    ]);
  },
  redirects() {
    return Promise.resolve(legacyHostRedirects);
  },
};

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  // The default reloads the page when the network comes back, losing whatever was typed.
  reloadOnOnline: false,
});

export default withSerwist(nextConfig);
