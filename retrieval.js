import { day, resolveQuestion } from "./notices.js";

export function pageFor(index, n) {
  const page = index[[n.campus, n.id, n.version].join("/")];
  return page &&
    page.title === n.title &&
    page.passage === n.passage.replaceAll("→", ">") &&
    page.detail === n.detail.replaceAll("→", ">")
    ? page
    : null;
}

// Search only current, approved pages. A revised or conflicting circular
// invalidates the PDF even when an older edition remains in the static index.
export function candidates(s, query, index) {
  if (
    /eligib|qualify|disciplin|expel|approv|financial aid|grade|can i get a scholarship|will i get|missed|withdraw|refund|cancel|renew|late\b|exception|appeal|reject|penalty|waiver|last year|next year/i.test(
      query,
    )
  )
    return [];
  const match = resolveQuestion(query);
  // Registration has separate cohorts. Let the ticket flow ask which one
  // applies instead of ranking dates or silently dropping a revised cohort.
  if (match && !match.topic) return [];
  const valid = s.notices.filter(
    (n) => n.campus === s.campus && n.effective <= day && n.validUntil >= day,
  );
  return valid.flatMap((n) => {
    const page = pageFor(index, n);
    if (n.audience !== "all" || !page || (match && match.topic !== n.topic))
      return [];
    if (
      valid.some(
        (other) =>
          other.topic === n.topic &&
          other.passage !== n.passage &&
          (other.audience === n.audience ||
            [other.audience, n.audience].includes("all")),
      )
    )
      return [];
    return [{ id: n.id, text: page.title + ". " + page.passage }];
  });
}

export function choose(ranked, documents) {
  const [first, second] = ranked;
  if (
    !first ||
    !Number.isFinite(first.score) ||
    first.score < 0.45 ||
    (second && first.score - second.score < 0.06)
  )
    return null;
  return documents.find((d) => d.id === first.id)?.id ?? null;
}
