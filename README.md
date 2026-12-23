# Strata

An offline 3D mind map for Windows. Drop in PDFs or write notes; Strata takes each document apart into typed ideas and finds the links between them. No account, no subscription, no server.

## What it does

- **Takes PDFs apart** into claims, definitions, causes, evidence, assumptions, limits and open questions. Every idea links back to its highlighted passage. Scanned pages are read with built-in OCR (English).
- **Finds connections** across sources:
  - *Hidden bridges*: one source links A with B, another links B with C, and no source discusses A with C.
  - *Similar ideas*, including ones worded differently.
  - *Possible tensions*: similar statements that point different ways.
- **3D map** where height means abstraction: themes, concepts, ideas, evidence. It also flattens to 2D.
- **Study**: key points by topic, a suggested order, flashcards with spaced repetition, Anki export.
- **Research**: questions worth testing, disagreements, open questions, thin spots, shared references.
- **AI export**: JSONL and GraphML with typed links, reasons, evidence and your confirm/reject verdicts.

Links are leads found by pattern matching, not facts. Check the evidence.

## Build

Needs Node, Rust and the Visual Studio C++ build tools.

    .\build.ps1 -Test

The installer lands in `release\`. The first build downloads the meaning model (checked against `scripts/models.lock.json`) and the WebView2 installer. The finished app downloads nothing.

For interface work: `npm run dev`, then open http://localhost:5178 (data is kept in memory there).

## Layout

- `src/engine`: PDF structure, note extraction, connections, layout, exports. Runs in the app and in Node.
- `src/ui`: interface and 3D map.
- `src-tauri`: window, file access and the `.strata` map file (SQLite, with the PDFs inside).
- `test/report.mjs`: prints what the engine finds in the PDFs in `test/papers` (git-ignored).
- `test/app.mjs <strata.exe>`: drives the real app from start to finish.
