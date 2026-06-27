-- ============================================================================
--  Interview Prep Roadmap — Supabase setup for company data
-- ----------------------------------------------------------------------------
--  HOW TO USE
--  1. Create a free project at https://supabase.com
--  2. Open the project → SQL Editor → New query
--  3. Paste this whole file and click "Run"
--  4. Project Settings → API: copy the "Project URL" and the "anon public" key
--  5. Put them into the SUPABASE config object at the top of script.js:
--         url:     'https://YOUR-PROJECT.supabase.co'
--         anonKey: 'YOUR-ANON-PUBLIC-KEY'
--  6. Reload the site — it now loads companies from Supabase (with the bundled
--     data/companies.json as an automatic fallback if the DB is unreachable).
--
--  SECURITY: the anon key is public and read-only here. Row Level Security is
--  ON and the only policy is SELECT (read) for anonymous users — no one can
--  insert/update/delete through the browser key.
-- ============================================================================

-- ── Table ───────────────────────────────────────────────────────────────────
create table if not exists public.companies (
    id           bigint generated always as identity primary key,
    name         text not null unique,
    aliases      jsonb not null default '[]'::jsonb,
    type         text not null,
    difficulty   text not null,
    rounds       jsonb not null default '[]'::jsonb,
    hiring_focus jsonb not null default '[]'::jsonb,
    avg_package  text,
    created_at   timestamptz not null default now()
);

-- ── Row Level Security: public READ only ────────────────────────────────────
alter table public.companies enable row level security;

drop policy if exists "Public read access" on public.companies;
create policy "Public read access"
    on public.companies
    for select
    to anon
    using (true);

-- ── Seed data (re-runnable: skips rows that already exist by name) ───────────
insert into public.companies (name, aliases, type, difficulty, rounds, hiring_focus, avg_package) values
('Google',
 '["google","google llc","google inc","alphabet"]'::jsonb,
 'Product', 'Very High',
 '["Online Assessment (Coding)","Technical Interview 1 (DSA)","Technical Interview 2 (DSA)","Technical Interview 3 (System Design)","Hiring Manager Round","HR Round"]'::jsonb,
 '["DSA","System Design","Algorithms","Problem Solving"]'::jsonb,
 '₹20–50 LPA'),

('Microsoft',
 '["microsoft","msft","ms"]'::jsonb,
 'Product', 'High',
 '["Online Assessment (Coding)","Technical Interview 1 (DSA)","Technical Interview 2 (DSA + Design)","Hiring Manager Round","HR Round"]'::jsonb,
 '["DSA","OOP","System Design","Problem Solving"]'::jsonb,
 '₹15–40 LPA'),

('Amazon',
 '["amazon","aws","amazon web services"]'::jsonb,
 'Product', 'High',
 '["Online Assessment (Coding + Workstyle)","Technical Phone Screen","Technical Interview 1 (DSA + LP)","Technical Interview 2 (System Design + LP)","Bar Raiser Round","HR Round"]'::jsonb,
 '["DSA","Leadership Principles","System Design","Ownership"]'::jsonb,
 '₹15–45 LPA'),

('NVIDIA',
 '["nvidia","nvidia corporation"]'::jsonb,
 'Product', 'Very High',
 '["Online Assessment","Technical Interview 1 (C++/CUDA)","Technical Interview 2 (Algorithms)","Technical Interview 3 (Domain Specific)","Hiring Manager Round","HR Round"]'::jsonb,
 '["C++","GPU Architecture","Parallel Computing","DSA"]'::jsonb,
 '₹25–60 LPA'),

('TCS',
 '["tcs","tata consultancy services","tata"]'::jsonb,
 'Service', 'Low',
 '["TCS NQT (National Qualifier Test)","Technical Interview","Managerial Round","HR Round"]'::jsonb,
 '["Aptitude","Basic DSA","OOP","DBMS"]'::jsonb,
 '₹3.5–7 LPA'),

('Infosys',
 '["infosys","infy"]'::jsonb,
 'Service', 'Low',
 '["HackWithInfy / Online Test","Technical Interview","HR Round"]'::jsonb,
 '["Aptitude","Basic Coding","Communication","DBMS"]'::jsonb,
 '₹3.5–6.5 LPA'),

('Accenture',
 '["accenture","acn"]'::jsonb,
 'Consulting', 'Medium',
 '["Online Assessment (Aptitude + Coding)","Communication Assessment","Technical Interview","HR Round"]'::jsonb,
 '["Aptitude","SQL","Communication","Problem Solving"]'::jsonb,
 '₹4.5–9 LPA'),

('Deloitte',
 '["deloitte","deloitte consulting"]'::jsonb,
 'Consulting', 'Medium',
 '["Online Aptitude Test","Group Discussion","Technical Interview","HR Round"]'::jsonb,
 '["Analytical Thinking","SQL","OOP","Case Studies"]'::jsonb,
 '₹6–12 LPA'),

('Razorpay',
 '["razorpay"]'::jsonb,
 'FinTech', 'High',
 '["Online Assessment (Coding)","Technical Interview 1 (DSA)","Technical Interview 2 (System Design)","Culture Fit Round","HR Round"]'::jsonb,
 '["DSA","System Design","Payments Domain","Problem Solving"]'::jsonb,
 '₹12–30 LPA'),

('L&T Technology Services',
 '["l&t","l&t technology","larsen toubro","ltts","l and t"]'::jsonb,
 'Core', 'Medium',
 '["Written Test (Technical + Aptitude)","Technical Interview 1 (Core Subjects)","Technical Interview 2 (Domain)","HR Round"]'::jsonb,
 '["C/C++","OS","Computer Networks","Embedded Systems"]'::jsonb,
 '₹4–10 LPA')

on conflict (name) do nothing;

-- ── Quick check ─────────────────────────────────────────────────────────────
-- select name, type, difficulty, jsonb_array_length(rounds) as rounds from public.companies order by id;
