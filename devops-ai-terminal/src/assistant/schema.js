
'use strict';

const CONFIDENCE = new Set([
  'low',
  'medium',
  'high'
]);

const LIMITS = Object.freeze({
  response: 65536,
  summary: 300,
  likelyCause: 500,
  evidence: 3,
  nextSteps: 4,
  nextStep: 300
});

function cleanText(value, maxLength) {
  if (typeof value !== 'string') {
    return '';
  }

  const text = value
    .replace(
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,
      ''
    )
    .trim();

  return Array.from(text)
    .slice(0, maxLength)
    .join('');
}

function parseModelJson(text) {
  if (
    typeof text !== 'string' ||
    !text.trim()
  ) {
    throw new Error(
      'The model did not return JSON.'
    );
  }

  if (text.length > LIMITS.response) {
    throw new Error(
      'The model response exceeded the allowed size.'
    );
  }

  let content = text.trim();

  // Accept a single JSON Markdown fence
  // for compatibility with real AI providers.
  const fence = content.match(
    /^```(?:json)?\s*([\s\S]*?)\s*```$/i
  );

  if (fence) {
    content = fence[1].trim();
  }

  let parsed;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(
      'The model returned malformed JSON.'
    );
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed)
  ) {
    throw new Error(
      'The model answer was not an object.'
    );
  }

  return parsed;
}

function validateExplanation(
  obj,
  outputText,
  contextMetadata = {}
) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj)
  ) {
    throw new Error(
      'The model answer was not an object.'
    );
  }

  const summary = cleanText(
    obj.summary,
    LIMITS.summary
  );

  if (!summary) {
    throw new Error(
      'The model answer had no summary.'
    );
  }

  const likelyCause = cleanText(
    obj.likelyCause,
    LIMITS.likelyCause
  );

  if (!likelyCause) {
    throw new Error(
      'The model answer had no likely cause.'
    );
  }

  // Evidence must match complete lines from
  // the redacted terminal output exactly.

  const output =
    typeof outputText === 'string'
      ? outputText
      : '';

  const availableLines = new Set(
    output.split(/\r?\n/)
  );

  const claimedEvidence =
    Array.isArray(obj.evidence)
      ? obj.evidence
      : [];

  const verifiedEvidence = [];

  const seenEvidence = new Set();

  let evidenceDropped = 0;
  let unsupportedEvidence = 0;

  for (const claim of claimedEvidence) {
    if (
      typeof claim !== 'string' ||
      !claim.trim() ||
      !availableLines.has(claim)
    ) {
      evidenceDropped++;
      unsupportedEvidence++;
      continue;
    }

    if (
      seenEvidence.has(claim) ||
      verifiedEvidence.length >= LIMITS.evidence
    ) {
      evidenceDropped++;
      continue;
    }

    seenEvidence.add(claim);

    // Preserve the exact verified line.
    verifiedEvidence.push(claim);
  }

  const nextSteps = [];

  const seenSteps = new Set();

  const proposedSteps =
    Array.isArray(obj.nextSteps)
      ? obj.nextSteps
      : [];

  for (const proposed of proposedSteps) {
    const step = cleanText(
      proposed,
      LIMITS.nextStep
    );

    if (
      !step ||
      seenSteps.has(step)
    ) {
      continue;
    }

    seenSteps.add(step);
    nextSteps.push(step);

    if (
      nextSteps.length >= LIMITS.nextSteps
    ) {
      break;
    }
  }

  let confidence =
    CONFIDENCE.has(obj.confidence)
      ? obj.confidence
      : 'low';

  // Missing or unsupported evidence must
  // not produce a high-confidence explanation.

  if (
    verifiedEvidence.length === 0 ||
    unsupportedEvidence > 0
  ) {
    confidence = 'low';
  }

  const contextTruncated = Boolean(
    contextMetadata?.commandTruncated ||
    contextMetadata?.cwdTruncated ||
    contextMetadata?.outputTruncated
  );

  if (
    contextTruncated &&
    confidence === 'high'
  ) {
    confidence = 'medium';
  }

  return {
    summary,

    likelyCause,

    evidence: verifiedEvidence,

    nextSteps,

    confidence,

    evidenceDropped,

    validation: {
      claimedEvidenceCount:
        claimedEvidence.length,

      verifiedEvidenceCount:
        verifiedEvidence.length,

      unsupportedEvidenceCount:
        unsupportedEvidence,

      contextTruncated
    }
  };
}

module.exports = {
  parseModelJson,
  validateExplanation
};
