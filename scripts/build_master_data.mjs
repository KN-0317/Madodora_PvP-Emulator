#!/usr/bin/env node
/**
 * Builds data/master/master.json from characters.json, portraits.json, and
 * crystals.json, and validates full cross-dataset integrity.
 *
 * Strictly factual and data-derived (battle formulas belong in docs/PVP_SPEC.md).
 *
 * Usage:
 *   node scripts/build_master_data.mjs
 *   node scripts/build_master_data.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const CHARS_REL = 'data/characters/characters.json';
const PORTRAITS_REL = 'data/portraits/portraits.json';
const CRYSTALS_REL = 'data/crystals/crystals.json';
const OUTPUT_REL = 'data/master/master.json';

const CHARS_PATH = path.join(REPO_ROOT, CHARS_REL);
const PORTRAITS_PATH = path.join(REPO_ROOT, PORTRAITS_REL);
const CRYSTALS_PATH = path.join(REPO_ROOT, CRYSTALS_REL);
const OUTPUT_PATH = path.join(REPO_ROOT, OUTPUT_REL);

const ELEMENT_META = [
  { id: 'Flame', japaneseName: '火' },
  { id: 'Aqua', japaneseName: '水' },
  { id: 'Forest', japaneseName: '木' },
  { id: 'Light', japaneseName: '光' },
  { id: 'Dark', japaneseName: '闇' },
  { id: 'Void', japaneseName: '無' },
];

const ROLE_ORDER = ['Attacker', 'Breaker', 'Buffer', 'Debuffer', 'Defender', 'Healer'];

const STAT_TO_OPCODE_MAP = {
  max_hp: { opcodes: ['UP_HP_RATIO', 'UP_HP_FIXED'], units: ['percent', 'flat'] },
  atk: { opcodes: ['UP_ATK_RATIO', 'UP_ATK_FIXED'], units: ['percent', 'flat'] },
  def: { opcodes: ['UP_DEF_RATIO', 'UP_DEF_FIXED'], units: ['percent', 'flat'] },
  spd: { opcodes: ['UP_SPD_RATIO', 'UP_SPD_FIXED'], units: ['percent', 'flat'] },
  crit_rate: { opcodes: ['UP_CTR_FIXED'], units: ['percent'] },
  crit_dmg: { opcodes: ['UP_CTD_FIXED'], units: ['percent'] },
  dmg_dealt: { opcodes: ['UP_GIV_DMG_RATIO'], units: ['percent'] },
  dmg_taken: { opcodes: ['DWN_RCV_DMG_RATIO', 'UP_RCV_DMG_RATIO'], units: ['percent'] },
  weakness_dmg_dealt: { opcodes: ['UP_WEAK_ELEMENT_DMG_RATIO'], units: ['percent'] },
  battle_skill_dmg_dealt: { opcodes: ['UP_SKILL_DMG_RATIO'], units: ['percent'] },
  special_attack_dmg_dealt: { opcodes: ['UP_ULT_DMG_RATIO'], units: ['percent'] },
  followup_counter_dmg_dealt: { opcodes: ['UP_ADDITIONAL_DMG_RATIO'], units: ['percent'] },
  ongoing_dmg_dealt: { opcodes: ['UP_DOT_DMG_RATIO'], units: ['percent'] },
  element_dmg_dealt: { opcodes: ['UP_ELEMENT_DMG_RATE_RATIO'], units: ['percent'] },
  hp_recovery_amount: { opcodes: ['UP_HEAL_RATE_RATIO'], units: ['percent'] },
  mp_recovery_rate: { opcodes: ['UP_EP_RECOVER_RATE_RATIO'], units: ['percent'] },
  break_effect: { opcodes: ['UP_BREAK_EFFECT'], units: ['percent'] },
  break_bonus: { opcodes: ['UP_BREAK_DAMAGE_RECEIVE_RATIO'], units: ['percent'] },
  haste: { opcodes: ['HASTE'], units: ['percent'] },
  ailment_hit_rate: { opcodes: ['UP_ABNORMAL_HIT_RATE_RATIO'], units: ['percent'] },
  ailment_res: { opcodes: ['UP_ABNORMAL_RESIST_RATIO'], units: ['percent'] },
  debuff_hit_rate: { opcodes: ['UP_DEBUFF_HIT_RATE_RATIO'], units: ['percent'] },
  debuff_res: { opcodes: ['UP_DEBUFF_RESIST_RATIO'], units: ['percent'] },
};

// Explicit resolution for the 6 Kiokus that reference multiple Unique Skill IDs
const UNIQUE_STATE_OVERRIDES = {
  '25': { name: 'Divine Might', conditionAlias: null, kind: 'buff' },
  '26': { name: "Dissenter's Mark", conditionAlias: null, kind: 'debuff' },
  '29': { name: 'Iridescent Chains', conditionAlias: null, kind: 'debuff' },
  '33': { name: 'Pumpkin Panic', conditionAlias: null, kind: 'debuff' },
  '36': { name: "Poppin' Candy", conditionAlias: null, kind: 'buff' },
  '40': { name: 'Holy Thorns', conditionAlias: null, kind: 'buff' },
  '41': { name: 'Star Anise', conditionAlias: null, kind: 'debuff' },
  '20001': { name: 'Light Chain', conditionAlias: 'Bound by Grace', kind: 'element_stack' },
  '20002': { name: 'Flame Chain', conditionAlias: null, kind: 'element_stack' },
  '20003': { name: 'Aqua Chain', conditionAlias: null, kind: 'element_stack' },
  '30001': { name: 'Void Drive', conditionAlias: null, kind: 'element_drive' },
  '30002': { name: 'Forest Drive', conditionAlias: null, kind: 'element_drive' },
};

const AILMENT_OPCODE_CANDIDATES = [
  'BURN_ATK',
  'BLEED_ATK',
  'CURSE_ATK',
  'POISON_ATK',
  'STUN',
  'WOUND_ATK',
  'VORTEX',
  'CUTOUT',
];

function parseArgs(argv) {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/build_master_data.mjs [--dry-run]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dryRun };
}

function iterAllEffects(char) {
  const out = [];
  for (const s of Object.values(char.skills)) {
    if (!s) continue;
    for (const e of s.logic.effects) out.push(e);
    for (const cs of s.logic.conditionalSkills) {
      for (const e of cs.effects) out.push(e);
    }
  }
  for (const a of char.ascensions) {
    if (!a.logic) continue;
    for (const e of a.logic.effects) out.push(e);
    for (const cs of a.logic.conditionalSkills) {
      for (const e of cs.effects) out.push(e);
    }
  }
  return out;
}

function inferUniqueStateKind(opcodeSet) {
  if (opcodeSet.has('UNIQUE_ELEMENT_DRIVE')) return 'element_drive';
  if (opcodeSet.has('UNIQUE_ELEMENT_STACK')) return 'element_stack';
  for (const op of opcodeSet) {
    if (op.includes('DEBUFF')) return 'debuff';
  }
  return 'buff';
}

function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));

  const chars = JSON.parse(fs.readFileSync(CHARS_PATH, 'utf8')).characters;
  const portraits = JSON.parse(fs.readFileSync(PORTRAITS_PATH, 'utf8')).portraits;
  const crystals = JSON.parse(fs.readFileSync(CRYSTALS_PATH, 'utf8'));

  const elementSet = new Set(ELEMENT_META.map((e) => e.id));
  const roleSet = new Set(ROLE_ORDER);
  const charNameSet = new Set(chars.map((c) => c.character));

  // Element counts
  const elemCounts = new Map(ELEMENT_META.map((e) => [e.id, 0]));
  const roleCounts = new Map(ROLE_ORDER.map((r) => [r, 0]));
  const roleWeights = new Map(ROLE_ORDER.map((r) => [r, new Map()]));
  const triggerSet = new Set();
  const opcodeSet = new Set();
  const supportCondSet = new Set();
  const fieldMap = new Map();
  const uniqueMap = new Map();

  for (const c of chars) {
    if (!elementSet.has(c.element)) {
      throw new Error(`Unknown element "${c.element}" on ${c.key}`);
    }
    if (!roleSet.has(c.role)) {
      throw new Error(`Unknown role "${c.role}" on ${c.key}`);
    }
    elemCounts.set(c.element, elemCounts.get(c.element) + 1);
    roleCounts.set(c.role, roleCounts.get(c.role) + 1);

    const wMap = roleWeights.get(c.role);
    wMap.set(c.targetingWeight, (wMap.get(c.targetingWeight) || 0) + 1);

    supportCondSet.add(c.skills.supportAbility.supportCondition);

    const effects = iterAllEffects(c);
    const charStateNames = new Set();
    const charFieldNames = new Set();
    const charUniqueIds = new Set();
    const charFieldIds = new Set();

    for (const e of effects) {
      opcodeSet.add(e.opcode);
      if (e.triggers) {
        for (const t of e.triggers) triggerSet.add(t);
      }

      for (const grp of [e.condition, e.effectConditions]) {
        if (!grp) continue;
        for (const br of grp) {
          for (const term of br) {
            let m;
            if ((m = term.match(/^(.+?)\s+(?:not\s+)?in\s+\w+\.UniqueState$/))) {
              charStateNames.add(m[1].trim());
            }
            if ((m = term.match(/UniqueState(?:Lv|Stacks)\(([^)]+)\)/))) {
              charStateNames.add(m[1].trim());
            }
            if ((m = term.match(/Field(?:IsUp|Started)\(([^)]+)\)/))) {
              charFieldNames.add(m[1].trim());
            }
          }
        }
      }

      const rawUid = e.params['Unique Skill ID'];
      if (rawUid !== undefined) {
        const uids = Array.isArray(rawUid) ? rawUid : [rawUid];
        for (const uid of uids) {
          charUniqueIds.add(uid);
          if (!uniqueMap.has(uid)) {
            uniqueMap.set(uid, { opcodes: new Set(), sourceKiokus: new Set(), inferredNames: new Set() });
          }
          const entry = uniqueMap.get(uid);
          entry.opcodes.add(e.opcode);
          entry.sourceKiokus.add(c.name);
        }
      }

      const rawFid = e.params['Field ID'];
      if (rawFid !== undefined) {
        const fids = Array.isArray(rawFid) ? rawFid : [rawFid];
        for (const fid of fids) {
          charFieldIds.add(fid);
          if (!fieldMap.has(fid)) {
            fieldMap.set(fid, { element: e.params.Element || null, sourceKiokus: new Set(), names: new Set() });
          }
          const fEntry = fieldMap.get(fid);
          if (!fEntry.element && e.params.Element) fEntry.element = e.params.Element;
          fEntry.sourceKiokus.add(c.name);
        }
      }
    }

    // If character references exactly one Unique Skill ID, attach inferred names
    if (charUniqueIds.size === 1) {
      const onlyUid = [...charUniqueIds][0];
      const entry = uniqueMap.get(onlyUid);
      for (const n of charStateNames) entry.inferredNames.add(n);
    }

    // If character references exactly one Field ID, attach inferred field names
    if (charFieldIds.size === 1) {
      const onlyFid = [...charFieldIds][0];
      const fEntry = fieldMap.get(onlyFid);
      for (const fn of charFieldNames) fEntry.names.add(fn);
    }
  }

  // Finalize unique states
  const uniqueStates = {};
  for (const [uid, info] of [...uniqueMap.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const override = UNIQUE_STATE_OVERRIDES[uid];
    const name = override
      ? override.name
      : info.inferredNames.size === 1
        ? [...info.inferredNames][0]
        : null;
    if (!name) {
      throw new Error(
        `Could not resolve Unique Skill ID "${uid}" (kiokus: ${[...info.sourceKiokus].join(', ')}, candidates: ${[...info.inferredNames].join(', ')}).`,
      );
    }
    uniqueStates[uid] = {
      id: uid,
      name,
      conditionAlias: override ? override.conditionAlias : null,
      kind: override ? override.kind : inferUniqueStateKind(info.opcodes),
      sourceKiokus: [...info.sourceKiokus].sort(),
    };
  }

  // Finalize fields
  const fields = {};
  for (const [fid, info] of [...fieldMap.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const name = info.names.size === 1 ? [...info.names][0] : info.element ? `${info.element} Field` : null;
    if (!name) {
      throw new Error(`Could not resolve Field ID "${fid}".`);
    }
    const element = info.element || (elementSet.has(name.replace(/ Field$/, '')) ? name.replace(/ Field$/, '') : null);
    fields[fid] = {
      id: fid,
      name,
      element,
      sourceKiokus: [...info.sourceKiokus].sort(),
    };
  }

  // Support conditions validation
  const supportConditions = [...supportCondSet].sort().map((value) => {
    const type = elementSet.has(value) ? 'element' : roleSet.has(value) ? 'role' : null;
    if (!type) {
      throw new Error(`Unknown supportCondition "${value}".`);
    }
    return { value, type };
  });

  // Cross-dataset integrity checks: portraits.json
  const usedStats = new Set();
  for (const p of portraits) {
    for (const eff of p.ability.effects) {
      usedStats.add(eff.stat);
      if (!Object.prototype.hasOwnProperty.call(STAT_TO_OPCODE_MAP, eff.stat)) {
        throw new Error(`portraits.json "${p.name}": unmapped stat "${eff.stat}".`);
      }
      if (eff.element && !elementSet.has(eff.element)) {
        throw new Error(`portraits.json "${p.name}": invalid/non-TitleCase element "${eff.element}".`);
      }
      if (eff.condition) {
        if (eff.condition.type === 'role' && !roleSet.has(eff.condition.value)) {
          throw new Error(`portraits.json "${p.name}": unknown role condition "${eff.condition.value}".`);
        }
        if (eff.condition.type === 'character' && !charNameSet.has(eff.condition.value)) {
          throw new Error(
            `portraits.json "${p.name}": unknown character condition "${eff.condition.value}".`,
          );
        }
      }
    }
  }

  // Cross-dataset integrity checks: crystals.json
  for (const ab of crystals.sharedAbilities) {
    for (const eff of ab.effects) {
      usedStats.add(eff.stat);
      if (!Object.prototype.hasOwnProperty.call(STAT_TO_OPCODE_MAP, eff.stat)) {
        throw new Error(`crystals.json shared "${ab.name}": unmapped stat "${eff.stat}".`);
      }
      if (eff.element && !elementSet.has(eff.element)) {
        throw new Error(`crystals.json shared "${ab.name}": invalid element "${eff.element}".`);
      }
    }
  }
  for (const b of crystals.boosts) {
    usedStats.add(b.effect.stat);
    if (!Object.prototype.hasOwnProperty.call(STAT_TO_OPCODE_MAP, b.effect.stat)) {
      throw new Error(`crystals.json boost "${b.name}": unmapped stat "${b.effect.stat}".`);
    }
  }

  const ailmentOpcodes = AILMENT_OPCODE_CANDIDATES.filter((op) => opcodeSet.has(op));

  const output = {
    generatedAt: new Date().toISOString(),
    sources: {
      characters: CHARS_REL,
      portraits: PORTRAITS_REL,
      crystals: CRYSTALS_REL,
    },
    counts: {
      characters: chars.length,
      portraits: portraits.length,
      sharedCrystals: crystals.sharedAbilities.length,
      crystalBoosts: crystals.boosts.length,
      elements: ELEMENT_META.length,
      roles: ROLE_ORDER.length,
      supportConditions: supportConditions.length,
      triggers: triggerSet.size,
      opcodes: opcodeSet.size,
      mappedStats: Object.keys(STAT_TO_OPCODE_MAP).length,
      fields: Object.keys(fields).length,
      uniqueStates: Object.keys(uniqueStates).length,
    },
    elements: ELEMENT_META.map((e) => ({
      ...e,
      kiokuCount: elemCounts.get(e.id),
    })),
    roles: ROLE_ORDER.map((r) => ({
      id: r,
      kiokuCount: roleCounts.get(r),
      targetingWeights: Object.fromEntries(
        [...roleWeights.get(r).entries()].sort((a, b) => Number(a[0]) - Number(b[0])),
      ),
    })),
    supportConditions,
    triggers: [...triggerSet].sort(),
    ailmentOpcodes,
    statToOpcodeMap: STAT_TO_OPCODE_MAP,
    fields,
    uniqueStates,
  };

  console.log(
    `Validated cross-dataset integrity: ${chars.length} kiokus, ${portraits.length} portraits, ${crystals.sharedAbilities.length} shared crystals, ${crystals.boosts.length} boosts.`,
  );
  console.log(
    `Master summary: ${ELEMENT_META.length} elements | ${ROLE_ORDER.length} roles | ${supportConditions.length} supportConditions | ${usedStats.size} used stats (all mapped) | ${Object.keys(fields).length} fields | ${Object.keys(uniqueStates).length} uniqueStates.`,
  );

  if (dryRun) {
    console.log('\n[DRY-RUN] Validation passed. No file was written.');
    return;
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${OUTPUT_REL}.`);
}

main();
