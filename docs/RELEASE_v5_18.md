# MONOLITH v5.18 — implementation and verification report

## Executive summary

This delta release fixes confirmed Groq endpoint misrouting, consolidates key diagnostics, routes legacy text requests and News translation through the five-provider three-tier engine, adds current-event feed parsing/freshness controls, and introduces global/module typography and settings. The archive is a delta over the supplied v5.17 source bundle, not a standalone distribution.

Verification is **not fully green** in the source-only environment: 497 of 501 tests pass. Three pre-existing tests require omitted PNG files, and the protected daily-phrases hash test reproduces the supplied bundle mismatch. The workflow resource-presence Sanity check also cannot pass without the omitted assets. No tests were skipped or weakened to hide missing files. All new regression tests pass. See verification_v5_18.json for raw check summaries and the full Sanity error list.

## Forensic findings: what is established and what is not

### Groq

The original shared buildRequest function initialized the chat URL to OpenRouter and had branches for Hugging Face and custom API, but no Groq URL branch. Therefore Groq requests using that constructor, including the newer all-key diagnostic button, went to `https://openrouter.ai/api/v1/chat/completions` with a Groq credential and Groq model. This is a confirmed routing bug and sends a credential to the wrong provider. It does not establish that the real Groq endpoint received a request with an absent header: the original builder already constructed Authorization. The precise upstream reason for the wording "Missing Authentication header" cannot be inferred without the response origin/network trace.

The builder now explicitly selects `https://api.groq.com/openai/v1/chat/completions`, rejects empty/whitespace-invalid credentials before fetch, normalizes common pasted prefixes and invisible characters, and fails closed on redirects. Regression tests assert the destination and actual fetch-init Bearer header. The service worker already excludes non-GET and cross-origin requests before respondWith; it does not mediate these cross-origin POSTs or remove their headers.

### Hugging Face

The original builder already selected `https://router.huggingface.co/v1/chat/completions` and included Bearer authentication. No missing-HF-header defect was found. The old diagnostic discarded response bodies and collapsed unrelated HTTP failures into an authentication label, obscuring the actual API reason. This observability defect is fixed: exact status, redacted short API reason, model and successful-request timing are retained.

The updated request guarantees a cleaned Bearer token and an OpenAI-compatible body containing model, messages and max_tokens, with redirect rejection. Requested inference-provider-backed candidate IDs are in the registry. Transport tests use synthetic tokens; this release does not claim those candidates are live-verified on the user's account.

A live 401/403 can reflect token validity, provider-call permission, gated-model access or account/provider policy; changing payload syntax cannot grant authorization. Hugging Face documentation explicitly requires a fine-grained token with "Make calls to Inference Providers" permission (underlying permission `inference.serverless.write`). The user's existing "Inference: WRITE" may already represent that permission: this report does NOT assert otherwise. The exact cause for those two tokens remains unverified until the new redacted API reason is available. Do not share token strings.

Official authentication documentation consulted: https://huggingface.co/docs/inference-providers/index and https://huggingface.co/docs/inference-providers/en/tasks/chat-completion .

### Gemini / OpenRouter and unified routing

Gemini Tier 1 starts with gemini-3-flash-preview and gemini-3.5-flash-lite. Tier 2 includes hydrogen with pair-scoped overload cooldown, 2.5 Flash Lite and Gemma 3 fallback candidates. Saved legacy Flash migrations target preview rather than the failing 3.8 text ID. OpenRouter defaults to openrouter/free; the reported dead Nemotron ID is removed from application source.

ProviderChain.run delegates to runTiered, so legacy Reader/SRS/Dictionary/text callers no longer bypass Cohere/HF. The shared non-search callGroundedText adapter also delegates to unified text routing. True Google Search grounding and real-audio analysis remain provider-specific capabilities; unsupported providers are not falsely sent audio or Google search tools. No real API credentials were supplied or used, so neither the user-provided live model observations nor current account access can be independently certified here.

## News

- Nonshrinking header, pills, action/status/toolbar chrome; the 360px smoke measured a 58px sphere bar with ten cards.
- Wikimedia parsing reads current-events news links only; featured-article, most-read and historical-event branches are ignored.
- Pure string entity decoding supports required named, decimal and hex forms and strips tags without DOM parsing.
- HN requests add a created_at_i threshold; all collected feeds are screened against 24/48/168-hour preference. Unknown/old feed timestamps fail closed. Grounded-card display is also freshness-filtered. A featured-feed current-event link with no per-event timestamp uses the feed/retrieval date; this does not prove the linked article's original publication time. RSS/provider timestamp accuracy remains an upstream limitation.
- Expanded details replace the visible preview, and a helper removes exact opening/sentence duplication.
- News curation uses the unified translate profile. Untranslated/direct cards expose Translate; the toolbar and settings expose batch translation with a single elapsed-time status line.
- Settings include all ten active-sphere switches, translation/depth, feed font/size, horizon, and digest clearing. Disabled spheres are omitted from summary requests and pills.

## Typography and module preferences

hub_typography_v1 stores allowlisted fontFamily/fontScale plus updatedAt. Root data attributes and CSS variables apply native/editorial/geometric stacks and 0.94/1/1.08 scaling. Reader-specific book-font controls are unchanged.

News, Planner and Notes use shared accessible modal sheets with fixed headers and scrollable bodies. Planner Roadmap/habit visibility affects only sphere projections, leaving source records intact; optional completion sound uses a short device oscillator. Notes editor typography is applied to its top-layer dialog as well as previews.

Typography and module preferences are allowlisted hub_prefs records. LWW uses each preference record's own updatedAt, not the parent envelope timestamp, so an unrelated newer envelope cannot roll back typography. Cloud pull/apply/collect round-trip is covered by a regression test. USB backup/restore includes only normalized nonsecret settings. AI keys remain excluded from Firebase payloads and USB export.

## Verification

- node --check: all 52 application JS files pass; the modified MJS unit-test file also parses.
- All 26 CSS files have balanced braces after removing comments and string literals.
- node --test tests/core.test.mjs: 501 tests, 497 pass, 4 fail, 0 skipped.
  - Three failures require omitted PNG icons (test numbers 257, 422, 436).
  - Protected daily_phrases.js hash test 464: actual local LF SHA-256 `2e72b1ab3b1e527a63098d2264a22aa2684431fd622bbfada5df4c78cc920589`; expected `806d4928402413a2660822d7ced627d52c64f65f7a108eb61377ed9ed5d7ade3` remains unchanged. The source file itself is unchanged.
- Workflow Python Sanity: executed, fails only resource-presence checks for files/directories omitted from the source bundle. No placeholder binary assets were fabricated.
- Workflow Python WCAG: all 12 theme/mode palettes pass.
- One reusable bounded Playwright script is included (90-second hard bound). Its final fixture run at 360x800 completed in 3.34 seconds, passed all 12 assertions, and logged zero console/page errors. Earlier fixture development exposed hidden-details selector and missing-network-fixture issues; the final script counts diagnostic controls in the DOM and mocks network/missing resources explicitly. This is a fixture smoke, not an end-to-end live-provider/Firebase test.
- Forbidden executable DOM/code sinks: zero matches in public JS/CSS/HTML. Existing dangerous-scheme literals remain solely in rejection checks. No new such literals were added.
- sw.js/offline.js SHELL_PATHS are identical: 114 paths, library.json last.
- The 20-second artifact wait remains before Deploy. The vendor-test exclusion and protected daily-phrases hash expectation remain intact.
- expenses.js is byte-for-byte unchanged relative to the bundle; no shared collection code/schema was changed. Live partner-workspace integration was not exercised.
- No commit, push or PR was performed.

## Packaging

Only modified/new text source, tests and release evidence are included. No public/data, public/audio, public/fonts or binary icons are included. The requested release_v5_18_complete.zip is integrity-checked with Python ZipFile.testzip().
