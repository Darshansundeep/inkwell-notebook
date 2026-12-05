# Tests: run before every release

## 1. Fast checks (seconds, no setup)
    npm test
Label matching and synonyms, search simplification, the diagram converter on saved real diagrams
(`fixtures/diagrams`), drawing subjects, AI-designed drawings, kit parts, repairing broken AI output,
and how lessons split into pages.

## 2. Full app checks (a few minutes, local copy)
    npx supabase start            # local database (Docker)
    npm run dev                   # app on http://localhost:3080
    E2E_USER=kid@example.com E2E_PASS=password123 E2E_ADMIN_USER=admin@example.com E2E_ADMIN_PASS=adminpass123 npm run test:e2e
Starts its own scripted AI model on port 9911 (the local model the server is set up to use) and checks,
in a real browser: a lesson with a diagram, the fact check, the "Your turn" state, Go deeper, the hint
card, wrong answers re-explained with a picture, writing mid-answer (pause, read once, continue),
drawing lessons and their scoring, a lesson with no textbook picture still getting one, refresh opening the home page, no page errors, the phone toolbar, and (with an admin account) every admin tab and pop-up fitting iPad and phone screens.

## Diagram quality bar (for changes to real diagrams)
0 wrong-part and 0 blank-space labels shown, at least 95% of shown labels correct or near-miss,
at least 90% of common topics with a usable visual, 0 wrong-subject or wrong-language diagrams.
