# Interview Prep Roadmap Generator

A personalized, week-by-week interview preparation roadmap generator — built with
**plain HTML, CSS, and vanilla JavaScript** (no frameworks). Pick a target company,
role, branch, and experience level, and get tailored interview rounds, key topics,
a curated question bank, tips, a readiness score, and a built-in code editor.

## Features

- **Personalized roadmap** — interview rounds, weekly study plan, key topics, readiness score
- **Curated question bank** with difficulty filtering, search, bookmarks & per-question notes
- **Mock practice mode** — flashcard-style active recall
- **Built-in code editor** — write *and run* solutions in Python, Java, C++ & JavaScript
  (executed via the free [Wandbox](https://wandbox.org) API), with a stdin input panel
- **Study streak + daily goal** tracking
- **Interview countdown**, shareable links, PDF export, company comparison
- **External database (Supabase)** for company/question/tips data, with automatic
  fallback to bundled JSON

## Running locally

It's a static site — serve the folder with any static server, e.g.:

```bash
npx serve .
# or use the VS Code "Live Server" extension
```

> Open via a local server, not `file://`, so `fetch()` can load the data files.

## Optional: Supabase-backed data

The app works out of the box on the bundled JSON in `data/`. To load data from
Supabase instead:

1. Create a project at [supabase.com](https://supabase.com)
2. In the SQL Editor, run `data/supabase_setup.sql`, then
   `data/supabase_setup_questions_tips.sql`
3. Copy `config.example.js` to `config.js` and fill in your **Project URL** and
   **anon public** key (Settings → API)

`config.js` is gitignored, so your keys are never committed. The anon key is a
public, read-only key (the tables use read-only Row Level Security).

## Deployment (Vercel)

Set two **Environment Variables** in the Vercel project:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

The build command (`node build-config.js`) generates `config.js` from them at
deploy time, so keys stay out of the repo.

## Tech

Vanilla JS · CSS (glassmorphism, custom design system) · Supabase (Postgres) ·
Wandbox (code execution). No build step required for local use.
