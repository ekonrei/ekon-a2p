import type { NextConfig } from "next";

// The page is embedded as an iframe inside the CRM. Allow the CRM's own domains plus
// any white-label app domains listed in FRAME_ANCESTORS (space separated).
const frameAncestors = [
  "'self'",
  "https://*.gohighlevel.com",
  "https://*.leadconnectorhq.com",
  "https://*.msgsndr.com",
  "https://app.ekoncrm.com", // the CRM on EKON's own address
  ...(process.env.FRAME_ANCESTORS ?? "").split(/[\s,]+/).filter(Boolean),
].join(" ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: `frame-ancestors ${frameAncestors};` },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
