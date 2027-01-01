// The tokens a text creates by name alone. The client uses it to know what card data to send, and the
// server to know what it has a reason to take.

const BY_NAME = /\b(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|[a-z]+teen|twenty|X|that many)\s+((?:tapped\s+(?:and\s+attacking\s+)?)?\p{Lu}[^.,;:"“”]{0,80}?)\s+tokens?\b/gu;

/** The names in "create a Lucky Coin token", "two tapped Lucky Coin tokens": the card of that name says what such a token is (CR 111.11). */
export function tokenNames(text: string): string[] {
  return [...new Set([...text.matchAll(BY_NAME)].map((m) => (m[1] as string).replace(/^tapped\s+(?:and\s+attacking\s+)?/, '').replace(/\s+/g, ' ')))];
}
