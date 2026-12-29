import { formatSupportAbilitySummary } from './supportSummary';
import type { Kioku, Portrait } from './types';

/**
 * Normalizes text for flexible Japanese & English search:
 * - Full-width ASCII/space -> half-width (NFKC)
 * - Lowercase
 * - Katakana (ァ..ヶ) -> Hiragana (ぁ..ゖ)
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function matchesKiokuQuery(
  kioku: Kioku,
  query: string,
  includeSupport = false,
): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;

  const tokens = normalizeSearchText(trimmed).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const parts = [
    kioku.japaneseName,
    kioku.characterJapaneseName ?? '',
    kioku.characterReading ?? '',
    kioku.name,
    kioku.character,
    kioku.id,
    ...(kioku.unreleased ? ['未実装', '[未実装]', 'unreleased'] : []),
  ];
  if (includeSupport) {
    parts.push(
      kioku.skills.supportAbility?.japaneseName ?? '',
      formatSupportAbilitySummary(kioku),
      kioku.skills.supportAbility?.description ?? '',
    );
  }
  const haystack = normalizeSearchText(parts.join(' '));
  return tokens.every((tok) => haystack.includes(tok));
}

export function matchesPortraitQuery(portrait: Portrait, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;

  const tokens = normalizeSearchText(trimmed).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = normalizeSearchText(
    [
      portrait.japaneseName ?? '',
      portrait.name,
      portrait.ability.japaneseText ?? '',
      portrait.ability.text,
      portrait.id,
    ].join(' '),
  );
  return tokens.every((tok) => haystack.includes(tok));
}
