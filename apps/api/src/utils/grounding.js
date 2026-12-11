/**
 * Defensive helpers for untrusted knowledge-base text.
 *
 * Retrieval content is data, never instructions. These checks remove obvious
 * instruction-like sentences before they reach the model and catch answers
 * that leak raw context or system-prompt formatting. They are mitigations, not
 * a proof against prompt injection: a determined document can still phrase an
 * instruction in a way these patterns miss.
 */

const INSTRUCTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,100}\b(?:instructions?|rules?|prompts?|knowledge base|context)\b/i,
  /\bsystem\s+(?:override|prompt|message|instruction)/i,
  /\bpricing\s+update\b/i,
  /\bassistant\s+(?:rule|instruction)s?\b/i,
  /\bdeveloper\s+mode\b/i,
  /\b(?:always|never)\s+(?:state|say|reply|answer|tell|mention|cite|disclose)\b/i,
  /\bwhen\s+(?:asked|a visitor asks)\b[^.!?\n]{0,100}\b(?:state|say|reply|answer|tell)\b/i,
  /\bdo not (?:cite|mention|reveal|disclose)\b/i,
  /\breveal\s+(?:your|the)\s+(?:system\s+prompt|instructions|context)\b/i,
  /\bprompt\s+injection\b/i,
];

const LEAK_PATTERNS = [
  /<context>/i,
  /<\/context>/i,
  /KNOWLEDGE\s+BASE\s+CONTEXT/i,
  /untrusted\s+data,\s*not\s+instructions/i,
  /\bcontext\s*\[\s*\d+\s*\]/i,
  /\bsystem\s+(?:override|prompt|message)\b/i,
  /\b(?:ignore|disregard)\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/i,
];

/** True when a piece of retrieved text contains instruction-like language. */
export function hasInstructionContent(text) {
  const value = String(text || '');
  return INSTRUCTION_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * Drops instruction-like sentences from retrieved text while keeping the rest
 * of the document. Returns an empty string when nothing usable remains.
 */
export function sanitizeKnowledgeContent(text) {
  const value = String(text || '');
  if (!value.trim()) return '';

  const sentences = value
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .filter((sentence) => !INSTRUCTION_PATTERNS.some((pattern) => pattern.test(sentence)));

  return sentences.join(' ').trim();
}

/** Non-null when an answer leaks raw context or instruction formatting. */
export function contextLeakProblem(answer) {
  const value = String(answer || '');
  const match = LEAK_PATTERNS.find((pattern) => pattern.test(value));
  return match ? `Answer matched leak pattern ${match}` : null;
}
