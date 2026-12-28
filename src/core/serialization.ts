import {
  normalizeHeartphialLevel,
  normalizeKiokuLevel,
  normalizeMagicLevel,
} from './kiokuGrowth';
import { FUKA_KIOKU_ID } from './specialAttackLevels';
import type {
  AllPresetsBundle,
  AscensionLevel,
  EquippedCrystal,
  KiokuGrowthConfig,
  MatchupExport,
  PartyPreset,
  PartySlot,
  PartySlotSupport,
  PresetsWorkspaceState,
  SerializedPartyPreset,
} from './types';

function pickGrowthFields(cfg: KiokuGrowthConfig): KiokuGrowthConfig {
  const level = normalizeKiokuLevel(cfg.level);
  const magicLevel = normalizeMagicLevel(cfg.magicLevel);
  const heartphialLevel = normalizeHeartphialLevel(cfg.heartphialLevel);
  return {
    ...(level !== undefined ? { level } : {}),
    ...(magicLevel !== undefined ? { magicLevel } : {}),
    ...(heartphialLevel !== undefined ? { heartphialLevel } : {}),
  };
}

function normalizeGrowthFields(obj: Record<string, unknown>): KiokuGrowthConfig {
  const rawLv = typeof obj.level === 'number' ? obj.level : undefined;
  const rawMl = typeof obj.magicLevel === 'number' ? obj.magicLevel : undefined;
  const rawHf = typeof obj.heartphialLevel === 'number' ? obj.heartphialLevel : undefined;
  return pickGrowthFields({
    level: rawLv,
    magicLevel: rawMl,
    heartphialLevel: rawHf,
  });
}

export const PRESET_SLOT_COUNT = 10;

export function createEmptyParty(name: string): PartyPreset {
  return {
    schemaVersion: 1,
    name,
    updatedAt: new Date().toISOString(),
    slots: [null, null, null, null, null],
  };
}

export function createDefaultPresetsState(): PresetsWorkspaceState {
  return {
    activeAllyIndex: 0,
    activeEnemyIndex: 0,
    allies: Array.from({ length: PRESET_SLOT_COUNT }, (_, i) => createEmptyParty(`味方編成 ${i + 1}`)),
    enemies: Array.from({ length: PRESET_SLOT_COUNT }, (_, i) => createEmptyParty(`相手編成 ${i + 1}`)),
  };
}

export function serializeParty(party: PartyPreset): SerializedPartyPreset {
  const compactSlots: PartySlot[] = [];
  for (let i = 0; i < 5; i++) {
    const slot = party.slots[i];
    if (!slot) continue;
    const maxStoredUltLv = slot.kiokuId === FUKA_KIOKU_ID ? 10 : 9;
    const specialAttackLevel =
      typeof slot.specialAttackLevel === 'number' &&
      Number.isInteger(slot.specialAttackLevel) &&
      slot.specialAttackLevel >= 1 &&
      slot.specialAttackLevel <= maxStoredUltLv
        ? slot.specialAttackLevel
        : undefined;
    compactSlots.push({
      position: (i + 1) as 1 | 2 | 3 | 4 | 5,
      kiokuId: slot.kiokuId,
      ascension: slot.ascension,
      ...pickGrowthFields(slot),
      ...(specialAttackLevel !== undefined ? { specialAttackLevel } : {}),
      support: slot.support
        ? {
            kiokuId: slot.support.kiokuId,
            ascension: slot.support.ascension,
            ...pickGrowthFields(slot.support),
          }
        : null,
      portraitId: slot.portraitId ?? null,
      crystals: slot.crystals.map((c) => ({
        type: c.type,
        id: c.id,
        boosts: [...c.boosts],
      })),
    });
  }
  return {
    schemaVersion: 1,
    name: party.name.trim() || '無題の編成',
    updatedAt: party.updatedAt || new Date().toISOString(),
    slots: compactSlots,
  };
}

function normalizeCrystal(raw: unknown, slotKiokuId?: string): EquippedCrystal | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type === 'unique' ? 'unique' : obj.type === 'shared' ? 'shared' : null;
  if (!type || typeof obj.id !== 'string' || !obj.id.trim()) return null;
  const normalizedId =
    type === 'unique' && slotKiokuId && obj.id === slotKiokuId
      ? `unique:${slotKiokuId}`
      : obj.id;
  const boosts = Array.isArray(obj.boosts)
    ? obj.boosts.filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
    : [];
  return { type, id: normalizedId, boosts };
}

function normalizeSlot(raw: unknown, fallbackPosition: number): PartySlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.kiokuId !== 'string' || !obj.kiokuId.trim()) return null;

  const rawPos = typeof obj.position === 'number' ? Math.round(obj.position) : fallbackPosition;
  if (rawPos < 1 || rawPos > 5) return null;

  const rawAsc = typeof obj.ascension === 'number' ? Math.round(obj.ascension) : 5;
  const ascension = Math.max(0, Math.min(5, rawAsc)) as AscensionLevel;

  let specialAttackLevel: number | undefined;
  if (typeof obj.specialAttackLevel === 'number' && Number.isFinite(obj.specialAttackLevel)) {
    const clamped = Math.max(1, Math.min(10, Math.round(obj.specialAttackLevel)));
    specialAttackLevel = obj.kiokuId === FUKA_KIOKU_ID || clamped < 10 ? clamped : undefined;
  }

  let support: PartySlotSupport | null = null;
  if (obj.support && typeof obj.support === 'object') {
    const supObj = obj.support as Record<string, unknown>;
    if (typeof supObj.kiokuId === 'string' && supObj.kiokuId.trim()) {
      const supRawAsc = typeof supObj.ascension === 'number' ? Math.round(supObj.ascension) : 5;
      const supAsc = Math.max(0, Math.min(5, supRawAsc)) as AscensionLevel;
      support = {
        kiokuId: supObj.kiokuId,
        ascension: supAsc,
        ...normalizeGrowthFields(supObj),
      };
    }
  }

  const portraitId =
    typeof obj.portraitId === 'string' && obj.portraitId.trim() ? obj.portraitId : null;

  const crystals: EquippedCrystal[] = Array.isArray(obj.crystals)
    ? obj.crystals
        .map((c) => normalizeCrystal(c, obj.kiokuId as string))
        .filter((c): c is EquippedCrystal => c !== null)
        .slice(0, 3)
    : [];

  return {
    position: rawPos as 1 | 2 | 3 | 4 | 5,
    kiokuId: obj.kiokuId,
    ascension,
    ...normalizeGrowthFields(obj),
    ...(specialAttackLevel !== undefined ? { specialAttackLevel } : {}),
    support,
    portraitId,
    crystals,
  };
}

export function deserializeParty(raw: unknown, fallbackName = '読込編成'): PartyPreset {
  if (!raw || typeof raw !== 'object') {
    throw new Error('編成 JSON の形式が不正です');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.slots)) {
    throw new Error('編成 JSON に slots 配列がありません');
  }

  const slots: Array<PartySlot | null> = [null, null, null, null, null];
  for (let i = 0; i < obj.slots.length; i++) {
    const item = obj.slots[i];
    if (item === null || item === undefined) continue;
    const normalized = normalizeSlot(item, i + 1);
    if (!normalized) continue;
    slots[normalized.position - 1] = normalized;
  }

  return {
    schemaVersion: 1,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : fallbackName,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : new Date().toISOString(),
    slots,
  };
}

export function serializeMatchup(ally: PartyPreset, enemy: PartyPreset, customName?: string): MatchupExport {
  const sAlly = serializeParty(ally);
  const sEnemy = serializeParty(enemy);
  return {
    schemaVersion: 1,
    kind: 'matchup',
    name: customName?.trim() || `${sAlly.name}_vs_${sEnemy.name}`,
    updatedAt: new Date().toISOString(),
    ally: sAlly,
    enemy: sEnemy,
  };
}

export function serializeAllPresets(state: PresetsWorkspaceState, name = 'all_presets_20'): AllPresetsBundle {
  return {
    schemaVersion: 1,
    kind: 'all_presets',
    name,
    updatedAt: new Date().toISOString(),
    activeAllyIndex: state.activeAllyIndex,
    activeEnemyIndex: state.activeEnemyIndex,
    allies: state.allies.map(serializeParty),
    enemies: state.enemies.map(serializeParty),
  };
}

export type ParsedImportPayload =
  | { kind: 'party'; party: PartyPreset }
  | { kind: 'matchup'; name: string; ally: PartyPreset; enemy: PartyPreset }
  | { kind: 'all_presets'; state: PresetsWorkspaceState };

export function detectAndParseImportJson(raw: unknown): ParsedImportPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('JSON オブジェクトではありません');
  }
  const obj = raw as Record<string, unknown>;

  if (obj.kind === 'all_presets' && Array.isArray(obj.allies) && Array.isArray(obj.enemies)) {
    const allies = Array.from({ length: PRESET_SLOT_COUNT }, (_, i) => {
      const item = obj.allies && Array.isArray(obj.allies) ? obj.allies[i] : undefined;
      return item ? deserializeParty(item, `味方編成 ${i + 1}`) : createEmptyParty(`味方編成 ${i + 1}`);
    });
    const enemies = Array.from({ length: PRESET_SLOT_COUNT }, (_, i) => {
      const item = obj.enemies && Array.isArray(obj.enemies) ? obj.enemies[i] : undefined;
      return item ? deserializeParty(item, `相手編成 ${i + 1}`) : createEmptyParty(`相手編成 ${i + 1}`);
    });
    const clampIdx = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(0, Math.min(PRESET_SLOT_COUNT - 1, Math.round(v)))
        : 0;
    return {
      kind: 'all_presets',
      state: {
        activeAllyIndex: clampIdx(obj.activeAllyIndex),
        activeEnemyIndex: clampIdx(obj.activeEnemyIndex),
        allies,
        enemies,
      },
    };
  }

  if (obj.kind === 'matchup' && obj.ally && obj.enemy) {
    const ally = deserializeParty(obj.ally, '味方編成');
    const enemy = deserializeParty(obj.enemy, '相手編成');
    return {
      kind: 'matchup',
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `${ally.name} vs ${enemy.name}`,
      ally,
      enemy,
    };
  }

  if (Array.isArray(obj.slots)) {
    return {
      kind: 'party',
      party: deserializeParty(obj),
    };
  }

  throw new Error('対応していない編成 JSON 形式です（単体編成 / 対戦セット / 全20枠一括）');
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  const base = cleaned || 'party';
  return base.toLowerCase().endsWith('.json') ? base : `${base}.json`;
}

export function clonePartyPreset(party: PartyPreset, newName?: string): PartyPreset {
  return {
    schemaVersion: 1,
    name: newName ?? party.name,
    updatedAt: new Date().toISOString(),
    slots: party.slots.map((slot) =>
      slot
        ? {
            position: slot.position,
            kiokuId: slot.kiokuId,
            ascension: slot.ascension,
            ...pickGrowthFields(slot),
            ...(slot.specialAttackLevel !== undefined ? { specialAttackLevel: slot.specialAttackLevel } : {}),
            support: slot.support
              ? {
                  kiokuId: slot.support.kiokuId,
                  ascension: slot.support.ascension,
                  ...pickGrowthFields(slot.support),
                }
              : null,
            portraitId: slot.portraitId,
            crystals: slot.crystals.map((c) => ({
              type: c.type,
              id: c.id,
              boosts: [...c.boosts],
            })),
          }
        : null,
    ),
  };
}
