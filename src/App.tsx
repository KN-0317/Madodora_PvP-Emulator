import { useEffect, useRef, useState } from 'react';
import {
  normalizeHeartphialLevel,
  normalizeKiokuLevel,
  normalizeMagicLevel,
} from './core/kiokuGrowth';
import { isNativeApp } from './core/runtimeEnv';
import { getDefaultSpecialAttackLevel } from './core/specialAttackLevels';
import type {
  AscensionLevel,
  GameDatabase,
  KiokuGrowthConfig,
  PartyPreset,
  PartySlot,
  PresetsWorkspaceState,
} from './core/types';
import {
  clonePartyPreset,
  createEmptyParty,
  detectAndParseImportJson,
  serializeAllPresets,
  serializeMatchup,
  serializeParty,
} from './core/serialization';
import {
  getBoostSlotsForRarity,
  getUsedKiokuIds,
  getUsedPortraitIds,
} from './core/validation';
import { loadGameDatabase } from './data/loader';
import { shareJsonFileOnNative } from './data/nativeShare';
import {
  loadPartyFromServer,
  loadWorkspaceFromLocalStorage,
  saveMatchupToServer,
  savePartyToServer,
  saveWorkspaceToLocalStorage,
  type SavedFileFolder,
} from './data/storage';
import { HeaderBar, type ViewMode } from './components/HeaderBar';
import { PartyPanel, type PartySide } from './components/PartyPanel';
import { CombinedTurnOrderBar } from './components/CombinedTurnOrderBar';
import { BattleSimulatorView } from './components/BattleSimulatorView';
import { KiokuPickerModal } from './components/modals/KiokuPickerModal';
import { SupportPickerModal } from './components/modals/SupportPickerModal';
import { PortraitPickerModal } from './components/modals/PortraitPickerModal';
import { CrystalPickerModal } from './components/modals/CrystalPickerModal';
import { BoostPickerModal } from './components/modals/BoostPickerModal';
import { SavedPartiesModal } from './components/modals/SavedPartiesModal';
import { ScreenshotImportModal } from './components/modals/ScreenshotImportModal';

type ActiveModal =
  | null
  | { kind: 'main'; side: PartySide; slotIdx: number }
  | { kind: 'support'; side: PartySide; slotIdx: number }
  | { kind: 'portrait'; side: PartySide; slotIdx: number }
  | { kind: 'crystal'; side: PartySide; slotIdx: number }
  | { kind: 'boost'; side: PartySide; slotIdx: number; crystalIndex: number }
  | { kind: 'saved' }
  | { kind: 'screenshotImport'; initialSide: PartySide };

interface ToastState {
  kind: 'ok' | 'error';
  message: string;
}

export function App() {
  const isNative = isNativeApp();
  const [db, setDb] = useState<GameDatabase | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<PresetsWorkspaceState>(() =>
    loadWorkspaceFromLocalStorage(),
  );
  // Q6-5: Default is single-side view (ally/enemy toggle); 1-click switch to split 2-pane (10 cards)
  const [viewMode, setViewMode] = useState<ViewMode>('ally');
  const [modal, setModal] = useState<ActiveModal>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (kind: 'ok' | 'error', message: string) => {
    setToast({ kind, message });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    let active = true;
    loadGameDatabase()
      .then((loaded) => {
        if (active) setDb(loaded);
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounced autosave to localStorage
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (saveWorkspaceToLocalStorage(workspace)) {
        setLastSavedAt(new Date().toLocaleTimeString('ja-JP'));
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [workspace]);

  const getActiveParty = (state: PresetsWorkspaceState, side: PartySide): PartyPreset =>
    side === 'ally' ? state.allies[state.activeAllyIndex] : state.enemies[state.activeEnemyIndex];

  const updateActiveParty = (
    side: PartySide,
    updater: (party: PartyPreset) => PartyPreset,
  ) => {
    setWorkspace((prev) => {
      const listKey = side === 'ally' ? 'allies' : 'enemies';
      const idx = side === 'ally' ? prev.activeAllyIndex : prev.activeEnemyIndex;
      const nextList = [...prev[listKey]];
      const updated = updater(nextList[idx]);
      nextList[idx] = { ...updated, updatedAt: new Date().toISOString() };
      return { ...prev, [listKey]: nextList };
    });
  };

  const updateSlot = (
    side: PartySide,
    slotIdx: number,
    updater: (slot: PartySlot | null) => PartySlot | null,
  ) => {
    updateActiveParty(side, (party) => {
      const nextSlots = [...party.slots];
      const updated = updater(nextSlots[slotIdx]);
      nextSlots[slotIdx] = updated
        ? { ...updated, position: (slotIdx + 1) as 1 | 2 | 3 | 4 | 5 }
        : null;
      return { ...party, slots: nextSlots };
    });
  };

  const applyImportedPayload = (raw: unknown) => {
    const parsed = detectAndParseImportJson(raw);
    if (parsed.kind === 'all_presets') {
      setWorkspace(parsed.state);
      showToast('ok', '全20枠の編成を読み込みました');
      return;
    }
    if (parsed.kind === 'matchup') {
      setWorkspace((prev) => {
        const allies = [...prev.allies];
        const enemies = [...prev.enemies];
        allies[prev.activeAllyIndex] = parsed.ally;
        enemies[prev.activeEnemyIndex] = parsed.enemy;
        return { ...prev, allies, enemies };
      });
      showToast('ok', `対戦セット「${parsed.name}」を読み込みました`);
      return;
    }
    const targetSide: PartySide = viewMode === 'enemy' ? 'enemy' : 'ally';
    updateActiveParty(targetSide, () => parsed.party);
    showToast(
      'ok',
      `${targetSide === 'ally' ? '味方' : '相手'}に編成「${parsed.party.name}」を読み込みました`,
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      applyImportedPayload(JSON.parse(text));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'JSON の読込に失敗しました');
    }
  };

  const handleSavePartyServer = async (side: PartySide) => {
    const party = getActiveParty(workspace, side);
    const payload = serializeParty(party);
    try {
      const filename = await savePartyToServer(payload.name, payload);
      showToast('ok', `data/parties/${filename} に保存しました`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '保存に失敗しました');
    }
  };

  const handleSaveAllServer = async () => {
    const payload = serializeAllPresets(workspace, 'all_presets_20');
    try {
      const filename = await savePartyToServer('all_presets_20', payload);
      showToast('ok', `data/parties/${filename} に全20枠を保存しました`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '一括保存に失敗しました');
    }
  };

  const handleSaveMatchupServer = async () => {
    const ally = getActiveParty(workspace, 'ally');
    const enemy = getActiveParty(workspace, 'enemy');
    const matchup = serializeMatchup(ally, enemy);
    try {
      const filename = await saveMatchupToServer(matchup.name, matchup);
      showToast('ok', `data/matchups/${filename} に対戦セットを保存しました`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '対戦セットの保存に失敗しました');
    }
  };

  const handleLoadSampleMatchup = async () => {
    try {
      const res = await fetch('/data/samples/sample_pvp_matchup.json', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      applyImportedPayload(data);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? `サンプル読込に失敗しました (${err.message})`
          : 'サンプル読込に失敗しました',
      );
    }
  };

  const handleSharePartyNative = async (side: PartySide) => {
    const party = getActiveParty(workspace, side);
    const payload = serializeParty(party);
    try {
      const res = await shareJsonFileOnNative(
        payload,
        payload.name,
        `編成共有: ${payload.name}`,
      );
      if (!res.cancelled) {
        showToast('ok', `「${res.filename}」を共有しました`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '編成の共有に失敗しました');
    }
  };

  const handleShareMatchupNative = async () => {
    const ally = getActiveParty(workspace, 'ally');
    const enemy = getActiveParty(workspace, 'enemy');
    const matchup = serializeMatchup(ally, enemy);
    try {
      const res = await shareJsonFileOnNative(
        matchup,
        matchup.name,
        `対戦セット共有: ${matchup.name}`,
      );
      if (!res.cancelled) {
        showToast('ok', `「${res.filename}」を共有しました`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '対戦セットの共有に失敗しました');
    }
  };

  const handleShareAllNative = async () => {
    const payload = serializeAllPresets(workspace, 'all_presets_20');
    try {
      const res = await shareJsonFileOnNative(
        payload,
        'all_presets_20',
        '全20枠 編成バックアップ',
      );
      if (!res.cancelled) {
        showToast('ok', `「${res.filename}」を共有しました`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '全20枠の共有に失敗しました');
    }
  };

  const handleLoadFromServer = async (
    filename: string,
    folder: SavedFileFolder = 'parties',
  ) => {
    try {
      const data = await loadPartyFromServer(filename, folder);
      applyImportedPayload(data);
      setModal(null);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '読込に失敗しました');
    }
  };

  const handleDuplicateSlot = (side: PartySide, fromIdx: number) => {
    const party = getActiveParty(workspace, side);
    const src = party.slots[fromIdx];
    if (!src) return;
    const emptyIdx = party.slots.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      showToast('error', '空きスロットがありません');
      return;
    }
    // Copy crystals & ascension; leave kioku selection modal open so user picks a non-duplicate Kioku
    updateSlot(side, emptyIdx, () => ({
      position: (emptyIdx + 1) as 1 | 2 | 3 | 4 | 5,
      kiokuId: src.kiokuId,
      ascension: src.ascension,
      support: null,
      portraitId: null,
      crystals: src.crystals
        .filter((c) => c.type === 'shared')
        .map((c) => ({ type: c.type, id: c.id, boosts: [...c.boosts] })),
    }));
    showToast('ok', `枠#${fromIdx + 1} の凸数・汎用晶花を枠#${emptyIdx + 1} へ複製しました（重複回避のため別キオクへ変更してください）`);
  };

  const handleSwapSides = () => {
    setWorkspace((prev) => {
      const allies = [...prev.allies];
      const enemies = [...prev.enemies];
      const a = clonePartyPreset(allies[prev.activeAllyIndex]);
      const e = clonePartyPreset(enemies[prev.activeEnemyIndex]);
      allies[prev.activeAllyIndex] = e;
      enemies[prev.activeEnemyIndex] = a;
      return { ...prev, allies, enemies };
    });
    showToast('ok', '現在の味方編成と相手編成を入れ替えました');
  };

  const handleCopyToOtherSide = (fromSide: PartySide) => {
    const toSide: PartySide = fromSide === 'ally' ? 'enemy' : 'ally';
    setWorkspace((prev) => {
      const src = getActiveParty(prev, fromSide);
      const listKey = toSide === 'ally' ? 'allies' : 'enemies';
      const idx = toSide === 'ally' ? prev.activeAllyIndex : prev.activeEnemyIndex;
      const nextList = [...prev[listKey]];
      nextList[idx] = clonePartyPreset(src, src.name);
      return { ...prev, [listKey]: nextList };
    });
    showToast(
      'ok',
      `${fromSide === 'ally' ? '味方' : '相手'}編成を${toSide === 'ally' ? '味方' : '相手'}側へコピーしました`,
    );
  };

  if (loadError) {
    return (
      <div className="center-state error">
        <div>データ読込エラー</div>
        <div>{loadError}</div>
      </div>
    );
  }

  if (!db) {
    return <div className="center-state">キオク・ポートレイト・晶花データを読み込み中...</div>;
  }

  const renderPartyPanel = (side: PartySide) => (
    <PartyPanel
      db={db}
      side={side}
      isNative={isNative}
      presets={side === 'ally' ? workspace.allies : workspace.enemies}
      activeIndex={side === 'ally' ? workspace.activeAllyIndex : workspace.activeEnemyIndex}
      onSelectPreset={(index) =>
        setWorkspace((prev) =>
          side === 'ally' ? { ...prev, activeAllyIndex: index } : { ...prev, activeEnemyIndex: index },
        )
      }
      onRenameParty={(name) => updateActiveParty(side, (p) => ({ ...p, name }))}
      onSavePartyServer={() => void handleSavePartyServer(side)}
      onSaveMatchupServer={() => void handleSaveMatchupServer()}
      onSharePartyNative={() => void handleSharePartyNative(side)}
      onShareMatchupNative={() => void handleShareMatchupNative()}
      onCopyToOtherSide={() => handleCopyToOtherSide(side)}
      onOpenScreenshotImport={() => setModal({ kind: 'screenshotImport', initialSide: side })}
      onClearParty={() => updateActiveParty(side, (p) => createEmptyParty(p.name))}
      onSwapPositions={(fromIdx, toIdx) => {
        updateActiveParty(side, (party) => {
          const next = [...party.slots];
          const tmp = next[fromIdx];
          next[fromIdx] = next[toIdx];
          next[toIdx] = tmp;
          for (let i = 0; i < 5; i++) {
            if (next[i]) {
              next[i] = { ...next[i]!, position: (i + 1) as 1 | 2 | 3 | 4 | 5 };
            }
          }
          return { ...party, slots: next };
        });
      }}
      onDuplicateSlot={(slotIdx) => handleDuplicateSlot(side, slotIdx)}
      onClearSlot={(slotIdx) => updateSlot(side, slotIdx, () => null)}
      onPickMain={(slotIdx) => setModal({ kind: 'main', side, slotIdx })}
      onChangeMainGrowth={(slotIdx, patch) =>
        updateSlot(side, slotIdx, (s) => {
          if (!s) return null;
          const nextLv =
            'level' in patch ? normalizeKiokuLevel(patch.level) : s.level;
          const nextMl =
            'magicLevel' in patch ? normalizeMagicLevel(patch.magicLevel) : s.magicLevel;
          const nextHf =
            'heartphialLevel' in patch
              ? normalizeHeartphialLevel(patch.heartphialLevel)
              : s.heartphialLevel;
          const next: PartySlot = { ...s };
          if (nextLv !== undefined) next.level = nextLv;
          else delete next.level;
          if (nextMl !== undefined) next.magicLevel = nextMl;
          else delete next.magicLevel;
          if (nextHf !== undefined) next.heartphialLevel = nextHf;
          else delete next.heartphialLevel;
          return next;
        })
      }
      onChangeSpecialAttackLevel={(slotIdx, level) =>
        updateSlot(side, slotIdx, (s) => {
          if (!s) return null;
          const clamped = Math.max(1, Math.min(10, Math.round(level)));
          const defaultLv = getDefaultSpecialAttackLevel(s.kiokuId, side);
          return {
            ...s,
            specialAttackLevel: clamped === defaultLv ? undefined : clamped,
          };
        })
      }
      onPickSupport={(slotIdx) => setModal({ kind: 'support', side, slotIdx })}
      onChangeSupportGrowth={(slotIdx, patch: KiokuGrowthConfig & { ascension?: AscensionLevel }) =>
        updateSlot(side, slotIdx, (s) => {
          if (!s || !s.support) return s;
          const nextSup = { ...s.support };
          if ('level' in patch) {
            const v = normalizeKiokuLevel(patch.level);
            if (v !== undefined) nextSup.level = v;
            else delete nextSup.level;
          }
          if ('magicLevel' in patch) {
            const v = normalizeMagicLevel(patch.magicLevel);
            if (v !== undefined) nextSup.magicLevel = v;
            else delete nextSup.magicLevel;
          }
          if ('heartphialLevel' in patch) {
            const v = normalizeHeartphialLevel(patch.heartphialLevel);
            if (v !== undefined) nextSup.heartphialLevel = v;
            else delete nextSup.heartphialLevel;
          }
          if ('ascension' in patch && patch.ascension !== undefined) {
            nextSup.ascension = patch.ascension;
          }
          return { ...s, support: nextSup };
        })
      }
      onClearSupport={(slotIdx) =>
        updateSlot(side, slotIdx, (s) => (s ? { ...s, support: null } : null))
      }
      onPickPortrait={(slotIdx) => setModal({ kind: 'portrait', side, slotIdx })}
      onClearPortrait={(slotIdx) =>
        updateSlot(side, slotIdx, (s) => (s ? { ...s, portraitId: null } : null))
      }
      onOpenCrystalPicker={(slotIdx) =>
        setModal({ kind: 'crystal', side, slotIdx })
      }
      onSwitchCrystalRarity={(slotIdx, crystalIndex, rarity) => {
        updateSlot(side, slotIdx, (s) => {
          if (!s) return null;
          const target = s.crystals[crystalIndex];
          if (!target || target.type !== 'shared') return s;
          const current = db.sharedCrystalsById.get(target.id);
          if (!current) return s;
          const variant = (db.sharedCrystalsByFamily.get(current.familyId) ?? []).find(
            (v) => v.rarity === rarity,
          );
          if (!variant) return s;
          const maxBoosts = getBoostSlotsForRarity(rarity);
          const nextCrystals = [...s.crystals];
          nextCrystals[crystalIndex] = {
            type: 'shared',
            id: variant.id,
            boosts: target.boosts.slice(0, maxBoosts),
          };
          return { ...s, crystals: nextCrystals };
        });
      }}
      onRemoveCrystal={(slotIdx, crystalIndex) => {
        updateSlot(side, slotIdx, (s) => {
          if (!s) return null;
          return { ...s, crystals: s.crystals.filter((_, idx) => idx !== crystalIndex) };
        });
      }}
      onOpenBoostPicker={(slotIdx, crystalIndex) =>
        setModal({ kind: 'boost', side, slotIdx, crystalIndex })
      }
    />
  );

  // Modal helpers
  const renderModal = () => {
    if (!modal) return null;
    if (modal.kind === 'saved') {
      return (
        <SavedPartiesModal
          onLoadFile={handleLoadFromServer}
          onClose={() => setModal(null)}
        />
      );
    }

    if (modal.kind === 'screenshotImport') {
      return (
        <ScreenshotImportModal
          db={db}
          initialSide={modal.initialSide}
          allyParty={getActiveParty(workspace, 'ally')}
          enemyParty={getActiveParty(workspace, 'enemy')}
          onApply={(side, nextSlots, optionalName) => {
            updateActiveParty(side, (party) => ({
              ...party,
              name: optionalName ?? party.name,
              slots: nextSlots,
            }));
            const count = nextSlots.filter(Boolean).length;
            showToast(
              'ok',
              `${side === 'ally' ? '味方' : '相手'}編成へスクショ結果を反映しました（${count}/5 枠）`,
            );
          }}
          onClose={() => setModal(null)}
        />
      );
    }

    const party = getActiveParty(workspace, modal.side);
    const slot = party.slots[modal.slotIdx];

    if (modal.kind === 'main') {
      const usedIds = getUsedKiokuIds(party, {
        position: modal.slotIdx + 1,
        role: 'main',
      });
      return (
        <KiokuPickerModal
          db={db}
          title={`メインキオク選択（${modal.side === 'ally' ? '味方' : '相手'} 枠#${modal.slotIdx + 1}）`}
          usedIds={usedIds}
          currentId={slot?.kiokuId}
          onSelect={(kioku) => {
            updateSlot(modal.side, modal.slotIdx, (prev) => {
              if (!prev) {
                return {
                  position: (modal.slotIdx + 1) as 1 | 2 | 3 | 4 | 5,
                  kiokuId: kioku.id,
                  ascension: 5,
                  support: null,
                  portraitId: null,
                  crystals: [],
                };
              }
              // When changing main Kioku, drop previous character's unique EX crystal, ult level override, and growth settings
              const sameKioku = prev.kiokuId === kioku.id;
              const nextCrystals = sameKioku
                ? prev.crystals
                : prev.crystals.filter((c) => c.type !== 'unique');
              const nextSlot: PartySlot = {
                ...prev,
                kiokuId: kioku.id,
                specialAttackLevel: sameKioku ? prev.specialAttackLevel : undefined,
                crystals: nextCrystals,
              };
              if (!sameKioku) {
                delete nextSlot.level;
                delete nextSlot.magicLevel;
                delete nextSlot.heartphialLevel;
              }
              return nextSlot;
            });
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      );
    }

    if (!slot) return null;
    const mainKioku = db.charactersById.get(slot.kiokuId);
    if (!mainKioku) return null;

    if (modal.kind === 'support') {
      const usedIds = getUsedKiokuIds(party, {
        position: slot.position,
        role: 'support',
      });
      return (
        <SupportPickerModal
          db={db}
          mainKioku={mainKioku}
          usedIds={usedIds}
          currentSupportId={slot.support?.kiokuId ?? null}
          onSelect={(support) => {
            updateSlot(modal.side, modal.slotIdx, (prev) =>
              prev ? { ...prev, support: support ? { kiokuId: support.id, ascension: 5 } : null } : null,
            );
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      );
    }

    if (modal.kind === 'portrait') {
      const usedIds = getUsedPortraitIds(party, slot.position);
      return (
        <PortraitPickerModal
          db={db}
          mainKioku={mainKioku}
          usedIds={usedIds}
          currentPortraitId={slot.portraitId}
          onSelect={(portrait) => {
            updateSlot(modal.side, modal.slotIdx, (prev) =>
              prev ? { ...prev, portraitId: portrait ? portrait.id : null } : null,
            );
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      );
    }

    if (modal.kind === 'crystal') {
      return (
        <CrystalPickerModal
          db={db}
          mainKioku={mainKioku}
          initialCrystals={slot.crystals}
          onConfirm={(nextCrystals) => {
            updateSlot(modal.side, modal.slotIdx, (prev) =>
              prev ? { ...prev, crystals: nextCrystals } : null,
            );
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      );
    }

    if (modal.kind === 'boost') {
      const crystal = slot.crystals[modal.crystalIndex];
      if (!crystal) return null;
      const crystalLabel =
        crystal.type === 'unique'
          ? mainKioku.skills.uniqueCrystalis?.japaneseName ?? '固有EX'
          : db.sharedCrystalsById.get(crystal.id)?.japaneseName ?? crystal.id;
      return (
        <BoostPickerModal
          db={db}
          crystal={crystal}
          crystalLabel={crystalLabel}
          onConfirm={(nextBoosts) => {
            updateSlot(modal.side, modal.slotIdx, (prev) => {
              if (!prev) return null;
              const nextCrystals = [...prev.crystals];
              const target = nextCrystals[modal.crystalIndex];
              if (!target) return prev;
              nextCrystals[modal.crystalIndex] = { ...target, boosts: nextBoosts };
              return { ...prev, crystals: nextCrystals };
            });
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      );
    }

    return null;
  };

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => void handleFileChange(e)}
      />

      <HeaderBar
        viewMode={viewMode}
        isNative={isNative}
        onChangeViewMode={setViewMode}
        onSwapSides={handleSwapSides}
        onSaveAllToServer={() => void handleSaveAllServer()}
        onTriggerImport={() => fileInputRef.current?.click()}
        onOpenSavedList={() => setModal({ kind: 'saved' })}
        onLoadSampleMatchup={() => void handleLoadSampleMatchup()}
        onShareAllNative={() => void handleShareAllNative()}
        onOpenScreenshotImport={() =>
          setModal({
            kind: 'screenshotImport',
            initialSide: viewMode === 'ally' ? 'ally' : 'enemy',
          })
        }
        lastSavedAt={lastSavedAt}
      />

      <main className="workspace-main">
        {viewMode === 'simulate' ? (
          <BattleSimulatorView
            db={db}
            isNative={isNative}
            allyPresets={workspace.allies}
            enemyPresets={workspace.enemies}
            activeAllyIndex={workspace.activeAllyIndex}
            activeEnemyIndex={workspace.activeEnemyIndex}
            onSelectAllyPreset={(index) =>
              setWorkspace((prev) => ({ ...prev, activeAllyIndex: index }))
            }
            onSelectEnemyPreset={(index) =>
              setWorkspace((prev) => ({ ...prev, activeEnemyIndex: index }))
            }
            onChangeSpecialAttackLevel={(side, slotIdx, level) =>
              updateSlot(side, slotIdx, (s) => {
                if (!s) return null;
                const clamped = Math.max(1, Math.min(10, Math.round(level)));
                const defaultLv = getDefaultSpecialAttackLevel(s.kiokuId, side);
                return {
                  ...s,
                  specialAttackLevel: clamped === defaultLv ? undefined : clamped,
                };
              })
            }
            onBackToEditor={(side) => setViewMode(side)}
            onShowToast={showToast}
          />
        ) : (
          <>
            <div className={`workspace-grid ${viewMode === 'split' ? 'split-view' : ''}`}>
              {(viewMode === 'ally' || viewMode === 'split') && renderPartyPanel('ally')}
              {(viewMode === 'enemy' || viewMode === 'split') && renderPartyPanel('enemy')}
            </div>
            <CombinedTurnOrderBar
              db={db}
              allyParty={getActiveParty(workspace, 'ally')}
              enemyParty={getActiveParty(workspace, 'enemy')}
            />
          </>
        )}
      </main>

      {renderModal()}

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default App;
