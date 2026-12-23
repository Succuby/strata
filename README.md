# Strata

A 3D mind map for Windows. Drop in PDFs, write notes or download free books; Strata takes each document apart into typed ideas and finds the links between them. No account and no subscription. Your documents never leave your PC.

**[Download Strata-Setup.exe](https://github.com/Succuby/strata/releases/latest/download/Strata-Setup.exe)** and open it. There are no questions: it installs, adds a shortcut and starts. It is not signed, so Windows may show a warning; choose *More info*, then *Run anyway*.

![Strata showing a 3D map of ideas](docs/map.png)

## What it does

- **Takes PDFs apart** into claims, definitions, causes, evidence, assumptions, limits and open questions. Every idea links back to its highlighted passage. Scanned pages are read with built-in OCR (English).
- **Finds connections** across sources:
  - *Hidden bridges*: one source links A with B, another links B with C, and no source discusses A with C.
  - *Similar ideas*, including ones worded differently.
  - *Possible tensions*: similar statements that point different ways.
- **No Man's Library built in**: search almost 80,000 free books (community textbook lists, dbooks.org, Project Gutenberg), plus Open Library, and download them as PDF into the reader. Gutenberg books come as plain text, which Strata typesets itself.
- **3D map** where height means abstraction: themes, concepts, ideas, evidence. It also flattens to 2D.
- **Study**: key points by topic, a suggested order, flashcards with spaced repetition, Anki export.
- **Research**: questions worth testing, disagreements, open questions, thin spots, shared references.
- **AI export**: JSONL and GraphML with typed links, reasons, evidence and your confirm/reject verdicts.

Links are leads found by pattern matching, not facts. Check the evidence. The matching is built for English; other languages can be read, but link less well.

## What goes online

Only the Library tab, and only when you use it. Typing searches a list inside the app. Pressing Search asks Open Library. A download contacts the site that holds the book, or the Wayback Machine if that site is down. The page itself cannot open web addresses: `src-tauri/src/library.rs` accepts a book's id and works out the address. Each book keeps its own licence.

## Build

Needs Node, Rust and the Visual Studio C++ build tools.

    .\build.ps1 -Test

The installer lands in `release\`. The first build downloads the meaning model (checked against `scripts/models.lock.json`) and the WebView2 installer. The finished app needs no further downloads to run.

`node scripts/library.mjs <folder>` rebuilds the book list from a copy of the No Man's Library catalog.

For interface work: `npm run dev`, then open http://localhost:5178 (data is kept in memory there).

## Layout

- `src/engine`: PDF structure, note extraction, connections, layout, exports. Runs in the app and in Node.
- `src/ui`: interface and 3D map.
- `src-tauri`: window, file access, book downloads and the `.strata` map file (SQLite, with the PDFs inside).
- `test/report.mjs`: prints what the engine finds in the PDFs in `test/papers` (git-ignored).
- `test/app.mjs <strata.exe>`: drives the real app from start to finish, including real downloads. It uses the map of the app it is given, so point it at a build with its own identifier.
- `bootybay`: the card for bootybay.quest.

## Licence

Copyright 2026 Succuby. Licensed under the [Apache License 2.0](LICENSE). Third-party parts keep their own licences, and so does each book.
