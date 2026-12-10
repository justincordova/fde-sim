/**
 * The tags prompts use to fence data from instructions. Opening and closing forms are neutralized
 * in any case and spacing (`</UNTRUSTED_plan >`), since models read them loosely.
 */
const FENCE_TAG = /<(\s*\/?\s*)(untrusted_[a-z0-9_]*|message|conversation|system_instructions)\b/gi;
const SYSTEM_TAG = /<(\s*\/?\s*)(system_instructions)\b/gi;
const TURN_TAG = /<(\s*\/?\s*)(message|conversation|system_instructions)\b/gi;

/** Makes text safe to place inside a prompt fence: it can't close the fence or open a new one. */
export function neutralizeFenceTags(text: string): string {
  return text.replace(FENCE_TAG, "&lt;$1$2");
}

/**
 * For a system prompt that itself contains data fences: only the outer `<system_instructions>`
 * wrapper is neutralized, so the prompt's own `<untrusted_...>` blocks stay intact.
 */
export function neutralizeSystemTag(text: string): string {
  return text.replace(SYSTEM_TAG, "&lt;$1$2");
}

/**
 * For a chat message rendered into a CLI prompt: it can't fake a turn or end the conversation,
 * and the `<untrusted_...>` fences roles put inside messages stay intact.
 */
export function neutralizeTurnTags(text: string): string {
  return text.replace(TURN_TAG, "&lt;$1$2");
}
