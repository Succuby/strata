/* Strata card for bootybay.quest: three pieces for app.js (written against v=54). */

/* 1. LOGOS: add after `library`. Uses animations styles.css already has. */
    strata: `<svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <radialGradient id="stSky__UID__" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#1c4a4a"/><stop offset=".6" stop-color="#0c2326"/><stop offset="1" stop-color="#040d10"/></radialGradient>
    <linearGradient id="stTop__UID__" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#d9cfb8"/></linearGradient>
    <linearGradient id="stMid__UID__" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fe0d0"/><stop offset="1" stop-color="#3d8f86"/></linearGradient>
    <linearGradient id="stLow__UID__" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3f7d78"/><stop offset="1" stop-color="#17413f"/></linearGradient>
    <linearGradient id="stRim__UID__" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe0b8"/><stop offset=".45" stop-color="#d4640f"/><stop offset="1" stop-color="#46200a"/></linearGradient>
    <radialGradient id="stHalo__UID__"><stop offset="0" stop-color="#ffb066" stop-opacity=".8"/><stop offset="1" stop-color="#ffb066" stop-opacity="0"/></radialGradient>
  </defs>
  <circle cx="120" cy="125" r="104" fill="#000" opacity=".35"/>
  <circle cx="120" cy="120" r="104" fill="url(#stSky__UID__)"/>
  <path class="lg-blink" d="M52 84h.01M190 78h.01M84 40h.01M160 36h.01M202 128h.01M38 134h.01" stroke="#c9f2ea" stroke-width="3.6" stroke-linecap="round" opacity=".8"/>
  <path d="M120 134L192 165V171L120 202L48 171V165Z" fill="#0c2b2a"/><path d="M120 134L192 165L120 196L48 165Z" fill="url(#stLow__UID__)"/>
  <path d="M120 92L192 123V129L120 160L48 129V123Z" fill="#1f5a55"/><path d="M120 92L192 123L120 154L48 123Z" fill="url(#stMid__UID__)" opacity=".94"/>
  <path d="M120 48L192 79V85L120 116L48 85V79Z" fill="#a3977b"/><path d="M120 48L192 79L120 110L48 79Z" fill="url(#stTop__UID__)"/>
  <path d="M92 74L120 62M100 80L134 65.500M110 86L148 69.500" stroke="#b9ac8e" stroke-width="3" stroke-linecap="round"/>
  <circle class="lg-glow" cx="128" cy="90" r="24" fill="url(#stHalo__UID__)"/><circle class="lg-glow lg-glow--late" cx="160" cy="124" r="22" fill="url(#stHalo__UID__)"/><circle class="lg-glow" cx="92" cy="168" r="22" fill="url(#stHalo__UID__)"/>
  <path class="lg-route" d="M128 90L160 124L92 168" fill="none" stroke="#ff8a2b" stroke-width="5.500" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="9 6"/>
  <g fill="#ff8a2b" stroke="#fff1de" stroke-width="2.500"><circle cx="128" cy="90" r="9"/><circle cx="160" cy="124" r="8"/><circle cx="92" cy="168" r="8"/></g>
  <circle cx="120" cy="120" r="101" fill="none" stroke="#02060d" stroke-width="13" opacity=".55"/>
  <circle cx="120" cy="120" r="103" fill="none" stroke="url(#stRim__UID__)" stroke-width="10"/>
  <circle cx="120" cy="120" r="107.5" fill="none" stroke="#fff" stroke-width="1" opacity=".3"/>
  <circle cx="120" cy="120" r="97.5" fill="none" stroke="#000" stroke-width="1.5" opacity=".6"/>
  <path d="M38 92A86 86 0 0 1 104 36A110 110 0 0 0 38 92Z" fill="#fff" opacity=".13"/>
</svg>`,

/* 2. SCENES: add at the top. */
    strata:       ["chart",   "#ff9d47", "#6fc0b4"],

/* 3. PROJECTS: add before the DRYDOCK comment. */
    {
      id: "strata", name: "Strata", caseId: "#BB-30",
      wanted: "Wanted: for making books talk to each other", cat: "BOOKS",
      classification: "Free: 3D idea map and book reader", status: "live", hours: 21, logo: "strata",
      desc: "Drop in PDFs and Strata takes them apart into claims, definitions, evidence and open questions, then maps them in 3D and looks for the links between them: ideas that agree, sources that may disagree, and hidden bridges no single document mentions. Every idea leads back to its highlighted passage. Need something to read? No Man's Library is built in: search almost 80,000 free books, plus Open Library, and download them as PDF straight into the reader. Students get study points and flashcards, researchers get leads to test, and AI projects get clean training data. The links are leads to check, not facts. The analysis runs on your own PC with small offline models, and your documents are never uploaded. Only the library goes online. No account, no subscription.",
      guide: "https://github.com/Succuby/strata#readme",
      route: "https://github.com/Succuby/strata/releases/download/v0.2.0/Strata-Setup.exe", module: "download", download: "Strata-Setup.exe",
      note: "Windows 10 and 11 · One-step installer · 335 MB · No admin to install · Finds links best in English · Unsigned, Windows may warn"
    },
