
'use strict';

const RULES = [
  // Private keys, including incomplete key blocks.
  {
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
    to: '[REDACTED PRIVATE KEY]'
  },

  // Kubernetes credential and certificate data.
  {
    re: /\b(client-key-data|client-certificate-data|certificate-authority-data)\s*:\s*[^\r\n]+/gi,
    to: '$1: [REDACTED]'
  },

  // HTTP authentication headers.
  {
    re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
    to: '$1 [REDACTED]'
  },

  // JSON credentials.
  {
    re: /("[A-Za-z0-9_.-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)[A-Za-z0-9_.-]*"\s*:\s*)"(?:\\.|[^"\\])*"/gi,
    to: '$1"[REDACTED]"'
  },

  // Environment variables and credential assignments.
  {
    re: /\b([A-Za-z0-9_.-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)[A-Za-z0-9_.-]*)([ \t]*[:=][ \t]*)(?:"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|[^\s"']+)/gi,
    to: '$1$2[REDACTED]'
  },

  // Named command-line credential arguments.
  {
    re: /(--(?:password|passwd|token|secret|api[-_]key|access[-_]key|private[-_]key|client[-_]secret|credential|authorization))(?:[ \t]+|=)(?:"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|[^\s"']+)/gi,
    to: '$1 [REDACTED]'
  },

  // Credentials embedded in URLs.
  {
    re: /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi,
    to: '$1[REDACTED]@'
  },

  // JSON Web Tokens.
  {
    re: /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    to: '[REDACTED JWT]'
  },

  // AWS access key identifiers.
  {
    re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    to: '[REDACTED AWS KEY]'
  },

  // GitHub tokens.
  {
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g,
    to: '[REDACTED GITHUB TOKEN]'
  },

  // OpenAI, Anthropic and Google API keys.
  {
    re: /\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,})\b/g,
    to: '[REDACTED API KEY]'
  },

  // GitLab access tokens.
  {
    re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
    to: '[REDACTED GITLAB TOKEN]'
  },

  // Slack tokens.
  {
    re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    to: '[REDACTED SLACK TOKEN]'
  },

  // Windows home directories, including spaces
  // in account names when followed by a separator.
  {
    re: /([A-Za-z]:[\\/](?:Users|Documents and Settings)[\\/])[^\\/\r\n"']+(?=[\\/])/gi,
    to: '$1[user]',
    countIt: false
  },

  // Windows home directories without a trailing path.
  {
    re: /([A-Za-z]:[\\/]Users[\\/])[^\\/\s"']+/gi,
    to: '$1[user]',
    countIt: false
  },

  // macOS and Linux home directories.
  {
    re: /\/(Users|home)\/[^/\s"']+/g,
    to: '/$1/[user]',
    countIt: false
  }
];

function redact(input) {
  let text = String(input ?? '');
  let count = 0;

  for (const rule of RULES) {
    const previous = text;

    text = text.replace(
      rule.re,
      rule.to
    );

    if (
      rule.countIt !== false &&
      previous !== text
    ) {
      count += (
        previous.match(rule.re) || []
      ).length;
    }
  }

  return {
    text,
    count
  };
}

module.exports = {
  redact
};
