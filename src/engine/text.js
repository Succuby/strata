// Language basics shared by the whole engine: sentences, stems, stop words.

const ABBR = new Set(('al fig figs eq eqs e.g i.e vs dr mr mrs ms prof st no nos vol pp p ed eds etc cf ca approx dept univ inc ltd co ' +
  'jan feb mar apr jun jul aug sep sept oct nov dec ref refs sec secs ch resp viz expt expts exp sd min max u.s u.k ph.d tab suppl').split(' '));

/** Split text into sentences, returned as [start, end] character ranges. */
export function sentenceRanges(text) {
  const out = [];
  let start = 0;
  const re = /[.!?]+["'”’)\]]*(?:\s*\[[\d,\s–-]+\])?(?=\s+|$)/g;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (m[0][0] === '.') {
      const before = text.slice(start, m.index);
      const w = (before.match(/([A-Za-z][A-Za-z.]*)$/) || [])[1];
      const next = text.slice(end).trimStart()[0] || '';
      if (w && ABBR.has(w.toLowerCase()) && next !== '') continue;
      if (w && w.length === 1 && /[A-Z]/.test(w)) continue; // initials
      if (next && /[a-z]/.test(next)) continue;
      if (/^\s*\d{1,2}$/.test(before)) continue; // "1." list marker
    }
    push(start, end);
    start = end;
  }
  push(start, text.length);
  return out;
  function push(a, b) {
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (b > a) out.push([a, b]);
  }
}

export const STOP = new Set((
  "a about above across after again against all almost alone along already also although always am among an and another any anybody anyone anything anywhere are aren't around as at away " +
  "back be became because become becomes been before behind being below between both but by came can cannot could did do does doing done down during each either else enough even ever every " +
  "everyone everything few for from further gave get gets give given gives go goes going had has have having he hence her here hers herself him himself his how however i if in indeed instead into is isn't it its " +
  "itself just keep kept last later least less let like made make makes many may maybe me might mine more most mostly much must my myself near nearly neither never next no nobody none nor not nothing now of off often on " +
  "once one only onto or other others otherwise our ours ourselves out over own per perhaps please put quite rather really said same see seem seemed seems several shall she should since so some somebody someone " +
  "something still such take taken than that the their theirs them themselves then there therefore these they this those though through throughout thus to together too toward towards two under until up upon us use used " +
  "uses using very via was we well were what whatever when where whereas whether which while who whom whose why will with within without would yet you your yours yourself yourselves three four five six seven eight nine ten " +
  "first second third fourth finally et al etc ie eg vs respectively moreover furthermore additionally nevertheless nonetheless namely thereby therein whereby"
).split(' '));

// Words that turn up in every paper or report and say nothing about its subject.
export const GENERIC = new Set((
  "study studies result results finding findings paper papers article articles section sections table tables figure figures fig analysis analyses data method methods approach approaches work works research researcher researchers " +
  "effect effects difference differences group groups participant participants subject subjects sample samples test tests testing value values number numbers level levels time times day days week weeks month months year years hour hours minute minutes second seconds " +
  "case cases example examples type types kind kinds form forms part parts way ways set sets use usage order point points fact evidence basis term terms role roles factor factors measure measures measurement measurements " +
  "significance mean means average ratio percent percentage total amount range rate rates score scores condition conditions control controls experiment experiments experimental procedure procedures material materials author authors " +
  "literature review conclusion conclusions discussion introduction abstract background hypothesis hypotheses question questions problem problems issue issues change changes increase increases decrease decreases reduction " +
  "present current previous recent new different similar same various high low higher lower large small larger smaller long short important significant possible able available main major minor specific general particular overall " +
  "chapter page pages book appendix supplementary information supporting copyright license journal funding statistical statistics p n df anova sd se ci vs et al early late greater " +
  "thing things people person lot bit aspect aspects manner purpose aim aims goal goals relation relationship relationships association associations correlation comparison addition contrast presence absence impact influence " +
  "period periods phase end start beginning series variety majority interest performance process processes result outcome outcomes interval intervals variable variables error errors plos doi university department institute " +
  "limitation limitations implication implications future need needs view reason reasons area areas field fields trend trends state-of-the-art equation line lines column row step steps list detail details version other others first second third one two three four five " +
  "interaction interactions mechanism mechanisms pattern patterns duration hoc post task tasks word words model models animal animals development night component components function functions individual structure structures dataset datasets training baseline baselines setting settings strategy strategies group size sizes status response responses property properties application applications system systems unit units class classes category categories feature features input inputs output outputs hand course context distance state states reference references play plays played active session sessions object objects stage event challenge administration population meta arena life laboratory questionnaire intensity human recovery movement design possibility accordance middle executive evaluation item trial representation morning evening afternoon bed lot regular note notes key idea ideas scale author's manuscript content competing decision observation observations investigation support contribution contributions"
).split(' '));

export const words = (s) => s.toLowerCase().normalize('NFKC').match(/[a-zà-öø-ÿα-ωşţășțâîéè][a-zà-öø-ÿα-ωșțşţ0-9'’]*(?:-[a-z0-9]+)*/g) || [];

/** Singular form, good enough to join "memories" with "memory". */
export function singular(w) {
  if (w.length < 4 || /(ss|us|is|ous|ics)$/.test(w)) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ches|shes|xes|sses|zzes)$/.test(w)) return w.slice(0, -2);
  if (/ses$/.test(w)) return /(yses|eses|oses|ases)$/.test(w) && !/(bases|cases|phases|diseases|increases|decreases|databases|releases|doses|purposes|roses|noses)$/.test(w) ? w.slice(0, -2) + 'is' : w.slice(0, -1);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Light suffix stripping, used only for matching and never shown. */
export function stem(w) {
  w = singular(w.replace(/['’]s?$/, ''));
  if (w.length > 6) w = w.replace(/(isations?|izations?)$/, 'ize').replace(/(ational|ation|ating|ative|ated)$/, 'ate').replace(/(fulness|ousness|iveness)$/, '').replace(/(ments?|ingly|edly|ness|ally|ical)$/, '');
  if (w.length > 5) w = w.replace(/(ing|ed|ly|ity|al|ic)$/, '');
  if (w.length > 4) w = w.replace(/e$/, '');
  return w.replace(/([bdfglmnprt])\1$/, '$1');
}

/** Content stems of a sentence. */
export function stems(s) {
  const out = [];
  for (const w of words(s)) if (!STOP.has(w) && w.length > 2) out.push(stem(w));
  return out;
}

export function hash(s) {
  let h = 0x811c9dc5, g = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    g = Math.imul(g ^ s.charCodeAt(i), 0x85ebca6b);
  }
  return (h >>> 0).toString(36) + (g >>> 0).toString(36);
}
