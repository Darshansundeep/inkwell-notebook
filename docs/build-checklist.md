# Inkwell build checklist

Source: end-to-end QA (95 scenarios) and diagram QA (87 labels across 16 diagrams), Dec 2026.
Quality bar for diagrams: 0 wrong-part and 0 blank-space labels shown, at least 95% of shown labels correct or near-miss,
at least 90% of common topics with a usable visual, 0 wrong-subject or wrong-language diagrams.

Status: [ ] to do · [~] in progress · [x] done and tested

## A. Diagram correctness
- [x] A1 Minimum quality bar: reject poorly fitting, wrong-subject (cancer staging etc.) and foreign-language files
- [x] A2 Name matching: strict rules, opposite qualifiers, plurals, 30 textbook synonyms (AI naming via A3) to the diagram's own labels (synonyms, upper/lower, small/large)
- [x] A3 AI pre-check before showing: a vision model confirms each pointer; doubtful labels are removed; verdicts shared
- [x] A4 Pointer placement: ignore backgrounds/label boxes, nearest leader, bent/bracket leaders, join two-line labels, remove stray leaders
- [x] A5 Converter repairs: `<use>` of `<symbol>`, clip paths / viewBox, stricter drawn-lettering detection
- [~] A6 Smarter search: relax over-specific queries, English search terms, no textbook picture for abstract topics
- [ ] A7 Fallback: AI drawing from a kit of correct parts (circuits, lab glassware, cells, forces…), then exact charts
- [ ] A8 Prepared library of common curriculum topics (admin: Prepare library, runs slowly and is checked)
- [x] A9 Gentler with Wikimedia: one download at a time, shared "busy until" back-off

## B. Teaching experience
- [ ] B1 One page per answer, "Go deeper →" to continue, "continued" markers when content runs on
- [ ] B2 Animated diagrams: parts glow as they are explained; "Show me again" replays
- [ ] B3 Hints shown beside the question, not on a new page
- [ ] B4 Long answers don't pull the learner away from the page they are reading
- [ ] B5 Hindi, Chinese, Arabic and emoji written in clear print instead of disappearing

## C. Learn to draw
- [ ] C1 "Draw anything": the AI designs step-by-step drawings for any subject and checks its own result
- [ ] C2 Shared drawing library that grows, with "Popular to draw"

## D. Models and reliability
- [ ] D1 Several models with smart routing: limits, weights, roles, rest after rate limits, switch if slow to start
- [ ] D2 Model health in Admin → Models
- [ ] D3 Server-issued pass for background requests (closes the quota trick)
- [ ] D4 An answer stopped before anything was written doesn't count

## E. Quality and trust
- [ ] E1 "Something's wrong" button with an automatic re-check, and an admin Reports list
- [ ] E2 Fact-check of explanations by a second AI before writing
- [ ] E3 Permanent test suite run before every release

## Notes
- A1/A6 verified on the heart against live Wikimedia; the other topics wait for Wikimedia's block on this Mac to lift (A9 back-off confirmed working).
- A3 verified end to end with a scripted model: check sent once with the numbered image, rejected label hidden, verdict saved and reused by the next learner without another check. Judged by eye: the check pictures make the wrong pointers (empty boxes, blank bubble areas) obvious.

## Already done (waiting to go live)
- [x] 12 critical/major bugs from the flows QA, answer space under questions, new landing page
