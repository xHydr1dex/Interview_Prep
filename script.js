/* ================================================================
   INTERVIEW PREP ROADMAP GENERATOR — script.js
   ─────────────────────────────────────────────────────────────
   Phase tracking:
     ✅ Phase 2  — Data loading, form, company detection, loading animation
     ✅ Phase 3  — Roadmap engine (classify, difficulty, topics, questions, plan)
     ✅ Phase 4  — Dashboard rendering (all cards, accordion, tips, score ring)
     🔲 Phase 5  — Extra features (advanced progress, smart priorities)
     🔲 Phase 6  — Final polish
================================================================ */


/* ================================================================
   [1] GLOBAL STATE
================================================================ */

let companiesData   = [];
let questionsData   = {};
let companyInfoData = {};

let currentRoadmap  = null;
let userInput       = null;

let qFilterSaved    = false;   // Questions card: show only bookmarked questions

/* ── External database (Supabase) ──────────────────────────────
   Fill these in to load company data from your Supabase project.
   Leave blank to use the bundled data/companies.json instead.
   The anon key is a PUBLIC, read-only key — safe to ship in the
   browser as long as the table has only a SELECT (read) RLS policy.
   Setup steps + schema/seed are in data/supabase_setup.sql.        */
const SUPABASE = {
    // Loaded at runtime from config.js (gitignored locally; generated from
    // environment variables at build time on Vercel). Blank → local JSON.
    url:     (window.APP_CONFIG && window.APP_CONFIG.SUPABASE_URL)      || '',
    anonKey: (window.APP_CONFIG && window.APP_CONFIG.SUPABASE_ANON_KEY) || '',
    table:   'companies',
};
function supabaseConfigured() { return !!(SUPABASE.url && SUPABASE.anonKey); }


/* ================================================================
   [1b] SHARED HELPERS — ✅ Phase 5
================================================================ */

/* Avatar gradient by company type — used by header card + comparison */
function typeGradient(type) {
    const colors = {
        'Product':    'linear-gradient(135deg, #0ea5e9, #38bdf8)',
        'Service':    'linear-gradient(135deg, #0d9488, #14b8a6)',
        'Core':       'linear-gradient(135deg, #d97706, #f59e0b)',
        'Consulting': 'linear-gradient(135deg, #7c3aed, #a78bfa)',
        'FinTech':    'linear-gradient(135deg, #059669, #34d399)',
    };
    return colors[type] || colors['Product'];
}

/* ── localStorage progress persistence ── */
function getProgressKey() {
    if (!currentRoadmap) return null;
    const { company, userInput: u } = currentRoadmap;
    return `iprg::progress::${company.name}::${u.role}::${u.branch}::${u.yoe}`;
}

function saveProgress() {
    const key = getProgressKey();
    if (!key) return;
    const checkedIds = Array.from(document.querySelectorAll('.task-cb:checked'))
        .map(cb => cb.id);
    try { localStorage.setItem(key, JSON.stringify(checkedIds)); } catch (e) {}
}

function loadProgress() {
    const key = getProgressKey();
    if (!key) return [];
    try { return JSON.parse(localStorage.getItem(key)) || []; } catch (e) { return []; }
}

/* ── Shared global storage layer (notes, bookmarks, practice, streak) ──
   These are GLOBAL (keyed by question id / date), not per-roadmap, so your
   study history, notes and saved questions persist across searches. */
const STORE = {
    get(key, fallback) {
        try {
            const v = localStorage.getItem('iprg::' + key);
            return v === null ? fallback : JSON.parse(v);
        } catch (e) { return fallback; }
    },
    set(key, val) {
        try { localStorage.setItem('iprg::' + key, JSON.stringify(val)); } catch (e) {}
    }
};

/* YYYY-MM-DD for "today" (local) — the key for activity tracking */
function dateKey(d) {
    d = d || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ── Bookmarks (Set of question ids) ── */
function getBookmarks()        { return STORE.get('bookmarks', []); }
function isBookmarked(qid)      { return getBookmarks().includes(qid); }
function toggleBookmark(qid) {
    const list = getBookmarks();
    const i = list.indexOf(qid);
    if (i >= 0) list.splice(i, 1); else list.push(qid);
    STORE.set('bookmarks', list);
    return i < 0; // true if now bookmarked
}

/* ── Notes ({ qid: text }) ── */
function getNotes()            { return STORE.get('notes', {}); }
function getNote(qid)          { return getNotes()[qid] || ''; }
function setNote(qid, text) {
    const notes = getNotes();
    if (text.trim()) notes[qid] = text; else delete notes[qid];
    STORE.set('notes', notes);
}

/* ── Practice mastery ({ qid: 'got' | 'review' }) ── */
function getPracticeState()    { return STORE.get('practice', {}); }
function setPracticeResult(qid, result) {
    const p = getPracticeState();
    p[qid] = result;
    STORE.set('practice', p);
}

/* ── Daily goal + activity log ── */
function getDailyGoal()        { return STORE.get('dailyGoal', 5); }
function setDailyGoal(n)       { STORE.set('dailyGoal', Math.max(1, Math.min(20, n))); }

function getActivity()         { return STORE.get('activity', {}); }
function logActivity(n) {
    n = n || 1;
    const act = getActivity();
    const k = dateKey();
    act[k] = (act[k] || 0) + n;
    STORE.set('activity', act);
    renderStreak();
}

/* Consecutive-day streak ending today (or yesterday if today is still empty) */
function computeStreak() {
    const act = getActivity();
    let streak = 0;
    const d = new Date(); d.setHours(0, 0, 0, 0);
    if (!act[dateKey(d)]) d.setDate(d.getDate() - 1);  // today not started yet → look back
    while (act[dateKey(d)] > 0) {
        streak++;
        d.setDate(d.getDate() - 1);
    }
    return streak;
}

/* ── Calendar date helpers (for countdown + weekly distribution) ── */
function addDays(date, days) {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
}

function formatDateShort(date) {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/* Returns "Jun 27 – Jul 3" for a given week index (0-based) starting today */
function getWeekDateRange(weekIndex) {
    const start = addDays(new Date(), weekIndex * 7);
    const end   = addDays(start, 6);
    return `${formatDateShort(start)} – ${formatDateShort(end)}`;
}

/* ── Topic → study resource links (generated, always valid) ── */
function getTopicResources(topicName) {
    const slug = topicName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const q    = encodeURIComponent(topicName + ' interview questions');
    return [
        { label: 'LeetCode',  url: `https://leetcode.com/tag/${slug}/` },
        { label: 'GeeksforGeeks', url: `https://www.geeksforgeeks.org/?s=${encodeURIComponent(topicName)}` },
        { label: 'YouTube',   url: `https://www.youtube.com/results?search_query=${q}` },
    ];
}

/* ── Shareable URL (encode/restore form state) ── */
function updateShareURL(input) {
    const params = new URLSearchParams({
        company: input.rawInput || input.company.name,
        role:    input.role,
        branch:  input.branch,
        yoe:     input.yoe,
    });
    if (input.interviewDate) params.set('date', input.interviewDate);
    const newUrl = `${location.pathname}?${params.toString()}`;
    history.replaceState(null, '', newUrl);
}

function getShareURL() {
    return location.href;
}


/* ================================================================
   [2] DATA LOADING — ✅ Phase 2
================================================================ */

/* Map a Supabase row (snake_case) → the app's company object (camelCase) */
function mapCompanyRow(r) {
    return {
        name:        r.name,
        aliases:     r.aliases || [],
        type:        r.type,
        difficulty:  r.difficulty,
        rounds:      r.rounds || [],
        hiringFocus: r.hiring_focus || [],
        avgPackage:  r.avg_package || '',
    };
}

/* Generic Supabase REST read — fetch every row of a table (no SDK) */
async function supabaseSelect(table, order) {
    const url = `${SUPABASE.url}/rest/v1/${table}?select=*` + (order ? `&order=${order}` : '');
    const res = await fetch(url, {
        headers: {
            apikey: SUPABASE.anonKey,
            Authorization: `Bearer ${SUPABASE.anonKey}`,
        },
    });
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('no rows returned');
    return rows;
}

/* Read all companies from Supabase */
async function loadCompaniesFromSupabase() {
    const rows = await supabaseSelect(SUPABASE.table, 'id');
    return rows.map(mapCompanyRow);
}

/* Rebuild the nested { type: { topic: [questions] } } shape from flat rows */
function buildQuestionsFromRows(rows) {
    const out = {};
    rows.forEach(r => {
        (out[r.company_type] || (out[r.company_type] = {}));
        (out[r.company_type][r.topic] || (out[r.company_type][r.topic] = []));
        out[r.company_type][r.topic].push({
            id: r.id, question: r.question, difficulty: r.difficulty, hint: r.hint,
        });
    });
    return out;
}

/* Rebuild the { companyName: {...info} } shape from company_info rows */
function buildCompanyInfoFromRows(rows) {
    const out = {};
    rows.forEach(r => {
        out[r.name] = {
            about:          r.about,
            founded:        r.founded,
            headquarters:   r.headquarters,
            products:       r.products || [],
            hiringFocus:    r.hiring_focus,
            interviewStyle: r.interview_style,
            tips:           r.tips || {},
        };
    });
    return out;
}

async function loadCompanies() {
    // 1) Try the external database first (if configured)
    if (supabaseConfigured()) {
        try {
            companiesData = await loadCompaniesFromSupabase();
            console.log(`✅ Loaded ${companiesData.length} companies from Supabase`);
            populateCompanyAutocomplete();
            return;
        } catch (err) {
            console.warn('⚠️ Supabase load failed — falling back to local JSON:', err.message);
        }
    }

    // 2) Fallback: bundled JSON (also the default when Supabase isn't set up)
    try {
        const res = await fetch('data/companies.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        companiesData = await res.json();
        console.log(`✅ Loaded ${companiesData.length} companies (local JSON)`);
        populateCompanyAutocomplete();
    } catch (err) {
        console.error('Failed to load companies.json:', err);
        console.warn('Run via Live Server, not file://');
    }
}

async function loadQuestions() {
    // 1) Supabase first (if configured)
    if (supabaseConfigured()) {
        try {
            const rows = await supabaseSelect('questions', 'ord');
            questionsData = buildQuestionsFromRows(rows);
            console.log(`✅ Loaded ${rows.length} questions from Supabase`);
            return;
        } catch (err) {
            console.warn('⚠️ Supabase questions load failed — using local JSON:', err.message);
        }
    }
    // 2) Fallback: bundled JSON
    try {
        const res = await fetch('data/questions.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        questionsData = await res.json();
        console.log('✅ Loaded questions database (local JSON)');
    } catch (err) {
        console.error('Failed to load questions.json:', err);
    }
}

async function loadCompanyInfo() {
    // 1) Supabase first (if configured)
    if (supabaseConfigured()) {
        try {
            const rows = await supabaseSelect('company_info', 'name');
            companyInfoData = buildCompanyInfoFromRows(rows);
            console.log(`✅ Loaded ${rows.length} company-info rows from Supabase`);
            return;
        } catch (err) {
            console.warn('⚠️ Supabase company_info load failed — using local JSON:', err.message);
        }
    }
    // 2) Fallback: bundled JSON
    try {
        const res = await fetch('data/companyInfo.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        companyInfoData = await res.json();
        console.log('✅ Loaded company info database (local JSON)');
    } catch (err) {
        console.error('Failed to load companyInfo.json:', err);
    }
}

async function loadAllData() {
    console.log('Loading data files in parallel...');
    await Promise.all([loadCompanies(), loadQuestions(), loadCompanyInfo()]);
    console.log('✅ All data ready.');
}


/* ================================================================
   [3] ENGINE FUNCTIONS — ✅ Phase 3
================================================================ */

function classifyCompany(company) {
    return company.type;
}

function calculateDifficulty(yoe) {
    const map = { "0-1": "Easy", "1-3": "Medium", "3-5": "Medium-Hard", "5+": "Hard" };
    return map[yoe] || "Medium";
}

function selectTopics(companyType, role, yoe) {
    const topicSets = {
        "Product":    ["Arrays", "Strings", "Linked List", "Trees", "Graphs",
                       "Dynamic Programming", "OS", "DBMS", "OOP", "System Design"],
        "Service":    ["Arrays", "Strings", "OOP", "DBMS", "OS Basics", "Aptitude"],
        "Core":       ["C/C++", "OS", "Computer Networks", "DBMS", "Pointers"],
        "Consulting": ["SQL", "Aptitude", "OOP", "DBMS", "Problem Solving"],
        "FinTech":    ["Arrays", "OOP", "DBMS", "System Design", "Problem Solving"]
    };

    let topics = [...(topicSets[companyType] || topicSets["Product"])];

    // Remove System Design for junior/fresher candidates
    if (["0-1", "1-3"].includes(yoe)) {
        topics = topics.filter(t => t !== "System Design");
    }

    return topics;
}

function assignTopicPriority(topics, companyType, yoe) {
    const mustMap = {
        "Product":    ["Arrays", "Dynamic Programming", "Trees", "Strings", "Graphs"],
        "Service":    ["Arrays", "Strings", "OOP"],
        "Core":       ["C/C++", "OS", "Pointers"],
        "Consulting": ["SQL", "Aptitude"],
        "FinTech":    ["Arrays", "System Design", "DBMS"]
    };
    const recommendedMap = {
        "Product":    ["Linked List", "OS", "DBMS", "OOP", "System Design"],
        "Service":    ["DBMS", "OS Basics"],
        "Core":       ["Computer Networks", "DBMS"],
        "Consulting": ["OOP", "DBMS", "Problem Solving"],
        "FinTech":    ["OOP", "Problem Solving"]
    };

    const must        = mustMap[companyType]        || [];
    const recommended = recommendedMap[companyType] || [];

    return topics.map(name => ({
        name,
        priority: must.includes(name) ? "must"
                : recommended.includes(name) ? "recommended"
                : "optional"
    }));
}

function getQuestions(companyType, topics, difficulty) {
    const result   = {};
    const typeBank = questionsData[companyType];
    if (!typeBank) { topics.forEach(t => { result[t] = []; }); return result; }

    const diffOrder = {
        "Easy":        ["Easy", "Medium", "Hard"],
        "Medium":      ["Easy", "Medium", "Hard"],
        "Medium-Hard": ["Medium", "Hard", "Easy"],
        "Hard":        ["Hard", "Medium", "Easy"]
    };
    const order = diffOrder[difficulty] || ["Easy", "Medium", "Hard"];

    topics.forEach(topicName => {
        const qs = typeBank[topicName];
        if (!qs || !qs.length) { result[topicName] = []; return; }

        const sorted = [...qs].sort((a, b) => {
            const ai = order.indexOf(a.difficulty);
            const bi = order.indexOf(b.difficulty);
            return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
        });
        result[topicName] = sorted.slice(0, 10);
    });

    return result;
}

function estimatePreparationTime(companyType, yoe, role) {
    const matrix = {
        "Product":    { "0-1": 4,  "1-3": 6,  "3-5": 8,  "5+": 10 },
        "Service":    { "0-1": 2,  "1-3": 3,  "3-5": 4,  "5+": 4  },
        "Core":       { "0-1": 3,  "1-3": 4,  "3-5": 5,  "5+": 6  },
        "Consulting": { "0-1": 3,  "1-3": 4,  "3-5": 5,  "5+": 6  },
        "FinTech":    { "0-1": 5,  "1-3": 6,  "3-5": 8,  "5+": 10 }
    };
    return (matrix[companyType] || matrix["Product"])[yoe] || 4;
}

function generateStudyPlan(topics, prepWeeks) {
    const plan = [];

    if (prepWeeks <= 1) {
        plan.push({
            week: 1, label: "Week 1",
            tasks: [...topics.map(t => t.name), "Quick Revision", "Mock Interview Practice"]
        });
        return plan;
    }

    const studyWeeks    = prepWeeks - 1;
    const topicsPerWeek = Math.ceil(topics.length / studyWeeks);

    for (let w = 0; w < studyWeeks; w++) {
        const slice = topics.slice(w * topicsPerWeek, (w + 1) * topicsPerWeek);
        if (slice.length === 0) continue;
        plan.push({ week: w + 1, label: `Week ${w + 1}`, tasks: slice.map(t => t.name) });
    }

    plan.push({
        week: prepWeeks, label: `Week ${prepWeeks}`,
        tasks: [
            "Full Mock Interview (DSA Round)",
            "Mock System Design Interview",
            "Revise all weak topics",
            "Practice HR & behavioral answers",
            "Research company's recent products"
        ]
    });

    return plan;
}

function generateRoadmap(inputData) {
    console.log('⚙️  Running engine for:', inputData.company.name);

    const company     = inputData.company;
    const companyInfo = companyInfoData[company.name] || null;
    const companyType = classifyCompany(company);
    const difficulty  = calculateDifficulty(inputData.yoe);
    const topicNames  = selectTopics(companyType, inputData.role, inputData.yoe);
    const topics      = assignTopicPriority(topicNames, companyType, inputData.yoe);
    const questions   = getQuestions(companyType, topicNames, difficulty);
    const prepWeeks   = estimatePreparationTime(companyType, inputData.yoe, inputData.role);
    const studyPlan   = generateStudyPlan(topics, prepWeeks);

    currentRoadmap = {
        company, companyInfo,
        userInput: inputData,
        companyType, difficulty,
        topics, questions, studyPlan, prepWeeks,
        readiness: 0
    };

    console.log('✅ Roadmap ready | Type:', companyType, '| Difficulty:', difficulty,
                '| Topics:', topicNames.length, '| Weeks:', prepWeeks);
    return currentRoadmap;
}

/**
 * calculateReadinessScore(completedCount, totalCount, difficulty)
 * Scores the user 0–100 based on task completion.
 * Harder company types have a lower score ceiling —
 * it's genuinely harder to be "ready" for Google than for TCS.
 */
function calculateReadinessScore(completedCount, totalCount, difficulty) {
    if (totalCount === 0) return 0;
    if (completedCount === totalCount) return 100; // Full completion always = 100

    const completionRatio = completedCount / totalCount;
    const modifiers = {
        "Easy":        1.00,
        "Medium":      0.92,
        "Medium-Hard": 0.85,
        "Hard":        0.78
    };
    const modifier = modifiers[difficulty] || 0.90;
    return Math.min(Math.round(completionRatio * 100 * modifier), 100);
}

function triggerConfetti(fullCelebration) {
    const colors = ['#38bdf8', '#7dd3fc', '#4ade80', '#fbbf24', '#f472b6', '#a78bfa', '#fb923c'];
    const count  = fullCelebration ? 120 : 40;
    const layer  = document.createElement('div');
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden;';
    document.body.appendChild(layer);

    for (let i = 0; i < count; i++) {
        const el    = document.createElement('div');
        const color = colors[i % colors.length];
        const size  = Math.random() * 7 + 3;
        const left  = Math.random() * 100;
        const delay = Math.random() * (fullCelebration ? 1.4 : 0.35);
        const dur   = Math.random() * 1.5 + 1.8;

        el.style.cssText = `
            position:absolute;top:-12px;left:${left}vw;
            width:${size}px;height:${size * (Math.random() > 0.5 ? 1 : 0.35)}px;
            background:${color};border-radius:${Math.random() > 0.4 ? '50%' : '2px'};
            animation:cfFall ${dur}s ${delay}s ease-in forwards;
        `;
        layer.appendChild(el);
    }

    setTimeout(() => layer.remove(), 4500);
}


/* ================================================================
   [4] RENDER FUNCTIONS — ✅ Phase 4
   ─────────────────────────────────────────────────────────────
   Each function reads currentRoadmap and writes to a specific
   section of the dashboard. They are independent — the order
   in renderDashboard() is just for visual top-to-bottom flow.
================================================================ */

/**
 * renderCompanyCard() — ✅ Phase 2
 * Fills the header card: avatar, name, badges, about, product tags.
 */
function renderCompanyCard() {
    if (!currentRoadmap) return;
    const { company, companyInfo, userInput: input } = currentRoadmap;

    // Avatar
    const avatarEl = document.getElementById('company-avatar');
    avatarEl.textContent = company.name.charAt(0).toUpperCase();
    avatarEl.style.background = typeGradient(company.type);

    document.getElementById('company-name-text').textContent = company.name;

    document.getElementById('badge-row').innerHTML = `
        <span class="badge badge-type">${company.type} Company</span>
        <span class="badge badge-diff">${company.difficulty} Difficulty</span>
        <span class="badge badge-role">${input.role}</span>
    `;

    const aboutEl = document.getElementById('company-about');
    aboutEl.textContent = (companyInfo && companyInfo.about)
        ? companyInfo.about
        : `${company.name} is a ${company.type.toLowerCase()} company.`;

    const tagsEl = document.getElementById('products-tags');
    tagsEl.innerHTML = (companyInfo && companyInfo.products && companyInfo.products.length)
        ? companyInfo.products.map(p => `<span class="prod-tag">${p}</span>`).join('')
        : '<span class="prod-tag">Profile coming soon</span>';

    const roundsLabel = document.getElementById('rounds-company-label');
    if (roundsLabel) roundsLabel.textContent = `Rounds at ${company.name}`;
}

/**
 * renderStats() — ✅ Phase 4
 * Updates the 4 quick-stat numbers in the stat strip.
 */
function renderStats() {
    if (!currentRoadmap) return;
    const { company, topics, prepWeeks, difficulty } = currentRoadmap;

    document.getElementById('stat-rounds').textContent    = company.rounds.length;
    document.getElementById('stat-duration').textContent  = `${prepWeeks} Wks`;
    document.getElementById('stat-topics').textContent    = topics.length;
    document.getElementById('stat-difficulty').textContent = difficulty;
}

/**
 * renderCountdown() — Phase 5
 * Shows "X days left" chip if the user supplied an interview date.
 * Highlights red when ≤ 14 days away.
 */
function renderCountdown() {
    const chip = document.getElementById('countdown-chip');
    if (!chip || !currentRoadmap) return;

    const dateStr = currentRoadmap.userInput.interviewDate;
    if (!dateStr) { chip.style.display = 'none'; return; }

    const target = new Date(dateStr + 'T00:00:00');
    const today  = new Date(); today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));

    const numEl  = document.getElementById('cd-num');
    const lblEl  = chip.querySelector('.cd-lbl');
    const dateEl = document.getElementById('cd-date');

    chip.style.display = 'flex';

    if (diffDays < 0) {
        numEl.textContent  = '✓';
        lblEl.textContent  = 'date passed';
        dateEl.textContent = formatDateShort(target);
        chip.classList.remove('cd-urgent');
    } else {
        numEl.textContent  = diffDays;
        lblEl.textContent  = diffDays === 1 ? 'day left' : 'days left';
        dateEl.textContent = target.toLocaleDateString('en-US',
            { month: 'short', day: 'numeric', year: 'numeric' });
        chip.classList.toggle('cd-urgent', diffDays <= 14);
    }
}

/**
 * renderRoundsTimeline() — ✅ Phase 4
 *
 * Builds: [circle 1] [connector] [circle 2] [connector] ... [circle N]
 * No connector after the final round.
 */
function renderRoundsTimeline() {
    if (!currentRoadmap) return;
    const { company } = currentRoadmap;
    const container   = document.getElementById('rounds-timeline');
    container.innerHTML = '';

    company.rounds.forEach((roundName, index) => {

        const item = document.createElement('div');
        item.className = 'round-item';
        item.setAttribute('data-num', String(index + 1).padStart(2, '0'));
        item.innerHTML = `<div class="round-name">${roundName}</div>`;
        container.appendChild(item);

        // Arrow connector between rounds (omitted after the last)
        if (index < company.rounds.length - 1) {
            const arrow = document.createElement('div');
            arrow.className = 'round-arrow';
            container.appendChild(arrow);
        }
    });
}

/**
 * renderTopics() — ✅ Phase 4
 *
 * Creates color-coded chips for every topic.
 * CSS class (topic-must / topic-recommended / topic-optional)
 * controls the red / amber / green color automatically.
 */
function renderTopics() {
    if (!currentRoadmap) return;
    const { topics } = currentRoadmap;
    const container  = document.getElementById('topics-grid');
    container.innerHTML = '';

    topics.forEach(topic => {
        const chip    = document.createElement('div');
        chip.className = `topic-chip topic-${topic.priority}`;
        chip.innerHTML = `
            <span class="topic-dot"></span>
            <span>${topic.name}</span>
        `;
        container.appendChild(chip);
    });
}

/**
 * renderCompactRoadmap() — replaces renderSchedule()
 *
 * Fills the compact right-column widget with one row per week.
 * Each row shows: week number, first topic, task count, mini progress bar.
 * Clicking any row opens the full roadmap modal.
 */
function renderCompactRoadmap() {
    if (!currentRoadmap) return;
    const { studyPlan } = currentRoadmap;
    const container = document.getElementById('compact-weeks');
    if (!container) return;
    container.innerHTML = '';

    studyPlan.forEach(week => {
        const topicTitle = week.tasks[0] || `Week ${week.week}`;
        const total      = week.tasks.length;

        const row = document.createElement('div');
        row.className = 'compact-week-row';
        row.innerHTML = `
            <div class="cw-left">
                <span class="cw-num">W${week.week}</span>
                <span class="cw-topic">${topicTitle}</span>
            </div>
            <div class="cw-right">
                <span class="cw-count" id="cw-count-${week.week}">0/${total}</span>
                <div class="cw-track"><div class="cw-fill" id="cw-fill-${week.week}" style="width:0%"></div></div>
            </div>
        `;
        row.addEventListener('click', openRoadmapModal);
        container.appendChild(row);
    });
}

function openRoadmapModal() {
    document.getElementById('roadmap-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeRoadmapModal() {
    document.getElementById('roadmap-modal').classList.remove('open');
    document.body.style.overflow = '';
}

/**
 * renderRoadmap() — ✅ Phase 4
 *
 * Creates week blocks, each containing checkbox tasks.
 * Checkboxes are handled via event delegation (wired in DOMContentLoaded)
 * so we don't need to add listeners per checkbox here.
 *
 * Each checkbox has:
 *   id  = "cb-w{week}-t{taskIndex}"
 *   data-task = task name (useful for future save/restore of state)
 */
function renderRoadmap() {
    if (!currentRoadmap) return;
    const { studyPlan } = currentRoadmap;
    const container     = document.getElementById('roadmap-weeks');
    container.innerHTML = '';

    // Show calendar date ranges only when the user set an interview date
    const showDates = !!currentRoadmap.userInput.interviewDate;

    studyPlan.forEach(week => {

        // Build the checkbox list HTML for this week
        const tasksHTML = week.tasks.map((task, tIdx) => {
            const cbId = `cb-w${week.week}-t${tIdx}`;
            return `
                <div class="week-task">
                    <input type="checkbox" class="task-cb" id="${cbId}" data-task="${task}">
                    <label class="task-label" for="${cbId}">${task}</label>
                </div>
            `;
        }).join('');

        const dateLabel = showDates
            ? `<div class="week-dates">${getWeekDateRange(week.week - 1)}</div>`
            : '';

        const block    = document.createElement('div');
        block.className = 'week-block';
        block.innerHTML = `
            <div class="week-label">
                <div class="week-num">${week.week}</div>
                <div class="week-word">Week</div>
                ${dateLabel}
            </div>
            <div class="week-tasks">${tasksHTML}</div>
        `;

        container.appendChild(block);
    });

    // Restore any previously saved checkbox state for this exact roadmap
    const savedIds = loadProgress();
    if (savedIds.length) {
        savedIds.forEach(id => {
            const cb = document.getElementById(id);
            if (cb) cb.checked = true;
        });
        // Mark already-complete weeks as celebrated so we don't re-fire confetti on load
        currentRoadmap.celebratedWeeks = new Set();
        currentRoadmap.studyPlan.forEach(week => {
            const cbs     = document.querySelectorAll(`input[id^="cb-w${week.week}-t"]`);
            const checked = document.querySelectorAll(`input[id^="cb-w${week.week}-t"]:checked`);
            if (cbs.length && cbs.length === checked.length) {
                currentRoadmap.celebratedWeeks.add(week.week);
            }
        });
    }

    // Sync progress bar / score with restored (or empty) state
    updateProgress();
}

/* Topics where writing & running code makes sense (DSA + language fundamentals).
   "Core subject" theory topics — OS, DBMS, Computer Networks, OOP, System Design,
   Aptitude, SQL, Problem Solving — are NOT here, so they get no "Solve" button. */
const CODING_TOPICS = new Set([
    'Arrays', 'Strings', 'Linked List', 'Trees', 'Graphs',
    'Dynamic Programming', 'C/C++', 'Pointers'
]);

/**
 * renderQuestions() — ✅ Phase 4
 *
 * Builds one accordion group per topic.
 * Accordion open/close is handled by the delegated listener
 * on #questions-accordion set up in DOMContentLoaded (Phase 2).
 */
function renderQuestions() {
    if (!currentRoadmap) return;
    const { questions } = currentRoadmap;
    const container     = document.getElementById('questions-accordion');
    container.innerHTML = '';

    let shownGroups = 0;

    // questions is { topicName: [question, ...], ... }
    Object.entries(questions).forEach(([topicName, topicQs]) => {

        if (!topicQs || topicQs.length === 0) return;

        // Apply the "Saved" filter — only bookmarked questions when active
        const visibleQs = qFilterSaved
            ? topicQs.filter(q => isBookmarked(q.id))
            : topicQs;

        if (visibleQs.length === 0) return;   // skip topics with nothing to show
        shownGroups++;

        // Coding topics get a "Solve" button; core-subject theory topics don't
        const isCoding = CODING_TOPICS.has(topicName);

        // Build question list HTML (with star + note controls)
        const qListHTML = visibleQs.map((q, idx) => {
            const diffClass = 'q-' + q.difficulty.toLowerCase();
            const starred   = isBookmarked(q.id);
            const noteText  = getNote(q.id);
            const hasNote   = !!noteText;
            return `
                <div class="q-item" data-qid="${q.id}">
                    <span class="q-num">${idx + 1}.</span>
                    <div class="q-main">
                        <span class="q-text">${q.question}</span>
                        <div class="q-note-wrap${hasNote ? ' open' : ''}">
                            <textarea class="q-note-input" data-qid="${q.id}"
                                placeholder="Add a personal note — approach, mistakes, links...">${noteText.replace(/</g, '&lt;')}</textarea>
                        </div>
                    </div>
                    <span class="q-badge ${diffClass}">${q.difficulty}</span>
                    <div class="q-actions">
                        ${isCoding ? `<button class="q-solve" data-qid="${q.id}" title="Solve in code editor" type="button">&lt;/&gt;</button>` : ''}
                        <button class="q-note-btn${hasNote ? ' has-note' : ''}" data-qid="${q.id}" title="Add note" type="button">✎</button>
                        <button class="q-star${starred ? ' starred' : ''}" data-qid="${q.id}" title="Bookmark" type="button">${starred ? '★' : '☆'}</button>
                    </div>
                </div>
            `;
        }).join('');

        // Practice resource links for this topic (open in new tab)
        const resources = getTopicResources(topicName);
        const resHTML = `
            <div class="q-resources">
                <span class="q-res-label">Practice</span>
                ${resources.map(r =>
                    `<a class="q-res-btn" href="${r.url}" target="_blank" rel="noopener">${r.label} ↗</a>`
                ).join('')}
            </div>`;

        const group    = document.createElement('div');
        group.className = 'acc-group' + (qFilterSaved ? ' open' : ''); // auto-open when filtering
        group.innerHTML = `
            <div class="acc-header">
                <span>${topicName}</span>
                <div style="display:flex;align-items:center;gap:0.5rem;">
                    <span class="acc-count">${visibleQs.length} Question${visibleQs.length === 1 ? '' : 's'}</span>
                    <span class="acc-arrow">▼</span>
                </div>
            </div>
            <div class="acc-body">
                ${qListHTML}
                ${resHTML}
            </div>
        `;

        container.appendChild(group);
    });

    // Empty state when the Saved filter yields nothing
    if (shownGroups === 0) {
        container.innerHTML = `
            <div class="q-empty-saved">
                ${qFilterSaved
                    ? '★ No saved questions yet. Tap the star on any question to bookmark it.'
                    : 'No questions available.'}
            </div>`;
    }
}

/* Toggle the "Saved" filter on the Questions card */
function toggleSavedFilter() {
    qFilterSaved = !qFilterSaved;
    const btn = document.getElementById('q-filter-saved');
    if (btn) {
        btn.classList.toggle('active', qFilterSaved);
        btn.textContent = qFilterSaved ? '★ Showing Saved' : '★ Saved';
    }
    renderQuestions();
}

/* Delegated handler for star + note buttons inside the questions accordion */
function handleQuestionAction(event) {
    const solve = event.target.closest('.q-solve');
    if (solve) {
        openCodeEditor(solve.getAttribute('data-qid'));
        return;
    }

    const star = event.target.closest('.q-star');
    if (star) {
        const qid = star.getAttribute('data-qid');
        const now = toggleBookmark(qid);
        star.classList.toggle('starred', now);
        star.textContent = now ? '★' : '☆';
        // If filtering by saved and this was un-starred, drop it from view
        if (qFilterSaved && !now) renderQuestions();
        return;
    }

    const noteBtn = event.target.closest('.q-note-btn');
    if (noteBtn) {
        const item = noteBtn.closest('.q-item');
        const wrap = item && item.querySelector('.q-note-wrap');
        if (wrap) {
            const opening = !wrap.classList.contains('open');
            wrap.classList.toggle('open', opening);
            if (opening) {
                const ta = wrap.querySelector('.q-note-input');
                if (ta) ta.focus();
            }
        }
    }
}

/* Delegated input handler — saves notes as the user types (per question) */
function handleNoteInput(event) {
    const ta = event.target.closest('.q-note-input');
    if (!ta) return;
    const qid = ta.getAttribute('data-qid');
    setNote(qid, ta.value);
    // Reflect note presence on the toggle button
    const item    = ta.closest('.q-item');
    const noteBtn = item && item.querySelector('.q-note-btn');
    if (noteBtn) noteBtn.classList.toggle('has-note', !!ta.value.trim());
}

/* ── Tip helper functions ──────────────────────────────────────
   Used as fallback when companyInfo.tips doesn't exist.
   Each returns an array of tip strings for that company type.
──────────────────────────────────────────────────────────────── */

function getGenericCodingTips(companyType) {
    const tips = {
        "Product":    ["Practice LeetCode Medium and Hard problems daily",
                       "Always explain your thought process before coding",
                       "Discuss time and space complexity for every solution",
                       "Start with brute force, then optimize step by step"],
        "Service":    ["Focus on arrays, strings, and basic data structures",
                       "Practice simple sorting and searching algorithms",
                       "Know one language very well: Java, Python, or C++",
                       "Write clean, readable code with meaningful variable names"],
        "Core":       ["Master C and C++ pointer manipulation thoroughly",
                       "Practice bit manipulation and low-level operations",
                       "Implement common data structures without using STL",
                       "Understand stack vs heap, malloc vs new, memory leaks"],
        "Consulting": ["Practice SQL queries: JOINs, GROUP BY, subqueries",
                       "Solve medium-difficulty aptitude problems daily",
                       "Know OOP concepts with real-world business examples",
                       "Practice breaking complex problems into smaller steps"],
        "FinTech":    ["Practice Medium-Hard LeetCode problems consistently",
                       "Focus on concurrency, idempotency, and caching patterns",
                       "Know distributed systems: CAP theorem, consistency models",
                       "Understand payment flows and financial data modeling"]
    };
    return tips[companyType] || tips["Product"];
}

function getGenericBehavioralTips(companyType) {
    const tips = {
        "Product":    ["Use STAR format: Situation, Task, Action, Result",
                       "Quantify impact with numbers: 'reduced latency by 40%'",
                       "Prepare 5–6 strong stories from past projects",
                       "Show ownership — things you drove completely end-to-end"],
        "Service":    ["Show positive attitude and genuine willingness to learn",
                       "Prepare a strong 'Tell me about yourself' answer",
                       "Demonstrate flexibility and adaptability to any project",
                       "Show good communication skills — speak clearly and confidently"],
        "Core":       ["Show passion for engineering products and hardware",
                       "Share examples of debugging complex hardware/software issues",
                       "Demonstrate project experience with microcontrollers or circuits",
                       "Explain technical concepts clearly to non-technical audiences"],
        "Consulting": ["Show structured, analytical thinking in every answer",
                       "Demonstrate leadership and initiative with clear examples",
                       "Show flexibility and interest in diverse client industries",
                       "Prepare for case studies: decompose problems logically"],
        "FinTech":    ["Show passion for solving real-world financial problems",
                       "Demonstrate full ownership of features end-to-end",
                       "Prepare examples of handling high-pressure production issues",
                       "Show bias for action and data-driven decision making"]
    };
    return tips[companyType] || tips["Product"];
}

function getGenericSystemDesignTips(companyType) {
    const tips = {
        "Product":    ["Always clarify requirements and estimate scale first",
                       "Know trade-offs: SQL vs NoSQL, monolith vs microservices",
                       "Practice designing: URL shortener, Twitter, WhatsApp feed",
                       "Study CAP theorem and distributed system consistency models"],
        "Service":    ["Know basic client-server and n-tier architecture",
                       "Understand the flow from browser → server → database",
                       "Know what a REST API is and how HTTP methods work",
                       "Understand basic database design and when to normalize"],
        "Core":       ["Know embedded systems architecture and hardware interfaces",
                       "Study communication protocols: UART, SPI, I2C, CAN bus",
                       "Understand OS scheduling, memory management, and IPC",
                       "Study the OSI network model and its seven layers in depth"],
        "Consulting": ["Know database design: ER diagrams and normalization",
                       "Understand data warehousing concepts: OLAP vs OLTP",
                       "Know Agile, Scrum, and Kanban software delivery models",
                       "Basic cloud platform knowledge (AWS/Azure) is a strong plus"],
        "FinTech":    ["Design payment gateway, wallet, and fraud detection systems",
                       "Understand PCI-DSS compliance and payment security basics",
                       "Know Kafka, Redis, and message queue architectures",
                       "Study idempotency, retries, and distributed transaction safety"]
    };
    return tips[companyType] || tips["Product"];
}

function getGenericHRTips(companyType) {
    const tips = {
        "Product":    ["Research the company's mission and recent product launches",
                       "Prepare thoughtful questions about specific teams or projects",
                       "Show genuine curiosity about technology and its societal impact",
                       "Know WHY you want this company, not just any tech job"],
        "Service":    ["Show flexibility for relocation and diverse project types",
                       "Emphasize your learning agility and ability to adapt fast",
                       "Ask about training programs, mentorship, and career paths",
                       "Demonstrate long-term commitment and genuine growth interest"],
        "Core":       ["Research the company's domain: aerospace, automotive, telecom",
                       "Show passion for working on tangible physical products",
                       "Ask about specific domain projects and the tech stack used",
                       "Show openness to deep, niche, long-term technical work"],
        "Consulting": ["Research the specific service line you are applying to",
                       "Show genuine interest in diverse industries the firm serves",
                       "Prepare questions about career growth trajectory and mentorship",
                       "Demonstrate real interest in client-facing problem solving"],
        "FinTech":    ["Research the company's product roadmap and recent news",
                       "Show genuine interest in solving India's financial infrastructure",
                       "Know about UPI, payment rails, BNPL, and banking APIs",
                       "Ask about engineering culture, on-call, and team autonomy"]
    };
    return tips[companyType] || tips["Product"];
}

/**
 * renderTips() — ✅ Phase 4
 *
 * Creates 4 tip cards. Prefers tips from companyInfo.json (company-specific),
 * falls back to generic tips per company type.
 *
 * Categories: Coding, Behavioral, System Design, HR & Culture
 */
function renderTips() {
    if (!currentRoadmap) return;
    const { companyInfo, companyType } = currentRoadmap;
    const container = document.getElementById('tips-grid');
    container.innerHTML = '';

    const categories = [
        {
            key:      'coding',
            icon:     '💻',
            title:    'Coding Tips',
            fallback: getGenericCodingTips(companyType)
        },
        {
            key:      'behavioral',
            icon:     '🗣️',
            title:    'Behavioral Tips',
            fallback: getGenericBehavioralTips(companyType)
        },
        {
            key:      'system_design',
            icon:     '🏗️',
            title:    'System Design',
            fallback: getGenericSystemDesignTips(companyType)
        },
        {
            key:      'hr',
            icon:     '🤝',
            title:    'HR & Culture',
            fallback: getGenericHRTips(companyType)
        }
    ];

    categories.forEach(cat => {
        // Use company-specific tips if available, else generic fallback
        const tipList = (companyInfo && companyInfo.tips && companyInfo.tips[cat.key])
            ? companyInfo.tips[cat.key]
            : cat.fallback;

        if (!tipList || tipList.length === 0) return;

        const card    = document.createElement('div');
        card.className = 'tip-card';
        card.innerHTML = `
            <div class="tip-head">
                <span class="tip-icon">${cat.icon}</span>
                <span>${cat.title}</span>
            </div>
            <ul class="tip-list">
                ${tipList.map(tip => `<li>${tip}</li>`).join('')}
            </ul>
        `;
        container.appendChild(card);
    });
}

/**
 * renderScore(score) — ✅ Phase 4
 *
 * Animates the SVG ring arc and updates score text + status.
 *
 * How the SVG arc works:
 *   stroke-dasharray  = 314  (full circumference of circle, fixed in CSS)
 *   stroke-dashoffset = 314  (means 0% filled — entirely hidden)
 *   stroke-dashoffset = 0    (means 100% filled — full circle)
 *   stroke-dashoffset = X    (means (1 - X/314)% filled)
 *
 *   So: offset = 314 × (1 - score/100)
 *   The CSS transition on this property smoothly animates the change.
 *
 * @param {number} score — 0 to 100
 */
function renderScore(score) {
    const CIRCUMFERENCE = 314; // 2 × π × 50 (radius in our SVG)

    // Animate the arc
    const arcEl = document.getElementById('score-arc');
    if (arcEl) {
        arcEl.style.strokeDashoffset = CIRCUMFERENCE * (1 - score / 100);
    }

    // Update the number inside the ring
    const numEl = document.getElementById('score-num');
    if (numEl) numEl.textContent = score;

    // Status text based on score ranges
    const statusEl = document.getElementById('score-status');
    const noteEl   = document.getElementById('score-note');

    const statuses = [
        { min: 0,  max: 1,   status: "Just Starting 🌱",     note: "Check off topics to start building your score." },
        { min: 1,  max: 30,  status: "Early Stage 📖",        note: "Good start! Keep working through the roadmap." },
        { min: 30, max: 55,  status: "Building Up 💪",        note: "Solid progress. Focus on must-study topics next." },
        { min: 55, max: 75,  status: "Getting There 🔥",      note: "More than halfway there. Tackle the hard topics." },
        { min: 75, max: 90,  status: "Almost Ready ⚡",       note: "You're well prepared. Polish any remaining gaps." },
        { min: 90, max: 101, status: "Interview Ready! 🎉",   note: "Excellent preparation. Go crush that interview!" }
    ];

    const match = statuses.find(s => score >= s.min && score < s.max) || statuses[0];
    if (statusEl) statusEl.textContent = match.status;
    if (noteEl)   noteEl.textContent   = match.note;

    // Keep global readiness in sync
    if (currentRoadmap) currentRoadmap.readiness = score;
}

/**
 * updateProgress() — ✅ Phase 4
 *
 * Called whenever any roadmap task checkbox changes.
 * Recalculates completion % → updates progress bar →
 * strikes through done labels → re-renders score.
 */
function updateProgress() {
    const allCheckboxes     = document.querySelectorAll('.task-cb');
    const checkedCheckboxes = document.querySelectorAll('.task-cb:checked');

    const total     = allCheckboxes.length;
    const completed = checkedCheckboxes.length;
    const percent   = total === 0 ? 0 : Math.round((completed / total) * 100);

    // Update the progress bar in the roadmap card header
    const fillEl  = document.getElementById('progress-fill');
    const labelEl = document.getElementById('progress-label');
    if (fillEl)  fillEl.style.width   = `${percent}%`;
    if (labelEl) labelEl.textContent  = `${percent}% Completed`;

    // Strike through labels of completed tasks
    allCheckboxes.forEach(cb => {
        const label = cb.nextElementSibling;
        if (label && label.classList.contains('task-label')) {
            label.classList.toggle('done', cb.checked);
        }
    });

    // Mini bars in score card use raw completion %, not readiness score
    const topicsBar = document.getElementById('bar-topics');
    const prepBar   = document.getElementById('bar-prep');
    if (topicsBar) topicsBar.style.width = `${percent}%`;
    if (prepBar)   prepBar.style.width   = `${percent}%`;

    // Update compact week rows + trigger confetti on completion
    if (currentRoadmap) {
        if (!currentRoadmap.celebratedWeeks) currentRoadmap.celebratedWeeks = new Set();

        currentRoadmap.studyPlan.forEach(week => {
            const weekCbs     = document.querySelectorAll(`input[id^="cb-w${week.week}-t"]`);
            const weekChecked = document.querySelectorAll(`input[id^="cb-w${week.week}-t"]:checked`);
            const weekTotal   = weekCbs.length;
            const weekDone    = weekChecked.length;
            const weekPct     = weekTotal ? Math.round((weekDone / weekTotal) * 100) : 0;

            const cntEl = document.getElementById(`cw-count-${week.week}`);
            const barEl = document.getElementById(`cw-fill-${week.week}`);
            if (cntEl) cntEl.textContent = `${weekDone}/${weekTotal}`;
            if (barEl) barEl.style.width = `${weekPct}%`;

            // Celebrate week completion (once per completion, resets if unchecked)
            if (weekTotal > 0 && weekDone === weekTotal && !currentRoadmap.celebratedWeeks.has(week.week)) {
                currentRoadmap.celebratedWeeks.add(week.week);
                triggerConfetti(completed === total);
            } else if (weekDone < weekTotal) {
                currentRoadmap.celebratedWeeks.delete(week.week);
            }
        });

        const score = calculateReadinessScore(completed, total, currentRoadmap.difficulty);
        renderScore(score);

        // Log newly-completed tasks toward today's streak + goal.
        // _lastCompleted is undefined on the first (restore) call, so restored
        // progress never counts as "today's" activity.
        if (typeof currentRoadmap._lastCompleted === 'number') {
            const delta = completed - currentRoadmap._lastCompleted;
            if (delta > 0) logActivity(delta);   // logActivity re-renders the streak widget
        }
        currentRoadmap._lastCompleted = completed;

        // Persist checkbox state so progress survives refresh
        saveProgress();
    }
}

/**
 * renderDashboard() — ✅ Phase 4
 * Calls every render function in visual top-to-bottom order.
 */
function renderDashboard() {
    closeCodeEditor();         // start each roadmap with the inline editor collapsed
    renderCompanyCard();       // Header: avatar, name, badges, about
    renderStats();             // Stat strip: 4 quick numbers
    renderStreak();            // Streak + daily-goal widget
    renderCountdown();         // Days-left chip (if interview date set)
    renderRoundsTimeline();    // Interview rounds horizontal timeline
    renderCompactRoadmap();    // Compact weekly roadmap widget (right column)
    renderTopics();            // Color-coded topic chips
    renderRoadmap();           // Week blocks with checkboxes (restores saved progress)
    renderQuestions();         // Questions accordion + resource links per topic
    renderTips();              // 4 tip cards
    // Note: renderRoadmap() → updateProgress() already sets the score
    // (0 if nothing checked, or the restored value), so no renderScore(0) here.
}


/* ================================================================
   [4b] COMPANY COMPARISON — ✅ Phase 5
================================================================ */

function populateCompareSelects() {
    const selA = document.getElementById('compare-a');
    const selB = document.getElementById('compare-b');
    if (!selA || !selB) return;

    const opts = companiesData.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
    selA.innerHTML = opts;
    selB.innerHTML = opts;
    selA.selectedIndex = 0;
    selB.selectedIndex = Math.min(1, companiesData.length - 1);
    renderComparison();
}

function buildCompareColumn(company) {
    const yoeEl     = document.querySelector('input[name="yoe"]:checked');
    const yoe       = yoeEl ? yoeEl.value : '0-1';
    const prepWeeks = estimatePreparationTime(company.type, yoe, '');
    const topics    = selectTopics(company.type, '', yoe);

    const rows = [
        ['Type',            `${company.type} Company`],
        ['Difficulty',      company.difficulty],
        ['Interview Rounds', `${company.rounds.length} rounds`],
        ['Prep Time',       `${prepWeeks} weeks`],
        ['Key Topics',      `${topics.length} topics`],
        ['Avg Package',     company.avgPackage || '—'],
        ['Focus Areas',     (company.hiringFocus || []).join(', ')],
    ];

    const rowsHTML = rows.map(([k, v]) =>
        `<div class="compare-row">
            <span class="compare-key">${k}</span>
            <span class="compare-val ${k === 'Focus Areas' ? 'dim' : ''}">${v}</span>
         </div>`).join('');

    return `
        <div class="compare-col">
            <div class="compare-col-head">
                <div class="compare-avatar" style="background:${typeGradient(company.type)}">${company.name.charAt(0)}</div>
                <span class="compare-name">${company.name}</span>
            </div>
            ${rowsHTML}
        </div>`;
}

function renderComparison() {
    const selA = document.getElementById('compare-a');
    const selB = document.getElementById('compare-b');
    const grid = document.getElementById('compare-grid');
    if (!selA || !selB || !grid) return;

    const a = companiesData.find(c => c.name === selA.value);
    const b = companiesData.find(c => c.name === selB.value);
    if (!a || !b) return;

    grid.innerHTML = buildCompareColumn(a) + buildCompareColumn(b);
}

function openCompareModal() {
    populateCompareSelects();
    document.getElementById('compare-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeCompareModal() {
    document.getElementById('compare-modal').classList.remove('open');
    document.body.style.overflow = '';
}


/* ================================================================
   [4c] STREAK + DAILY GOAL WIDGET
================================================================ */

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function renderStreak() {
    const act    = getActivity();
    const todayN = act[dateKey()] || 0;
    const goal   = getDailyGoal();
    const streak = computeStreak();

    // Flame number
    const numEl = document.getElementById('streak-num');
    const subEl = document.getElementById('streak-sub');
    if (numEl) numEl.textContent = streak;
    if (subEl) {
        if (streak === 0)      subEl.textContent = 'Complete a task today to begin';
        else if (todayN === 0) subEl.textContent = `Keep it alive — active today to extend`;
        else                   subEl.textContent = streak === 1 ? 'Day one — nice start!' : `${streak} days in a row 🎯`;
    }

    // Goal progress
    const doneEl   = document.getElementById('goal-done');
    const targetEl = document.getElementById('goal-target');
    const fillEl   = document.getElementById('goal-fill');
    if (doneEl)   doneEl.textContent   = todayN;
    if (targetEl) targetEl.textContent = goal;
    if (fillEl) {
        const pct = Math.min(100, Math.round((todayN / goal) * 100));
        fillEl.style.width = `${pct}%`;
        fillEl.classList.toggle('goal-hit', todayN >= goal);
    }

    // Last 7 days strip (oldest → today)
    const weekEl = document.getElementById('streak-week');
    if (weekEl) {
        weekEl.innerHTML = '';
        for (let i = 6; i >= 0; i--) {
            const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
            const active  = (act[dateKey(d)] || 0) > 0;
            const isToday = i === 0;
            const cell = document.createElement('div');
            cell.className = 'sw-day' + (isToday ? ' sw-is-today' : '');
            cell.innerHTML = `
                <div class="sw-dot${active ? ' sw-active' : ''}${isToday ? ' sw-today' : ''}"></div>
                <span class="sw-lbl">${DAY_LETTERS[d.getDay()]}</span>`;
            weekEl.appendChild(cell);
        }
    }
}

function adjustGoal(delta) {
    setDailyGoal(getDailyGoal() + delta);
    renderStreak();
}


/* ================================================================
   [4d] MOCK PRACTICE MODE (flashcard-style active recall)
================================================================ */

const PRACTICE = { queue: [], idx: 0, got: 0, review: 0, hintShown: false };

/* Flatten the roadmap's questions into a single list, tagged with topic */
function getAllQuestions() {
    if (!currentRoadmap) return [];
    const all = [];
    Object.entries(currentRoadmap.questions).forEach(([topic, qs]) => {
        (qs || []).forEach(q => all.push({ ...q, topic }));
    });
    return all;
}

/* Fisher–Yates shuffle (returns a new array) */
function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function openPracticeModal(reviewOnly) {
    let pool = getAllQuestions();
    if (reviewOnly) {
        const state = getPracticeState();
        pool = pool.filter(q => state[q.id] === 'review');
    }
    if (pool.length === 0) {
        // Nothing to practice (e.g. review-only with no flagged cards)
        PRACTICE.queue = [];
    } else {
        PRACTICE.queue = shuffled(pool);
    }
    PRACTICE.idx = 0;
    PRACTICE.got = 0;
    PRACTICE.review = 0;
    PRACTICE.hintShown = false;

    document.getElementById('practice-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
    renderPracticeCard();
}

function closePracticeModal() {
    document.getElementById('practice-modal').classList.remove('open');
    document.body.style.overflow = '';
}

function renderPracticeCard() {
    const body    = document.getElementById('practice-body');
    const counter = document.getElementById('practice-counter');
    const fill    = document.getElementById('practice-progress-fill');
    if (!body) return;

    const total = PRACTICE.queue.length;

    // Empty / finished states → summary
    if (total === 0) { renderPracticeEmpty(); return; }
    if (PRACTICE.idx >= total) { renderPracticeSummary(); return; }

    const q = PRACTICE.queue[PRACTICE.idx];
    PRACTICE.hintShown = false;

    if (counter) counter.textContent = `${PRACTICE.idx + 1} / ${total}`;
    if (fill)    fill.style.width = `${Math.round((PRACTICE.idx / total) * 100)}%`;

    body.innerHTML = `
        <div class="flashcard">
            <span class="fc-topic">${q.topic}</span>
            <div class="fc-question">${q.question}</div>
            <button class="fc-show-hint" id="fc-show-hint" type="button">💡 Show Hint</button>
            <div class="fc-actions">
                <button class="fc-btn fc-review" id="fc-review" type="button">✗ Needs Review</button>
                <button class="fc-btn fc-got" id="fc-got" type="button">✓ Got It</button>
            </div>
        </div>
    `;

    document.getElementById('fc-show-hint').addEventListener('click', e => {
        if (PRACTICE.hintShown) return;
        PRACTICE.hintShown = true;
        e.target.outerHTML = `
            <div class="fc-hint">
                <span class="fc-hint-label">Hint</span>
                ${q.hint || 'Think about the most efficient data structure for this problem.'}
            </div>`;
    });

    document.getElementById('fc-got').addEventListener('click', () => ratePractice('got'));
    document.getElementById('fc-review').addEventListener('click', () => ratePractice('review'));
}

function ratePractice(result) {
    const q = PRACTICE.queue[PRACTICE.idx];
    if (!q) return;
    setPracticeResult(q.id, result);
    if (result === 'got') PRACTICE.got++; else PRACTICE.review++;
    logActivity(1);                 // practicing counts toward streak + daily goal
    PRACTICE.idx++;
    renderPracticeCard();
}

function renderPracticeSummary() {
    const body    = document.getElementById('practice-body');
    const counter = document.getElementById('practice-counter');
    const fill    = document.getElementById('practice-progress-fill');
    if (counter) counter.textContent = 'Done';
    if (fill)    fill.style.width = '100%';

    const total   = PRACTICE.got + PRACTICE.review;
    const allGood = PRACTICE.review === 0;
    const emoji   = allGood ? '🎉' : (PRACTICE.got >= PRACTICE.review ? '💪' : '📚');
    const title   = allGood ? 'Perfect round!' : 'Round complete';
    const sub     = allGood
        ? `You nailed all ${total} questions.`
        : `${PRACTICE.got} mastered · ${PRACTICE.review} to review.`;

    const reviewBtn = PRACTICE.review > 0
        ? `<button class="ps-btn primary" id="ps-review" type="button">Practice ${PRACTICE.review} to Review</button>`
        : '';

    body.innerHTML = `
        <div class="practice-summary">
            <div class="ps-emoji">${emoji}</div>
            <div class="ps-title">${title}</div>
            <div class="ps-sub">${sub}</div>
            <div class="ps-stats">
                <div class="ps-stat got">
                    <div class="ps-stat-n">${PRACTICE.got}</div>
                    <div class="ps-stat-l">Got It</div>
                </div>
                <div class="ps-stat review">
                    <div class="ps-stat-n">${PRACTICE.review}</div>
                    <div class="ps-stat-l">To Review</div>
                </div>
            </div>
            <div class="ps-actions">
                ${reviewBtn}
                <button class="ps-btn ghost" id="ps-restart" type="button">Restart All</button>
                <button class="ps-btn ghost" id="ps-done" type="button">Done</button>
            </div>
        </div>
    `;

    const r = document.getElementById('ps-review');
    if (r) r.addEventListener('click', () => openPracticeModal(true));
    document.getElementById('ps-restart').addEventListener('click', () => openPracticeModal(false));
    document.getElementById('ps-done').addEventListener('click', () => {
        closePracticeModal();
        renderQuestions();   // reflect any new note/bookmark state visually
    });
}

function renderPracticeEmpty() {
    const body    = document.getElementById('practice-body');
    const counter = document.getElementById('practice-counter');
    if (counter) counter.textContent = '0 / 0';
    body.innerHTML = `
        <div class="practice-summary">
            <div class="ps-emoji">✅</div>
            <div class="ps-title">Nothing to review</div>
            <div class="ps-sub">You have no questions flagged for review right now.</div>
            <div class="ps-actions">
                <button class="ps-btn primary" id="ps-all" type="button">Practice All Questions</button>
                <button class="ps-btn ghost" id="ps-done" type="button">Done</button>
            </div>
        </div>
    `;
    document.getElementById('ps-all').addEventListener('click', () => openPracticeModal(false));
    document.getElementById('ps-done').addEventListener('click', closePracticeModal);
}


/* ================================================================
   [4e] IN-BUILT CODE EDITOR  (custom editor + remote execution)
   ─────────────────────────────────────────────────────────────
   Editor is hand-built (textarea + highlight overlay + gutter).
   Execution uses the free, key-less public Wandbox API (wandbox.org) —
   no backend of our own, real compile+run for Python / Java / C++ / JS.
   (Piston was dropped — its public API went whitelist-only in 2026.)
================================================================ */

const LANGS = {
    python:     { label: 'Python',     wbLang: 'Python',     fallback: 'cpython-3.14.0'    },
    java:       { label: 'Java',       wbLang: 'Java',       fallback: 'openjdk-jdk-22+36' },
    cpp:        { label: 'C++',        wbLang: 'C++',        fallback: 'gcc-13.2.0',
                  options: { 'compiler-option-raw': '-std=c++17' } },
    javascript: { label: 'JavaScript', wbLang: 'JavaScript', fallback: 'nodejs-20.17.0'    },
};

/* Starter skeletons per language */
function starterTemplate(lang) {
    switch (lang) {
        case 'python':
            return `def solve():\n    # Write your solution here\n    pass\n\n\nif __name__ == "__main__":\n    print(solve())\n`;
        case 'java':
            // Non-public class (Wandbox compiles as prog.java, so `public class Main` is rejected)
            return `class Main {\n    public static void main(String[] args) {\n        // Write your solution here\n        System.out.println("Hello");\n    }\n}\n`;
        case 'cpp':
            return `#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // Write your solution here\n    cout << "Hello" << endl;\n    return 0;\n}\n`;
        case 'javascript':
            return `function solve() {\n    // Write your solution here\n}\n\nconsole.log(solve());\n`;
        default:
            return '';
    }
}

/* Keyword sets for the lightweight highlighter */
const LANG_KEYWORDS = {
    python: new Set(['def','return','if','elif','else','for','while','in','not','and','or','import','from','as','class','try','except','finally','with','lambda','yield','pass','break','continue','True','False','None','self','global','nonlocal','raise','assert','del','is','print','range','len']),
    java: new Set(['public','private','protected','class','static','void','int','long','double','float','char','boolean','String','new','return','if','else','for','while','do','switch','case','break','continue','final','this','super','extends','implements','interface','try','catch','finally','throw','throws','import','package','null','true','false','abstract','enum']),
    cpp: new Set(['int','long','double','float','char','bool','void','auto','const','static','struct','class','public','private','protected','return','if','else','for','while','do','switch','case','break','continue','new','delete','using','namespace','template','typename','this','nullptr','true','false','include','define','vector','string','map','set','pair','cout','cin','endl','sizeof','unsigned','signed','virtual','override']),
    javascript: new Set(['function','return','if','else','for','while','do','switch','case','break','continue','let','const','var','new','class','extends','this','super','try','catch','finally','throw','typeof','instanceof','null','undefined','true','false','async','await','yield','import','export','default','of','in','console','log']),
};

function escHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* Per-language token patterns (order matters) */
function tokenPatterns(lang) {
    const pats = [];
    if (lang === 'python') {
        pats.push(['comment', /^#[^\n]*/]);
        pats.push(['string', /^("""[\s\S]*?"""|'''[\s\S]*?''')/]);
    } else {
        pats.push(['comment', /^\/\/[^\n]*/]);
        pats.push(['comment', /^\/\*[\s\S]*?\*\//]);
    }
    pats.push(['string', /^"(?:\\.|[^"\\\n])*"?/]);
    pats.push(['string', /^'(?:\\.|[^'\\\n])*'?/]);
    if (lang === 'javascript') pats.push(['string', /^`(?:\\.|[^`\\])*`?/]);
    pats.push(['number', /^\d[\d.]*\b/]);
    pats.push(['ident', /^[A-Za-z_$][\w$]*/]);
    pats.push(['ws', /^\s+/]);
    pats.push(['other', /^[^A-Za-z_$\s]/]);
    return pats;
}

/* Tokenize → HTML with token spans (input is raw code, output is escaped) */
function highlightCode(code, lang) {
    const pats   = tokenPatterns(lang);
    const kwSet  = LANG_KEYWORDS[lang] || new Set();
    let out = '', i = 0;

    while (i < code.length) {
        const rest = code.slice(i);
        let matched = false;

        for (const [type, re] of pats) {
            const m = re.exec(rest);
            if (!m) continue;
            const text = m[0];
            if (text.length === 0) continue;

            if (type === 'ident') {
                let cls = '';
                if (kwSet.has(text))            cls = 'tok-kw';
                else if (/^[A-Z]/.test(text))   cls = 'tok-type';
                else if (rest[text.length] === '(') cls = 'tok-fn';
                out += cls ? `<span class="${cls}">${escHtml(text)}</span>` : escHtml(text);
            } else if (type === 'ws' || type === 'other') {
                out += escHtml(text);
            } else {
                out += `<span class="tok-${type}">${escHtml(text)}</span>`;
            }
            i += text.length;
            matched = true;
            break;
        }
        if (!matched) { out += escHtml(code[i]); i++; }
    }
    return out;
}

/* ── Editor state + helpers ── */
const CODE = { qid: null, question: null };
let codeSavedTimer = null;
let wbCompilers = null;

function codeEl(id) { return document.getElementById(id); }
function currentLang() { return codeEl('code-lang').value; }

/* Per-(question,language) code storage */
function codeStoreKey(qid, lang) { return `${qid}::${lang}`; }
function getSavedCode(qid, lang) {
    const all = STORE.get('code', {});
    return all[codeStoreKey(qid, lang)];
}
function persistCode(qid, lang, content) {
    const all = STORE.get('code', {});
    all[codeStoreKey(qid, lang)] = content;
    STORE.set('code', all);
}

/* stdin is problem-specific (language-independent) → keyed by question id */
function getSavedStdin(qid)        { return (STORE.get('stdin', {}))[qid] || ''; }
function persistStdin(qid, text) {
    const all = STORE.get('stdin', {});
    if (text) all[qid] = text; else delete all[qid];
    STORE.set('stdin', all);
}

/* Repaint the highlight overlay + gutter from the textarea value */
function refreshEditorChrome() {
    const ta   = codeEl('code-input');
    const hl   = codeEl('code-highlight');
    const gut  = codeEl('code-gutter');
    const code = ta.value;

    hl.innerHTML = highlightCode(code, currentLang()) + '\n';

    const lines = code.split('\n').length;
    let g = '';
    for (let n = 1; n <= lines; n++) g += n + '\n';
    gut.textContent = g;

    syncEditorScroll();
}

function syncEditorScroll() {
    const ta  = codeEl('code-input');
    const hl  = codeEl('code-highlight');
    const gut = codeEl('code-gutter');
    hl.scrollTop  = ta.scrollTop;
    hl.scrollLeft = ta.scrollLeft;
    gut.style.transform = `translateY(${-ta.scrollTop}px)`;
}

function setEditorValue(text) {
    codeEl('code-input').value = text;
    refreshEditorChrome();
}

function loadCodeForLang(qid, lang) {
    const saved = getSavedCode(qid, lang);
    setEditorValue(saved !== undefined && saved !== null ? saved : starterTemplate(lang));
}

function flashSaved() {
    const el = codeEl('code-saved');
    if (!el) return;
    el.textContent = 'Saved ✓';
    el.classList.add('show');
    clearTimeout(codeSavedTimer);
    codeSavedTimer = setTimeout(() => el.classList.remove('show'), 1200);
}

function openCodeEditor(qid) {
    const q = findQuestionById(qid);
    if (!q) return;
    CODE.qid = qid;
    CODE.question = q;

    codeEl('code-question').innerHTML =
        `<span class="cq-topic">${q.topic || 'Problem'}</span><p class="cq-text">${q.question}</p>`;

    const lang = STORE.get('codeLang', 'python');
    codeEl('code-lang').value = lang;
    loadCodeForLang(qid, lang);

    codeEl('code-stdin').value = getSavedStdin(qid);

    const out = codeEl('code-output-body');
    out.classList.remove('has-error');
    out.textContent = 'Run your code to see output here.';
    codeEl('code-output-meta').textContent = '';

    // Reveal the inline card (pushes the content below it down) + scroll to it
    const card = codeEl('code-card');
    card.hidden = false;
    requestAnimationFrame(() => {
        refreshEditorChrome();   // size the gutter/highlight now that it's visible
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(() => codeEl('code-input').focus({ preventScroll: true }), 300);
    });
}

function closeCodeEditor() {
    const card = codeEl('code-card');
    if (card) card.hidden = true;
}

function findQuestionById(qid) {
    if (!currentRoadmap) return null;
    for (const [topic, qs] of Object.entries(currentRoadmap.questions)) {
        const found = (qs || []).find(q => q.id === qid);
        if (found) return { ...found, topic };
    }
    return null;
}

/* ── Remote execution via Wandbox ── */
async function ensureWandboxCompilers() {
    if (wbCompilers) return wbCompilers;
    wbCompilers = {};
    try {
        const list = await (await fetch('https://wandbox.org/api/list.json')).json();
        for (const key in LANGS) {
            const names = list.filter(c => c.language === LANGS[key].wbLang).map(c => c.name);
            // Prefer a stable release over a rolling "-head" build
            wbCompilers[key] = names.find(n => !n.includes('head')) || names[0] || LANGS[key].fallback;
        }
    } catch (e) {
        for (const key in LANGS) wbCompilers[key] = LANGS[key].fallback;
    }
    return wbCompilers;
}

async function runViaWandbox(langKey, code, stdin) {
    const compilers = await ensureWandboxCompilers();
    const L = LANGS[langKey];
    const body = { compiler: compilers[langKey], code, stdin: stdin || '' };
    if (L.options) Object.assign(body, L.options);

    const res = await fetch('https://wandbox.org/api/compile.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function handleRunCode() {
    const btn  = codeEl('code-run');
    const out  = codeEl('code-output-body');
    const meta = codeEl('code-output-meta');
    const lang  = currentLang();
    const code  = codeEl('code-input').value;
    const stdin = codeEl('code-stdin').value;

    const prev = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '⏳ Running…';
    out.classList.remove('has-error');
    out.textContent = 'Compiling & running on remote runtime…';
    meta.textContent = '';

    const t0 = performance.now();
    try {
        const data   = await runViaWandbox(lang, code, stdin);
        const failed = data.status && data.status !== '0';

        let text = '';
        if (failed && data.compiler_error) text += data.compiler_error;
        if (data.program_output) text += (text && !text.endsWith('\n') ? '\n' : '') + data.program_output;
        if (data.program_error)  text += (text && !text.endsWith('\n') ? '\n' : '') + data.program_error;
        if (!text.trim()) text = failed ? (data.compiler_error || '(error)') : '(no output)';

        out.textContent = text;
        out.classList.toggle('has-error', !!failed);
        meta.textContent = `${LANGS[lang].label} · ${Math.round(performance.now() - t0)}ms`;
        logActivity(1);   // running counts toward streak + daily goal
    } catch (e) {
        out.classList.add('has-error');
        out.textContent =
            `Could not run code: ${e.message}\n\n` +
            `Execution uses the free public Wandbox API and needs an internet connection.`;
    } finally {
        btn.disabled = false;
        btn.innerHTML = prev;
    }
}

/* Insert text at the caret, keeping undo + chrome in sync */
function insertAtCaret(text) {
    const ta = codeEl('code-input');
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.setRangeText(text, s, e, 'end');
    refreshEditorChrome();
    persistCode(CODE.qid, currentLang(), ta.value);
}

function handleEditorKeydown(e) {
    const ta = codeEl('code-input');
    if (e.key === 'Tab') {
        e.preventDefault();
        insertAtCaret('    ');
    } else if (e.key === 'Enter') {
        const v = ta.value, p = ta.selectionStart;
        const lineStart = v.lastIndexOf('\n', p - 1) + 1;
        const line = v.slice(lineStart, p);
        const indent = (line.match(/^[ \t]*/) || [''])[0];
        const extra = /[:{(\[]\s*$/.test(line) ? '    ' : '';
        e.preventDefault();
        insertAtCaret('\n' + indent + extra);
    }
}

function initCodeEditor() {
    const ta = codeEl('code-input');
    if (!ta) return;

    ta.addEventListener('input', () => {
        refreshEditorChrome();
        persistCode(CODE.qid, currentLang(), ta.value);
        flashSaved();
    });
    ta.addEventListener('scroll', syncEditorScroll);
    ta.addEventListener('keydown', handleEditorKeydown);

    // Persist stdin per question as it's typed
    codeEl('code-stdin').addEventListener('input', e => {
        persistStdin(CODE.qid, e.target.value);
    });

    codeEl('code-lang').addEventListener('change', () => {
        const lang = currentLang();
        STORE.set('codeLang', lang);
        loadCodeForLang(CODE.qid, lang);
    });

    codeEl('code-run').addEventListener('click', handleRunCode);

    codeEl('code-reset').addEventListener('click', () => {
        setEditorValue(starterTemplate(currentLang()));
        persistCode(CODE.qid, currentLang(), codeEl('code-input').value);
        flashSaved();
    });

    codeEl('code-close').addEventListener('click', closeCodeEditor);

    // Warm the compiler-list cache in the background so the first Run is snappy
    ensureWandboxCompilers();
}


/* ================================================================
   [4c] SCROLL-IN REVEAL + SHARE/EXPORT — ✅ Phase 5
================================================================ */

function setupScrollReveal() {
    const targets = document.querySelectorAll(
        '.dash-content > .card, .dash-content > .stat-strip, .dash-content > .two-col'
    );

    // Fallback: no IntersectionObserver → just show everything
    if (!('IntersectionObserver' in window)) {
        targets.forEach(t => t.classList.add('in-view'));
        return;
    }

    const observer = new IntersectionObserver((entries, obs) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('in-view');
                obs.unobserve(entry.target);
            }
        });
    }, { threshold: 0.08 });

    targets.forEach((t, i) => {
        t.classList.add('reveal');
        t.style.transitionDelay = `${Math.min(i * 55, 280)}ms`;
        observer.observe(t);
    });
}

/* Read URL params on load and auto-generate if a full roadmap is encoded */
function tryAutoGenerateFromURL() {
    const params  = new URLSearchParams(location.search);
    const company = params.get('company');
    const role    = params.get('role');
    const branch  = params.get('branch');
    const yoe     = params.get('yoe');
    const date    = params.get('date');

    if (!company || !role || !branch || !yoe) return false;

    document.getElementById('company-input').value = company;
    document.getElementById('role-select').value   = role;
    document.getElementById('branch-select').value = branch;
    const yoeRadio = document.querySelector(`input[name="yoe"][value="${yoe}"]`);
    if (yoeRadio) yoeRadio.checked = true;
    if (date) {
        document.getElementById('date-input').value = date;
        syncDatePickerFromHidden();   // reflect into display + calendar state
    }

    handleGenerateClick();
    return true;
}

function handleCopyLink() {
    const btn = document.getElementById('copy-link-btn');
    const done = () => {
        const prev = btn.textContent;
        btn.textContent = 'Copied ✓';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = prev; btn.classList.remove('copied'); }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(getShareURL()).then(done).catch(done);
    } else {
        done();
    }
}

function handleExportPDF() {
    window.print();
}


/* ================================================================
   [5] UI HELPERS — ✅ Phase 2
================================================================ */

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function showSection(sectionId) {
    document.querySelectorAll('.page').forEach(p => {
        p.classList.remove('active');
        p.classList.add('hidden');
    });
    const target = document.getElementById(sectionId);
    if (target) {
        target.classList.remove('hidden');
        target.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

function showFormError(message) {
    const el = document.getElementById('form-error');
    el.textContent = '⚠️ ' + message;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 4000);
}

function populateCompanyAutocomplete() {
    const datalist = document.getElementById('company-datalist');
    datalist.innerHTML = '';
    companiesData.forEach(company => {
        const opt = document.createElement('option');
        opt.value = company.name;
        datalist.appendChild(opt);
    });
}

async function runLoadingAnimation() {
    const stepIds = [
        'load-step-1', 'load-step-2', 'load-step-3', 'load-step-4',
        'load-step-5', 'load-step-6', 'load-step-7'
    ];
    const delays = [350, 420, 380, 480, 520, 460, 600];

    for (let i = 0; i < stepIds.length; i++) {
        const el = document.getElementById(stepIds[i]);
        el.classList.add('active');
        await sleep(delays[i]);
        el.classList.remove('active');
        el.classList.add('done');
    }

    await sleep(450);

    generateRoadmap(userInput);
    renderDashboard();
    showSection('dashboard-section');
    setupScrollReveal();
}


/* ================================================================
   [6] EVENT HANDLERS — ✅ Phase 2
================================================================ */

function findCompany(companyName) {
    const query = companyName.toLowerCase().trim();
    if (!query) return null;

    return companiesData.find(company => {
        const name = company.name.toLowerCase();
        if (name === query) return true;
        if (company.aliases && company.aliases.some(a => a.toLowerCase() === query)) return true;
        if (query.length >= 3 && name.startsWith(query)) return true;
        const firstWord = name.split(' ')[0];
        if (query.length >= 3 && query.startsWith(firstWord)) return true;
        return false;
    }) || null;
}

/**
 * createGenericCompany(name, role) — Phase 5
 * Builds a synthetic company object for companies not in our database,
 * so the tool never dead-ends. Type is inferred from the chosen role.
 */
function createGenericCompany(name, role) {
    // Infer a sensible company type from the role the user picked
    const roleTypeMap = {
        'Software Engineer': 'Product',
        'System Engineer':   'Service',
        'Data Scientist':    'Product',
        'Business Analyst':  'Consulting',
        'DevOps Engineer':   'Product',
        'Product Manager':   'Product',
        'Core Engineer':     'Core',
        'Consultant':        'Consulting',
    };
    const type = roleTypeMap[role] || 'Service';

    return {
        name: name,
        aliases: [],
        type: type,
        difficulty: 'Medium',
        rounds: [
            'Online Assessment',
            'Technical Interview 1',
            'Technical Interview 2',
            'HR Round'
        ],
        hiringFocus: ['Problem Solving', 'Core Fundamentals', 'Communication'],
        avgPackage: 'Varies',
        isGeneric: true
    };
}

function handleGenerateClick() {
    const companyRaw   = document.getElementById('company-input').value.trim();
    const role         = document.getElementById('role-select').value;
    const branch       = document.getElementById('branch-select').value;
    const yoeEl        = document.querySelector('input[name="yoe"]:checked');
    const yoe          = yoeEl ? yoeEl.value : '';
    const interviewDate = document.getElementById('date-input').value; // optional, may be ''

    // Interview date is optional — not part of required-field validation
    if (!companyRaw || !role || !branch || !yoe) {
        showFormError('Please fill in all fields before generating your roadmap.');
        return;
    }

    // Use known company if found, otherwise build a generic one (no dead-end)
    const company = findCompany(companyRaw) || createGenericCompany(companyRaw, role);

    userInput = { company, role, branch, yoe, rawInput: companyRaw, interviewDate };

    // Update the address bar so this roadmap is shareable / bookmarkable
    updateShareURL(userInput);

    document.querySelectorAll('.loading-step').forEach(step => {
        step.classList.remove('active', 'done');
    });

    showSection('loading-section');
    runLoadingAnimation();
}

function handleBackClick() {
    closeRoadmapModal();
    currentRoadmap = null;
    userInput      = null;

    document.getElementById('company-input').value = '';
    document.getElementById('role-select').value   = '';
    document.getElementById('branch-select').value = '';
    document.getElementById('date-input').value    = '';
    syncDatePickerFromHidden();   // clears display + picker state
    const checked = document.querySelector('input[name="yoe"]:checked');
    if (checked) checked.checked = false;

    // Clear share params from the address bar
    history.replaceState(null, '', location.pathname);

    document.getElementById('form-error').classList.remove('show');
    showSection('input-section');
}

function handleAccordionClick(event) {
    const header = event.target.closest('.acc-header');
    if (!header) return;
    const group  = header.closest('.acc-group');
    if (group) group.classList.toggle('open');
}


/* ================================================================
   [6b] CUSTOM DATE PICKER
   ─────────────────────────────────────────────────────────────
   A themed, dark-mode-friendly replacement for <input type="date">.
   - User can TYPE a date into #date-display (many formats accepted)
   - Or pick from the calendar dropdown
   - Canonical YYYY-MM-DD value is mirrored into the hidden #date-input
     so the rest of the app reads it exactly as before.
================================================================ */

const DP = {
    viewYear: 0,
    viewMonth: 0,        // 0-based
    selected: null,      // Date | null
    initialized: false,
};

const DP_MONTHS = ['January','February','March','April','May','June',
                   'July','August','September','October','November','December'];

/* Build a Date safely; returns null if the parts roll over (e.g. Feb 30) */
function dpMakeDate(y, mo, d) {
    const dt = new Date(y, mo, d);
    return (dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d) ? dt : null;
}

/* Date → "YYYY-MM-DD" */
function dpToISO(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* Date → friendly display "27 Jun 2026" */
function dpToDisplay(d) {
    return `${String(d.getDate()).padStart(2, '0')} ${DP_MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

/* Parse free-typed text into a Date (or null). Accepts ISO, D/M/Y, D-M-Y,
   "27 Jun 2026", "June 27 2026", etc. Day-first for the ambiguous slash form. */
function dpParse(str) {
    str = (str || '').trim();
    if (!str) return null;

    let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);             // ISO
    if (m) return dpMakeDate(+m[1], +m[2] - 1, +m[3]);

    m = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);    // D/M/Y
    if (m) {
        let y = +m[3]; if (y < 100) y += 2000;
        return dpMakeDate(y, +m[2] - 1, +m[1]);
    }

    const d = new Date(str);                                         // "27 Jun 2026" etc.
    if (!isNaN(d.getTime())) return dpMakeDate(d.getFullYear(), d.getMonth(), d.getDate());

    return null;
}

function dpTodayMidnight() {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
}

/* Commit a date (or null) — updates hidden value, display text, and state */
function dpSetDate(date) {
    const hidden  = document.getElementById('date-input');
    const display = document.getElementById('date-display');
    if (date) {
        DP.selected = date;
        hidden.value  = dpToISO(date);
        display.value = dpToDisplay(date);
        DP.viewYear  = date.getFullYear();
        DP.viewMonth = date.getMonth();
    } else {
        DP.selected = null;
        hidden.value  = '';
        display.value = '';
    }
    dpRenderCalendar();
}

/* Render the month grid for the current view */
function dpRenderCalendar() {
    const grid  = document.getElementById('dp-grid');
    const title = document.getElementById('dp-title');
    if (!grid || !title) return;

    title.textContent = `${DP_MONTHS[DP.viewMonth]} ${DP.viewYear}`;
    grid.innerHTML = '';

    const today      = dpTodayMidnight();
    const firstDay   = new Date(DP.viewYear, DP.viewMonth, 1).getDay(); // 0=Sun
    const daysInMon  = new Date(DP.viewYear, DP.viewMonth + 1, 0).getDate();

    // Leading empties
    for (let i = 0; i < firstDay; i++) {
        const blank = document.createElement('div');
        blank.className = 'dp-day dp-empty';
        grid.appendChild(blank);
    }

    for (let day = 1; day <= daysInMon; day++) {
        const cellDate = new Date(DP.viewYear, DP.viewMonth, day);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dp-day';
        btn.textContent = day;

        if (cellDate < today) btn.classList.add('dp-past');

        if (cellDate.getTime() === today.getTime())
            btn.classList.add('dp-today-day');

        if (DP.selected &&
            cellDate.getFullYear() === DP.selected.getFullYear() &&
            cellDate.getMonth() === DP.selected.getMonth() &&
            cellDate.getDate() === DP.selected.getDate())
            btn.classList.add('dp-selected');

        btn.addEventListener('click', () => {
            dpSetDate(cellDate);
            dpClose();
            document.getElementById('date-display').dispatchEvent(new Event('dp:change'));
        });

        grid.appendChild(btn);
    }
}

function dpOpen() {
    const field = document.getElementById('date-field');
    if (!field) return;
    // If a date is already chosen, open on its month; else current month
    const base = DP.selected || dpTodayMidnight();
    DP.viewYear  = base.getFullYear();
    DP.viewMonth = base.getMonth();
    dpRenderCalendar();
    field.classList.add('open');
}

function dpClose() {
    const field = document.getElementById('date-field');
    if (field) field.classList.remove('open');
}

function dpIsOpen() {
    const field = document.getElementById('date-field');
    return field && field.classList.contains('open');
}

/* Mirror the hidden #date-input INTO the picker (used by URL restore / reset) */
function syncDatePickerFromHidden() {
    const hidden = document.getElementById('date-input');
    if (!hidden) return;
    const parsed = dpParse(hidden.value);
    // Set state + display without clobbering an intentionally-empty value
    if (parsed) {
        DP.selected = parsed;
        document.getElementById('date-display').value = dpToDisplay(parsed);
        DP.viewYear  = parsed.getFullYear();
        DP.viewMonth = parsed.getMonth();
    } else {
        DP.selected = null;
        document.getElementById('date-display').value = '';
    }
}

function initDatePicker() {
    const display = document.getElementById('date-display');
    const trigger = document.getElementById('date-trigger');
    const field   = document.getElementById('date-field');
    if (!display || !trigger || !field) return;

    const today = dpTodayMidnight();
    DP.viewYear  = today.getFullYear();
    DP.viewMonth = today.getMonth();

    // Trigger toggles the calendar
    trigger.addEventListener('click', () => {
        dpIsOpen() ? dpClose() : dpOpen();
    });

    // Focusing/typing opens the calendar too
    display.addEventListener('focus', dpOpen);

    // Normalize typed text on blur/Enter
    const commitTyped = () => {
        const parsed = dpParse(display.value);
        if (parsed) {
            dpSetDate(parsed);
        } else if (display.value.trim() === '') {
            dpSetDate(null);
        } else {
            // Unparseable — revert to last good value (or clear)
            if (DP.selected) display.value = dpToDisplay(DP.selected);
            else display.value = '';
        }
    };

    display.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); commitTyped(); dpClose(); }
        if (e.key === 'Escape') { dpClose(); }
    });

    // Commit on blur unless focus moved into the calendar popup
    display.addEventListener('blur', e => {
        if (field.contains(e.relatedTarget)) return;
        commitTyped();
    });

    // Month navigation
    document.getElementById('dp-prev').addEventListener('click', () => {
        if (--DP.viewMonth < 0) { DP.viewMonth = 11; DP.viewYear--; }
        dpRenderCalendar();
    });
    document.getElementById('dp-next').addEventListener('click', () => {
        if (++DP.viewMonth > 11) { DP.viewMonth = 0; DP.viewYear++; }
        dpRenderCalendar();
    });

    // Footer actions
    document.getElementById('dp-today').addEventListener('click', () => {
        dpSetDate(dpTodayMidnight());
        dpClose();
    });
    document.getElementById('dp-clear').addEventListener('click', () => {
        dpSetDate(null);
        dpClose();
    });

    // Close when clicking outside the field
    document.addEventListener('click', e => {
        if (dpIsOpen() && !field.contains(e.target)) dpClose();
    });

    DP.initialized = true;
}


/* ================================================================
   [7] INITIALIZATION
================================================================ */

document.addEventListener('DOMContentLoaded', async () => {
    console.log('═══════════════════════════════════════════');
    console.log('  Interview Prep Roadmap Generator');
    console.log('  Phase 4: Full dashboard rendering active');
    console.log('═══════════════════════════════════════════');

    await loadAllData();

    // Button events
    document.getElementById('generate-btn')
        .addEventListener('click', handleGenerateClick);

    document.getElementById('back-btn')
        .addEventListener('click', handleBackClick);

    document.getElementById('back-btn-footer')
        .addEventListener('click', handleBackClick);

    // Enter key on company input
    document.getElementById('company-input')
        .addEventListener('keydown', e => {
            if (e.key === 'Enter') handleGenerateClick();
        });

    // Accordion: delegated on the container so dynamically injected groups work
    document.getElementById('questions-accordion')
        .addEventListener('click', handleAccordionClick);

    // Per-question star/note buttons (delegated, separate from accordion toggle)
    document.getElementById('questions-accordion')
        .addEventListener('click', handleQuestionAction);

    // Note text auto-save as the user types
    document.getElementById('questions-accordion')
        .addEventListener('input', handleNoteInput);

    // Checkbox progress: delegated on the roadmap container (lives inside the modal)
    document.getElementById('roadmap-weeks')
        .addEventListener('change', e => {
            if (e.target.classList.contains('task-cb')) updateProgress();
        });

    // Roadmap modal open/close
    document.getElementById('open-roadmap-btn')
        .addEventListener('click', openRoadmapModal);

    document.getElementById('modal-close')
        .addEventListener('click', closeRoadmapModal);

    // Close on backdrop click
    document.getElementById('roadmap-modal')
        .addEventListener('click', e => {
            if (e.target.id === 'roadmap-modal') closeRoadmapModal();
        });

    // ── Phase 5 wiring ──

    // Company comparison modal
    document.getElementById('compare-btn')
        .addEventListener('click', openCompareModal);
    document.getElementById('compare-close')
        .addEventListener('click', closeCompareModal);
    document.getElementById('compare-modal')
        .addEventListener('click', e => {
            if (e.target.id === 'compare-modal') closeCompareModal();
        });
    document.getElementById('compare-a').addEventListener('change', renderComparison);
    document.getElementById('compare-b').addEventListener('change', renderComparison);

    // Share link + PDF export
    document.getElementById('copy-link-btn').addEventListener('click', handleCopyLink);
    document.getElementById('export-pdf-btn').addEventListener('click', handleExportPDF);

    // Mock practice mode
    document.getElementById('practice-btn').addEventListener('click', () => openPracticeModal(false));
    document.getElementById('practice-close').addEventListener('click', closePracticeModal);
    document.getElementById('practice-modal').addEventListener('click', e => {
        if (e.target.id === 'practice-modal') closePracticeModal();
    });

    // Saved-questions filter
    document.getElementById('q-filter-saved').addEventListener('click', toggleSavedFilter);

    // Daily goal stepper
    document.getElementById('goal-minus').addEventListener('click', () => adjustGoal(-1));
    document.getElementById('goal-plus').addEventListener('click', () => adjustGoal(1));

    // In-built code editor
    initCodeEditor();

    // Custom interview-date picker (typeable input + calendar dropdown)
    initDatePicker();

    // Esc closes whichever modal/picker is open
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') { closeRoadmapModal(); closeCompareModal(); closePracticeModal(); closeCodeEditor(); dpClose(); }
    });

    // If the URL carries a full roadmap, restore the form and auto-generate
    tryAutoGenerateFromURL();

    console.log('✅ Phase 5 complete. Persistence, comparison, export & sharing ready!');
});
