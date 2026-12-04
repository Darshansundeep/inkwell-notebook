# Inkwell: AI colour notebook for iPad

A paper-like colour notebook where an AI teaches by writing on the page in animated handwriting and sketching
diagrams by hand, adapted to the learner's age and level. It's an installable web app (PWA): releases are hosted on
GitHub Pages, you install it once from Safari, and it then runs full-screen and offline like an app.

## Install

App address: **https://darshansundeep.github.io/inkwell-notebook/**

### iPad / iPhone

1. Open the GitHub Pages address of this repo in **Safari**, e.g. `https://<user>.github.io/<repo>/`.
2. Tap **Share → Add to Home Screen → Add**.
3. Open **Inkwell** from the home screen. On first launch it asks who is learning, then for an AI model.

### Android phone or tablet

1. Open the app address in **Chrome**.
2. Tap **⋮ → Install app** (or **Add to Home screen**).
3. Open **Inkwell** from the home screen or app drawer.

No stylus? Fingers write (two fingers scroll and zoom). Once a stylus such as the S Pen or Apple Pencil is used,
fingers switch to scrolling. Change this with the finger button in the toolbar or in **Settings → Pen & touch**.
On phones the AI writes at double size so it stays readable.

When a new release is published, the app shows **"A new version is ready · Update now"**. You can also check in
**Settings → About → Check for updates**.

## Self-host on the DGX Spark (private)

```bash
deploy/deploy-spark.sh            # ssh host "gx10" by default
```

Copies the app to `~/inkwell` on the Spark, runs it as a systemd user service on `127.0.0.1:8790`, and publishes
it with `tailscale serve` at `https://<spark>.<tailnet>.ts.net/`, reachable only from devices signed in to your
Tailscale account. If a vLLM (OpenAI-compatible) server is running on the Spark's port 8000, it is published on the
same address under `/v1`, so the model's Base URL in the app is `https://<spark>.<tailnet>.ts.net/v1`
(same origin: no CORS or https setup needed). One-time setup on the Spark: `sudo tailscale set --operator=$USER`.
On the iPad: install the Tailscale app and sign in to the same account.

## Hosted beta (Vercel + Supabase)

Served from Vercel, the app runs in **hosted mode**: learners sign in (invite-only), and every answer goes through
the Inkwell API, which holds the model keys, picks the model, enforces daily limits and records tokens and cost.
The admin panel is at **`/admin`**.

- `api/auth.js` – sign-up with invite codes, sign-in, token refresh, account info
- `api/v1/chat/completions.js` – the AI endpoint (OpenAI-compatible; routes to Anthropic or any OpenAI-compatible
  model chosen in the admin panel, with fallback, prompt caching for Claude, and usage metering)
- `api/admin.js` – models and encrypted keys, users, invites, settings, usage and cost
- `supabase/migrations/` – the database (row-level security on; only the API can read it)
- `web/admin.html` – the admin panel

Accounts: admins can create accounts directly in **Admin → Users → Add user** (an email, or a simple username for a
child without email, plus a generated password) and copy ready-to-share login details. Beta users can also sign up
themselves with an invite code from **Admin → Invites**.

Setup: create a Supabase project and apply the migration (`npx supabase db push`), import this repo in Vercel,
and set the variables from `.env.example`. Sign up with an email from `ADMIN_EMAILS` to become the admin, then add a
model in **Admin → Models** and create invites in **Admin → Invites**.

Local test: `npx supabase start`, put the local keys in `.env.local`, then `npm run dev` (http://localhost:3080).

The same app on GitHub Pages or the DGX Spark keeps working in self-hosted mode (models set up on the device).

## Publish a release

Publishing a GitHub Release deploys that version to GitHub Pages and attaches a zip of the app to the release:

```bash
gh release create v0.2.0 --generate-notes
```

One-time setup: in the repo go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The workflow is in `.github/workflows/release.yml`. It stamps the tag into the app, so every release becomes a new
offline cache and triggers the update prompt.

## Connect AI models (on the iPad)

**Settings (gear) → AI models → Add model.** The app calls the model directly from the iPad, and keys are stored
only on that device.

| Type | Works with |
|---|---|
| OpenAI-compatible (`/chat/completions`) | vLLM (e.g. on the DGX Spark), Ollama, LM Studio, llama.cpp server, OpenAI, OpenRouter, Groq, Together |
| Anthropic | Anthropic Messages API |

Requirements for a direct connection from the installed (https) app:

- **The endpoint must be https.** Safari blocks plain `http://` calls from an https page. For a server on your own
  network, the simplest way is Tailscale on the server and the iPad, then `tailscale serve --bg 8000` on the
  server (gives `https://<machine>.<tailnet>.ts.net`). A Cloudflare Tunnel also works.
- **The endpoint must allow browser requests (CORS).** vLLM allows them by default. For Ollama, set
  `OLLAMA_ORIGINS="*"`.
- Tick **Vision** for models that can read images; that enables "Explain this" on lassoed handwriting.

Use **Test** next to each model to check it.

## Learner profile and memories

- **First launch** asks for name, age, starting level, interests and learning style. Age picks a level
  automatically (a 7–8-year-old gets very simple, step-by-step explanations; adults can start from the basics or go
  advanced). Change it any time in **Settings → Learner**.
- **Memories:** the AI saves short notes when it learns something lasting about the learner (interests, what they
  find hard). After each answer, **Too hard / Just right / Too easy** tunes the level. Profile, memories and tuning
  are sent with every question. You can view, add and delete memories in Settings. Everything is stored on the iPad.

## Using it

- **Ask:** write your question on the page (for example "explain photosynthesis") and tap **Start**. Inkwell reads
  everything written since its last answer on that page (or what you circled with the lasso) and writes the answer
  right below it, with a diagram when it helps. This needs a vision model; for text-only models use
  **⋯ → Type a question instead**.
- **Paper:** tap the **paper button** in the toolbar: Ruled, Plain, 4-line (handwriting practice; the AI writes
  inside the lines as a model to copy), Grid, Dots, Board (chalkboard with chalk-coloured AI writing). Apply it to
  one page or the whole notebook.
- **Pens:** pen, pencil, marker, highlighter, eraser, lasso. After the Pencil is used once, fingers only scroll
  and zoom.
- **Lasso:** move, resize, recolour, delete, or **Explain this**.
- **Answers:** visual first (heading, then a diagram, then a step-by-step written explanation of it), and always on
  one page: the app plans the whole answer, shrinks it slightly if needed, or starts a fresh page (with the question
  at the top) when there isn't room below the question.
- **Writing speed:** "Auto" writes at a pace the learner can follow, based on the age in the profile (about 3–4
  letters a second for young children), with natural pauses between words and sentences. Or choose very slow,
  slow, normal, fast or instant. **Skip animation** finishes instantly.
- **How the answer appears** (Settings): *Appear word by word* (default, each word fades in, no pen), *Write
  itself stroke by stroke* (no pen), or *Write with a pen shown* (a slim stylus).
- **Handwriting styles:** Felix, School print, Elfin, Rounded print, Neat slanted, Allure, Classic cursive,
  Engineer's print (Settings shows a preview of each).
- **Real textbook diagrams:** for topics with a standard figure (organs, cells, plants, the earth, machines…) the
  AI asks for a real diagram. The server finds an openly licensed one on Wikimedia Commons, converts it to black
  ink with pen shading, removes the original labels (keeping where they pointed) and saves it in Supabase so every
  learner gets it instantly afterwards. Inkwell writes its own labels and a credit line. Admin → Diagrams shows each
  topic's diagram, its licence, uses and storage, with "Find another" and "Pin" a specific Commons file.
  Self-hosted copies (GitHub Pages, DGX Spark) fetch and convert diagrams in the browser and cache them on the device.
- **Real visuals:** objects and machines are drawn as labelled sketches (e.g. an electric scooter with its wheels,
  deck, battery, motor and handlebar labelled), and maths is drawn to exact proportion: fraction pies and bars,
  number lines with jumps, groups of dots, square grids (area, squares, percent) and proportional bars
  (exponents, growth). Boxes-and-arrows are kept for processes.
- **Practice loop:** every lesson ends with a boxed **"Your turn"** question. Write the answer below it and tap
  Start: a correct answer gets a green tick, stars, confetti and warm praise; a partly right or wrong answer gets
  kind encouragement and the right explanation. Then a slightly harder question or a suggestion of what to learn
  next. Correct answers earn stars.
- **Adaptive practice:** each topic has a difficulty level (1–5). A right answer makes the next question one step
  harder, a wrong one makes it one step easier and closely related to the mistake. After every three answers it
  checks in: keep practising, or move on to the next topic (tap a button or write A/B). The main button reads
  **Submit** while a question is waiting for an answer.
- **Teaching method:** each lesson shows a worked example ("I do"), the first question is half-solved ("we do"),
  then the learner works alone ("you do"). Praise focuses on effort and good strategies.
- **Hints:** "Need a hint?" next to Submit gives up to three hints, from a small nudge to the worked answer.
- **Wrong step marked:** when the learner shows several lines of working, the first wrong line is circled in red on
  their own ink, and the misconception is named, practised next, and listed as a weak spot.
- **Proficiency pop-up & breaks:** at each check-in a card shows how much of the topic the learner knows (e.g.
  "Division 66% · Good") and offers a break; it also appears after 20 minutes (children) or 40 minutes (adults)
  without a break. A session timer in the toolbar restarts after a break, after 5+ minutes away, or when the topic
  changes. "Take a break" opens a short break screen with a countdown.
- **Daily review:** once a day, topics learned 1, 3, 7, 14 and 30 days ago are offered for a quick review.
- **Summary card:** at a check-in, "Make a summary card" writes a one-page summary on a fresh page.
- **Daily goal:** a ring in the toolbar shows questions answered today against the goal (Settings → Goals & breaks).
- **Tracing:** ask to practise writing (e.g. "practise writing my name"): dashed letters with green start dots fill
  the row; trace them and tap Submit for a score worked out on the device.
- **Handwriting check:** write a few words and ask "how is my handwriting?" for a teacher-style mark out of 10
  with what's good and 1–2 tips.
- **Parents:** Settings → Parents sets a PIN that locks Settings (models and API keys), and makes a weekly report
  (PDF): time per day, topics and proficiency, accuracy, things to practise, handwriting, suggested next topics.
  Child-safe mode (in the learner profile) keeps answers age-appropriate and avoids personal details.
- **My learning** (library or ⋯ menu): time spent (today, week, total, last 14 days), topics learned by subject
  with a proficiency level (New, Learning, Good, Mastered) from the "Your turn" answers, answers right, stars, day
  streak, handwriting scores, badges, a learning path with suggested next topics, and recent activity. Tap a topic to open the page where it was learned. Time counts
  while a notebook is open and in use.
- **Settings:** handwriting style, writing speed, AI ink colour, read aloud.
- **Export:** page as PNG, notebook as PDF (via the print sheet).

## Develop locally

```bash
node server/server.mjs     # http://localhost:8790 (no dependencies)
```

Offline caching is off for unreleased dev builds, so edits show up on reload.

## Files

```
web/index.html, css/app.css   UI
web/js/editor.js              ink canvas: pressure, palm rejection, pan/zoom, eraser, lasso, undo
web/js/ink.js                 stroke model and rendering, paper templates
web/js/ai.js                  animated writer: lays out answer parts and draws them with a pen
web/js/providers.js           model adapters (OpenAI-compatible, Anthropic), prompt, streaming parser
web/js/profile.js             learner profile, level guidance, memories
web/js/handwriting.js         text to single-line pen strokes
web/js/diagram.js             flowchart, mind map, timeline and table layouts, hand-drawn style
web/js/store.js               notebooks and pages in IndexedDB
web/sw.js                     offline cache and updates
web/fonts/*.json              EMS single-line fonts (SIL Open Font License), converted by tools/convert-fonts.mjs
server/server.mjs             local test server
.github/workflows/release.yml release → GitHub Pages
```

## Not built yet

Handwriting search, PDF import, cloud sync of notebooks and memories, answers in your own handwriting, and the
native Flutter + PencilKit app for lowest pen latency.
