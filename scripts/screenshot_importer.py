"""まどドラ 編成画面・パーティ詳細画面 スクショ解析 ＆ ゲーム直接撮影エンジン.

起動モード:
  1. CLI 検証モード:
       python scripts/screenshot_importer.py --analyze <img1> [img2 ...]
  2. 永続ワーカーモード (Vite API 連携):
       python scripts/screenshot_importer.py --worker
       stdin  から 1 行 1 JSON リクエストを読み込み
       stdout へ   1 行 1 JSON レスポンスを返す（ログは stderr のみ）
"""

from __future__ import annotations

import argparse
import base64
import ctypes
from ctypes import wintypes
import io
import json
import os
import re
import sys
import traceback
import unicodedata
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageGrab

try:
    from rapidfuzz import fuzz as rf_fuzz
except ImportError:
    rf_fuzz = None

try:
    import mss
except ImportError:
    mss = None

try:
    import win32con
    import win32gui
    import win32process
except ImportError:
    win32con = None
    win32gui = None
    win32process = None

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import screen_ai_ocr  # noqa: E402

REF_W = 1440
REF_H = 1080
TARGET_GAME_EXE = "MadokaExedra.exe"
MIN_WINDOW_CLIENT_W = 640
MIN_WINDOW_CLIENT_H = 480

# 頻出 CJK 異体字 / OCR 誤認文字の正規化マップ
_CJK_NORM_TABLE = str.maketrans(
    {
        "擊": "撃",
        "攻": "攻",
        "劍": "剣",
        "黑": "黒",
        "氣": "気",
        "櫻": "桜",
        "圓": "円",
        "邊": "辺",
        "邊": "辺",
        "龍": "竜",
        "眞": "真",
        "國": "国",
        "體": "体",
        "萬": "万",
        "與": "与",
        "實": "実",
        "覺": "覚",
        "轉": "転",
        "點": "点",
        "戰": "戦",
        "雙": "双",
        "壓": "圧",
        "變": "変",
        "碎": "砕",
        "絕": "絶",
        "繪": "絵",
        "聲": "声",
        "關": "関",
        "鐵": "鉄",
        "斷": "断",
        "盡": "尽",
        "靜": "静",
        "驅": "駆",
        "魔": "魔",
        "玲": "玲",
        "・": "・",
        "･": "・",
        "‧": "・",
        "−": "-",
        "ー": "ー",
        "―": "ー",
    }
)

_EQUIP_COND_MAP = {
    "バッファー": "Buffer",
    "ブレイカー": "Breaker",
    "アタッカー": "Attacker",
    "デバッファー": "Debuffer",
    "ディフェンダー": "Defender",
    "ヒーラー": "Healer",
    "火属性": "Flame",
    "水属性": "Aqua",
    "木属性": "Forest",
    "光属性": "Light",
    "闇属性": "Dark",
    "無属性": "Void",
}

_NUM_RE = re.compile(r"\d+(?:\.\d+)?")
_PORTRAIT_PLUS_RE = re.compile(r"\s*[+＋]\s*\d+\s*$")
_EQUIP_HEADER_RE = re.compile(r"[【\[](.+?)に装備時[】\]]")
_LV_RE = re.compile(r"Lv\.?\s*\d+", re.IGNORECASE)


def log_err(msg: str) -> None:
    try:
        sys.stderr.write(f"[screenshot_importer] {msg}\n")
        sys.stderr.flush()
    except Exception:
        pass


def normalize_text(text: str) -> str:
    if not text:
        return ""
    s = unicodedata.normalize("NFKC", str(text))
    s = s.translate(_CJK_NORM_TABLE)
    s = re.sub(r"\s+", "", s)
    s = re.sub(r"[!！?？:：;；.,、。'\"`~^＿_]", "", s)
    return s.lower()


def text_similarity(a: str, b: str) -> float:
    na = normalize_text(a)
    nb = normalize_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if rf_fuzz is not None:
        return float(rf_fuzz.ratio(na, nb)) / 100.0
    # フォールバック（difflib）
    import difflib

    return float(difflib.SequenceMatcher(None, na, nb).ratio())


def extract_number_tokens(text: str) -> set[str]:
    if not text:
        return set()
    s = unicodedata.normalize("NFKC", str(text))
    tokens: set[str] = set()
    for m in _NUM_RE.findall(s):
        try:
            f = float(m)
            if f.is_integer():
                tokens.add(str(int(f)))
            else:
                tokens.add(f"{f:g}")
        except ValueError:
            tokens.add(m)
    return tokens


def pil_to_bgr(pil_img: Image.Image) -> np.ndarray:
    rgb = pil_img.convert("RGB")
    return cv2.cvtColor(np.asarray(rgb, dtype=np.uint8), cv2.COLOR_RGB2BGR)


def bgr_to_pil(bgr: np.ndarray) -> Image.Image:
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    return Image.fromarray(rgb)


def make_preview_data_url(pil_img: Image.Image, max_width: int = 480) -> str:
    rgb = pil_img.convert("RGB")
    w, h = rgb.size
    if w > max_width:
        nh = max(1, int(round(h * (max_width / float(w)))))
        rgb = rgb.resize((max_width, nh), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    rgb.save(buf, format="JPEG", quality=82)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def normalize_screenshot_frame(bgr: np.ndarray) -> tuple[np.ndarray, list[str]]:
    """4:3 基準の 1440x1080 へ正規化する。非 4:3 の場合は中央クロップ＋警告."""
    h, w = bgr.shape[:2]
    warnings: list[str] = []
    if w <= 0 or h <= 0:
        raise ValueError("空の画像です。")

    aspect = float(w) / float(h)
    if 1.25 <= aspect <= 1.45:
        if w == REF_W and h == REF_H:
            return bgr, warnings
        interp = cv2.INTER_AREA if (w >= REF_W and h >= REF_H) else cv2.INTER_CUBIC
        return cv2.resize(bgr, (REF_W, REF_H), interpolation=interp), warnings

    # 非 4:3（16:9 等）の場合は高さ 1080 基準で中央 1440 を切り出す
    warnings.append(
        f"アスペクト比が 4:3 以外 ({w}x{h}) のため、中央 4:3 領域で解析を試みました。"
    )
    scale = float(REF_H) / float(h)
    new_w = max(1, int(round(w * scale)))
    interp = cv2.INTER_AREA if h >= REF_H else cv2.INTER_CUBIC
    resized = cv2.resize(bgr, (new_w, REF_H), interpolation=interp)
    if new_w >= REF_W:
        x0 = (new_w - REF_W) // 2
        return resized[:, x0 : x0 + REF_W], warnings
    # 極端に縦長ならそのままリサイズして試行
    return cv2.resize(bgr, (REF_W, REF_H), interpolation=cv2.INTER_CUBIC), warnings


class MasterIndex:
    """起動時に一度だけロードするキオク・ポートレイト辞書および画像テンプレート."""

    def __init__(self, repo_root: str = REPO_ROOT):
        self.repo_root = repo_root
        self.characters: list[dict[str, Any]] = []
        self.char_by_id: dict[str, dict[str, Any]] = {}
        self.char_templates: list[tuple[str, np.ndarray]] = []

        self.portraits: list[dict[str, Any]] = []
        self.portrait_by_id: dict[str, dict[str, Any]] = {}
        self.portrait_templates: list[tuple[str, np.ndarray]] = []

        self._load_characters()
        self._load_portraits()

    def _load_characters(self) -> None:
        path = os.path.join(self.repo_root, "data", "characters", "characters.json")
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        items = raw["characters"] if isinstance(raw, dict) else raw
        img_dir = os.path.join(self.repo_root, "data", "characters", "images")

        for c in items:
            skills = c.get("skills") or {}
            sa = skills.get("supportAbility") or {}
            sa_desc = str(sa.get("description") or "")
            sa_nums = extract_number_tokens(sa_desc)
            for eff in (sa.get("logic") or {}).get("effects") or []:
                amt = (eff.get("params") or {}).get("Amount")
                if amt is not None:
                    sa_nums |= extract_number_tokens(str(amt))

            entry = {
                "id": str(c["id"]),
                "characterId": str(c.get("characterId") or ""),
                "japaneseName": str(c.get("japaneseName") or c.get("name") or ""),
                "name": str(c.get("name") or ""),
                "characterJapaneseName": str(c.get("characterJapaneseName") or c.get("character") or ""),
                "element": str(c.get("element") or ""),
                "role": str(c.get("role") or ""),
                "hasUniqueCrystalis": skills.get("uniqueCrystalis") is not None,
                "supportAbilityName": str(sa.get("japaneseName") or ""),
                "supportCondition": str(sa.get("supportCondition") or ""),
                "supportNumbers": sa_nums,
                "imageFilename": str((c.get("image") or {}).get("filename") or ""),
            }
            self.characters.append(entry)
            self.char_by_id[entry["id"]] = entry

            img_path = os.path.join(img_dir, entry["imageFilename"])
            if entry["imageFilename"] and os.path.isfile(img_path):
                im = cv2.imread(img_path)
                if im is not None:
                    small = cv2.resize(im, (150, 92), interpolation=cv2.INTER_AREA)
                    self.char_templates.append((entry["id"], small))

    def _load_portraits(self) -> None:
        path = os.path.join(self.repo_root, "data", "portraits", "portraits.json")
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        items = raw["portraits"] if isinstance(raw, dict) else raw
        img_base = os.path.join(self.repo_root, "data", "portraits")
        img_dir = os.path.join(img_base, "images")

        for p in items:
            img_info = p.get("image") or {}
            fname = str(img_info.get("filename") or "")
            local_rel = str(img_info.get("localPath") or "")
            entry = {
                "id": str(p["id"]),
                "japaneseName": str(p.get("japaneseName") or p.get("name") or ""),
                "name": str(p.get("name") or ""),
                "imageFilename": fname,
            }
            self.portraits.append(entry)
            self.portrait_by_id[entry["id"]] = entry

            candidates = [
                os.path.join(img_base, local_rel) if local_rel else "",
                os.path.join(img_dir, fname) if fname else "",
            ]
            img_path = next((cp for cp in candidates if cp and os.path.isfile(cp)), "")
            if img_path:
                im = cv2.imread(img_path)
                if im is not None:
                    sm = cv2.resize(im, (64, 36), interpolation=cv2.INTER_AREA).astype(np.float32)
                    sm = (sm - float(sm.mean())) / (float(sm.std()) + 1e-6)
                    self.portrait_templates.append((entry["id"], sm))


def _line_cx(ln: dict[str, Any]) -> float:
    return float(ln.get("x", 0)) + float(ln.get("width", 0)) * 0.5


def _line_cy(ln: dict[str, Any]) -> float:
    return float(ln.get("y", 0)) + float(ln.get("height", 0)) * 0.5


def _lines_in_box(
    lines: list[dict[str, Any]],
    x1: float,
    y1: float,
    x2: float,
    y2: float,
) -> list[dict[str, Any]]:
    out = []
    for ln in lines:
        cx = _line_cx(ln)
        cy = _line_cy(ln)
        if x1 <= cx <= x2 and y1 <= cy <= y2:
            out.append(ln)
    out.sort(key=lambda item: (float(item.get("y", 0)), float(item.get("x", 0))))
    return out


def detect_screen_type(lines: list[dict[str, Any]]) -> tuple[str, str | None, str]:
    """(screenType, activeTab, suggestedSide) を判定."""
    top_left = " ".join(ln["text"] for ln in _lines_in_box(lines, 0, 0, 260, 80))
    top_bar = " ".join(ln["text"] for ln in _lines_in_box(lines, 200, 0, 1440, 85))
    bottom_bar = " ".join(ln["text"] for ln in _lines_in_box(lines, 0, 920, 1440, 1080))
    right_headers = " ".join(ln["text"] for ln in _lines_in_box(lines, 700, 80, 1100, 320))
    lv_mid_count = sum(
        1 for ln in _lines_in_box(lines, 0, 465, 1440, 525) if _LV_RE.search(ln.get("text", ""))
    )

    if "パーティ詳細" in top_left and (
        "party" in bottom_bar.lower()
        or "ポートレイト" in right_headers
        or "サポートキオク" in right_headers
    ):
        left_pane = " ".join(ln["text"] for ln in _lines_in_box(lines, 0, 280, 340, 900))
        if "アビリティスロット" in left_pane:
            return "party_detail", "crystal", "enemy"
        if "ステータス" in left_pane or "限界突破" in left_pane:
            # '+' ボタンや Lv.150/153(Lv.153) があれば自編成（味方）
            plus_lines = [
                ln
                for ln in _lines_in_box(lines, 250, 280, 690, 445)
                if "+" in str(ln.get("text", ""))
            ]
            lv_lines = [
                ln
                for ln in _lines_in_box(lines, 40, 280, 420, 340)
                if "Lv." in str(ln.get("text", ""))
            ]
            has_self_lv_paren = any("(" in str(ln.get("text", "")) or "（" in str(ln.get("text", "")) for ln in lv_lines)
            suggested = "ally" if (len(plus_lines) > 0 or has_self_lv_paren) else "enemy"
            return "party_detail", "detail", suggested
        return "party_detail", "skill", "enemy"

    if "編成" in top_left and (
        "対戦パーティ" in top_bar or "編成メニュー" in top_bar or lv_mid_count >= 2
    ):
        return "party_overview", None, "ally"

    return "unknown", None, "ally"


def match_main_kioku(
    master: MasterIndex, kioku_name: str, char_name: str
) -> tuple[list[dict[str, Any]], float, bool]:
    scored: list[tuple[float, dict[str, Any]]] = []
    has_char = bool(normalize_text(char_name))
    has_kioku = bool(normalize_text(kioku_name))
    for c in master.characters:
        k_sim = text_similarity(kioku_name, c["japaneseName"]) if has_kioku else 0.0
        c_sim = text_similarity(char_name, c["characterJapaneseName"]) if has_char else 0.0
        if has_kioku and has_char:
            score = 0.75 * k_sim + 0.25 * c_sim
        elif has_kioku:
            score = k_sim
        else:
            score = c_sim
        scored.append((score, c))
    scored.sort(key=lambda x: x[0], reverse=True)
    top3 = [
        {
            "id": c["id"],
            "label": f"{c['japaneseName']}（{c['characterJapaneseName']}）",
            "score": round(s, 4),
        }
        for s, c in scored[:3]
    ]
    top1 = scored[0][0] if scored else 0.0
    margin = (scored[0][0] - scored[1][0]) if len(scored) >= 2 else top1
    needs_review = top1 < 0.78 or margin < 0.06
    return top3, round(top1, 4), needs_review


def match_portrait_image(
    master: MasterIndex, crop_bgr: np.ndarray, angles: tuple[float, ...] = (0.0,)
) -> list[tuple[float, str]]:
    if crop_bgr.size == 0:
        return []
    h, w = crop_bgr.shape[:2]
    best_by_id: dict[str, float] = {}
    for ang in angles:
        if ang != 0.0:
            mat = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), ang, 1.0)
            work = cv2.warpAffine(crop_bgr, mat, (w, h), borderMode=cv2.BORDER_REPLICATE)
        else:
            work = crop_bgr
        q = cv2.resize(work, (64, 36), interpolation=cv2.INTER_AREA).astype(np.float32)
        std = float(q.std())
        if std < 1e-4:
            continue
        q = (q - float(q.mean())) / std
        for pid, tmpl in master.portrait_templates:
            s = float(np.mean(q * tmpl))
            if pid not in best_by_id or s > best_by_id[pid]:
                best_by_id[pid] = s
    ranked = sorted(((s, pid) for pid, s in best_by_id.items()), reverse=True)
    return ranked


def match_support_image(
    master: MasterIndex, crop_bgr: np.ndarray, sizes: tuple[int, ...] = (26, 32, 38, 46, 54)
) -> dict[str, float]:
    scores: dict[str, float] = {}
    if crop_bgr.size == 0:
        return scores
    resized_templates = [
        cv2.resize(crop_bgr, (sz, sz), interpolation=cv2.INTER_AREA) for sz in sizes
    ]
    for cid, cim in master.char_templates:
        best = -1.0
        for t in resized_templates:
            res = cv2.matchTemplate(cim, t, cv2.TM_CCOEFF_NORMED)
            v = float(res.max())
            if v > best:
                best = v
        scores[cid] = best
    return scores


def is_support_cond_matched(main_char: dict[str, Any] | None, cond: str) -> bool:
    if not main_char or not cond:
        return False
    return cond == main_char.get("role") or cond == main_char.get("element")


def is_crop_empty_like(crop_bgr: np.ndarray, std_threshold: float = 10.0) -> bool:
    if crop_bgr.size == 0:
        return True
    gray = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2GRAY)
    return float(gray.std()) < std_threshold


def classify_overview_crystal_slot(
    patch_bgr: np.ndarray, main_char: dict[str, Any] | None
) -> str:
    """編成画面の晶花アイコン(28x28)から 'ex' | 'generic' | 'empty' を判定."""
    if patch_bgr.shape[0] < 20 or patch_bgr.shape[1] < 20:
        return "empty"
    hsv = cv2.cvtColor(patch_bgr, cv2.COLOR_BGR2HSV)
    # 中央 20x20 領域（外側枠のノイズを除去）
    cy1, cx1 = (hsv.shape[0] - 20) // 2, (hsv.shape[1] - 20) // 2
    c = hsv[cy1 : cy1 + 20, cx1 : cx1 + 20]

    h_ch, s_ch, v_ch = c[:, :, 0], c[:, :, 1], c[:, :, 2]
    gold = float(np.mean((h_ch >= 12) & (h_ch <= 35) & (s_ch > 80) & (v_ch > 120)))
    blue_mask = (h_ch >= 85) & (h_ch <= 135) & (s_ch > 40) & (v_ch > 120)
    blue = float(np.mean(blue_mask))
    bright = float(np.mean(v_ch > 160))

    if bright < 0.15 and gold < 0.10 and blue < 0.10:
        return "empty"

    if blue >= 0.15 and gold < 0.10:
        top_blue = float(np.mean(blue_mask[:10, :]))
        bottom_blue = float(np.mean(blue_mask[10:, :]))
        blue_s = float(np.mean(s_ch[blue_mask])) if np.any(blue_mask) else 0.0
        # ランクB（濃い青・上窄みの三角形△）と EX（水色寄り・上下対称6弁花）を分離
        if blue_s >= 115.0 and bottom_blue > top_blue * 1.25:
            return "generic"
        if main_char is not None and main_char.get("hasUniqueCrystalis"):
            return "ex"
        return "generic"

    return "generic"


def detect_detail_focused_slot(bgr: np.ndarray) -> tuple[int, list[int]]:
    """パーティ詳細画面の下部 party バーからフォーカス中のスロット番号 (1..5) を返す."""
    band = bgr[940:1030, 320:1150]
    gray = cv2.cvtColor(band, cv2.COLOR_BGR2GRAY)

    # 各枠の明瞭な白枠線セグメント幅を取得
    top_border = np.max(gray[0:20, :], axis=0)
    bot_border = np.max(gray[65:88, :], axis=0)
    active = (top_border > 180) | (bot_border > 180)
    segs: list[tuple[int, int, int]] = []
    in_seg = False
    start = 0
    for i, val in enumerate(active):
        if val and not in_seg:
            in_seg = True
            start = i
        elif not val and in_seg:
            in_seg = False
            if i - start > 30:
                segs.append((start + 320, i + 320, i - start))
    if in_seg and len(active) - start > 30:
        segs.append((start + 320, len(active) + 320, len(active) - start))

    slot_centers = [420 + i * 150 for i in range(5)]
    slot_widths = [0, 0, 0, 0, 0]
    for x1, x2, width in segs:
        mid = (x1 + x2) * 0.5
        idx = min(range(5), key=lambda k: abs(slot_centers[k] - mid))
        if width > slot_widths[idx]:
            slot_widths[idx] = width

    if max(slot_widths) >= 115:
        return int(np.argmax(slot_widths)) + 1, slot_widths

    # フォールバック: 拡張領域 [cx-68..cx-50], [cx+50..cx+68] の明度平均
    ext_scores = []
    for cx in slot_centers:
        rx = cx - 320
        left_patch = gray[10:75, max(0, rx - 68) : max(1, rx - 50)]
        right_patch = gray[10:75, min(gray.shape[1] - 1, rx + 50) : min(gray.shape[1], rx + 68)]
        score = float(np.mean(left_patch)) + float(np.mean(right_patch))
        ext_scores.append(score)
    return int(np.argmax(ext_scores)) + 1, slot_widths


def parse_party_overview(
    master: MasterIndex, bgr: np.ndarray, lines: list[dict[str, Any]], warnings: list[str]
) -> dict[str, Any]:
    # 編成名
    name_lines = _lines_in_box(lines, 620, 15, 1020, 62)
    party_name = "".join(str(ln.get("text", "")).strip() for ln in name_lines).strip()

    slots: list[dict[str, Any] | None] = []
    for i in range(5):
        cx = 185 + i * 267
        x1, x2 = max(0, cx - 125), min(REF_W, cx + 125)
        name_area = _lines_in_box(lines, x1, 520, x2, 592)
        lv_area = _lines_in_box(lines, x1, 465, x2, 522)
        has_lv = any(_LV_RE.search(str(ln.get("text", ""))) for ln in lv_area)
        if not name_area and not has_lv:
            slots.append(None)
            continue

        slot_warnings: list[str] = []
        # キオク名 (y=525..556) / キャラ名 (y=556..588)
        k_lines = _lines_in_box(lines, x1, 524, x2, 556)
        c_lines = _lines_in_box(lines, x1, 556, x2, 590)
        kioku_name = "".join(str(ln.get("text", "")).strip() for ln in k_lines).strip()
        char_name = "".join(str(ln.get("text", "")).strip() for ln in c_lines).strip()

        main_cands, main_conf, main_review = match_main_kioku(master, kioku_name, char_name)
        main_id = main_cands[0]["id"] if main_cands else None
        main_char = master.char_by_id.get(main_id) if main_id else None
        if main_review:
            slot_warnings.append(f"メインキオク名の信頼度が低めです（OCR: {kioku_name}/{char_name}）")

        # ポートレイト画像照合
        port_crop = bgr[639:702, max(0, cx - 55) : min(REF_W, cx + 55)]
        if is_crop_empty_like(port_crop, std_threshold=12.0):
            port_id = None
            port_cands: list[dict[str, Any]] = []
            port_conf = 1.0
            port_review = False
        else:
            ranked_p = match_portrait_image(master, port_crop)
            port_cands = [
                {
                    "id": pid,
                    "label": master.portrait_by_id[pid]["japaneseName"],
                    "score": round(s, 4),
                }
                for s, pid in ranked_p[:3]
            ]
            port_id = port_cands[0]["id"] if port_cands else None
            port_conf = round(ranked_p[0][0], 4) if ranked_p else 0.0
            margin = (ranked_p[0][0] - ranked_p[1][0]) if len(ranked_p) >= 2 else port_conf
            port_review = port_conf < 0.45 or margin < 0.08
            if port_review:
                slot_warnings.append("ポートレイトの判別に注意が必要です（候補を確認してください）")

        # サポート丸アイコン画像照合
        sup_crop = bgr[750:794, max(0, cx - 22) : min(REF_W, cx + 22)]
        if is_crop_empty_like(sup_crop, std_threshold=10.0):
            sup_id = None
            sup_cands: list[dict[str, Any]] = []
            sup_conf = 1.0
            sup_review = False
        else:
            img_scores = match_support_image(master, sup_crop)
            scored_s: list[tuple[float, float, dict[str, Any]]] = []
            for c in master.characters:
                if main_char and c["characterId"] == main_char["characterId"]:
                    continue
                raw_s = img_scores.get(c["id"], -1.0)
                bonus = 0.03 if is_support_cond_matched(main_char, c["supportCondition"]) else 0.0
                scored_s.append((raw_s + bonus, raw_s, c))
            scored_s.sort(key=lambda x: x[0], reverse=True)
            sup_cands = [
                {
                    "id": c["id"],
                    "label": f"{c['japaneseName']}（{c['characterJapaneseName']}）[{c['supportAbilityName']}]",
                    "score": round(raw_s, 4),
                }
                for _, raw_s, c in scored_s[:3]
            ]
            sup_id = sup_cands[0]["id"] if sup_cands else None
            sup_conf = round(scored_s[0][1], 4) if scored_s else 0.0
            margin = (scored_s[0][0] - scored_s[1][0]) if len(scored_s) >= 2 else sup_conf
            sup_review = sup_conf < 0.62 or margin < 0.06
            if sup_review:
                slot_warnings.append("サポートアイコンの信頼度が低めです（候補を確認してください）")

        # 晶花アイコン 3 枠（EX / 汎用 / 空）
        crystal_slots = []
        for dx in (16, 54, 92):
            px = cx + dx
            patch = bgr[485:513, max(0, px - 14) : min(REF_W, px + 14)]
            crystal_slots.append(classify_overview_crystal_slot(patch, main_char))

        slots.append(
            {
                "position": i + 1,
                "mainKiokuId": main_id,
                "mainCandidates": main_cands,
                "mainConfidence": main_conf,
                "mainNeedsReview": main_review,
                "portraitId": port_id,
                "portraitCandidates": port_cands,
                "portraitConfidence": port_conf,
                "portraitNeedsReview": port_review,
                "supportKiokuId": sup_id,
                "supportCandidates": sup_cands,
                "supportConfidence": sup_conf,
                "supportNeedsReview": sup_review,
                "crystalSlots": crystal_slots,
                "warnings": slot_warnings,
            }
        )

    return {
        "screenType": "party_overview",
        "suggestedSide": "ally",
        "activeTab": None,
        "partyName": party_name or None,
        "slots": slots,
        "warnings": warnings,
    }


def parse_party_detail(
    master: MasterIndex,
    bgr: np.ndarray,
    lines: list[dict[str, Any]],
    active_tab: str,
    suggested_side: str,
    warnings: list[str],
) -> dict[str, Any]:
    position, _widths = detect_detail_focused_slot(bgr)
    slot_warnings: list[str] = []

    if active_tab == "crystal":
        slot_warnings.append(
            "能力晶花タブを検出しました（メイン・ポトレ・サポを取り込み済み。実晶花・ブーストの自動読取は Step 2 対応予定）"
        )

    # メインキオク (x=20..450, y=145..225)
    main_lines = _lines_in_box(lines, 16, 145, 480, 226)
    kioku_name = str(main_lines[0]["text"]).strip() if len(main_lines) >= 1 else ""
    char_name = str(main_lines[1]["text"]).strip() if len(main_lines) >= 2 else ""
    main_cands, main_conf, main_review = match_main_kioku(master, kioku_name, char_name)
    main_id = main_cands[0]["id"] if main_cands else None
    main_char = master.char_by_id.get(main_id) if main_id else None
    if main_review:
        slot_warnings.append(f"メインキオク名の信頼度が低めです（OCR: {kioku_name}/{char_name}）")

    # ポートレイト（テキスト主＋画像補助）
    p_name_lines = _lines_in_box(lines, 880, 134, 1380, 180)
    raw_p_name = "".join(str(ln.get("text", "")).strip() for ln in p_name_lines).strip()
    clean_p_name = _PORTRAIT_PLUS_RE.sub("", raw_p_name).strip()

    p_crop = bgr[148:212, 770:878]
    p_img_ranked = match_portrait_image(master, p_crop, angles=(-6.0, -3.0, 0.0, 3.0))
    p_img_scores = {pid: s for s, pid in p_img_ranked}

    if not clean_p_name and is_crop_empty_like(p_crop, std_threshold=12.0):
        port_id = None
        port_cands: list[dict[str, Any]] = []
        port_conf = 1.0
        port_review = False
    else:
        scored_p: list[tuple[float, float, dict[str, Any]]] = []
        for p in master.portraits:
            t_sim = text_similarity(clean_p_name, p["japaneseName"]) if clean_p_name else 0.0
            i_sim = max(0.0, p_img_scores.get(p["id"], 0.0))
            if t_sim >= 0.85:
                comb = 0.85 * t_sim + 0.15 * i_sim
            elif clean_p_name:
                comb = 0.65 * t_sim + 0.35 * i_sim
            else:
                comb = i_sim
            scored_p.append((comb, t_sim if clean_p_name else i_sim, p))
        scored_p.sort(key=lambda x: x[0], reverse=True)
        port_cands = [
            {
                "id": p["id"],
                "label": p["japaneseName"],
                "score": round(comb, 4),
            }
            for comb, _, p in scored_p[:3]
        ]
        port_id = port_cands[0]["id"] if port_cands else None
        port_conf = round(scored_p[0][0], 4) if scored_p else 0.0
        margin = (scored_p[0][0] - scored_p[1][0]) if len(scored_p) >= 2 else port_conf
        port_review = port_conf < 0.62 or margin < 0.05
        if port_review:
            slot_warnings.append(f"ポートレイト判別要確認（OCR: {raw_p_name}）")

    # サポートキオク（テキスト＋装備条件＋数値一致＋画像補助のハイブリッド）
    sup_region = _lines_in_box(lines, 760, 320, 1400, 560)
    sup_name_lines = _lines_in_box(lines, 930, 322, 1360, 368)
    sup_name = "".join(str(ln.get("text", "")).strip() for ln in sup_name_lines).strip()
    has_sup_lv = any(_LV_RE.search(str(ln.get("text", ""))) for ln in sup_region)

    if not sup_name and not has_sup_lv:
        sup_id = None
        sup_cands: list[dict[str, Any]] = []
        sup_conf = 1.0
        sup_review = False
    else:
        desc_lines = _lines_in_box(lines, 780, 418, 1400, 620)
        desc_text = "".join(str(ln.get("text", "")).strip() for ln in desc_lines).strip()
        cond_match_obj = _EQUIP_HEADER_RE.search(desc_text)
        expected_cond = ""
        if cond_match_obj:
            raw_cond = normalize_text(cond_match_obj.group(1))
            # "デバッファー" が "バッファー" より先にマッチするようキー長降順で評価
            for jp_k, en_v in sorted(_EQUIP_COND_MAP.items(), key=lambda kv: len(kv[0]), reverse=True):
                if normalize_text(jp_k) in raw_cond:
                    expected_cond = en_v
                    break
        ocr_nums = extract_number_tokens(_EQUIP_HEADER_RE.sub("", desc_text))

        sup_crop = bgr[332:388, 788:844]
        img_scores = match_support_image(master, sup_crop, sizes=(26, 32, 38, 46, 54, 64))

        scored_s: list[tuple[float, dict[str, Any]]] = []
        for c in master.characters:
            if main_char and c["characterId"] == main_char["characterId"]:
                continue
            name_sim = text_similarity(sup_name, c["supportAbilityName"]) if sup_name else 0.0
            if expected_cond:
                cond_score = 1.0 if c["supportCondition"] == expected_cond else 0.0
            else:
                cond_score = 0.5 if is_support_cond_matched(main_char, c["supportCondition"]) else 0.0

            c_nums = c["supportNumbers"]
            if ocr_nums and c_nums:
                inter = len(ocr_nums & c_nums)
                union = len(ocr_nums | c_nums)
                recall = inter / float(len(ocr_nums))
                jaccard = inter / float(union)
                num_score = 0.5 * recall + 0.5 * jaccard
            elif not ocr_nums and not c_nums:
                num_score = 0.5
            else:
                num_score = 0.0

            vis_score = max(0.0, img_scores.get(c["id"], 0.0))
            total = 0.40 * name_sim + 0.20 * cond_score + 0.25 * num_score + 0.15 * vis_score
            scored_s.append((total, c))

        scored_s.sort(key=lambda x: x[0], reverse=True)
        sup_cands = [
            {
                "id": c["id"],
                "label": f"{c['japaneseName']}（{c['characterJapaneseName']}）[{c['supportAbilityName']}]",
                "score": round(sc, 4),
            }
            for sc, c in scored_s[:3]
        ]
        sup_id = sup_cands[0]["id"] if sup_cands else None
        sup_conf = round(scored_s[0][0], 4) if scored_s else 0.0
        margin = (scored_s[0][0] - scored_s[1][0]) if len(scored_s) >= 2 else sup_conf
        sup_review = sup_conf < 0.72 or margin < 0.05
        if sup_review:
            slot_warnings.append(f"サポートキオク判別要確認（サポアビOCR: {sup_name}）")

    slot_obj = {
        "position": position,
        "mainKiokuId": main_id,
        "mainCandidates": main_cands,
        "mainConfidence": main_conf,
        "mainNeedsReview": main_review,
        "portraitId": port_id,
        "portraitCandidates": port_cands,
        "portraitConfidence": port_conf,
        "portraitNeedsReview": port_review,
        "supportKiokuId": sup_id,
        "supportCandidates": sup_cands,
        "supportConfidence": sup_conf,
        "supportNeedsReview": sup_review,
        "crystalSlots": ["generic", "generic", "generic"],
        "warnings": slot_warnings,
    }

    return {
        "screenType": "party_detail",
        "suggestedSide": suggested_side,
        "activeTab": active_tab,
        "partyName": None,
        "slots": [slot_obj],
        "warnings": warnings,
    }


def analyze_pil_image(
    master: MasterIndex, pil_img: Image.Image, filename: str | None = None
) -> dict[str, Any]:
    raw_bgr = pil_to_bgr(pil_img)
    norm_bgr, warnings = normalize_screenshot_frame(raw_bgr)
    norm_pil = bgr_to_pil(norm_bgr)
    lines = screen_ai_ocr.ocr_pil_image_lines(norm_pil)
    screen_type, active_tab, suggested_side = detect_screen_type(lines)

    if screen_type == "party_overview":
        res = parse_party_overview(master, norm_bgr, lines, warnings)
    elif screen_type == "party_detail":
        res = parse_party_detail(master, norm_bgr, lines, active_tab or "detail", suggested_side, warnings)
    else:
        res = {
            "screenType": "unknown",
            "suggestedSide": "ally",
            "activeTab": None,
            "partyName": None,
            "slots": [],
            "warnings": warnings,
            "error": "まどドラの「編成」または「パーティ詳細」画面として認識できませんでした。",
        }
    if filename:
        res["sourceFilename"] = filename
        for sl in res.get("slots") or []:
            if sl is not None:
                sl["sourceFilename"] = filename
    return res


def _set_dpi_awareness() -> None:
    if sys.platform != "win32":
        return
    try:
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


def _get_process_basename(pid: int) -> str:
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
    h = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
    if not h:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = wintypes.DWORD(len(buf))
        if ctypes.windll.kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value)
        return ""
    finally:
        ctypes.windll.kernel32.CloseHandle(h)


def is_capture_supported() -> bool:
    return sys.platform == "win32" and win32gui is not None and win32process is not None


def _find_game_window(target_exe: str = TARGET_GAME_EXE) -> tuple[int | None, str | None]:
    if not is_capture_supported():
        return None, "この環境ではゲームウィンドウ直接撮影に対応していません。"

    target_lower = target_exe.lower()
    candidates: list[tuple[int, int, bool]] = []

    def enum_cb(hwnd: int, _extra: Any) -> bool:
        try:
            if not win32gui.IsWindowVisible(hwnd):
                return True
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            if not pid:
                return True
            exe_name = _get_process_basename(pid)
            if exe_name.lower() != target_lower:
                return True
            iconic = bool(win32gui.IsIconic(hwnd))
            rect = win32gui.GetClientRect(hwnd)
            area = max(0, (rect[2] - rect[0])) * max(0, (rect[3] - rect[1]))
            candidates.append((hwnd, area, iconic))
        except Exception:
            pass
        return True

    win32gui.EnumWindows(enum_cb, None)
    if not candidates:
        return None, f"{target_exe} のウィンドウが見つかりませんでした。ゲームを起動してからお試しください。"

    non_minimized = [c for c in candidates if not c[2] and c[1] >= MIN_WINDOW_CLIENT_W * MIN_WINDOW_CLIENT_H]
    if not non_minimized:
        if any(c[2] for c in candidates):
            return None, f"{target_exe} が最小化されています。ゲーム画面を表示してからお試しください。"
        return None, f"{target_exe} の描画領域が小さすぎます（ウィンドウサイズをご確認ください）。"

    non_minimized.sort(key=lambda c: c[1], reverse=True)
    return non_minimized[0][0], None


def capture_game_window_pil(target_exe: str = TARGET_GAME_EXE) -> Image.Image:
    _set_dpi_awareness()
    hwnd, err = _find_game_window(target_exe)
    if err or hwnd is None:
        raise RuntimeError(err or "ゲームウィンドウを特定できませんでした。")

    left, top, right, bottom = win32gui.GetClientRect(hwnd)
    width = right - left
    height = bottom - top
    if width < MIN_WINDOW_CLIENT_W or height < MIN_WINDOW_CLIENT_H:
        raise RuntimeError(f"ゲーム画面サイズが小さすぎます ({width}x{height})。")

    origin_x, origin_y = win32gui.ClientToScreen(hwnd, (left, top))
    bbox = (origin_x, origin_y, origin_x + width, origin_y + height)

    img: Image.Image | None = None
    if mss is not None:
        try:
            with mss.mss() as sct:
                mon = {"left": origin_x, "top": origin_y, "width": width, "height": height}
                raw = sct.grab(mon)
                img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
        except Exception as exc:
            log_err(f"mss capture failed, falling back to ImageGrab: {exc}")

    if img is None:
        img = ImageGrab.grab(bbox=bbox, all_screens=True).convert("RGB")

    arr = np.asarray(img, dtype=np.uint8)
    if float(arr.std()) < 2.0:
        raise RuntimeError(
            "取得した画像が真っ暗です。ゲームをフルスクリーンではなくウィンドウ表示にし、他ウィンドウに隠れない状態でお試しください。"
        )
    return img


def decode_base64_image(b64_str: str) -> Image.Image:
    s = str(b64_str or "").strip()
    if "," in s and s.lower().startswith("data:"):
        s = s.split(",", 1)[1]
    raw = base64.b64decode(s)
    return Image.open(io.BytesIO(raw)).convert("RGB")


def _emit_json_line(payload: dict[str, Any]) -> None:
    line = json.dumps(payload, ensure_ascii=False)
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def run_worker() -> int:
    # stdout を UTF-8 化（PYTHONUTF8=1 でも念のため）
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stdin.reconfigure(encoding="utf-8")
    except Exception:
        pass

    master = MasterIndex(REPO_ROOT)
    screen_ai_ok = screen_ai_ocr.is_screen_ai_available()
    cap_ok = is_capture_supported()
    log_err(
        f"worker ready: chars={len(master.characters)}, portraits={len(master.portraits)}, "
        f"screenAI={screen_ai_ok}, capture={cap_ok}"
    )

    for raw_line in sys.stdin:
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        req_id = None
        try:
            req = json.loads(raw_line)
            req_id = req.get("id")
            action = req.get("action")

            if action == "ping":
                _emit_json_line(
                    {
                        "id": req_id,
                        "ok": True,
                        "captureSupported": cap_ok,
                        "screenAiAvailable": screen_ai_ok,
                    }
                )
            elif action == "analyze":
                if not screen_ai_ok:
                    _emit_json_line(
                        {
                            "id": req_id,
                            "ok": False,
                            "error": "ChromeScreenAI (chrome_screen_ai.dll) が見つかりませんでした。Chrome/Edge を確認してください。",
                        }
                    )
                    continue
                pil_img = decode_base64_image(req.get("imageBase64", ""))
                result = analyze_pil_image(master, pil_img, filename=req.get("filename"))
                _emit_json_line({"id": req_id, "ok": True, "result": result})
            elif action == "capture_game":
                if not screen_ai_ok:
                    _emit_json_line(
                        {
                            "id": req_id,
                            "ok": False,
                            "error": "ChromeScreenAI (chrome_screen_ai.dll) が見つかりませんでした。",
                        }
                    )
                    continue
                pil_img = capture_game_window_pil()
                result = analyze_pil_image(master, pil_img, filename="game_capture.jpg")
                preview = make_preview_data_url(pil_img, max_width=480)
                _emit_json_line(
                    {
                        "id": req_id,
                        "ok": True,
                        "result": result,
                        "previewDataUrl": preview,
                    }
                )
            else:
                _emit_json_line({"id": req_id, "ok": False, "error": f"Unknown action: {action}"})
        except Exception as exc:
            log_err(traceback.format_exc())
            _emit_json_line({"id": req_id, "ok": False, "error": str(exc)})
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="まどドラ スクショ解析・直接撮影エンジン")
    parser.add_argument("--worker", action="store_true", help="JSON-Lines 常駐ワーカーモードで起動")
    parser.add_argument("--analyze", nargs="+", metavar="IMAGE", help="指定画像を解析して JSON 出力")
    args = parser.parse_args()

    if args.worker:
        return run_worker()

    if args.analyze:
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
        master = MasterIndex(REPO_ROOT)
        results = []
        for path in args.analyze:
            pil_img = Image.open(path).convert("RGB")
            results.append(analyze_pil_image(master, pil_img, filename=os.path.basename(path)))
        print(json.dumps({"ok": True, "results": results}, ensure_ascii=False, indent=2))
        return 0

    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
