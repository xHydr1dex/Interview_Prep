/* Generates config.js from environment variables at build time.
   Used by Vercel (build command: `node build-config.js`) so the Supabase
   keys live in Vercel's Environment Variables, not in the git repo. */
const fs = require('fs');

const url = process.env.SUPABASE_URL || '';
const key = process.env.SUPABASE_ANON_KEY || '';

const content =
`// AUTO-GENERATED at build time from environment variables. Do not edit.
window.APP_CONFIG = {
  SUPABASE_URL: ${JSON.stringify(url)},
  SUPABASE_ANON_KEY: ${JSON.stringify(key)}
};
`;

fs.writeFileSync('config.js', content);
console.log(`Generated config.js — SUPABASE_URL ${url ? 'set' : 'EMPTY'}, SUPABASE_ANON_KEY ${key ? 'set' : 'EMPTY'}`);
