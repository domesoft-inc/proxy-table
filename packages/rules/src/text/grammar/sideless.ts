/** A card's name as text says it: without the number that tells the two sides of a card apart in a card file ("Mask 1", "Mask 2"). */
export const sideless = (name: string): string => name.trim().replace(/\s+[12]$/, '');
