// Only quote the employer. A location, citizenship mention or visa benefit does
// not establish an applicant's eligibility. Do not infer this from their CV.
const permit = /\b(?:work (?:permit|authori[sz]ation|visa)|right to work|authori[sz]ed to work|eligible to work|permiso (?:de|para) trabajo|derecho (?:a|para) trabajar|autorizaci[oó]n (?:de trabajo|para trabajar)|visado de trabajo)\b/i;
const required = /\b(?:must|need to|require[ds]?|mandatory|essential|only applicants|obligatori[oa]|necesari[oa]|imprescindible|requisito|deber[aá]s?|debes?|exigimos|requiere|requerid[oa])\b/i;
const waived = /\b(?:not (?:\w+ ){0,2}(?:required|necessary|mandatory|need)|do not (?:need|require)|no (?:se )?(?:exige|requiere|es (?:obligatori[oa]|necesari[oa]|imprescindible)))\b/i;
const sponsorship = /\b(?:sponsor(?:ship|ing)?|patrocini[oa]|patrocina(?:r|mos)|tramita(?:r|mos))\b/i;
const denied = /\b(?:cannot|can['’]t|unable|without|no|not|don['’]t|won['’]t|unavailable|sin)\b/i;

export function workAuthorizationQuotes(description: string): string[] {
  const evidence = new Set<string>();
  for (const raw of description.slice(0, 100_000).split(/(?<=[.!?;])\s+|[\r\n]+/)) {
    const text = raw.trim();
    if (!text || text.length > 420 || text.endsWith('?') || waived.test(text)) continue;
    const restriction = sponsorship.test(text) && denied.test(text) && (permit.test(text) || /\b(?:visas?|visados?|immigration)\b/i.test(text));
    if (restriction || (permit.test(text) && required.test(text))) evidence.add(text);
    if (evidence.size === 3) break;
  }
  return Array.from(evidence);
}
