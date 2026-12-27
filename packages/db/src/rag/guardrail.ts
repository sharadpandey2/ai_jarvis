export interface GuardrailCitation {
  sopId: string;
  title: string;
  excerpt: string;
}

export interface NumericVerification {
  passed: boolean;
  verifiedNumbers: number[];
  ungroundedNumbers: number[];
  policyAction: string;
}

// Matches numbers that are not part of an identifier such as SOP-LIQ-001 or ACCT_TOK_abc123.
const NUMBER_PATTERN = /(?<![A-Za-z0-9_-])-?\d+(?:\.\d+)?(?![A-Za-z0-9_-])/g;

export function extractNumericLiterals(text: string): number[] {
  // Ignore markdown ordered-list markers such as "1. " or "2) " at line start.
  const cleaned = text.replace(/^[ \t]*(?:#{1,6}[ \t]*)?\d+[.)][ \t]+/gm, " ");
  const matches = cleaned.match(NUMBER_PATTERN) ?? [];
  return matches.map((value) => Number(value)).filter((value) => Number.isFinite(value));
}

export function verifyGroundedNumbers(
  answer: string,
  metrics: Record<string, unknown>,
  citations: GuardrailCitation[],
): NumericVerification {
  const allowed: number[] = [];
  for (const value of Object.values(metrics)) {
    if (typeof value === "number" && Number.isFinite(value)) allowed.push(value);
  }
  for (const citation of citations) {
    allowed.push(...extractNumericLiterals(citation.title));
    allowed.push(...extractNumericLiterals(citation.excerpt));
  }

  const verifiedNumbers: number[] = [];
  const ungroundedNumbers: number[] = [];
  for (const value of extractNumericLiterals(answer)) {
    if (allowed.some((candidate) => Math.abs(candidate - value) <= 0.01)) {
      if (!verifiedNumbers.includes(value)) verifiedNumbers.push(value);
    } else if (!ungroundedNumbers.includes(value)) {
      ungroundedNumbers.push(value);
    }
  }

  const passed = ungroundedNumbers.length === 0;
  return {
    passed,
    verifiedNumbers,
    ungroundedNumbers,
    policyAction: passed ? "ALLOW" : "BLOCK_UNGROUNDED_NUMBERS",
  };
}
