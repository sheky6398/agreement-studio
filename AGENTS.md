# Agreement Studio – agent rules

Full specification: @docs/SPEC.md. Read it before every task and follow it exactly.

- Build a mobile-first installable PWA with React + TypeScript + Vite.
- Everything runs on the phone. No backend, no server database, no login, no AI/LLM features, no analytics, no external API calls with document data.
- Store all data in IndexedDB (Dexie). Never upload documents anywhere.
- The original uploaded file is never modified. Every change creates a new version.
- Hindi and English must work everywhere: editor, search, preview, PDF. Use Noto Sans Devanagari, Unicode NFC.
- Work one phase at a time (SPEC section 8). Show an implementation plan first, then build, then run the tests and the phase checklist.
- Mobile first: design at 390 px width, tap targets at least 44 px.
- Keep code typed, small components, no `any`. Write Vitest tests for every utility in src/lib.
- Ask before adding any library not listed in SPEC section 2.
