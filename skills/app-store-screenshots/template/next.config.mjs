/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  // Next 16.3+ otherwise writes AGENTS.md / CLAUDE.md into every scaffolded
  // project on first `dev`, leaving a dirty tree before anything is edited.
  agentRules: false,
  // Routes that read files at runtime. Locally they read the project folder;
  // on Vercel these files must be bundled into the functions explicitly.
  // The committed deck is the starting point until the first hosted save.
  outputFileTracingIncludes: {
    "/api/project": ["./app-store-screenshots.json"],
    "/api/frames": ["./public/frames/**/*"],
    "/frames/[filename]": ["./public/frames/**/*"],
    "/screenshots/uploaded/[filename]": ["./public/screenshots/uploaded/**/*"],
    "/fonts/imported/[filename]": ["./public/fonts/imported/**/*"],
  },
};

export default nextConfig;
