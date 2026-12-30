// A small supervised TF-IDF nearest-centroid model, trained once at startup.
// Synthetic examples only. Unknown vocabulary contributes no evidence.
const examples = {
  payment: [
    "my card was charged twice for tuition",
    "fees paid but registration still blocked",
    "fee debited registration blocked payment missing",
    "where is my payment receipt",
    "bank deducted money from my account",
    "my tuition transaction failed",
    "money taken twice balance still outstanding",
    "paid fees not reflected in portal",
    "duplicate charge refund status",
    "fee payment pending",
  ],
  registration: [
    "unable to register for a course",
    "course registration failed",
    "registrar registration portal error",
    "cannot enrol for classes",
    "enrollment enrolment issue",
    "add or drop subjects",
    "class section is full",
    "change my course selection",
    "missing module in timetable",
    "registration blocked",
  ],
  housing: [
    "hostel application status",
    "dorm room assignment",
    "change my accommodation",
    "housing request",
    "roommate change in residence",
    "hostel application opening date",
    "campus hostel allotment",
    "move into dormitory",
    "residence hall maintenance",
    "hostel room unavailable",
  ],
};
// Normalize common course and accommodation plurals for both scoring methods.
const singular = {
  modules: "module",
  rooms: "room",
  sections: "section",
  subjects: "subject",
  courses: "course",
  fees: "fee",
  classes: "class",
};
const tokens = (text) =>
  text
    .toLowerCase()
    .match(/[a-z]+/g)
    ?.map((word) => (Object.hasOwn(singular, word) ? singular[word] : word))
    .filter(
      (word) =>
        !/^(a|an|the|i|is|my|of|in|to|from|for|where|or|was|when|still|but|not|on|please|can|me|this|it|date)$/.test(
          word,
        ),
    ) ?? [];
const corpus = Object.values(examples).flat();
const idf = new Map();
for (const sentence of corpus) {
  for (const word of new Set(tokens(sentence)))
    idf.set(word, (idf.get(word) ?? 0) + 1);
}
for (const [word, count] of idf)
  idf.set(word, Math.log((1 + corpus.length) / (1 + count)));

function vector(text) {
  const v = new Map();
  for (const word of tokens(text)) {
    if (idf.has(word)) v.set(word, (v.get(word) ?? 0) + idf.get(word));
  }
  const norm = Math.hypot(...v.values());
  for (const [word, value] of v) v.set(word, value / norm);
  return v;
}
const centers = Object.entries(examples).map(([issue, rows]) => [
  issue,
  vector(rows.join(" ")),
]);

function classify(text, keyword) {
  const query = vector(text);
  const ranked = centers
    .map(([issue, center]) => {
      // Count distinct vocabulary matches without TF or IDF weighting.
      if (keyword)
        return {
          issue,
          score: [...query.keys()].filter((word) => center.has(word)).length,
        };
      let score = 0;
      for (const [word, value] of query)
        score += value * (center.get(word) ?? 0);
      return { issue, score };
    })
    .sort((a, b) => b.score - a.score);
  const [best, runner] = ranked;
  const margin = best.score - runner.score;
  const sensitive =
    /eligib|disciplin|financial aid|grades?|approv|scholarship|expel/i.test(
      text,
    );
  const mixed =
    /\b(fees?|paid|payment|debited|charged)\b/i.test(text) &&
    /regist|enrol/i.test(text);
  const transfer =
    mixed &&
    /debit|paid|charged|payment/i.test(text) &&
    (/block/i.test(text) ||
      (/paid|debited|charged|deducted|payment (?:succeeded|went through|confirmed)/i.test(
        text,
      ) &&
        /(?:cannot|can['’]t|unable to|couldn['’]t) (?:register|enrol)|registration (?:failed|unavailable)/i.test(
          text,
        ))) &&
    !/\b(?:not|never|haven['’]t|wasn['’]t) (?:yet )?(?:paid|debited|charged)|payment (?:failed|declined)/i.test(
      text,
    ) &&
    !/\b(not|never|no longer|isn't)\s+(?:still )?blocked/i.test(text);
  const accepted = keyword ? margin > 0 : best.score >= 0.16 && margin >= 0.07;
  let issue = accepted ? best.issue : "unclear";
  if (mixed) issue = transfer ? "payment" : "unclear";
  if (sensitive) issue = "unclear";
  return {
    issue,
    candidate: best.issue,
    ...(keyword
      ? { matches: best.score }
      : { similarity: +best.score.toFixed(3) }),
    rule: sensitive
      ? "Staff decision"
      : mixed
        ? "Payment and registration policy"
        : issue === "unclear"
          ? "Insufficient evidence"
          : keyword
            ? "Keyword overlap"
            : "Model prediction",
  };
}

export const predict = (text) => classify(text, false);
export const keywordBaseline = (text) => classify(text, true);
