# Interactive Portfolio Website

A personal portfolio built with vanilla JavaScript and modular scripts, featuring distinct professional and creative experiences, 18 mini-games with Firebase-powered global leaderboards, and interactive 3D characters.

## Live Site
- https://hitesh-joshi.netlify.app

## Formal (light) experience

Light mode has its own professional layout: the actual logo with a blue accent,
an engineering introduction with a larger responsive portrait, selected work, separate employment/internship and
education records, a four-part expertise bento grid, a searchable toolkit, compact
credentials, and an unframed contact section. Feature development is explicit;
the role is new features and bug fixes within the established PFM product, not
creating the revenue system itself. PFM covers registration, advance slot booking,
and final billing. The capability cards distinguish feature contributions from
bug fixes and production support. All six project cards use matching media and content
structure. The portfolio uses an actual screenshot; other cover photographs are
clearly labelled project illustrations, not application screenshots.

The professional palette uses one continuous premium Aurora surface with broad
ice-blue, mint, and lavender mesh bands over a subtle 48px technical grid. Translucent
glass panels, restrained blue/cyan card accents, blue-to-cyan gradient buttons,
pale-blue selection states, and neutral gray text provide the product-dashboard
hierarchy without alternating section bands or decorative gradient orbs. Geist and
Geist Mono distinguish interface typography from technical status and metadata.
Expertise and recognition/credentials use distinct bento layouts; project cards
retain uniform sizing. The opening portrait is framed as a glass workspace beside a
compact engineering summary that remains consistent across viewport sizes. A
DOM-derived portfolio index reports
six selected builds, four applied areas, and 37 toolkit items without fabricated
GitHub activity or performance metrics.

Mouse-driven card tilt is capped at 2.2 degrees
with a three-pixel lift, resets on leave or mode changes, and is disabled for touch
and reduced motion. Command controls use bounded three-pixel magnetic feedback.
Project, toolkit, and credential filters use native View Transitions when available,
with synchronous and reduced-motion fallbacks. Focus states retain visible borders
and depth without requiring motion.
Career entries have expandable responsibilities. Toolkit filters combine category,
usage, and search, with expandable dates/context and readable full-width phone rows.
Credentials can be filtered to completed courses or learning in progress.
Light mode declares
`color-scheme: only light` to opt out of browser automatic darkening. Browser
extensions and accessibility contrast settings can still override page colors.
Only when detectable browser dark recoloring is active does a footer notice appear. Dark computed
surfaces trigger a higher-contrast professional palette; system forced colors remain
under the user's control. Paint-only overrides cannot all be detected or bypassed.
There is no permanent browser-settings message; a normal dark OS preference alone
does not trigger the notice.

The icon-only view control shows its destination: a magic wand while in Formal
view, and a briefcase icon while in Creative view. Its tooltip and accessible name
describe the switch; no mode name is printed in the button. Formal is the first-visit default, with the existing
saved `theme` values retained. Its logo splash (name, role and a thin accent line) lasts
about 675ms, plays on every load, never blocks input, and is skipped with reduced motion.
The existing custom
cursor is enabled for fine mouse pointers in both views, with restrained trails in
Formal; touch, forced-color and reduced-motion users keep a native cursor.
Ambient scene effects remain Creative-only. Three.js/Chart.js dependencies do not load
on a cold Formal visit at the top of the page.
The footer's Developer Games link (Formal and Creative) opens Tools › Games (`tools/games.html`);
games and Firebase load only on `tools/play.html`, never on the portfolio page. There is no
floating games button. Game rules and scores are unchanged. The separate 3D room is unchanged.

The formal character shares the original footer's About, Quick Links, and Connect
columns. There is no added biography, heading, character section, or action panel.
It loads near the footer and reuses the existing idle, walk, wave and bow clips.
The character is approximately 205px tall on desktop and 160px on phones. Its canvas
spans the visible footer width; posed mesh bounds keep walking and greetings inside
the viewport, with an eight-pixel safety margin for the final standing pose at either edge.
Click open space to walk; click the character to alternate greetings. Arrow keys
move, Enter waves/bows, and Escape pauses. Native CSS text flow makes room for the
character without replacing or duplicating the original text and links. The original
links remain clickable and available to assistive technology. Rendering stops at rest/offscreen/in Creative view. Reduced
motion uses static poses and instant positioning. Failure leaves the footer text and
links usable, with an optional retry.

Project and certificate Preview controls open an accessible modal. Third-party iframe
content loads only on the explicit Load live preview action and is unloaded on close.
External pages may reject embedding through CSP/X-Frame-Options or require login;
the original link always remains available. No preview bypasses those restrictions.

### Chatbot Knowledge Scaffold

`data/chatbot/` contains public-safe, provider-neutral knowledge for the hosted
LLM chat (`tools/portfolio-chat.html`) and the planned personal model, which is
shown as "coming soon". JSON owns structured facts, JSONL contains separate
training and evaluation examples, and Markdown holds longer case studies. See
`data/chatbot/README.md` before adding data. Validate every update with:

```sh
npm run test:chatbot-data
```

### Hosted Chat Setup

`netlify/functions/chat.mjs` (served at `/api/chat`) is the only place that talks to
an LLM provider, so no key ever reaches the browser. It builds the system prompt from
the `connected` knowledge files in `data/chatbot/manifest.json` and lists only the
providers whose key is set. The shared client with automatic fallback is
`netlify/functions/lib/llm.mjs`; the news chat uses it too. Set these in Netlify under
Site configuration, Environment variables, then redeploy:

| Variable | Provider |
|---|---|
| `GEMINI_API_KEY` | Google Gemini |
| `GROQ_API_KEY` | Groq (free tier available) |
| `OPENROUTER_API_KEY` | OpenRouter (`:free` models) |
| `OPENAI_API_KEY` | OpenAI (optional) |
| `ANTHROPIC_API_KEY` | Anthropic Claude (optional) |

Fallback: if the chosen model is rate-limited, out of quota, down or returns nothing,
the function tries that provider's other model, then the first model of every other
configured provider (Gemini, Groq, OpenRouter, OpenAI, Anthropic), up to 4 attempts
within about 24 seconds. A model that returns 429 is skipped for 60 seconds, and a
rejected key (401/403) skips that provider. The reply says which model answered when
it was not the one the visitor picked.

Optional: `<PROVIDER>_MODELS` (for example `GEMINI_MODELS="gemini-helium=Gemini Helium,gemini-3.5-flash-lite"`)
replaces a provider's model list when model names change, and `CHAT_ALLOWED_ORIGINS`
(comma-separated) allows extra sites to call the API. `/api/chat` uses
`netlify/functions/lib/origin.mjs`: it answers pages on its own site and, over CORS,
`https://hitesh-joshi15.github.io` plus any `CHAT_ALLOWED_ORIGINS` site (answering their
preflight `OPTIONS` requests). It and `/api/news` refuse POSTs that
carry no `Origin` header (browsers always send one) and accept `localhost` pages only
while the function itself runs under `netlify dev`. Set spend limits in each
provider's dashboard. Abuse limits: Netlify rate-limits each IP at the edge (12 requests a
minute for `/api/chat`, 30 for `/api/news`), the function adds per-IP minute/hour/day limits
(per instance), and `CHAT_DAILY_LIMIT` (default 400) caps answers per day for the whole site,
counted in Netlify Blobs (`chat-budget` store; without Blobs the cap is skipped). The news
chat sends only the story id; the server loads the story itself, so a visitor can't inject
their own "story" into the prompt.
Netlify functions do not run on a plain static server. Locally, and on a deploy with no
keys yet, the model picker still lists Gemini, Groq, OpenRouter and HiTEX (coming soon)
from `PREVIEW_PROVIDERS` in `tools/js/chat-core.js`, but sending a question shows an
error; use `netlify dev` or a deploy with keys to test answers.

### Contact Delivery Setup

The form now posts to Netlify Forms instead of displaying a simulated success.
It validates fields, prevents duplicate submissions, and keeps the message on failure.
Spam checks (`contact-form.js`): a hidden honeypot field (`company-website`), at least
3 seconds between the first keystroke and sending, no links in the name, at most 2 links
in the subject and message, and a 60-second cooldown after a sent message; Netlify's own
spam filter runs on top. On Netlify it uses URL-encoded same-origin AJAX. The GitHub
Pages mirror uses a native POST to the canonical Netlify success page, without a
cross-origin AJAX assumption. A local static server does not deliver messages.

Before enabling live delivery:
1. Enable form detection in the Netlify site's Forms settings.
2. Deploy the HTML containing the named `contact` form and `contact-success.html`.
3. Configure form-submission email notifications to the intended recipient.
4. Check the account's current Forms limits and spam settings.
5. With the owner's approval, submit one deployed test and confirm receipt in both
  Netlify and the recipient inbox. An HTTP acceptance is not proof of inbox delivery.

No private email-service credentials are embedded in the client. Local automated
tests mock submission responses and never send a live message.

### Preview and Tests

```sh
npm install
npx playwright install chromium
npm run start
npm run test:chatbot-data
npm run test:mode
npm run test:portfolio
```

The preview server defaults to port 3000. Browser tests start their own static server
on port 4173; that port must be free. Test screenshots and traces are written under
`test-results/` and ignored by Git. Browser checks cover light loading, responsive
navigation, filters, reduced motion, saved-mode switching, optional-script retries,
game entry/back paths, and the existing room entry/exit. Game regression checks mock
leaderboard reads and do not submit scores. Local tests do not prove email delivery.
Additional checks cover the split career data, combined toolkit filters, unbroken
technology names, credential states and links, factual dashboard metrics, bounded
tilt and magnetic controls, View Transition fallbacks, continuous Aurora surfaces,
browser color overrides, formal-character edge pixels and actions, and form failure
states. The current suite contains 52 Playwright scenarios and six mode-controller
tests.

The repository intentionally remains a no-build HTML/CSS/JavaScript application.
The Next.js/Tailwind portion of the visual brief was not introduced because the
current canonical DOM, classic game scope, Creative-mode lifecycle, and Netlify/GitHub
Pages mirrors are already integrated and tested. `professional-dashboard.css` is the
light-only product-design layer: it centralizes dashboard variables, Geist typography,
the Aurora/grid shell, glass materials, responsive workspace rules, and progressive
interaction enhancements. A future framework migration should be treated as a
separate architecture project rather than mixed into a visual redesign.

`portfolio-mode.js` owns early mode selection, ordered optional script groups, and
effect lifecycle registration. `professional.js` reuses the existing project nodes
and restores their original order in dark mode. `experience-data.js` supplies both
career presenters; `professional-sections.js` derives toolkit and credential views
from existing data. The professional stylesheets scope the new presentation to
light. `professional-appearance.js` handles detectable dark color overrides,
`professional-character.js` and `footer-text-flow.js` own the footer interaction,
`professional-previews.js` owns opt-in external previews, and `contact-form.js`
handles form states. The feature details below describe the existing dark site.

---

## Main Features

### Portfolio Sections
- **Home:** Hero title with CSS glitch animation, animated typing effect cycling through 7 job titles, CTA buttons (View Work, Download Resume, Get In Touch), social links (GitHub, LinkedIn, Email, Phone), layered visual effects (shader + particles + Three.js 3D scene).
- **About:** Terminal-style content display, profile image auto-switcher (4s interval), animated stat counters, and a dedicated 3D avatar + Pretext text-reflow experience.
- **Experience:** Spiral 3D timeline visualization with expandable detail cards and staggered entry transitions.
- **Projects:** Interactive cards with 3D perspective tilt on hover, auto-rotating image carousels (4s interval with pause-on-hover), and clickable indicator dots.
- **Skills:** Chart.js radar chart, animated horizontal skill bars, and interactive skill keyword bubbles. All driven by centralized skill metadata with proficiency ratings.
- **Achievements:** Filterable certification cards (All / Platform / Industry / Language) with SVG progress rings that animate on scroll into view.
- **Tech Stack:** Data-driven technology cards and summary stats, sourced from skills-data.js.
- **Contact:** Contact methods, QR code, and vCard download.

### Global UX Systems
- **Loaders:** Formal mode shows a short monogram splash (logo, name, role; 675 ms, `professional-intro.js`) on every load, skipped by a click, a key press or reduced motion. Creative mode shows the particle loader (`loader-animation.js`): fine sand particles form the logo and then the name in cursive (Dancing Script), the cursor scatters them, and a click skips it.
- **Navigation:** Sticky navbar with active section tracking via Intersection Observer, mobile hamburger menu.
- **Side Navigation:** Dot indicators on the right sidebar tracking current viewport section.
- **Scroll Progress:** Top progress bar showing page scroll percentage.
- **Mode Toggle:** Formal (light) / Creative (dark) with localStorage persistence. First-time visitors get Formal mode.
- **Command Palette:** Searchable command menu triggered by Ctrl/Cmd + K for section navigation and actions.
- **Custom Cursor:** 14 themed cursor styles (code, terminal, pixel, binary, AI, hacker, etc.) cycled with Alt+C. Includes particle trails, hover scale/color shifts, click pulse animation, and `difference` blend mode.
- **Sound System:** `ui-sounds.js` adds a few very quiet procedural Web Audio cues (no files, no sound button): section change from navigation clicks, Formal ↔ Creative mode switch, contact form sent, and game end (`gameWin` / `gameOver`). It also drives the Creative loader's soft sand blend (`soundSystem.loader`), which plays only while the cursor disturbs the particles (silent while the logo and name form). Games add short classic effects (`GameKit.sfx`) on the same quiet output. Audio starts only after a user gesture (Chrome usually needs a click or key press first), honours the old `soundEnabled` localStorage preference, and every other sound name (`click`, `success`, `error`, ...) is silent. `sound-system.js` stays unreferenced.

### Visual Engine Layers
- **Shader Background:** WebGL fragment shader with 2-octave Perlin noise, time-animated wave patterns, mouse-reactive distance field, and cyan→purple→magenta color interpolation. Adapts to theme.
- **Particle Network:** 100 canvas particles with random velocity, wall bounce, connection lines within 150px (alpha 0.2), and mouse repulsion (150px radius). Theme-aware colors.
- **Hero Three.js Scene:** 1000 particles with cyan→purple gradient and additive blending, plus rotating geometric shapes (torus, wireframe cube, icosahedron). Mouse interaction causes particle repulsion.
- **About Section 3D Avatar:** Full 3D character with Mixamo animation retargeting, click interactions, idle behaviors, floating physics objects, and Pretext text reflow. See dedicated section below.

### Games and Leaderboards
Games (Tools › Games, `tools/games.html`, also linked from the footer's "Developer games") include 18 mini-games:

| Game | Type | Score Mode | Key Mechanic |
|------|------|-----------|--------------|
| Code Typing | Speed | Higher | Type code snippets in 60s, 100pts/char × accuracy |
| Memory Match | Puzzle | Higher | Flip pairs of programming icons |
| Reflex Tester | Reaction | Lower | Click when circle changes color |
| Code Quiz | Knowledge | Higher | Multiple choice programming Q&A |
| Word Tetris | Puzzle | Higher | Stack Tetrominos with letters, type words to clear |
| Terminal Hacker | Adventure | Higher | Terminal command navigation |
| SQL Detective | Knowledge | Higher | Solve cases by writing SQL queries |
| Binary Converter | Logic | Higher | Convert decimal/hex/binary under time pressure |
| CSS Battle | Design | Lower | Recreate target designs with minimal CSS |
| Regex Golf | Patterns | Lower | Write shortest regex matching target strings |
| Minesweeper | Strategy | Higher | Classic minesweeper with bitwise reveal |
| Path Finder | Algorithm | Higher | Visualize A*, Dijkstra, BFS pathfinding |
| Tic-Tac-Overflow | Strategy | Higher | Three Men's Morris twist: *Overflow* (a 4th piece removes your oldest) or *Slide* (move pieces after 3 each); `</>` vs `{ }` |
| Snake | Classic | Higher | Pure classic Snake on a monochrome LCD |
| Breakout | Arcade | Higher | 5 levels with Multi-thread, Hotfix, Rollback and Scope Creep (power-down) capsules |
| Bug Ninja | Arcade | Higher | Swipe to slice bugs, never slice `prod.db` (matter.js physics) |
| Pipeline Runner | Arcade | Higher | Endless runner through Lint → Build → Test → Prod |
| Friday Deploy | Rage | Lower | Troll-trap platformer; fewest deaths wins |

**Game files (`games/` folder):** every game lives in its own file and is lazy-loaded by `GameHub.startGame()` the first time it is opened. `GAME_FILES` in `typing-game.js` maps each id to its files, loaded in order after `games/kit.js` (data files such as `quiz-questions.js` and `word-tetris.js` stay in the site root and are listed as `../file.js`). `typing-game.js` resolves `games/` from its own script URL; games are played on `tools/play.html?game=<id>`, and every in-game Back/Close button and Escape returns to `tools/games.html` (`GameHub.showMenu()`). While a game is open the modal carries `data-game="<id>"` so each game's own theme can style it. Every game plays the soft end-of-game sound exactly once per run through `hub.endSound(won)` (kit games get it from `GameKit.finish`). The kit games share `games/kit.js` (`window.GameKit`): standard start / game-over screens built on `HighScoreManager`, a DPR-capped canvas stage that fits the container, a `requestAnimationFrame` loop that pauses in hidden tabs, keyboard / pointer / swipe input, on-demand matter.js, and tracked cleanup. A game file registers itself (`GameKit.register(id, GameClass)`); to add a game, add its id → files to `GAME_FILES`, a card in `tools/games.html` and its cap in the Firestore rules.

- **Tic-Tac-Overflow:** best of 3 rounds against the computer (Easy / Medium / Hard; Hard plays a solved table and can't be beaten) or a two-player hotseat (no leaderboard). Who moves first in round 1 is random, then it alternates every round. Whoever starts a round may not use the centre for their first two pieces; without this rule the starter has a forced win in both variants. Each round won scores 50 / 150 / 250 by difficulty, plus a speed bonus of 1 / 2 / 3 × (30 − moves played); a draw scores 10 / 40 / 100; winning all three adds 5 / 15 / 25 (max 1000). Separate leaderboards per variant and difficulty.
- **Snake:** 10 points per food; the snake speeds up as it grows.
- **Breakout:** 10 points per brick hit (TODO bricks from Scope Creep are worth 0), 50 × level for each cleared level and 100 per life left after level 5 (max 4940).

**Leaderboard Storage:**
- Local best: localStorage per game (`highscore_{gameName}`)
- Global leaderboard: Firestore per game (`leaderboards/{gameName}/scores/{docId}`)
- Player name persists across all games via localStorage. It is asked once, before the first
  game starts ("Who's playing?"), then reused for every game in that browser; it can be
  changed from any leaderboard.

### Browser Tab Branding
Configured in index.html `<head>`:
- **Tab title:** `<title>Hitesh Joshi | Crafting Ideas into Reality</title>`
- **Favicon files:**
  - `images/favicon-16.png` — 16×16, for small browser tab/bookmark UI
  - `images/favicon-32.png` — 32×32, for standard desktop browser tabs
  - `images/apple-touch-icon.png` — 180×180, for iOS home screen icon

### Free Browser Tools (`tools/`)
A standalone section of free utilities, linked from the toolbox icon in the nav and the command palette (Ctrl+K). Everything runs client-side: files are never uploaded, and libraries/models load from CDNs only when a tool is used.

| Page | What it does | Powered by |
|------|--------------|------------|
| `image-converter.html` | Batch compress/convert to WebP, JPG, PNG or AVIF; resize; ZIP download | Canvas encoders, fflate |
| `background-remover.html` | AI background removal to transparent PNG or a solid color | Transformers.js (MODNet / BiRefNet lite), WebGPU with WASM fallback |
| `ocr.html` | Extract text from images in 12 languages | Tesseract.js |
| `image-upscaler.html` | Enlarge 2x or 4x with a before and after slider; standard resize plus sharpening, optional experimental AI mode | Canvas, Swin2SR (Transformers.js) |
| `pdf-tools.html` | Merge, split/extract pages, compress PDFs | pdf-lib, pdf.js |
| `image-to-pdf.html` | Combine images into one PDF (A4/Letter/fit, margins) | pdf-lib |
| `formatter.html` | JSON format/minify/validate with error line; SQL formatting for 14 dialects | sql-formatter |
| `qr-generator.html` | QR codes for URL, text, Wi-Fi, vCard, email, phone, SMS; PNG/SVG | qrcode-generator |
| `ai-assistant.html` | Summarize text/PDFs (map-reduce for long docs) and chat with a local LLM | Transformers.js (Qwen2.5-0.5B / SmolLM2-360M) |
| `speech-to-text.html` | Transcribe audio/video or microphone input; TXT/SRT/VTT export | Transformers.js (Whisper tiny/base/small) |
| `text-to-speech.html` | Read text aloud and download a WAV | kokoro-js (Kokoro-82M), browser voices |
| `image-describer.html` | Captions, alt text, object detection and text reading | Transformers.js (Florence-2) |
| `handwriting-ocr.html` | Handwriting to editable text, line by line | Transformers.js (TrOCR) |
| `translator.html` | Translate between many languages | Transformers.js (Opus-MT, NLLB-200) |
| `writing-helper.html` | Grammar fixes, tone changes, paraphrasing, email and cover-letter drafts | On-device LLM |
| `pii-redactor.html` | Black out personal data in text, images and PDFs | Rules, optional bert-base-NER |
| `chat-with-pdf.html` | Ask questions about a PDF/Word/text file; matching passages with page numbers, optional written answers from a small LLM | Transformers.js (all-MiniLM-L6-v2, Qwen2.5 / SmolLM2) |
| `resume-checker.html` | Score a resume against a job description with a traceable breakdown and a fix list | Rules and keyword matching, optional all-MiniLM-L6-v2 meaning match |
| `portfolio-chat.html` | Ask about Hitesh with a choice of hosted LLMs (Gemini, Groq, OpenRouter, ...); HiTEX, his own model, is listed as "coming soon". The same chat (`chat-ui.js`) is also the floating widget on the portfolio and tools pages | Netlify function `/api/chat` |
| `image-cropper.html` | Crop, rotate, flip, straighten, circle avatars | Canvas |
| `exif-stripper.html` | View and losslessly remove EXIF/GPS metadata from JPEG, PNG and WebP | Own container parsers |
| `color-palette.html` | Dominant colours with contrast checks; CSS, JSON and Tailwind export | Canvas |
| `qr-scanner.html` | Scan QR codes from camera or image; shows what a code holds before you open it | BarcodeDetector, jsQR fallback |
| `data-converter.html` | Convert JSON, CSV/TSV and YAML with flattening and clear errors | js-yaml |
| `regex-tester.html` | Live JavaScript regex tester with groups, replace preview and a cheat sheet | Native RegExp in a Worker |
| `text-diff.html` | Line, word and character diff; side-by-side, inline and unified output | Own diff algorithm in a Worker |
| `markdown-preview.html` | Markdown editor with a sanitised live preview; copy HTML or download | Own renderer |
| `word-counter.html` | Word, character and sentence counts, reading time, readability, keyword density | Plain JavaScript |
| `case-converter.html` | Case conversions, slugify, sort/de-duplicate/number lines | Plain JavaScript |
| `password-generator.html` | Passwords, passphrases and PINs with an entropy meter | Web Crypto, EFF short word list |
| `subtitle-tools.html` | Convert SRT/VTT, shift/sync timings, fix overlaps, merge, edit cues | Plain JavaScript |
| `code-to-image.html` | Code screenshots with themes and backgrounds; PNG, SVG or copy | Own highlighter, canvas |
| `media-converter.html` | Convert/compress/trim video and extract audio | ffmpeg.wasm (single thread, loaded on demand) |

The hub (`tools/index.html`) lists eight categories, each with its own page: `images.html`, `documents.html`, `developer.html`, `text.html`, `audio-video.html`, `ai.html`, `games.html` and `news.html`. A tool can appear in more than one category. `games.html` lists the 18 mini-games as plain links to `play.html?game=<id>`, with a category filter (All / Dev Skills / Classics / Arcade / Rage); `play.html` loads the game scripts (`GameHub` in `typing-game.js`), opens the game named in `?game=` (or redirects to `games.html` without one) and returns to `games.html` when a game is closed.

News (`tools/news.html`, `tools/js/news.js`, `tools/news.css`): a "Latest" tab (last 48 hours, ranked by recency and how many outlets carry a story) and a "Big stories" tab (stories carried by three or more different outlets in the last 30 days, ranked by breadth, regional spread and how long they lasted; flagged claims are excluded). Stories carry no verdict labels: nothing is marked confirmed, developing or unverified, and cards just show the headline, snippet, thumbnail, outlet count and time. The only note is a fact-check flag, and it is precision-first (some rumours may go unflagged, but real news should never be marked false). A story is flagged only when its headlines pass on a claim (viral post, "claims", "reportedly"; ordinary uses such as "insurance claims" don't count) and none of them reports a debunk or denial; at least two different fact-checking organisations published checks that strongly match the same specific claim (shared names plus most of the words, not just a shared person or topic); and no matching check rates it true. "Rated false" needs two organisations rating it false, fake or misleading; any other mix gives the softer "Unverified claim". The note always names the organisations, and flags stored under older rules are dropped. Category chips put India and International first, then topics; ranking doesn't favour any outlet or country (India just has more outlets in the list). Opening a story lists each outlet's own headline and time side by side (names only, never linked), an on-demand "AI: compare perspectives" (`POST /api/news {action: 'compare', id}` returns `common`, `differences` attributed to outlets, `unknown` and a `note`; no confidence score) and a story chat built on `chat-ui.js` with `context.type: 'news'`, prompted to stay balanced and attribute claims. `GET /api/news` (`netlify/functions/news.mjs`, rules in `netlify/functions/lib/news-core.mjs`) reads 81 public RSS/Atom feeds (70 news feeds from 64 outlets, 21 of them from 18 Indian outlets across the spectrum in English and Hindi, and the rest from the Middle East, Russia, China, the rest of Asia, Oceania, Europe, Africa, Latin America, the UK and the US, each tagged with a `region`; plus 11 fact-checker feeds), clusters headlines, flags and ranks them, and keeps a 30-day archive in Netlify Blobs (`@netlify/blobs` in `package.json`; without it the lists cover only the last day or two). Feeds can carry a `lang` code (15 do: Hindi, Russian, Chinese, Arabic, French, German, Spanish, Portuguese and Japanese): their newest headlines and short summaries are machine-translated into English before clustering by `netlify/functions/lib/translate.mjs` through the shared `generate()`, kept light so the chat keeps its free quota (only the lightest model of Groq, then Gemini, then OpenRouter; the 6 newest items per feed; batches of 15, at most 2 calls and 30 new items per run, at most one run every 30 minutes, about 18 seconds per build; answers checked for plain Latin-script text), cached per feed, headline and summary in Blobs (`translations` key, 7 days; in memory without Blobs), and marked "Machine-translated from <language>" next to the outlet in the story view and for the AI. Untranslated items are left out, and without an AI key those feeds are skipped. The comparison and chat use the same provider keys and fallback as `/api/chat`. `?demo=1` shows offline sample stories. Optional hourly refresh: add `netlify/functions/news-refresh.mjs` with `import { refresh } from './news.mjs'; export default async () => { await refresh({ env: process.env, fetchImpl: fetch }); }; export const config = { schedule: '@hourly' };`. Without it, the API rebuilds on demand (10-minute cache).

Floating chat: `chat-widget.js` and `chat-widget.css` add a round chat button (`images/Hitesh-icon-chat.webp`) to the portfolio and every tools page except the chat, news and game pages. The popup itself is `chat-ui.js` (`mountChat`), shared with `tools/portfolio-chat.html` and the news story chat; it uses `images/Hitesh-icon-ai.webp` in its header. The popup and `tools/js/chat-core.js` load only when the button is approached or used, and the model list comes from `/api/chat`. `tools/js/common.js` (`initPage`) loads the widget on tools pages. It is not added to the 3D room yet.

Not finished yet: the personal model is a "coming soon" placeholder (`tools/js/portfolio-model.js` is an unused early draft). In the image upscaler, the AI "photos and web images" (4x) and "classical" (2x) models run on the CPU; the "real-world" model and the WebGPU path fail in ONNX Runtime with a buffer shape error and fall back to the standard engine. The hosted chat was tested with mocked providers only, never against live APIs: the fallback logic in `netlify/functions/lib/llm.mjs` and the `/api/chat` handler were run in Node with a fake `fetch` (rate limit, bad key, empty reply, timeout and total failure cases). The chat window itself (`chat-ui.js`, `chat-widget.css`) has not yet been checked visually in a browser, and the floating button's Formal-mode behaviour needs a check on the live site. The 14 newest tools were each tested in a browser by their authors, with some paths untested: YAML, real ffmpeg conversions, real QR decoding, and several cropper actions. Shared AI helpers are in `tools/js/ai-client.js`, `worker-kit.js` and `embed-worker.js`.

Test status: the pages load without console errors. Search, PDF page references, the not-found path, and the resume scoring were exercised in a browser. The image upscaler's standard engine and its downloads, and the chat page (with a mocked API), were also checked. The written-answer mode of "Chat with your PDF" produced unusable text with the small models on the one machine it was tried on (WebGPU build), so treat it as experimental until it is checked on other hardware. Model output of the other AI tools was not checked.

- Shared code: `tools/tools.css` (light/dark theme, following the portfolio's `localStorage.theme`) and `tools/js/common.js` (pinned CDN URLs with SRI hashes, dropzone, tabs, download/ZIP helpers).
- The AI models run in module workers (`tools/js/bg-worker.js`, `tools/js/llm-worker.js`) so the page stays responsive. Model files (25–490 MB) are cached by the browser after the first download.
- To add a tool, copy an existing page, add a card to its category page in `tools/` (and `ai.html` if it is AI), update that category's count tag in `tools/index.html`, and add an entry to `sitemap.xml`.

---

## Architecture and Implementation

### Script Loading and Startup Flow
1. `index.html` loads external libraries (Firebase SDK, Three.js, GLTFLoader, FBXLoader, Chart.js, Font Awesome, Google Fonts).
2. `firebase-config.js` initializes Firebase App, Firestore, enables offline persistence, and triggers anonymous auth. Sets `window.firebaseAuthReady` on success.
3. Non-module scripts register classes and utilities (highscore-manager, cursor, etc.).
4. `script.js` runs on `DOMContentLoaded` and initializes all UI systems in sequence: loader → navigation → scroll effects → typing effect → command palette → theme toggle → project cards → carousels → skills visualization → tech stack → stat counters → smooth scroll animations → resume download.
5. `philosophy-section.js` (ES module) boots the advanced About section 3D scene with avatar, animations, physics, and text reflow.

### Core File Responsibilities

| File | Purpose |
|------|---------|
| `index.html` | Page structure, CDN script/font loading order, favicon/title metadata, section layout |
| `styles.css` | CSS custom properties for theming (dark/light), glass effects, glitch animations, responsive breakpoints (mobile <600px, tablet 600-1024px, desktop >1024px), all component styling |
| `script.js` | App bootstrap, UI feature initializers (typing effect, command palette, theme toggle, project carousels/tilt, Chart.js radar, skill bars/bubbles, tech stack, stat counters, scroll animations) |
| `philosophy-section.js` | About 3D avatar (GLB loading, FBX animation retargeting, movement, click detection, idle behaviors), floating physics objects, Pretext text reflow, chair prop, theme transition handling |
| `three-scene.js` | Hero Three.js scene — 1000 particles with gradient colors, rotating geometries, mouse repulsion |
| `particles.js` | 2D canvas particle network with connection lines, wall bounce, mouse repulsion |
| `shader-background.js` | WebGL shader with Perlin noise, wave patterns, mouse influence, theme-adaptive colors |
| `timeline.js` | Spiral 3D experience timeline with expandable cards and staggered transitions |
| `skills-data.js` | Centralized skill metadata (proficiency 0-100, active/past/occasional flags, break periods, years of experience, categories) |
| `certifications.js` | Certification filter system with SVG progress rings animated via Intersection Observer |
| `typing-game.js` | GameHub only (used by `tools/play.html`): name prompt, focus trap, `GAME_FILES` lazy loader, `endSound(won)`; every game is fetched from `games/` on first open |
| `games/kit.js` | `GameKit` shared by the games: start/game-over screens, canvas stage, loop, input, cleanup, matter.js loader |
| `games/*.js` | One self-registering file per game (Code Typing, Memory Match, Reflex Tester, Code Quiz, Terminal Hacker, SQL Detective, Binary Converter, CSS Battle, Regex Golf, Minesweeper, Path Finder, Tic-Tac-Overflow, Snake, Breakout, Bug Ninja, Pipeline Runner, Friday Deploy), each with its own scoped theme |
| `word-tetris.js` | Word Tetris gameplay (lazy-loaded like the others) — 10×20 grid, 7 standard Tetrominos + single block, weighted letter randomization, 150+ word bank, infinite/timed modes, normal/hard difficulty |
| `highscore-manager.js` | Dual storage score manager — localStorage personal best + Firestore global leaderboard, scoring mode abstraction (higher/lower), auth-aware submission with retry |
| `firebase-config.js` | Firebase initialization, Firestore reference, anonymous auth, offline persistence, error handling |
| `cursor.js` | 14 themed cursor styles cycled with Alt+C, particle trails, hover/click effects, difference blend mode |
| `ui-sounds.js` | Minimal soft UI sounds (`section`, `mode`, `sent`, `gameWin`, `gameOver`) and the loader sand blend; gesture-gated Web Audio, other names silent |
| `sound-system.js` | Unreferenced for now; older Web Audio synthesis kept as a starting point for later sounds |

### CSS Theme System

**Dark Theme (default):**
- `--primary-color: #00f0ff` (cyan), `--secondary-color: #5200ff` (purple), `--accent-color: #ff00ff` (magenta)
- `--bg-primary: #0a0a0f`, glass background with rgba dark tints

**Light Theme:**
- `--primary-color: #0099ff` (blue), `--secondary-color: #6600cc` (purple), `--accent-color: #cc00cc` (magenta)
- `--bg-primary: #f5f7fa`, glass background with rgba white tints

Key CSS patterns: `.glass-effect` (backdrop-filter blur), `.glitch` (clip-path text shift animation), `.section-title` (gradient text), buttons with ripple hover effects.

---

## About 3D Scene: How It Works

### Model and Animation Pipeline
- **Avatar Loading:** GLTFLoader loads Avaturn GLB models (`formal_model.glb` for light theme, `casual_model.glb` for dark theme). Models are scaled to 0.75 and positioned in an avatarGroup at (0.9, 10.0, 0).
- **Animation Loading:** FBXLoader loads 13 Mixamo FBX animation clips. Mode-specific animations: `Walk-casual.fbx` / `walk-formal.fbx` and `entrance-casual.fbx` / `entrance-formal.fbx`. Universal animations: Idle, Ascending-Stairs (walkUp), Jump, wave, bow, dance, backflip, look-around, yawn, sit-down, dodge.
- **Retargeting (`retargetClip`):**
  1. Strips `mixamorig:` prefix from Mixamo bone names to match Avaturn GLB skeleton (plain names like "Hips", "Spine", "LeftArm").
  2. Scales all position track values by 0.01 (Mixamo uses centimeters, GLB uses meters).
  3. Zeros Hips Z-position to first-frame value to prevent forward drift during walking.
  4. Falls back to underscore-variant matching (e.g., "Left_Arm") if exact name doesn't match.
- **Animation Mixer:** Three.js AnimationMixer plays retargeted clips with crossfade transitions (default 0.3s fade duration).
- **Procedural Fallbacks:** If FBX clips fail to load, bone-level procedural animations are used: parabolic jump arc, arm-wave oscillation, rhythmic dance bounce, spine-bend bow, 2π-rotation backflip, lean-and-duck dodge, head-rotation look-around, arms-stretch yawn, slide-in entrance, head-nod welcome-back.

### Click Detection
1. **Primary:** Raycaster from camera through click coordinates tests against an invisible CylinderGeometry hitbox (radius 0.5, height 1.6) centered on the avatar. Cylinder is rotation-invariant (unlike a box hitbox that would rotate edge-on when walking).
2. **Fallback:** Projects avatar world position to screen coordinates. If click is within 120px screen distance, counts as a character hit.
3. **Rapid-Click Tracking:** Maintains a `recentClicks` array of timestamps within a 1200ms window. 3+ clicks within that window triggers the dodge animation.

### Interaction Model

| Interaction | Light Theme (Formal) | Dark Theme (Casual) |
|-------------|---------------------|---------------------|
| Single click on character | wave (2000ms) | random: dance (3000ms) or wave (2000ms) |
| Double-click on character | bow (1800ms) | backflip (1200ms) |
| Rapid clicks (3+ in 1.2s) | dodge (800ms) | dodge (800ms) |
| Ground click (nearby) | Walk to target | Walk to target |
| Ground click (>2.5 units) | Walk to target | Jump 70% distance, then walk remainder |
| Idle 5 seconds | lookAround (3000ms) | dance (3000ms) |
| Idle 15 seconds | sitDown (persistent, shows chair) | sitDown (persistent, shows chair) |
| Scroll back to section | welcomeBack (1200ms) | welcomeBack (1200ms) |
| Theme toggle | entrance animation (1800ms) | entrance animation (1800ms) |

**One-Shot Animation System:** `playOneShotAnim(state, duration)` calls `switchAnimation()` first, then sets `animLocked = true` (order matters — switchAnimation checks animLocked and returns early if locked). Chair is shown for sitDown, hidden on timeout or interruption.

**Idle Timer:** Only reset by clicks and scrolls (mousemove does NOT reset). Two thresholds at 5000ms and 15000ms in `idleTriggerTimes`. Timer resets after walk completes.

### Chair Prop
```
createChair():
  Materials:
    Frame: metallic gray (metalness 0.8, roughness 0.3)
    Cushion: dark fabric (metalness 0, roughness 0.9)
  
  Seat cushion: 0.4×0.05×0.38 box at Y=0.4
  Backrest cushion: 0.36×0.4×0.04 box at Y=0.625, Z=-0.2 (behind character)
  Backrest frame: 0.38×0.42×0.02 box at Y=0.625, Z=-0.22
  4 legs: cylinder (r=0.015, h=0.25) at [±0.16, 0.275, ±0.14]
  2 cross bars: cylinder (r=0.008, h=0.28) at Y=0.2, rotated π/2

showChair(): Creates on first use, positions at (0, -0.1, -0.05) relative to avatar, sets visible
hideChair(): Sets visible=false (mesh is reused, not destroyed)
```

### Floating Objects (10 Total)
1. Code Brackets `</>`
2. Neural Network (interconnected nodes)
3. Database Stack (stacked cylinders)
4. Gear (12-tooth with hub)
5. Sparkle (glowing sphere + PointLight)
6. Terminal Plane (canvas texture with code text)
7. Atom (core + 3 orbital rings)
8. Data Cube (wireframe with 12 edges)
9. Circuit Board (PCB with traces + chip)
10. Hash Symbol `#` (2 vertical + 2 horizontal bars)

**Physics System:**
- Initial velocity: random angle, 0.3–0.6 units/frame.
- Wall bounce: clamp to visible bounds with margin, reverse velocity component on impact.
- Cursor repel: distance-falloff force (1–1.2 unit range), accumulates to velocity.
- Inter-object collision: radius-based (0.2 default), elastic bounce with velocity swap along collision normal.
- Speed clamping: max 0.6 units/frame to prevent runaway acceleration.
- Continuous rotation: each object spins; gears spin fast on Z-axis.

**Theme-Aware Colors:**
- Light: cyan (0x0099ff), orange (0xffaa00), green (0x006633), purple (0x9933cc)
- Dark: bright cyan (0x00f0ff), red (0xff4444), lime (0x00aa44), magenta (0xcc66ff)

### Pretext Text Reflow
- **Library:** `@chenglou/pretext@0.0.4` (ES module).
- **API:** `prepareWithSegments(text, fontString)` → segments; `layoutNextLine(prepared, cursor, lineWidth)` → `{ text, end }`.
- **Algorithm:**
  1. Project avatar + floating objects to 2D screen-space bounding boxes (obstacles).
  2. For each Y line position, compute available width left and right of obstacles.
  3. Left obstacles shift text rightward; right obstacles reduce available width.
  4. Lines narrower than 60px minimum are skipped.
  5. Render onto DPR-scaled canvas with font 13–17px 'Share Tech Mono' (responsive), line height 1.7×, 30px edge padding.
- **Container Auto-Sizing:** Dry-run at 45% width (worst-case obstacle blocking), resize container to fit all text, update camera FOV to preserve horizontal view.

### Theme Transition Handling
1. Save camera position, FOV, and aspect ratio.
2. Clear current avatar model, animation mixer, and bone references.
3. Reload GLB from theme-appropriate path (`formal_model.glb` / `casual_model.glb`).
4. Restore camera settings.
5. Play entrance animation.
6. Update floating object materials (emissive intensity adjustment).
7. Update accent light color (0x0099ff for light / 0x00f0ff for dark).

### 3D Room Interactions
Everything is a click (or tap) on the object; the prompt at the bottom says what it will do.
- **Computer**: the curved main monitor is a working desktop (About, Projects and more),
  the landscape monitor has two tabs, **Projects** (mouse wheel to flip) and **News** (the
  latest and big-story headlines from the News page; a click opens that story there, the
  wheel or the arrows scroll, the refresh button reloads) and the vertical one is the
  portfolio chat (it needs the hosted `/api/chat`, so it only answers on Netlify). Sit in
  the chair and click a screen to use it where it is; double-click the main screen to zoom
  in, Esc to zoom out. The News tab reads `/api/news` (`world/screens/newsFeed.js`; the
  GitHub Pages copy reads it from the Netlify site), so on a plain local server it shows a
  "not available in this preview" message with a link instead.
- **Computer power**: the power button in the desktop's top bar shuts the computer down. The
  screens fade to black and the tower's RGB fan rings, the keyboard backlight and the mouse
  glow switch off. Click a dark screen or the monitor to turn it back on. The fan glow is
  built at load time from the bright, saturated pixels of the tower's own texture
  (`addLedGlow` in `world/objects/roomFx.js`). The tower has no power button of its own: it
  is reserved for the future "motherboard city", so clicking it only shows a "coming soon"
  hint (`onServer` in `world/core/WorldApp.js`).
- **TV and game consoles**: click the TV for a small arcade (Snake, Breakout, Pong) played on
  the TV while you stay in the room. Each of the three consoles on the TV stand opens its own
  set of three games on the same TV: **PlayStation** (Sky Hop, Invaders, Meteors), **Xbox**
  (2048, Memory, Tic-Tac-Toe) and **Xbox Series X** (Blocks, Whack-a-Mole, Echo). Clicking a
  console switches the TV on, shows that console's menu and walks you up to it; clicking the
  TV itself shows the default set. The sets live in `SOURCES` in `world/screens/tvGames.js`
  (each console game is one object there; the menu and flow are in `TvArcade.js`). Arrow
  keys / W A S D and Enter drive the TV, not your feet; Esc leaves. The power button on the
  menu turns the TV off (it then leaves the TV view); clicking the dark TV wakes it again.
  TV scores are just for fun and are not saved. The menu's last button opens
  `tools/games.html` for the 18 games with leaderboards.
- **Balls and loose props** (sports corner balls, bat, plants, shuttlecocks, bed pillows,
  trophies, the loose book, mug, cube and the figurines): press and hold (or drag) to pick one
  up, then flick and let go to throw. Balls, pillows, shuttlecocks, plants and the bat also
  fly off on a plain click; the mug, cube, trophies and book keep their own
  click (steam, scramble, panels); figurines have no click at all, they are just props. The throw speed comes from the pointer's last ~100 ms,
  so it works the same on slow devices. Everything is simple box physics
  (`world/objects/BallPhysics.js`); the `LOOSE` table in `world/scenes/RoomScene.js`
  sets mass, bounce and sound per kind. Once anything has been moved, a "Tidy up" button
  appears and puts every ball and prop back where the config placed it.
- **Bed**: click the mattress to lie down (the main light goes off); Esc gets up and turns it back on.
  Walking only bumps into the mattress, headboard and nightstands (`_footprints` in
  `world/scenes/RoomScene.js`), so you can stand right beside the bed.
  The four pillows are separate props you can toss (`world/objects/bedPillows.js`). They are
  placed from the bed's config, so to move the bed for good change its x/z in `models.js`
  and reload; dragging the bed in the editor does not carry them.
- **Figurines**: eight figures (Goku, Spider-Man, Batman, Miku, Hinata, Naruto, Luffy,
  Ichigo) stand on two LED-edged shelves on the left wall (`FIGURE_SHELVES` and `FIGURINES`
  in `world/config/models.js`). They are real GLB models from `world/objects/`, plain props
  with no card: hold one to pick it up and throw it. `glb` names the file and `height` is in
  metres. `world/objects/figureModel.js` swaps
  any unlit material for a lit one so the figures go dark with the room light. If a figure
  faces the wall, turn it 180 degrees in the editor, or add `rotationY: Math.PI` to its entry.
  A **Credits** button in the room's HUD (top-left, under "Exit 3D") opens the modellers' credits.
- **Credits**: every model in the room is from Sketchfab. The data is in
  `world/config/credits.js` (it feeds the Credits card) and is written out in
  [CREDITS.md](CREDITS.md) with the licence notes. Add a row to both when you add a model.
- **Books, trophies, gym corner, posters, photos**: open a panel (skills, experience,
  projects, education or certificates depending on the shelf, awards, "life outside work"
  from `OUTSIDE_WORK` in `world/config/profile.js`, or the picture large). Posters are
  `POSTERS` in `world/config/models.js` (Goku in the gym corner, Naruto above the sports
  shelf, Krishna and Hanuman between the bookshelf and the desk). Each poster has a picture
  light (a bar above it and a soft glow on the art, made from emissive materials, so it costs
  no real light): a **click** switches it off or on, a **double-click** opens the picture large
  (`buildPoster` / `setPosterLight` in `world/objects/roomFx.js`). The artwork in
  `images/posters/` already carries its own text, so a poster only needs `quote: { text, by }`
  when the panel should add a translation. The three photos (`images/photo1.webp` to
  `photo3.webp`) sit inside the picture frames, set by `FRAME_PHOTOS`. Images are shrunk
  to 1024 px for the room (a 1200 px source is plenty) and the full file opens on click. A
  poster or photo shows a placeholder until its file exists.
- **Rug and desk lamp**: a woven rug (`RUG`) lies in the middle of the floor and is made
  from a generated canvas texture, so it costs no download. The desk lamp (`DESK_LAMP`,
  `world/objects/roomDecor.js`) sits at the right end of the desk and is off until you click
  it. Both are procedural and can be moved in the room editor (their x/z are in `models.js`).
- **The chair is a real object** (`world/objects/chairRig.js`). Walk into it and it rolls away
  and spins; it stops against walls, the desk and furniture, and you cannot walk through it.
  Sitting down (click it) glides it back to the desk. While you are seated, clicking the
  landscape or vertical monitor first rolls the chair along the desk and turns it to face that
  screen (the camera follows it); the next click operates the screen. Clicking the main
  screen rolls it back. "Tidy up" also puts the chair home. The chair's home is where the
  room editor placed it (the editor leaves it alone while it is open).
- **Solid shelves**: the ball shelf in the sports corner and the two figurine shelves block
  walking like other furniture (their footprints are added as obstacles in
  `_buildSportsCorner` / `_buildFigurines`).
- **Lights and sky**: the main light is the light-switch button at the top right of the
  screen; the bedside lamps and the moon (starlight) toggle on click. The curtains open and
  close on click; what's outside follows the local time (day 06:00–18:00), and
  `world.html?time=day` or `?time=night` forces one for testing.
- **Small things**: the Rubik's cube scrambles on a click and solves itself on the next,
  the mug steams, the door asks before taking you back to the main site, and the balcony
  door slides open with one click (the curtains too). With the door open, one click on the
  view outside cycles mountains, coast and night.

### 3D Room Layout Editor (developer only)
`world.html?edit` opened from `localhost`, `127.0.0.1` or `[::1]` loads `world/editor.js`; on any
other host, or without `?edit`, nothing extra is downloaded and visitors never see it.
1. Run a local server (`npm run start`) and open `http://localhost:3000/world.html?edit`.
   The camera stands up so you can walk (W A S D) and the "Room editor" panel appears
   (the – button folds it away).
2. Click an object (or pick it in the list) to select it; a cyan box outlines it. Drag it
   across the floor (Shift+drag moves it up and down), or type exact values in the panel:
   X, Y (bottom, or centre for wall-mounted items), Z, Turn °, Size × and Stretch X/Y/Z.
3. Keys: I/K/J/L move relative to the view, U/O down/up, Q/E turn 5°, `[`/`]` resize,
   H hide, Shift for fine steps, Ctrl+Z undo, Esc deselect. "Walk through furniture" and
   "Eye height" help reach any spot.
4. Edits preview live and are kept in this browser (`roomEditor.v1` in localStorage) until
   "Clear all"; they never change the files. "Copy changes" copies a JSON list of the edits
   with the matching config values (`x`, `z`/`deskZOffset`/`deskGap`, `groundY`/`y`/
   `raiseAboveDesk`, `rotationY`, fit sizes, `remove`), ready to paste into
   `world/config/models.js` / `layout.js` or to send to whoever updates the config. Desk
   items use `deskZOffset` and `raiseAboveDesk` (relative to the desk); the chair uses
   `deskGap` (distance from the desk's front edge). A saved edit is dropped automatically
   once that object's config changes.
5. Repeated objects are separate entries in the list: an `EXTRAS` entry's `copies`
   (e.g. `EXTRAS.plant.copies[0]`) reuse the same GLB with their own placement and an
   optional `tint` (`tintMaterial` recolours one material only, e.g. a trophy's cup).
   Each row or stack of books on the shelves is one `SHELF_BOOKS[n]` entry in
   `models.js`, generated from `book.glb` (`length`/`height` for upright rows,
   `stack`/`count`/`size` for flat piles, `seed` reshuffles colours and sizes).
   The desk-top height is measured from the desk model itself, so desk items need no
   `raiseAboveDesk` unless they should float above it.
6. Figurines are `FIGURINES[n]` entries (export uses `height` for the size and `z`/`x`
   along the wall; change `shelf` or `FIGURE_SHELVES[n].y` to raise one, and a turn is
   exported as `rotationY`). The two shelves are their own list entries and do not carry
   the figures with them, so after moving a shelf move its figures (or change
   `FIGURE_SHELVES` and the figures' `z`) as well. A figure's `x` overrides the shelf
   position when it needs to sit nearer the front or back edge.
7. Wall art: `POSTERS` (poster images in `images/posters/`, with an optional `quote`) and
   `FRAME_PHOTOS` (the picture in each `EXTRAS` frame: `image`, `opening` as a fraction of
   the frame, and `focus` for the crop) live in `world/config/models.js`. Pictures are
   shrunk to 1024 px for display; the full file opens when clicked. Model credits are in
   `world/config/credits.js` and open from the **Credits** button in the room HUD.

---

## Game and Leaderboard Internals

### Score Manager Design
`highscore-manager.js` provides:
- Local best tracking via localStorage (`highscore_{gameName}`)
- Global submission to Firestore with auth-aware retry
- Top-score queries with 1-minute cache
- Modal rendering for leaderboard display
- Scoring mode abstraction: `'higher'` (descending sort) and `'lower'` (ascending sort)

Key methods: `saveLocalHighScore()`, `submitGlobalScore()`, `getGlobalTopFive()`, `getStartScreenHTML()` (async render of leaderboard cards), `getPlayerName()` / `setPlayerName()`.

### Firestore Schema
Collection path: `leaderboards/{gameName}/scores/{docId}`

Document fields:
- `score` (number)
- `playerName` (string)
- `userId` (string, anonymous auth UID)
- `timestamp` (server timestamp)
- `date` (display string)
- `gameVersion` (string)
- `variant` (string, optional; games with difficulty/variant boards)

### Test Leaderboard Data
`tests/leaderboard/` holds a seeded generator (`generate-test-data.mjs`) for 50 realistic
Indian-name players across four skill tiers, a seeding script for the Firebase Admin SDK
(`seed.mjs`: dry run by default, `--apply` writes, `--cleanup --apply` removes only the test
records) and an offline test page (`offline-test.html`). The security rules allow only the fields
above, so test records are marked by `gameVersion: 'test-seed'`, `userId: 'test-seed-NN'` and
document ids starting `test-`. See `tests/leaderboard/README.md`. Keep service-account keys
outside the repo (`.gitignore` blocks the usual names).

### Player Name Filter
`highscore-manager.js` blocks abusive names (substring checks on a normalised form). A small
allowlist (`_NAME_ALLOW`) lets ordinary Indian names that merely contain a blocked substring
through (Harshit, Akshita, Kshitij, Ishita, Poornima…).

### Submission Pipeline
1. Game computes score on completion.
2. Local best is updated if score beats current (respecting scoring mode).
3. `submitGlobalScore()` waits for `window.firebaseAuthReady`.
4. If auth not ready, retries anonymous sign-in.
5. Firestore write creates new document in game-specific path.
6. Leaderboard cache is invalidated.
7. `showLeaderboard(waitForSubmission)` optionally delays fetch for post-submit sync before rendering modal.

### Word Tetris Specifics
- Grid: 10×20 (standard Tetris dimensions).
- Pieces: 7 standard Tetrominos + single block, each assigned weighted-random letters (vowels are more common).
- Letter patterns: intentional clusters (AT, ING, ER, etc.) during piece generation.
- Word bank: 150+ common English 3–6 letter words.
- Modes: Infinite (play until stack-out) and Timed (3-minute challenge).
- Difficulty: Normal (1200ms drop) and Hard (1000ms, increases with level).
- Scoring: 10pts per block cleared + 25 × word length × (3 – lines cleared) bonus.
- Highlight reset: `highlightedBlocks` is cleared in all completion and failure branches to prevent ghost highlights.

---

## Local Development

### Prerequisites
- Modern browser (Chrome, Edge, or Firefox)
- Node.js (for local dev server commands)

### Run Commands
```bash
npm run start    # live-server with auto-reload on port 3000
npm run serve    # http-server alternative on port 3000
```

### Dev Dependencies
- `live-server@^1.2.2` — Auto-reload development server
- `http-server@^14.1.1` — Alternative static file server

### External Dependencies (CDN)
- Three.js r128+ (GLTFLoader, FBXLoader)
- fflate v0.8.2 (required by FBXLoader for decompression)
- Chart.js (radar skill visualization)
- Font Awesome 6.4.0 (icons)
- Google Fonts (Orbitron, Rajdhani, Share Tech Mono)
- Firebase SDK compat (App, Auth, Firestore)
- Pretext v0.0.4 (ES module for text layout)

CDN scripts and the Font Awesome stylesheet carry Subresource Integrity hashes (`integrity`
on the tags, `data-integrity` on the lazy descriptors in `index.html`, `MATTER_INTEGRITY` in
`games/kit.js`). When you change a CDN version, update its hash:
`curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A` (prefix `sha384-`).

## Deployment
Netlify (current) runs the static site plus the functions in `netlify/functions/`
(`/api/chat`, `/api/news`). Other static hosts (GitHub Pages, Vercel, Firebase Hosting)
serve the pages only. The GitHub Pages mirror (`hitesh-joshi15.github.io`) calls the
Netlify functions directly (`tools/js/chat-core.js` and `tools/js/news.js` switch to
`https://hitesh-joshi.netlify.app` there, and `netlify/functions/lib/origin.mjs` allows that
origin over CORS), so chat, news and the contact form work on the mirror too. Another
mirror needs its origin in `CHAT_ALLOWED_ORIGINS` and the same switch in those two files.

Deployment checklist:
1. **API keys:** add `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` (optional:
   `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `CHAT_DAILY_LIMIT`, `CHAT_ALLOWED_ORIGINS`) in
   Netlify under Site configuration, Environment variables, then redeploy. Never put keys
   in GitHub (not in files and not in GitHub secrets: Netlify builds don't read them).
2. **Spend caps:** keep each provider's free tier or set a limit in its dashboard
   (OpenRouter with a 0 credit limit only serves `:free` models).
3. **Contact form:** follow "Contact Delivery Setup" above (form detection, email
   notification, check the Spam tab).
4. **Firebase:** after the deploy, watch App Check metrics and Enforce Firestore and
   Authentication once requests show as verified (`FIREBASE_SETUP_GUIDE.md`, section 11).
   In Google Cloud console, Credentials, restrict the browser API key to HTTP referrers
   `https://hitesh-joshi.netlify.app/*` (plus any mirror domain and `localhost`). The
   GitHub Pages mirror is deliberately not on the reCAPTCHA key (that domain would cover
   every `hitesh-joshi15.github.io` project), so once App Check is enforced the mirror's
   online leaderboards can't load or save scores (local best scores, games, chat and news
   keep working).
5. **Security headers:** `netlify.toml` sets `X-Frame-Options`, `X-Content-Type-Options`,
   `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Permissions-Policy` and an enforced
   Content-Security-Policy limited to `frame-ancestors`, `base-uri`, `form-action` and
   `upgrade-insecure-requests`. The full source allow-list runs as
   `Content-Security-Policy-Report-Only`: open the live pages (home in both modes, 3D room,
   tools, AI tools, news, games) with DevTools open, and once no `[Report Only]` violations
   appear, rename that header to `Content-Security-Policy` (merging the two). Add any CDN
   you start using to the allow-list first. GitHub Pages ignores `netlify.toml`.
6. **Before pushing:** scan for secrets with gitleaks (`winget install Gitleaks.Gitleaks`,
   then in a new terminal at the repo root: `gitleaks git -v .` for history and
   `gitleaks dir -v .` for the working tree). Expected, harmless findings: the Firebase web
   `apiKey` and reCAPTCHA site key in `firebase-config.js` (public by design) and the fake
   keys used as game or demo data in `terminal-tasks.js`, `tools/js/pii.js` and
   `tools/js/pii-redactor.js`. Anything else must be removed before pushing.
   `.gitignore` keeps `.shots/` (local screenshots) and `future game plans.docx` out.
7. **Local testing:** a plain static server serves the pages only; `netlify dev` also runs
   the functions with your local environment variables.

## Documentation Index
- `FIREBASE_SETUP_GUIDE.md` — Firebase project setup, config, Firestore rules, and troubleshooting
- `GAME_SCORING_REVIEW.md` — Scoring behavior, fairness controls, and implementation patterns per game
- `LEADERBOARD_FIX_SUMMARY.md` — Leaderboard reliability fixes and current behavior
- `BUGFIX_SUMMARY.md` — Significant bug fixes and why they worked
- `QUICK_TEST_GUIDE.md` — Fast confidence pass checklist after changes
- `TEST_SUITE.md` — Comprehensive regression test suite for releases

## License
MIT
