import type { Kioku } from './types';

export type PvpKiokuTierId = 'tier1' | 'tier2' | 'tier3' | 'tier4';

export interface PvpKiokuTierGroupMeta {
  id: PvpKiokuTierId;
  rank: number;
  label: string;
  shortLabel: string;
  ids: readonly string[];
}

export interface PvpKiokuTierInfo {
  tier: PvpKiokuTierId;
  rank: number;
  order: number;
  shortLabel: string;
}

/**
 * プレイヤーマッチ（PvP）環境における主要 40 キオクの優先度定義。
 * メインキオク選択ピッカーの既定表示・ソートおよび docs/PVP_SPEC.md の調査対象と連動する。
 */
export const PVP_KIOKU_TIER_GROUPS: readonly PvpKiokuTierGroupMeta[] = [
  {
    id: 'tier1',
    rank: 1,
    label: '★ 最強・ほぼ必須',
    shortLabel: '★必須',
    ids: [
      '10020101', // 時間停止攻撃（暁美ほむら）
      '10030101', // ティロ・フィナーレ（巴マミ）
      '10820101', // サンダー・トレント（遊佐葉月）
      '11460101', // ファイナル・フェイトブルーム（日暮ふうか）
    ],
  },
  {
    id: 'tier2',
    rank: 2,
    label: '★★ 非常に強い（攻防でよく見る）',
    shortLabel: '★頻出',
    ids: [
      '10050201', // 真夏のファイヤーアタック！（佐倉杏子）
      '10070101', // ホロウ・ウーマン（愛生まばゆ）
      '10010701', // プルウィア☆マギカ（鹿目まどか）
      '10150101', // インフィニットポセイドン（水波レナ）
      '10160201', // エヴァーグリーンブルーム（秋野かえで）
      '10020701', // キュゥべえボムによる爆破攻撃（暁美ほむら）
      '10260101', // 桜語り（天音月咲）
      '11200101', // ラ・ダンス・マカブル（コルボー）
      '11250101', // ヴァンパイアファング（呉キリカ）
      '11500101', // 螺旋帰道（八九寺真宵）
      '10050601', // 万霊調伏（佐倉杏子）
      '10240101', // 絶対自壊演舞（八雲みたま）
      '10620101', // あーしのヤバめなハート（木崎衣美里）
    ],
  },
  {
    id: 'tier3',
    rank: 3,
    label: '一部編成で起用',
    shortLabel: '起用',
    ids: [
      '10210101', // Nine Phases（アリナ・グレイ）
      '10800201', // セイクリッド・ギフト（五十鈴れん）
      '10120101', // ウルトラグレートビッグハンマー（深月フェリシア）
      '10040601', // ヴェヌスタ・ディソナンツァ（美樹さやか）
      '10980101', // 刻み込む桜の物語（万年桜のウワサ）
      '11240101', // オラクルレイ（美国織莉子）
      '11380101', // 事象の改竄（悪魔ほむら）
      '10040101', // バルダメンテ・フォルティッシモ（美樹さやか）
      '10110101', // フォルターゲフェングニス（二葉さな）
      '11150101', // ラ・リュミエール（タルト）
      '11330101', // 天翔ける語り部（浅古小糸）
      '11570101', // クォンタム・コラプス（アキナ・アビオラ・アジューニカ）
      '10860201', // キラハピ！スノードーム（綾野梨花）
    ],
  },
  {
    id: 'tier4',
    rank: 4,
    label: '非常にまれだが偶に見る',
    shortLabel: 'まれ',
    ids: [
      '10040301', // ボンナターレ・グラツィオーソ（美樹さやか）
      '10060201', // 魔法のこびとパレード（百江なぎさ）
      '10220101', // ルーチェ・スペランツァー（環うい）
      '10860101', // キラ盛りビーム（綾野梨花）
      '11550101', // オーバードライブ・インパルス（リリー・キャンディー）
      '10020301', // 黒い魔力による制圧（暁美ほむら）
      '11370101', // もう絶望する必要なんてない！（アルティメットまどか）
      '10030601', // スピエタータ・スカーリカ（巴マミ）
      '10720101', // ディスクリート・レーザー（粟根こころ）
      '10080102', // 沈黙のドッペル（環いろは）
    ],
  },
];

export const PVP_KIOKU_BY_ID: ReadonlyMap<string, PvpKiokuTierInfo> = (() => {
  const map = new Map<string, PvpKiokuTierInfo>();
  for (const group of PVP_KIOKU_TIER_GROUPS) {
    group.ids.forEach((id, order) => {
      map.set(id, {
        tier: group.id,
        rank: group.rank,
        order,
        shortLabel: group.shortLabel,
      });
    });
  }
  return map;
})();

export const PVP_KIOKU_TOTAL_COUNT = PVP_KIOKU_BY_ID.size;

export function getPvpKiokuTier(kiokuId: string): PvpKiokuTierInfo | null {
  return PVP_KIOKU_BY_ID.get(kiokuId) ?? null;
}

export function compareKiokuByPvpTier(a: Kioku, b: Kioku): number {
  const ta = PVP_KIOKU_BY_ID.get(a.id);
  const tb = PVP_KIOKU_BY_ID.get(b.id);
  const rankA = ta?.rank ?? 99;
  const rankB = tb?.rank ?? 99;
  if (rankA !== rankB) return rankA - rankB;
  if (ta && tb) return ta.order - tb.order;
  if (b.rarity !== a.rarity) return b.rarity - a.rarity;
  return Number(a.id) - Number(b.id);
}
