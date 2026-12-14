# Agreement Studio – build spec for Antigravity

Dec 11, 2026 · @Bharat Yadav

## How to use this spec in Antigravity

Is doc mein app banane ke liye sab kuch hai. Antigravity ke agent ko ye file dena hai, aur phir phase by phase bolna hai ki banao. Section 0 aapke liye hai (Hinglish mein), baaki sections agent ke liye hain (English mein).

**Setup (ek baar)**

1. Is doc ko **Markdown** mein download karo (doc ke menu se Export → Markdown). File ka naam rakho `SPEC.md`.
2. Computer par ek khaali folder banao, jaise `agreement-studio`, aur Antigravity mein **Projects → Create New Project** se kholo.
3. Folder ke andar `docs` naam ka folder banao aur `SPEC.md` usme rakh do.
4. Folder ke root mein `AGENTS.md` naam ki file banao aur neeche wala text usme paste karo. Antigravity is file ko har kaam se pehle khud padhta hai (ye uska "rule" hai).

```markdown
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
```

**Banwana kaise hai**

1. Antigravity ke Agent panel mein section 8 ka **Phase 1 prompt** copy-paste karo.
2. Agent pehle ek plan dikhayega. Padho, theek lage to **Proceed** dabao.
3. Phase khatam hone par agent app chala kar dikhayega. Phone jaisa size (390 px) rakh kar khud check karo, aur phase ki checklist dekho.
4. Sab theek ho to agla phase ka prompt do. Kuch galat ho to seedha likho, jaise "Details tab mein rent badalne par clause 1 mein update nahi ho raha, theek karo".
5. Aakhri phase ke baad section 9 ki checklist se poora test karo, phir section 8 ke last step se app ko free hosting par daal do aur bhai ke phone par install karo.

**Tips:** ek baar mein ek hi phase do; har phase ke baad project ka backup (zip ya Git commit) le lo; agar agent spec se alag kuch kare to bolo "SPEC.md section X follow karo".

## 1. Product summary and scope

Agreement Studio is a mobile-first, installable PWA for one real estate agent. He receives legal/property agreements (rent agreements, agreements to sell, leave & licence, etc.) in Hindi or English, edits names, amounts and clauses on his phone, generates a PDF and shares it on WhatsApp – without help from anyone.

**Tagline:** Create. Edit. Approve. Share.

**User:** a non-technical agent using an Android or iPhone. Simple words, big buttons, no jargon.

**In scope**

- Dashboard: create, upload, recent, templates, drafts, completed, search
- Import of DOCX, text PDF, scanned PDF and photos (OCR, Hindi + English), including old Kruti Dev / DevLys Hindi fonts
- Key Details panel that updates every occurrence in the document
- Rich-text editor for Hindi and English with clause blocks, automatic numbering, drag to reorder, Roman-to-Hindi typing
- Find & Replace with preview of each match
- Amount in words (Hindi and English), Hindi date format
- Pre-PDF checks (names, dates, amounts vs words, numbering, blanks)
- A4 PDF generation on the device with Hindi font; download; share to WhatsApp / any app
- Version history (original read-only as v1), templates, backup and restore
- Works offline after first load

**Out of scope (do not build)**

- No AI / LLM features of any kind
- No login, accounts, OTP or passwords
- No backend server, server database or cloud storage of documents
- No machine translation between Hindi and English
- No e-signature, payments or multi-user collaboration

**Non-negotiable rules**

1. The original uploaded file is stored unchanged and never overwritten.
2. Every saved change creates a new version; any version can be opened or restored.
3. Document data never leaves the phone except when the user shares a PDF or a backup file.
4. Dates and amounts are validated before PDF generation.
5. Hindi text must render correctly in editor, preview and PDF (no broken conjuncts, no boxes).
6. The full workflow must be usable one-handed on a 390 px wide phone screen.

## 2. Tech stack and project structure

All open source, all running in the browser. Do not add other libraries without asking.

| Purpose | Library | Notes |
| --- | --- | --- |
| Build | Vite + React 18 + TypeScript (strict) |  |
| PWA / offline | vite-plugin-pwa (Workbox) | Precache app, fonts, OCR language files; installable manifest |
| Routing | React Router |  |
| State | Zustand | UI state only; data lives in IndexedDB |
| Storage | Dexie (IndexedDB) | Call `navigator.storage.persist()` on first run |
| Editor | Tiptap 2 (StarterKit, Underline, TextAlign, Table, Placeholder) | Custom nodes: `clause`, `signatureBlock`; custom mark: `field` |
| Reorder clauses | @dnd-kit/core + @dnd-kit/sortable | Used in "Reorder" mode (touch friendly) |
| Read PDF | pdfjs-dist | Text + positions per page; render page to canvas for OCR |
| Read DOCX | mammoth | DOCX → HTML → Tiptap JSON |
| OCR | tesseract.js with `hin` + `eng` traineddata served from the app (not a CDN) | Runs in a Web Worker |
| PDF output | html-to-image + pdf-lib | Each A4 page rendered by the browser (correct Hindi shaping) at 2.5× into a PDF. Also a Print button using `window.print()` with the same print CSS |
| Write DOCX (optional export) | docx |  |
| Share | Web Share API (files) | Fallback: download link |
| Dates | date-fns |  |
| IDs | nanoid |  |
| Zip backup | fflate | Backup = one `.asbackup` zip with JSON + original files |
| Fonts | Noto Sans Devanagari, Noto Sans (self-hosted woff2) | Same fonts in editor, preview and PDF |
| Tests | Vitest, Testing Library, Playwright (390×844 viewport) |  |
| Hosting | Netlify or Cloudflare Pages (static, HTTPS) | No server code |

Icons: lucide-react. Custom code (no library): Roman-to-Hindi transliteration, Kruti Dev → Unicode converter, amount in words, key-detail detection rules, checks.

**Project structure**

```text
agreement-studio/
  AGENTS.md
  docs/SPEC.md
  public/
    fonts/            Noto Sans Devanagari, Noto Sans (woff2)
    tessdata/         hin.traineddata, eng.traineddata
    icons/            PWA icons 192, 512, maskable
  src/
    main.tsx, App.tsx, routes.tsx
    db/               dexie.ts, repositories (documents, versions, templates, files, settings)
    model/            types.ts (section 3), docToHtml.ts, htmlToDoc.ts
    import/           importDocx.ts, importPdf.ts, ocr.worker.ts, krutidev.ts, structure.ts
    lib/              detectFields.ts, amountInWords.ts, transliterate.ts, hindiWords.json,
                      normalize.ts, checks.ts, dates.ts, numbering.ts
    editor/           Editor.tsx, extensions/ (clause, field, signatureBlock), Toolbar.tsx,
                      SuggestionBar.tsx, ReorderSheet.tsx
    pdf/              PrintLayout.tsx, paginate.ts, generatePdf.ts, print.css
    features/
      dashboard/  upload/  details/  find/  preview/  pdf/  versions/  templates/  settings/  backup/
    ui/               design-system components (section 6)
    i18n/             en.json, hi.json (app labels)
  tests/              unit + e2e
```

## 3. Data model

Every document is stored as Tiptap JSON plus a list of detected fields. A field's value lives once in `fields`; in the content each occurrence is a `field` mark pointing to the field id, so changing the value updates every occurrence.

```ts
// src/model/types.ts
export type Lang = 'hi' | 'en' | 'mixed';
export type DocStatus = 'draft' | 'completed';

export interface AgreementDoc {
  id: string;                 // nanoid
  title: string;              // e.g. "किरायानामा – Amit Verma"
  type: 'rent' | 'sale' | 'leave_licence' | 'other';
  lang: Lang;
  status: DocStatus;
  originalFileId?: string;    // StoredFile, read-only, absent if created from template
  templateId?: string;
  currentVersionId: string;
  createdAt: number;
  updatedAt: number;
  pageSettings: PageSettings;
}

export interface Version {
  id: string;
  docId: string;
  number: number;             // 1 = original import
  label: string;              // "Original upload", "Details updated", "Clauses edited", "Final PDF"
  content: TiptapJSON;        // full document content
  fields: Field[];
  createdAt: number;
  pdfFileId?: string;         // when a PDF was generated from this version
}

export type FieldKind = 'name' | 'address' | 'amount' | 'date' | 'duration' | 'percent' | 'text';
export type FieldRole =
  | 'owner' | 'tenant' | 'buyer' | 'seller' | 'witness1' | 'witness2'
  | 'property_address' | 'monthly_rent' | 'security_deposit' | 'sale_price' | 'advance'
  | 'start_date' | 'end_date' | 'agreement_date' | 'rent_due_day'
  | 'notice_period' | 'annual_increment' | 'custom';

export interface Field {
  id: string;
  role: FieldRole;
  label: string;              // shown in Details tab (English)
  kind: FieldKind;
  value: string;              // canonical value, e.g. "18000", "2027-01-01", "अमित वर्मा"
  wordsFieldId?: string;      // linked "amount in words" occurrence style
  confirmed: boolean;         // user confirmed detection
}

// Tiptap custom pieces
// node  clause          attrs: { id, number (computed), locked?: boolean }  content: paragraph+
// mark  field           attrs: { fieldId, display: 'value' | 'words' | 'date_long' }
// node  signatureBlock  attrs: { parties: string[] }

export interface PageSettings {
  size: 'A4';
  marginMm: { top: number; right: number; bottom: number; left: number }; // default 20/18/20/18
  fontSizePt: number;         // default 12
  numbering: 'latin' | 'devanagari';  // 1,2,3 or १,२,३
  header?: string;
  footer?: string;            // default "Page {n} of {total}" / "पृष्ठ {n} / {total}"
  stampPaperTopGapMm?: number; // blank space on page 1 for stamp paper, default 0
}

export interface StoredFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  blob: Blob;                 // originals are never modified
  kind: 'original' | 'pdf' | 'image';
  createdAt: number;
}

export interface Template {
  id: string;
  name: string;
  lang: Lang;
  type: AgreementDoc['type'];
  content: TiptapJSON;
  fields: Field[];            // values empty
  builtIn: boolean;
}

export interface Settings {
  appLanguage: 'en' | 'hi';
  defaultDocLang: Lang;
  numbering: 'latin' | 'devanagari';
  typingMode: 'roman_to_hindi' | 'direct';
  lastBackupAt?: number;
  userWords: Record<string, string>; // learned Roman → Hindi choices
}
```

**Dexie tables:** `docs`, `versions` (index `docId`), `files`, `templates`, `settings` (single row). Autosave the working state every 2 seconds into the latest draft version; create a new numbered version on: import, Apply in Details, leaving Edit after changes, Find & Replace apply, PDF generation, restore.

## 4. Screens

Routes and what each screen contains. All screens are designed at 390 × 844 and must also work from 360 to 430 px wide and on tablets (centred, max width 560 px).

| Route | Screen | Elements and behaviour |
| --- | --- | --- |
| `/` | Dashboard | Logo + "Agreement Studio"; greeting; search (title, names, address); two big cards: **Create New Agreement**, **Upload Existing Document**; counts: Drafts, Completed, Templates; Recent Documents (5, status pill); Saved Templates (horizontal); Drafts / Completed switch; backup reminder banner if last backup > 7 days; bottom nav: Home, Documents, Templates, Settings |
| `/documents` | All documents | List with search and filter (Draft / Completed / type); long-press menu: Rename, Duplicate, Delete (with confirm), Save as template |
| sheet | Upload | Options: **Browse Files** (PDF, DOCX, JPG, PNG), **Scan with Camera** (`capture="environment"`, multiple pages); file size limit 25 MB, 30 pages |
| `/import/:jobId` | Processing | Thumbnail of page 1; step list with progress: Reading file → Detecting language → OCR (page x of y, only if needed) → Finding clauses → Finding details; Cancel button |
| sheet | OCR review | For each low-confidence word (< 80%): crop of the scan, recognised text, **Looks right** / **Correct it** (inline input). "Review later" allowed |
| modal | Original safe | Lock icon, "Your original is saved as v1 and will never change"; **Open Editor** |
| `/doc/:id` | Document view | Top bar: back, title (tap to rename), subtitle "Hindi · 2 pages · Saved as v3", Undo, menu (Versions, Save as template, Duplicate, Page settings, Export DOCX, Delete). Body: document rendered as a page; detected fields underlined dashed blue. Bottom tabs: **Details**, **Edit**, **Find**, **Preview** |
| tab | Details | Groups: Parties, Property, Payment, Term, Other. Each row: label, value, "N places" pill, "Edited" pill. Tap row → inline input (text keyboard or numeric keypad for amounts; date picker for dates). Amount rows show words below (✓ when valid). Name rows offer Roman → Hindi suggestions. "+ Add detail" (select text in document → make it a field). Sticky **Apply N changes** button → back to document with yellow highlights + toast "N details updated in M places · Saved as vX" |
| tab | Edit | Toolbar row 1: हि/EN switch, B, I, U, H (heading), list, align, Undo, Redo, **+ Clause**. Each clause shows a drag handle (opens Reorder sheet) and a ⋮ menu: Edit, Insert clause above/below, Move up, Move down, Duplicate, Delete (Undo snackbar 5 s). Suggestion bar above keyboard for Roman → Hindi (3 candidates; space = pick first). Clause numbers recompute live |
| sheet | Reorder clauses | Compact list of clauses (number + first line); drag with @dnd-kit; Done → numbering updated + toast |
| tab | Find & Replace | Find box, Replace box, options: Match whole word, Also update amount in words. Results list: each match with 40 chars of context, clause number, checkbox. Buttons: **Replace selected**, **Replace all**. Shows count "2 matches". Every replace is one undo step and one new version |
| tab | Preview | Dark background, A4 pages exactly as PDF, page numbers, zoom (pinch, fit width). Tap text → small edit popup. **Checks** chip (green ✓ / amber count) opens Checks sheet. Bottom: Edit, **Generate PDF** |
| sheet | Checks | List of check results (section 5.8) with ✓ / ⚠ / ✕; tap an item → jumps to the place in the document |
| `/doc/:id/pdf` | PDF ready | Thumbnails of pages, file name `Kirayanama_<TenantName>_v<n>.pdf`, pages, size; buttons: **Download PDF**, **Share PDF**, **Share via WhatsApp** (full width, green), **Print**, **Mark as completed / Save Document** |
| `/doc/:id/versions` | Version history | Timeline v1 → vN: label, time, summary of changes; v1 marked Locked. Tap: open read-only; **Restore this version** (creates new version); **Compare with current** (highlight added/removed text) |
| `/templates` | Templates | Built-in: Rent Agreement (Hindi), Rent Agreement (English), Agreement to Sell (Hindi), Leave & Licence (English). User templates. Tap → "Use template" (fills Details first, then opens editor) |
| `/settings` | Settings | App language (English / हिंदी), default document language, numbering 1,2,3 / १,२,३, typing mode, page margins and font size, stamp-paper top gap, **Backup now**, **Restore from backup**, storage used, About |

## 5. Feature specs and acceptance criteria

### 5.1 Import

- **DOCX:** mammoth → HTML → Tiptap JSON. Keep headings, bold/italic/underline, lists, tables, alignment.
- **Text PDF:** pdfjs text items with positions → lines (group by y within 2 pt) → paragraphs (gap > 1.4 × line height or indent change) → headings (larger/bold font or centred short line). Tables: detect aligned columns; if unsure keep as paragraphs.
- **Scanned PDF / photo:** a page is "scanned" if it has < 20 text characters. Render at 300 DPI to canvas, OCR with tesseract `hin+eng` in a Web Worker, page by page with progress. Keep word confidence; words < 80% go to OCR review.
- **Legacy Hindi fonts:** if extracted text looks like Kruti Dev / DevLys (high share of characters like `d`, `j`, `k`, `f`, `s`, `S`, `\`, `~` mixed with no Devanagari, or the PDF font name contains "Kruti"/"DevLys"), convert with `krutidev.ts` (character mapping table + reordering of ि matra and र् reph). If conversion confidence is low, OCR the page instead.
- **Language:** share of Devanagari letters: > 60% → `hi`, < 10% → `en`, else `mixed`.
- **Clauses:** a paragraph starting with a number pattern (`1.`, `1)`, `(1)`, `१.`, `क्रमांक 1`, `शर्त 1`, `Clause 1`) becomes a `clause` node; the original numbers are dropped and recomputed.
- **Signature blocks:** lines containing हस्ताक्षर / Signature / साक्षी / Witness → `signatureBlock`.
- Store the original file unchanged as `StoredFile(kind:'original')`; create Version 1 "Original upload".

*Acceptance:* the sample (section 7) as DOCX and as text PDF imports with 9 clauses, the rent table and the signature block; a photo of a printed page imports with ≥ 95% words correct and low-confidence words listed; nothing is sent over the network (check DevTools).

### 5.2 Key-detail detection (rules, no AI)

`detectFields.ts` scans the text and creates fields with roles:

| Role | Rule (Hindi and English keywords near the value) |
| --- | --- |
| owner / tenant | Name after मकान मालिक / प्रथम पक्ष / Landlord / Owner / Lessor and किरायेदार / द्वितीय पक्ष / Tenant / Lessee, usually after श्री / श्रीमती / Mr / Mrs / Smt, up to the next comma, पुत्र / S/o / W/o / D/o or । |
| property\_address | Text after संपत्ति / मकान नं. / फ्लैट नं. / premises / property situated at, up to the closing bracket, । or "(hereinafter" |
| monthly\_rent, security\_deposit, sale\_price, advance | ₹ / रु. / Rs. amount near मासिक किराया / monthly rent, सुरक्षा राशि / सिक्योरिटी / security deposit, विक्रय मूल्य / sale consideration, बयाना / advance. Amount pattern \`(₹ |
| start\_date / end\_date / agreement\_date | Dates `dd/mm/yyyy`, `dd-mm-yyyy`, `1 जनवरी 2027`, `1st January 2027` near से / तक / from / to / दिनांक / dated |
| rent\_due\_day | "प्रत्येक माह की N तारीख" / "on or before Nth" |
| notice\_period | एक माह / N माह / one month / N months near नोटिस / notice |
| annual\_increment | N% near वृद्धि / बढ़ोतरी / increase / escalation |

The same normalized value found again becomes another occurrence of the same field. The amount-in-words text next to an amount becomes a `field` mark with `display:'words'`. On first open the Details tab shows all fields unconfirmed; the user confirms or edits; unknown values can be added by selecting text → "Make this a detail".

*Acceptance:* on the sample, all 10 fields are found with correct occurrences (owner 3, tenant 3, address 1, rent 2, deposit 2, start 2, end 2, notice 2, increment 1, due day 1).

### 5.3 Details panel

- Editing a field updates every occurrence (value and words) in one transaction; changed occurrences get a yellow highlight until the next edit session.
- Amounts: numeric keypad, stored as integer rupees, displayed Indian style (1,50,000), words auto-generated in the document's language.
- Dates: native date picker; displayed in the document's existing format.
- Names: Roman → Hindi suggestions when the document is Hindi.
- Validation: end date after start date; duration shown ("11 months"); amount > 0; percent 0–100.

*Acceptance:* changing rent 12000 → 15000 updates the table and clause 1 including "(पंद्रह हज़ार रुपये)"; toast shows "1 detail updated in 2 places"; new version created.

### 5.4 Hindi + English editor

- Tiptap with clause node; numbering computed from clause order (latin or Devanagari digits per settings).
- **हि/EN switch:** in हि mode with typing mode `roman_to_hindi`, Latin keystrokes are buffered per word and shown converted with 3 candidates in the Suggestion bar; space/punctuation commits the first candidate; tapping a candidate commits it; backspace on a committed word restores the Roman buffer. In EN mode or with `direct` typing (phone Hindi keyboard), input passes through unchanged.
- **Transliteration (`transliterate.ts`):** 1) user-learned words, 2) dictionary `hindiWords.json` (≥ 5,000 common words, names, legal and property terms: kirayedar, makaan, maalik, suraksha, raashi, anubandh, gawah, hastakshar, pratham, dwitiya, paksh, etc.), 3) rule-based phonetic converter (vowels a/aa/i/ee/u/oo/e/ai/o/au, consonants incl. kh/gh/ch/chh/jh/th/dh/sh/shh, halant joining for clusters, anusvara for n/m before consonants, nukta for z/f/q). Candidates ranked dictionary-first. Selected choices are learned into `Settings.userWords`.
- Mixed Hindi and English in one paragraph must work; `lang` attribute set per text run for correct fonts and spellcheck.
- Cursor movement, selection and backspace must treat Devanagari grapheme clusters correctly (क्ष, त्र, श्र, द्ध, कि, र्क).
- Clause menu actions, delete with Undo, Reorder sheet; numbering updates instantly.
- Spellcheck: browser native (`spellcheck` + `lang`).

*Acceptance:* typing "kirayedar makaan maalik ki anumati" in हि mode produces "किरायेदार मकान मालिक की अनुमति"; deleting clause 9 and dragging a new clause above clause 8 renumbers correctly; undo restores.

### 5.5 Find & Replace

- Search is done on NFC-normalized text, ignoring zero-width joiners; option to treat nukta variants (ज/ज़, फ/फ़) as equal; digits match in Latin and Devanagari (15,000 = १५,०००); commas in numbers optional.
- If the match is an amount field, "Also update amount in words" updates the words occurrence too.
- If a match lies inside a field occurrence, replacing it updates the field (all occurrences) after a confirm.

*Acceptance:* find "15,000" finds 2 matches; Replace all with "18,000" also changes "पंद्रह हज़ार" to "अठारह हज़ार".

### 5.6 Amount in words

- Indian system: thousand, lakh, crore (हज़ार, लाख, करोड़). Hindi uses the irregular words for 1–99 (table of all 99, e.g. 18 अठारह, 45 पैंतालीस, 99 निन्यानवे).
- Output styles: Hindi "अठारह हज़ार रुपये", English "Eighteen Thousand Rupees Only"; follow the style already in the document.

*Acceptance (unit tests):* 500 → पाँच सौ; 15000 → पंद्रह हज़ार; 150000 → एक लाख पचास हज़ार / One Lakh Fifty Thousand; 2,45,67,890 → दो करोड़ पैंतालीस लाख सड़सठ हज़ार आठ सौ नब्बे.

### 5.7 Templates

- Built-in templates ship as JSON with empty fields. "Save as template" clears field values but keeps text and structure.
- New from template: show Details form first (required fields), then open the editor.

### 5.8 Checks before PDF

| Check | Rule | Severity |
| --- | --- | --- |
| Names consistent | every occurrence of a name field shows the same value | error |
| Dates valid | real dates, end after start, duration shown | error |
| Amounts match words | numeric value equals words in every occurrence | error |
| Clause numbering | continuous 1..N, no duplicates | error |
| Blank fields | `____`, `[ ]`, `XXXX` placeholders or empty fields | warning |
| Hindi rendering | all characters exist in Noto Sans Devanagari / Noto Sans | error |
| Unconfirmed OCR words | any left | warning |

Errors block Generate PDF until fixed or explicitly overridden ("Generate anyway").

### 5.9 Preview and PDF

- `paginate.ts` lays the document out into A4 pages (210 × 297 mm) using settings margins and font size; never splits a line; keeps a clause heading with at least 2 lines; signature block never split; table rows not split; optional stamp-paper gap on page 1; footer with page numbers.
- `generatePdf.ts`: render each page DOM with html-to-image at 2.5× (≈ 210 DPI) to JPEG 0.9, add to pdf-lib as A4 pages; set PDF title/author metadata; file name from title + tenant/buyer + version.
- Print button: `window.print()` with `print.css` producing the same pages (vector text).
- Show progress per page. Target: 2-page document in under 5 seconds on a mid-range Android phone.

*Acceptance:* the PDF of the sample is 2 pages, no clipped text, no blank pages, Hindi conjuncts correct, page numbers present, < 1.5 MB.

### 5.10 Share and download

- **Share PDF / Share via WhatsApp:** `navigator.share({ files: [pdfFile], title, text })` (WhatsApp is chosen from the system share sheet). If file sharing is unsupported, download the file and show "Open WhatsApp and attach from Downloads".
- **Download:** anchor download with the file name.
- Generated PDF saved as `StoredFile(kind:'pdf')` linked to the version.

### 5.11 Versions

- Version list, read-only view, restore (creates a new version), compare (word-level diff with green added / red removed).
- Version 1 and the original file can never be deleted or edited.

### 5.12 Backup and restore

- **Backup now:** zip (fflate) containing `manifest.json` (app version, date, counts), `docs.json`, `versions.json`, `templates.json`, `settings.json`, and `files/<id>` blobs. Name: `AgreementStudio-backup-YYYY-MM-DD.asbackup`. Then open the share sheet so the user can send it to Google Drive or WhatsApp.
- **Restore:** pick the file, show counts, choose Merge (skip existing ids) or Replace all (confirm twice).
- Reminder banner on dashboard if no backup for 7 days and there are changes since the last backup.

*Acceptance:* backup on phone A, restore on phone B gives identical documents, versions and originals.

### 5.13 PWA and offline

- Installable (manifest with name, icons, theme colour `#1F4FD8`, `display: standalone`); "Install app" prompt on Android, instructions screen for iPhone (Share → Add to Home Screen).
- All features work offline after the first load, including OCR (traineddata precached, about 15 MB) and fonts.
- Request persistent storage; show storage used in Settings; warn at 80% of quota.
- App update: show "New version available – Refresh" toast.

## 6. Design system

Clean, professional, light theme, designed around the document. Match the look of the demo video: white cards on a light grey-blue background, blue primary, green only for success/approve, amber for warnings and highlights.

| Token | Value | Use |
| --- | --- | --- |
| primary | #1F4FD8 | Main buttons, active tab, links |
| primary-soft | #EAF0FF | Active tab background, chips |
| success | #10A36A | Saved, done, WhatsApp-style share button (#1FAE5B) |
| warning | #FFB020 / text #8A5A00 | Checks warnings, OCR review |
| danger | #D32F2F | Delete |
| highlight-changed | #FFE27A | Fields changed by Details / Find & Replace |
| highlight-added | #DCF7E8 | Newly typed text in the current session |
| field-underline | 1.6 px dashed #4C7CF0 | Detected fields in document view |
| bg | #F4F6FB | App background |
| surface | #FFFFFF, border #E6E9F2 | Cards, bars |
| text | #151B2E / secondary #6A7390 |  |
| page preview bg | #4B5163 | Behind A4 pages |

**Typography:** UI in Noto Sans (14 px body, 16 px titles, 22 px screen headings, weights 400/600/800). Document text in Noto Sans Devanagari for Hindi and Noto Sans for English, 13.5 px on screen, 12 pt in PDF, line height 1.7 (Hindi needs room for matras), justified.

**Spacing and shape:** 4 px grid; screen padding 16 px; card radius 16 px; button radius 14 px, height 48 px; tap targets ≥ 44 px; bottom tab bar 84 px including safe area.

**Components (src/ui):** Button (primary, outline, danger, success), IconButton, Card, ListRow, Pill/Chip, Tabs (bottom bar), Sheet (bottom sheet with grab handle), Modal, Toast/Snackbar (with Undo action), ProgressSteps, TextField (with Hindi suggestions), AmountField (numeric keypad + words), DateField, EmptyState, Skeleton.

**Icons:** lucide-react (outline, 20–22 px). **Logo:** blue gradient rounded square with a white document and a green tick.

**Motion:** 200–300 ms ease for sheets and tabs; highlight fades after 4 s; respect `prefers-reduced-motion`.

**Language of the UI:** labels in English by default, all strings in `i18n/en.json` and `i18n/hi.json`; switch in Settings.

## 7. Sample Hindi rent agreement for testing

Use this text as the main test fixture. Save it as `tests/fixtures/sample-rent-hi.txt`, and have the agent also generate `sample-rent-hi.docx` and a text PDF from it. For OCR testing, print page 2 and photograph it. All names and amounts are invented.

```text
किरायानामा
(रेंट एग्रीमेंट)

यह किरायानामा आज दिनांक 28/12/2026 को लखनऊ में निम्नलिखित पक्षों के बीच निष्पादित किया गया:

प्रथम पक्ष (मकान मालिक): श्री सुरेश गुप्ता, पुत्र श्री रामप्रसाद गुप्ता, निवासी 17, गोमती नगर, लखनऊ।
द्वितीय पक्ष (किरायेदार): श्री राहुल शर्मा।

प्रथम पक्ष श्री सुरेश गुप्ता अपनी संपत्ति मकान नं. 45, विकास नगर, लखनऊ (जिसे आगे "संपत्ति" कहा गया है) द्वितीय पक्ष को निम्न शर्तों पर किराये पर दे रहे हैं।

किराया विवरण
| मासिक किराया | ₹12,000/- |
| सुरक्षा राशि | ₹40,000/- |
| अवधि | 01/01/2027 से 30/11/2027 |
| नोटिस अवधि | एक माह |

शर्तें
1. किरायेदार प्रत्येक माह की 5 तारीख तक मासिक किराया ₹12,000/- (बारह हज़ार रुपये) मकान मालिक के बैंक खाते में जमा करेगा।
2. किरायेदार श्री राहुल शर्मा ने ₹40,000/- (चालीस हज़ार रुपये) सुरक्षा राशि जमा की है, जो मकान खाली करते समय बिना ब्याज के वापस की जाएगी।
3. यह किरायानामा 01/01/2027 से 30/11/2027 तक, कुल 11 माह के लिए मान्य रहेगा।
4. बिजली एवं पानी का बिल किरायेदार द्वारा मीटर रीडिंग के अनुसार अलग से अदा किया जाएगा।
5. किरायेदार संपत्ति का उपयोग केवल आवासीय प्रयोजन हेतु करेगा।
6. अवधि नवीनीकरण पर किराये में प्रति वर्ष 5% की वृद्धि की जाएगी।
7. किरायेदार मकान में कोई पालतू जानवर नहीं रखेगा।
8. कोई भी पक्ष एक माह का लिखित नोटिस देकर यह किरायानामा समाप्त कर सकता है।
9. मकान मालिक मकान की एक अतिरिक्त चाबी अपने पास रखेगा और किसी भी समय बिना सूचना के निरीक्षण कर सकेगा।

मकान मालिक के हस्ताक्षर                किरायेदार के हस्ताक्षर
(सुरेश गुप्ता)                         (राहुल शर्मा)

साक्षी 1: ________________
साक्षी 2: ________________
```

**Expected after the demo edits (use as an end-to-end test):** tenant अमित वर्मा; owner सुरेश कुमार गुप्ता; address फ्लैट नं. B-204, श्रीराम अपार्टमेंट, सेक्टर 12, विकास नगर, लखनऊ; rent ₹18,000 (अठारह हज़ार रुपये); deposit ₹50,000 (पचास हज़ार रुपये); due date 7; increment 7%; clause 4 ends with "साथ ही किरायेदार ₹500/- प्रति माह मेंटेनेंस शुल्क भी देगा।"; old clauses 7 and 9 removed; new clause 7 "किरायेदार, मकान मालिक की लिखित अनुमति के बिना संपत्ति किसी अन्य व्यक्ति को किराये पर (सबलेट) नहीं देगा।"; notice clause becomes 8; witness 1 रमेश यादव, लखनऊ; PDF has 2 pages.

## 8. Build plan: phases and prompts

Eight phases, each ending in something you can open and test. Copy each prompt into Antigravity's Agent panel only after the previous phase passes its checklist. Phase 1 builds a Hindi PDF test first, because that is the riskiest part.

### Phase 1 – Foundation and Hindi PDF test

```text
Read @docs/SPEC.md fully. Implement Phase 1:
1. Create the Vite + React + TypeScript project with the structure in section 2, PWA setup (section 5.13), self-hosted Noto fonts, design-system components (section 6), i18n files, React Router routes (section 4), Dexie database with the types in section 3.
2. Build the Dashboard, Documents list, Templates list and Settings screens with empty states and the bottom nav.
3. Add the 4 built-in templates (section 5.7); build the Rent Agreement (Hindi) template from the sample in section 7 with empty fields.
4. Build a hidden dev page /dev/pdf-test that renders the section 7 sample on A4 pages and generates a PDF with html-to-image + pdf-lib (section 5.9). Verify Hindi conjuncts are correct on Chrome Android and Safari iOS.
Show me the plan first. When done, run tests and give me the Phase 1 checklist results.
```

Checklist: app installs on the phone; dashboard looks like section 4; the test PDF shows correct Hindi (क्ष, त्र, श्र, द्ध, कि) with no boxes.

### Phase 2 – Hindi + English editor

```text
Read @docs/SPEC.md. Implement Phase 2: the document screen and Edit tab (sections 4 and 5.4). Tiptap with the clause node, field mark and signatureBlock node; live clause numbering (1,2,3 or १,२,३); toolbar; clause menu; Reorder sheet with @dnd-kit; Undo snackbar; हि/EN switch; Roman-to-Hindi transliteration with Suggestion bar, the hindiWords.json dictionary (at least 5,000 words incl. legal/property terms) and learned words; autosave and version creation rules (section 3). Opening a template from Phase 1 must work end to end. Write unit tests for transliterate.ts and numbering.ts. Plan first, then build, then the checklist.
```

Checklist: section 5.4 acceptance passes on a real phone with both the Roman-to-Hindi mode and the phone's Hindi keyboard.

### Phase 3 – Import

```text
Read @docs/SPEC.md. Implement Phase 3: Upload sheet, Processing screen, OCR review sheet and Original-safe modal (section 4) and the import pipeline in section 5.1: DOCX (mammoth), text PDF (pdfjs-dist), scanned PDF/photo OCR with tesseract.js hin+eng in a Web Worker with locally hosted traineddata, Kruti Dev/DevLys to Unicode conversion, language detection, clause and signature detection. The original file is stored unchanged as v1. Create the fixtures from section 7 (txt, docx, text PDF). Unit tests for krutidev.ts and structure.ts. Plan first, then build, then the checklist.
```

Checklist: section 5.1 acceptance; network tab shows no requests while importing.

### Phase 4 – Key details

```text
Read @docs/SPEC.md. Implement Phase 4: detectFields.ts (section 5.2), amountInWords.ts (section 5.6), dates.ts, and the Details tab (sections 4 and 5.3) with grouped fields, numeric keypad for amounts, date picker, Hindi suggestions for names, validation, Apply N changes updating every occurrence with yellow highlights and a new version. Unit tests for all the examples in 5.2 and 5.6. Plan first, then build, then the checklist.
```

Checklist: sections 5.2, 5.3 and 5.6 acceptance pass on the section 7 sample.

### Phase 5 – Find & Replace, templates, checks

```text
Read @docs/SPEC.md. Implement Phase 5: Find & Replace tab (section 5.5) with Hindi-aware matching (normalize.ts), "Save as template" and "New from template" (section 5.7), and checks.ts with the Checks sheet (section 5.8). Unit tests for normalize.ts and checks.ts. Plan first, then build, then the checklist.
```

Checklist: section 5.5 acceptance; every check in 5.8 can be triggered and jumps to the right place.

### Phase 6 – Preview, PDF, share

```text
Read @docs/SPEC.md. Implement Phase 6: Preview tab with paginate.ts (section 5.9), tap-to-edit popup, Checks chip, Generate PDF with progress using the method proven in Phase 1, the PDF ready screen, Download, Share PDF / Share via WhatsApp with the Web Share API and fallback (section 5.10), Print with print.css, page settings (margins, font size, stamp-paper gap, footer). Plan first, then build, then the checklist.
```

Checklist: section 5.9 and 5.10 acceptance on Android Chrome and iPhone Safari; PDF opens correctly inside WhatsApp.

### Phase 7 – Versions, backup, settings

```text
Read @docs/SPEC.md. Implement Phase 7: Version history screen with read-only view, restore and compare (section 5.11); Backup now / Restore with fflate (section 5.12) including the 7-day reminder; full Settings screen; app language switch English/हिंदी using the i18n files. Plan first, then build, then the checklist.
```

Checklist: section 5.11 and 5.12 acceptance, including restore on a second phone.

### Phase 8 – Polish, test, deploy

```text
Read @docs/SPEC.md. Implement Phase 8: run the full checklist in section 9 and fix every failure; add Playwright end-to-end tests at 390x844 for the whole demo flow in section 7 (import → details → edit → find & replace → preview → PDF → share fallback → backup); check accessibility (labels, contrast, 44 px targets); check performance (first load < 3 s on 4G after install, 2-page PDF < 5 s); add an iPhone install-instructions screen; then prepare deployment to Netlify (or Cloudflare Pages) as a static site with HTTPS and give me step-by-step deploy instructions. Plan first.
```

Checklist: all of section 9 passes; app is live on its HTTPS link and installed on your brother's phone.

## 9. Final testing checklist

Test on one Android phone (Chrome) and one iPhone (Safari), using the installed app, not the browser tab. Tick each item yourself; the agent should also automate what it can.

**Install and offline**

- [ ] App installs to the home screen and opens full screen with its icon
- [ ] With airplane mode on: open, import a DOCX, OCR a photo, edit, generate PDF
- [ ] Settings shows storage used; data survives closing the app and restarting the phone

**Import**

- [ ] Section 7 sample imports from DOCX, text PDF and a phone photo
- [ ] A Kruti Dev PDF converts to readable Hindi
- [ ] Low-confidence OCR words appear for review
- [ ] Original file opens unchanged from Version history (v1, Locked)

**Details and editor**

- [ ] All 10 details found on the sample with correct place counts
- [ ] Changing tenant, owner, address, rent, deposit updates every place, including amount in words
- [ ] Roman-to-Hindi typing gives correct words for: kirayedar, makaan maalik, suraksha raashi, gawah, hastakshar, anubandh
- [ ] Phone Hindi keyboard works; mixed Hindi + English in one line works
- [ ] Edit, add, delete, duplicate and drag clauses; numbering always 1..N; Undo works
- [ ] Switch numbering to १, २, ३ and back

**Find & Replace and checks**

- [ ] "15,000" → "18,000" replaces both places and the words
- [ ] Each check in section 5.8 shows when broken and clears when fixed

**PDF and share**

- [ ] PDF of the edited sample: 2 pages, no clipped text, no blank page, page numbers, Hindi conjuncts correct, under 1.5 MB
- [ ] PDF opens correctly after sending on WhatsApp (open it on another phone)
- [ ] Download saves the file with the right name; Print preview matches

**Versions, templates, backup**

- [ ] Versions v1 to v5 listed with labels; restore and compare work
- [ ] Save as template, then create a new agreement from it
- [ ] Backup file created and shared to Google Drive; restore on a second phone gives the same documents
- [ ] Backup reminder shows after 7 days without backup

**Usability**

- [ ] Your brother completes the full section 7 flow alone, on his phone, in under 10 minutes, without help
- [ ] All buttons reachable with one thumb; text readable without zoom
- [ ] App language switch to हिंदी changes every label

**Privacy**

- [ ] DevTools network tab shows no requests carrying document data at any step
- [ ] No login, no AI, no analytics anywhere in the app
