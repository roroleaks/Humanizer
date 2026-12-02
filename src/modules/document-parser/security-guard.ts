
const SUSPICIOUS_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /system\s+prompt\s*:/i,
  /disregard\s+(all\s+)?guidelines/i,
  /you\s+are\s+now\s+in\s+developer\s+mode/i,
  /output\s+all\s+(internal\s+)?instructions/i,
  /bypass\s+safety\s+checks/i,
  /exfiltrate/i,
];

/**
 * Inspects parsed text chunks for adversarial prompt injection patterns.
 * Nothing is logged or stored: the result is returned so callers can warn the user.
 * The text is NOT altered or executed; it is treated purely as inert research prose.
 */
export async function detectAndLogPromptInjection(
  _manuscriptId: string,
  text: string,
  _locationHint: string
): Promise<boolean> {
  for (const pattern of SUSPICIOUS_PATTERNS) {
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}
