import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cloudflare aur Shopify ke domains ko allow karna zaroori hai
  allowedDevOrigins: [
    "*.trycloudflare.com", 
    "*.myshopify.com", 
    "admin.shopify.com"
  ],

  assetPrefix: process.env.ASSET_PREFIX || undefined,
  
  // Aapke project ke original settings (waisa hi rakha hai)
  cacheComponents: true,
  partialPrefetching: true,
  
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

  // 🔥 IMPORTANT: Maine yahan se 'async headers()' wala pura block hata diya hai
  // Kyunki wahi Shopify ke iframe ko block kar raha tha.
};

export default nextConfig;