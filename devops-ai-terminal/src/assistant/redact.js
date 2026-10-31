// Pattern-based redaction. This lowers risk but cannot guarantee that no
// secret slips through, so the UI should let the user preview what is sent.
const RULES = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, to: '[REDACTED PRIVATE KEY]' },
  { re: /\b(client-key-data|client-certificate-data|certificate-authority-data)\s*:\s*\S+/g, to: '$1: [REDACTED]' },
  { re: /\b([A-Za-z0-9_.-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[A-Za-z0-9_.-]*)(\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s"']+)/gi, to: '$1$2[REDACTED]' },
  { re: /\b([a-z][a-z0-9+.-]*:\/\/)[^\s:@\/]+:[^\s@\/]+@/gi, to: '$1[REDACTED]@' },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, to: '[REDACTED JWT]' },
  { re: /\bBearer\s+[A-Za-z0-9._~+\/=-]{8,}/gi, to: 'Bearer [REDACTED]' },
  { re: /\bBasic\s+[A-Za-z0-9+\/=]{8,}/g, to: 'Basic [REDACTED]' },
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, to: '[REDACTED AWS KEY]' },
  { re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g, to: '[REDACTED GITHUB TOKEN]' },
  { re: /\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,})\b/g, to: '[REDACTED API KEY]' },
  // Anonymise the account name in home paths (not counted as a secret).
  { re: /\/(Users|home)\/[^\/\s]+/g, to: '/$1/[user]', countIt: false },
];

function redact(input) {
  let text = String(input == null ? '' : input);
  let count = 0;
  for (const rule of RULES) {
    if (rule.countIt !== false) count += (text.match(rule.re) || []).length;
    text = text.replace(rule.re, rule.to);
  }
  return { text, count };
}

module.exports = { redact };
