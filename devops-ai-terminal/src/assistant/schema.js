const CONFIDENCE = new Set(['low', 'medium', 'high']);

const clean = (s, max) =>
  String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

function parseModelJson(text) {
  let t = String(text).trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1];
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('The model did not return JSON.');
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch (_e) {
    throw new Error('The model returned malformed JSON.');
  }
}

// outputText = the redacted terminal output that was actually sent.
// Evidence lines the model "quotes" must really appear in it, otherwise they
// are dropped and confidence is forced to "low" (guards against invented quotes).
function validateExplanation(obj, outputText) {
  if (!obj || typeof obj !== 'object') throw new Error('The model answer was not an object.');
  if (typeof obj.summary !== 'string' || !obj.summary.trim()) throw new Error('The model answer had no summary.');
  if (typeof obj.likelyCause !== 'string' || !obj.likelyCause.trim()) throw new Error('The model answer had no likely cause.');

  const lines = String(outputText).split(/\r?\n/).map(norm);
  const claimed = (Array.isArray(obj.evidence) ? obj.evidence : [])
    .filter((x) => typeof x === 'string')
    .map(norm)
    .filter((x) => x.length >= 4);
  const verified = claimed.filter((e) => lines.some((l) => l.includes(e))).slice(0, 3);

  const nextSteps = (Array.isArray(obj.nextSteps) ? obj.nextSteps : [])
    .filter((x) => typeof x === 'string' && x.trim())
    .slice(0, 4)
    .map((x) => clean(x, 200));

  let confidence = CONFIDENCE.has(obj.confidence) ? obj.confidence : 'low';
  if (claimed.length > 0 && verified.length === 0) confidence = 'low';

  return {
    summary: clean(obj.summary, 300),
    likelyCause: clean(obj.likelyCause, 500),
    evidence: verified.map((e) => clean(e, 300)),
    nextSteps,
    confidence,
    evidenceDropped: claimed.length - verified.length,
  };
}

module.exports = { parseModelJson, validateExplanation };
