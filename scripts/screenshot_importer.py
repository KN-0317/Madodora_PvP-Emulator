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
from datetime import datetime
import io
import json
import os
import re
import sys
import time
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
    import win32api
    import win32con
    import win32gui
    import win32process
except ImportError:
    win32api = None
    win32con = None
    win32gui = None
    win32process = None

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
DEBUG_LOG_ROOT = os.path.join(REPO_ROOT, ".local_logs", "screenshot_import")
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import screen_ai_ocr  # noqa: E402

REF_W = 1440
REF_H = 1080
DETAIL_PORTRAIT_ANCHOR_REF = (759, 105)
DETAIL_SUPPORT_ANCHOR_REF = (760, 270)
DETAIL_HEADER_TMPL_THRESHOLD = 0.70
TARGET_GAME_EXE = "MadokaExedra.exe"
MIN_WINDOW_CLIENT_W = 640
MIN_WINDOW_CLIENT_H = 480

# Win32 SendInput constants
INPUT_MOUSE = 0
INPUT_KEYBOARD = 1
MOUSEEVENTF_WHEEL = 0x0800
WHEEL_DELTA = 120
KEYEVENTF_KEYUP = 0x0002
VK_D = 0x44
VK_Q = 0x51
VK_E = 0x45

ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", wintypes.LONG),
        ("dy", wintypes.LONG),
        ("mouseData", ctypes.c_int32),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class _HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", wintypes.DWORD),
        ("wParamL", wintypes.WORD),
        ("wParamH", wintypes.WORD),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [
        ("mi", _MOUSEINPUT),
        ("ki", _KEYBDINPUT),
        ("hi", _HARDWAREINPUT),
    ]


class _INPUT(ctypes.Structure):
    _fields_ = [
        ("type", wintypes.DWORD),
        ("union", _INPUT_UNION),
    ]


_JP_CHAR_RE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")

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
_SLOT_HEADER_RE = re.compile(r"アビリティスロット\s*([123])")
_BOOST_PREFIX_RE = re.compile(r"^[+＋✦◆◇・\*]\s*")
_BOOST_CLEAN_PREFIX_RE = re.compile(r"^[+＋✦◆◇・\*\-\s]+")
_BOOST_LINE_RE = re.compile(
    r"^(最大HP|攻撃力|防御力|スピード|クリティカル率|クリティカルダメージ|ブレイク特効|HP回復量|デバフ命中率|デバフ耐性)\s*\+\s*(\d+(?:\.\d+)?)\s*(%?)$"
)

_BOOST_STAT_MAP = {
    "最大HP": "max_hp",
    "攻撃力": "atk",
    "防御力": "def",
    "スピード": "spd",
    "クリティカル率": "crit_rate",
    "クリティカルダメージ": "crit_dmg",
    "ブレイク特効": "break_effect",
    "HP回復量": "hp_recovery_amount",
    "デバフ命中率": "debuff_hit_rate",
    "デバフ耐性": "debuff_res",
}

_MAX_BOOSTS_BY_RARITY = {
    "EX": 3,
    "S": 3,
    "A": 2,
    "B": 1,
}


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


def _read_image_bgr(img_path: str) -> np.ndarray | None:
    """Windows の日本語・非 ASCII パスでも安全に画像を読み込む."""
    try:
        buf = np.fromfile(img_path, dtype=np.uint8)
        if buf.size == 0:
            return None
        return cv2.imdecode(buf, cv2.IMREAD_COLOR)
    except Exception:
        return None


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

        self.shared_crystals: list[dict[str, Any]] = []
        self.shared_by_family_rarity: dict[tuple[str, str], dict[str, Any]] = {}
        self.crystal_families: list[tuple[str, str]] = []  # (familyId, baseJapaneseName)
        self.boost_lookup: dict[tuple[str, str, float], dict[str, Any]] = {}
        self.boosts_by_stat_unit: dict[tuple[str, str], list[tuple[float, dict[str, Any]]]] = {}
        self.detail_header_templates: dict[str, dict[str, Any]] = {}

        self._load_characters()
        self._load_portraits()
        self._load_crystals()
        self._load_detail_header_templates()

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

            img_info = c.get("image") or {}
            fname = str(img_info.get("filename") or "")
            webp_fname = str(img_info.get("webpFilename") or "")
            local_rel = str(img_info.get("localPath") or "")
            webp_rel = str(img_info.get("webpPath") or "")
            entry = {
                "id": str(c["id"]),
                "characterId": str(c.get("characterId") or ""),
                "japaneseName": str(c.get("japaneseName") or c.get("name") or ""),
                "name": str(c.get("name") or ""),
                "characterJapaneseName": str(c.get("characterJapaneseName") or c.get("character") or ""),
                "element": str(c.get("element") or ""),
                "role": str(c.get("role") or ""),
                "hasUniqueCrystalis": skills.get("uniqueCrystalis") is not None,
                "uniqueCrystalisName": str((skills.get("uniqueCrystalis") or {}).get("japaneseName") or ""),
                "supportAbilityName": str(sa.get("japaneseName") or ""),
                "supportCondition": str(sa.get("supportCondition") or ""),
                "supportNumbers": sa_nums,
                "imageFilename": fname,
            }
            self.characters.append(entry)
            self.char_by_id[entry["id"]] = entry

            stem_webp = (
                os.path.splitext(fname)[0] + ".webp"
                if fname
                else ""
            )
            candidates = [
                os.path.join(img_dir, fname) if fname else "",
                os.path.join(img_dir, webp_fname) if webp_fname else "",
                os.path.join(img_dir, stem_webp) if stem_webp else "",
                os.path.join(self.repo_root, local_rel) if local_rel else "",
                os.path.join(self.repo_root, webp_rel) if webp_rel else "",
            ]
            img_path = next((cp for cp in candidates if cp and os.path.isfile(cp)), "")
            if img_path:
                im = _read_image_bgr(img_path)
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
            webp_fname = str(img_info.get("webpFilename") or "")
            local_rel = str(img_info.get("localPath") or "")
            webp_rel = str(img_info.get("webpPath") or "")
            entry = {
                "id": str(p["id"]),
                "japaneseName": str(p.get("japaneseName") or p.get("name") or ""),
                "name": str(p.get("name") or ""),
                "imageFilename": fname,
            }
            self.portraits.append(entry)
            self.portrait_by_id[entry["id"]] = entry

            stem_webp = os.path.splitext(fname)[0] + ".webp" if fname else ""
            candidates = [
                os.path.join(self.repo_root, local_rel) if local_rel else "",
                os.path.join(self.repo_root, webp_rel) if webp_rel else "",
                os.path.join(img_base, local_rel) if local_rel else "",
                os.path.join(img_base, webp_rel) if webp_rel else "",
                os.path.join(img_dir, fname) if fname else "",
                os.path.join(img_dir, webp_fname) if webp_fname else "",
                os.path.join(img_dir, stem_webp) if stem_webp else "",
            ]
            img_path = next((cp for cp in candidates if cp and os.path.isfile(cp)), "")
            if img_path:
                im = _read_image_bgr(img_path)
                if im is not None:
                    sm = cv2.resize(im, (64, 36), interpolation=cv2.INTER_AREA).astype(np.float32)
                    sm = (sm - float(sm.mean())) / (float(sm.std()) + 1e-6)
                    self.portrait_templates.append((entry["id"], sm))

    def _load_crystals(self) -> None:
        path = os.path.join(self.repo_root, "data", "crystals", "crystals.json")
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)

        seen_families: set[str] = set()
        for c in raw.get("sharedAbilities") or []:
            jp_name = str(c.get("japaneseName") or c.get("name") or "")
            base_jp = re.sub(r"[+＋]+$", "", jp_name).strip()
            entry = {
                "id": str(c["id"]),
                "familyId": str(c.get("familyId") or ""),
                "rarity": str(c.get("rarity") or "S"),
                "japaneseName": jp_name,
                "baseJapaneseName": base_jp,
            }
            self.shared_crystals.append(entry)
            self.shared_by_family_rarity[(entry["familyId"], entry["rarity"])] = entry
            if entry["familyId"] and entry["familyId"] not in seen_families:
                seen_families.add(entry["familyId"])
                self.crystal_families.append((entry["familyId"], base_jp))

        for b in raw.get("boosts") or []:
            eff = b.get("effect") or {}
            stat = str(b.get("stat") or eff.get("stat") or "")
            unit = str(eff.get("unit") or "flat")
            val = float(eff.get("value") or 0.0)
            entry = {
                "id": str(b["id"]),
                "stat": stat,
                "rank": int(b.get("rank") or 0),
                "unit": unit,
                "value": val,
                "japaneseName": str(b.get("japaneseName") or ""),
            }
            key = (stat, unit, round(val, 4))
            self.boost_lookup[key] = entry
            self.boosts_by_stat_unit.setdefault((stat, unit), []).append((val, entry))

    def _load_detail_header_templates(self) -> None:
        path = os.path.join(self.repo_root, "data", "master", "detail_header_templates.json")
        if not os.path.isfile(path):
            log_err(f"Header template file not found (will use OCR fallback): {path}")
            return
        try:
            with open(path, "r", encoding="utf-8") as f:
                raw = json.load(f)
            for key, (default_x, default_y) in (
                ("portrait", DETAIL_PORTRAIT_ANCHOR_REF),
                ("support", DETAIL_SUPPORT_ANCHOR_REF),
            ):
                item = raw.get(key)
                if not isinstance(item, dict) or not item.get("pngBase64"):
                    continue
                buf = np.frombuffer(base64.b64decode(item["pngBase64"]), dtype=np.uint8)
                tmpl_bgr = cv2.imdecode(buf, cv2.IMREAD_COLOR)
                if tmpl_bgr is None or tmpl_bgr.size == 0:
                    continue
                self.detail_header_templates[key] = {
                    "bgr": tmpl_bgr,
                    "refX": int(item.get("refX", default_x)),
                    "refY": int(item.get("refY", default_y)),
                }
        except Exception as exc:
            log_err(f"Failed to load detail header templates (will use OCR fallback): {exc}")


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
    right_headers = " ".join(ln["text"] for ln in _lines_in_box(lines, 700, 60, 1100, 600))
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


def _normalize_crystal_text(text: str) -> str:
    s = unicodedata.normalize("NFKC", str(text or ""))
    s = s.translate(_CJK_NORM_TABLE)
    return re.sub(r"\s+", "", s)


def _match_boost_line(
    master: MasterIndex, raw_text: str, warnings: list[str]
) -> str | None:
    cleaned = _BOOST_CLEAN_PREFIX_RE.sub("", str(raw_text or "")).strip()
    norm = _normalize_crystal_text(cleaned).replace("％", "%")
    m = _BOOST_LINE_RE.match(norm)
    if not m:
        return None
    stat_jp, num_str, pct = m.group(1), m.group(2), m.group(3)
    stat = _BOOST_STAT_MAP.get(stat_jp)
    if not stat:
        return None
    unit = "percent" if pct == "%" else "flat"
    val = float(num_str)
    exact = master.boost_lookup.get((stat, unit, round(val, 4)))
    if exact:
        return exact["id"]

    # 微小差フォールバック
    cands = master.boosts_by_stat_unit.get((stat, unit)) or []
    if not cands:
        return None
    best_val, best_entry = min(cands, key=lambda item: abs(item[0] - val))
    if abs(best_val - val) <= max(0.5, abs(best_val) * 0.15):
        warnings.append(
            f"ブースト値 '{raw_text}' を近似一致 '{best_entry['japaneseName']}' として解釈しました。"
        )
        return best_entry["id"]
    return None


def parse_crystal_tab(
    master: MasterIndex,
    lines: list[dict[str, Any]],
    main_char: dict[str, Any] | None,
    slot_warnings: list[str],
) -> list[dict[str, Any] | None]:
    """能力晶花タブの左ペインからスロット 1..3 の実晶花とブーストを読み取る."""
    result: list[dict[str, Any] | None] = [None, None, None]
    left_lines = [
        ln for ln in lines if float(ln.get("x", 0)) < 680 and 275 <= float(ln.get("y", 0)) <= 920
    ]
    left_lines.sort(key=lambda ln: (float(ln.get("y", 0)), float(ln.get("x", 0))))
    if not left_lines:
        return result

    # アビリティスロット見出しを検出
    headers: list[tuple[int, float]] = []
    for ln in left_lines:
        if float(ln.get("x", 0)) < 80:
            m = _SLOT_HEADER_RE.search(_normalize_crystal_text(str(ln.get("text", ""))))
            if m:
                headers.append((int(m.group(1)), float(ln.get("y", 0))))

    blocks: list[tuple[int, float, float, bool]] = []  # (slot_num, y_start, y_end, is_clipped_top)
    if headers:
        first_slot, first_y = headers[0]
        pre_lines = [
            ln for ln in left_lines if float(ln.get("y", 0)) < first_y - 10
        ]
        if pre_lines and first_slot >= 2:
            blocks.append((first_slot - 1, 275.0, first_y - 2.0, True))
        for idx, (slot_num, hy) in enumerate(headers):
            y_end = headers[idx + 1][1] - 2.0 if idx + 1 < len(headers) else 925.0
            blocks.append((slot_num, hy + 5.0, y_end, False))
    else:
        return result

    for b_idx, (slot_num, y_start, y_end, is_clipped_top) in enumerate(blocks):
        if not (1 <= slot_num <= 3):
            continue
        blk_lines = [
            ln for ln in left_lines if y_start <= float(ln.get("y", 0)) < y_end
        ]
        if not blk_lines:
            continue

        # レアリティバッジ (EX / S / A / B)
        badge_rarity: str | None = None
        badge_y: float | None = None
        for ln in blk_lines:
            lx = float(ln.get("x", 0))
            if 130 <= lx <= 185:
                raw_b = _normalize_crystal_text(str(ln.get("text", ""))).upper()
                if raw_b in ("EX", "S", "A", "B"):
                    badge_rarity = raw_b
                    badge_y = float(ln.get("y", 0))
                    break
                if raw_b in ("5", "8", "$", "3"):
                    badge_rarity = "S"
                    badge_y = float(ln.get("y", 0))
                    break

        # 晶花名行（日本語文字を含む行を優先し、誤読された 1〜2 文字英数字バッジを除外）
        name_line: dict[str, Any] | None = None
        fallback_name_line: dict[str, Any] | None = None
        for ln in blk_lines:
            lx = float(ln.get("x", 0))
            ly = float(ln.get("y", 0))
            if badge_y is not None and ly <= badge_y + 6:
                continue
            if 118 <= lx <= 170:
                txt = str(ln.get("text", "")).strip()
                norm_t = _normalize_crystal_text(txt)
                if not norm_t or norm_t.upper() in ("EX", "S", "A", "B", "5", "8", "$", "3", "O", "0"):
                    continue
                if _JP_CHAR_RE.search(txt):
                    name_line = ln
                    break
                if len(norm_t) >= 3 and fallback_name_line is None:
                    fallback_name_line = ln
        if name_line is None:
            name_line = fallback_name_line
        if name_line is None:
            continue

        raw_name = str(name_line.get("text", "")).strip()
        name_y = float(name_line.get("y", 0))
        norm_name = _normalize_crystal_text(raw_name)

        # EX 固有晶花チェック
        ex_name = (main_char or {}).get("uniqueCrystalisName", "")
        has_ex = bool((main_char or {}).get("hasUniqueCrystalis"))
        ex_sim = text_similarity(raw_name, ex_name) if (has_ex and ex_name) else 0.0

        crystal_type: str
        crystal_id: str
        rarity: str
        label: str
        confidence: float

        if badge_rarity == "EX" or (has_ex and ex_sim >= 0.70):
            crystal_type = "unique"
            crystal_id = str(main_char["id"]) if main_char else ""
            rarity = "EX"
            label = ex_name or raw_name
            confidence = round(max(ex_sim, 0.95 if badge_rarity == "EX" else ex_sim), 4)
            if not crystal_id:
                continue
        else:
            plus_match = re.search(r"([+＋]+)$", norm_name)
            plus_count = len(plus_match.group(1)) if plus_match else 0
            base_name = re.sub(r"[+＋]+$", "", norm_name).strip()

            # 末尾 ++ / + を優先しつつレアリティバッジで決定
            if plus_count >= 2:
                rarity = "S"
            elif badge_rarity in ("S", "A", "B"):
                rarity = badge_rarity
            elif plus_count == 1:
                rarity = "A"
            else:
                rarity = "B"

            best_fam = ""
            best_sim = -1.0
            for fam_id, fam_jp in master.crystal_families:
                sim = text_similarity(base_name, fam_jp)
                if sim > best_sim:
                    best_sim = sim
                    best_fam = fam_id

            matched_shared = master.shared_by_family_rarity.get((best_fam, rarity))
            if not matched_shared:
                matched_shared = master.shared_by_family_rarity.get((best_fam, "S"))
            if not matched_shared:
                continue

            crystal_type = "shared"
            crystal_id = matched_shared["id"]
            rarity = matched_shared["rarity"]
            label = matched_shared["japaneseName"]
            confidence = round(best_sim, 4)
            if confidence < 0.75:
                slot_warnings.append(
                    f"晶花スロット{slot_num}の判別信頼度が低めです（OCR: {raw_name} → {label}）"
                )

        # ブースト行抽出（0..3 個）
        max_boosts = _MAX_BOOSTS_BY_RARITY.get(rarity, 3)
        boosts: list[str] = []
        last_line_y = name_y
        for ln in blk_lines:
            ly = float(ln.get("y", 0))
            lx = float(ln.get("x", 0))
            last_line_y = max(last_line_y, ly)
            if ly <= name_y + 25:
                continue
            raw_t = str(ln.get("text", "")).strip()
            if not raw_t:
                continue
            if not (lx >= 73 or _BOOST_PREFIX_RE.match(raw_t)):
                continue
            bid = _match_boost_line(master, raw_t, slot_warnings)
            if bid:
                boosts.append(bid)
                if len(boosts) >= max_boosts:
                    break

        is_last_block = b_idx == len(blocks) - 1
        is_clipped_bottom = is_last_block and last_line_y >= 850 and len(boosts) < max_boosts

        result[slot_num - 1] = {
            "slotIndex": slot_num,
            "type": crystal_type,
            "id": crystal_id,
            "rarity": rarity,
            "label": label,
            "boosts": boosts,
            "confidence": confidence,
            "isClippedTop": is_clipped_top,
            "isClippedBottom": is_clipped_bottom,
        }

    return result


def _parse_int_token(raw: str) -> int | None:
    cleaned = raw.replace(",", "").strip()
    if not cleaned:
        return None
    try:
        return int(cleaned)
    except ValueError:
        return None


def _detect_detail_ascension_count(bgr: np.ndarray, asc_label_cy: float | None = None) -> int:
    """Count lit gold butterfly Ascension icons (A0..A5) inside the 限界突破 box."""
    h, w = bgr.shape[:2]
    if asc_label_cy is not None:
        y1 = max(0, int(asc_label_cy + 15))
        y2 = min(h, int(asc_label_cy + 95))
    else:
        y1 = max(0, 360)
        y2 = min(h, 460)
    x1, x2 = max(0, 45), min(w, 360)
    if y2 <= y1 or x2 <= x1:
        return 5

    asc_box = bgr[y1:y2, x1:x2]
    hsv = cv2.cvtColor(asc_box, cv2.COLOR_BGR2HSV)
    mask = (
        (hsv[:, :, 0] >= 10)
        & (hsv[:, :, 0] <= 32)
        & (hsv[:, :, 1] >= 90)
        & (hsv[:, :, 2] >= 190)
    ).astype(np.uint8) * 255
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    closed = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
    num_labels, _labels_im, stats, _centroids = cv2.connectedComponentsWithStats(closed)
    count = 0
    for i in range(1, num_labels):
        area = int(stats[i, cv2.CC_STAT_AREA])
        bw = int(stats[i, cv2.CC_STAT_WIDTH])
        bh = int(stats[i, cv2.CC_STAT_HEIGHT])
        if area >= 150 and 12 <= bw <= 65 and 12 <= bh <= 60:
            count += 1
    return max(0, min(5, count))


def _locate_detail_right_anchors(
    master: MasterIndex,
    bgr: np.ndarray,
    lines: list[dict[str, Any]],
) -> dict[str, Any]:
    """パーティ詳細画面の右ペイン見出し『ポートレイト』『サポートキオク』位置を検出."""
    h, w = bgr.shape[:2]

    # 1. ポートレイト見出し
    p_tmpl = master.detail_header_templates.get("portrait")
    ref_px, ref_py = (
        (p_tmpl["refX"], p_tmpl["refY"]) if p_tmpl else DETAIL_PORTRAIT_ANCHOR_REF
    )
    px, py = ref_px, ref_py
    p_score = 0.0
    p_method = "default"

    if p_tmpl is not None:
        tbgr = p_tmpl["bgr"]
        th, tw = tbgr.shape[:2]
        x1, x2 = 710, min(w, 960)
        y1, y2 = 50, min(h, 260)
        if (x2 - x1) >= tw and (y2 - y1) >= th:
            roi = bgr[y1:y2, x1:x2]
            res = cv2.matchTemplate(roi, tbgr, cv2.TM_CCOEFF_NORMED)
            _, max_val, _, max_loc = cv2.minMaxLoc(res)
            p_score = round(float(max_val), 4)
            if float(max_val) >= DETAIL_HEADER_TMPL_THRESHOLD:
                px = x1 + int(max_loc[0])
                py = y1 + int(max_loc[1])
                p_method = "template"

    if p_method == "default":
        for ln in _lines_in_box(lines, 710, 50, 960, 260):
            if "ポートレイト" in normalize_text(str(ln.get("text", ""))):
                px = int(round(float(ln.get("x", ref_px))))
                py = int(round(float(ln.get("y", ref_py)))) - 4
                p_method = "ocr"
                break

    # 2. サポートキオク見出し（必ずポートレイト見出しの下側で探索）
    s_tmpl = master.detail_header_templates.get("support")
    ref_sx, ref_sy = (
        (s_tmpl["refX"], s_tmpl["refY"]) if s_tmpl else DETAIL_SUPPORT_ANCHOR_REF
    )
    sx, sy = ref_sx, ref_sy
    s_score = 0.0
    s_method = "default"
    s_search_y1 = max(0, py + 70)
    s_search_y2 = min(h, 760)

    if s_tmpl is not None:
        tbgr = s_tmpl["bgr"]
        th, tw = tbgr.shape[:2]
        x1, x2 = 710, min(w, 960)
        if (x2 - x1) >= tw and (s_search_y2 - s_search_y1) >= th:
            roi = bgr[s_search_y1:s_search_y2, x1:x2]
            res = cv2.matchTemplate(roi, tbgr, cv2.TM_CCOEFF_NORMED)
            _, max_val, _, max_loc = cv2.minMaxLoc(res)
            s_score = round(float(max_val), 4)
            if float(max_val) >= DETAIL_HEADER_TMPL_THRESHOLD:
                sx = x1 + int(max_loc[0])
                sy = s_search_y1 + int(max_loc[1])
                s_method = "template"

    if s_method == "default":
        for ln in _lines_in_box(lines, 710, s_search_y1, 960, s_search_y2):
            if "サポートキオク" in normalize_text(str(ln.get("text", ""))):
                sx = int(round(float(ln.get("x", ref_sx))))
                sy = int(round(float(ln.get("y", ref_sy)))) - 2
                s_method = "ocr"
                break

    return {
        "portraitX": px,
        "portraitY": py,
        "portraitDx": px - ref_px,
        "portraitDy": py - ref_py,
        "portraitScore": p_score,
        "portraitMethod": p_method,
        "supportX": sx,
        "supportY": sy,
        "supportDx": sx - ref_sx,
        "supportDy": sy - ref_sy,
        "supportScore": s_score,
        "supportMethod": s_method,
    }


def _parse_detail_growth_and_stats(
    bgr: np.ndarray,
    lines: list[dict[str, Any]],
    has_support: bool,
    support_dx: int = 0,
    support_dy: int = 0,
) -> dict[str, Any]:
    """Extract main Lv / Ascension / Magic Level, white+blue HP/ATK/DEF, and support Lv."""
    asc_label_cy: float | None = None
    ml_label_cy: float | None = None
    for ln in lines:
        txt = normalize_text(str(ln.get("text", "")))
        cx = _line_cx(ln)
        cy = _line_cy(ln)
        if 80 <= cx <= 340 and 320 <= cy <= 420 and "限界突破" in txt:
            asc_label_cy = cy
        elif 400 <= cx <= 660 and 320 <= cy <= 420 and "魔力解放" in txt:
            ml_label_cy = cy

    # Main Level (e.g. "Lv.150/153(" or "Lv.152/160")
    main_level: int | None = None
    lv_y1 = 260
    lv_y2 = int(asc_label_cy - 10) if asc_label_cy is not None else 360
    for ln in _lines_in_box(lines, 45, lv_y1, 380, max(lv_y1 + 20, lv_y2)):
        txt = str(ln.get("text", ""))
        m = re.search(r"Lv\.?\s*(\d{1,3})\s*/", txt, re.IGNORECASE)
        if m:
            val = _parse_int_token(m.group(1))
            if val is not None and 1 <= val <= 160:
                main_level = val
                break

    # Main Ascension via HSV gold butterfly blobs
    main_ascension = _detect_detail_ascension_count(bgr, asc_label_cy)

    # Main Magic Level (e.g. "138/140" or truncated "130/14")
    main_magic_level: int | None = None
    ml_y1 = int(ml_label_cy + 15) if ml_label_cy is not None else 375
    ml_y2 = int(ml_label_cy + 95) if ml_label_cy is not None else 465
    for ln in _lines_in_box(lines, 370, ml_y1, 645, ml_y2):
        txt = str(ln.get("text", ""))
        m = re.search(r"(\d{1,3})\s*/", txt)
        if m:
            val = _parse_int_token(m.group(1))
            if val is not None and 0 <= val <= 140:
                main_magic_level = val
                break

    # Main White (total) & Blue (+support 16%) HP/ATK/DEF
    label_cy_map: dict[str, float] = {}
    for ln in _lines_in_box(lines, 40, 500, 220, 695):
        txt = normalize_text(str(ln.get("text", ""))).upper()
        cy = _line_cy(ln)
        if "HP" in txt and "hp" not in label_cy_map:
            label_cy_map["hp"] = cy
        elif ("攻撃" in txt or "攻擊" in txt) and "atk" not in label_cy_map:
            label_cy_map["atk"] = cy
        elif "防御" in txt and "def" not in label_cy_map:
            label_cy_map["def"] = cy

    white_stats: dict[str, int] = {}
    blue_stats: dict[str, int] = {}
    for key, lcy in label_cy_map.items():
        row_lines = [
            ln
            for ln in _lines_in_box(lines, 360, int(lcy - 22), 720, int(lcy + 22))
        ]
        row_lines.sort(key=lambda ln: float(ln.get("x", 0)))
        for ln in row_lines:
            txt = str(ln.get("text", "")).strip()
            cx = _line_cx(ln)
            m_blue = re.search(r"\(\s*\+?\s*([\d,]+)\s*\)", txt)
            if m_blue:
                bval = _parse_int_token(m_blue.group(1))
                if bval is not None:
                    blue_stats[key] = bval
                # If combined on same line like "12,057 (+1358)"
                before = txt[: m_blue.start()].strip()
                m_w_before = re.search(r"([\d,]+)\s*$", before)
                if m_w_before and key not in white_stats:
                    wval = _parse_int_token(m_w_before.group(1))
                    if wval is not None:
                        white_stats[key] = wval
                continue
            m_plus = re.search(r"^\+\s*([\d,]+)\s*\)?$", txt)
            if m_plus and cx >= 560:
                bval = _parse_int_token(m_plus.group(1))
                if bval is not None:
                    blue_stats[key] = bval
                continue
            if cx < 595 and re.fullmatch(r"[\d,]+", txt) and key not in white_stats:
                wval = _parse_int_token(txt)
                if wval is not None:
                    white_stats[key] = wval

    detail_stats: dict[str, Any] | None = None
    w_obj = (
        {"hp": white_stats["hp"], "atk": white_stats["atk"], "def": white_stats["def"]}
        if all(k in white_stats for k in ("hp", "atk", "def"))
        else None
    )
    b_obj = (
        {"hp": blue_stats["hp"], "atk": blue_stats["atk"], "def": blue_stats["def"]}
        if all(k in blue_stats for k in ("hp", "atk", "def"))
        else None
    )
    if w_obj is not None or b_obj is not None:
        detail_stats = {"white": w_obj, "blue": b_obj}

    # Support Level (prefer 3x cubic upscaled crop OCR, fallback to full-frame OCR)
    support_level: int | None = None
    if has_support:
        h, w = bgr.shape[:2]
        y1, y2 = max(0, 380 + support_dy), min(h, 445 + support_dy)
        x1, x2 = max(0, 760 + support_dx), min(w, 875 + support_dx)
        if y2 > y1 and x2 > x1:
            sup_crop = bgr[y1:y2, x1:x2]
            sup_up = cv2.resize(sup_crop, None, fx=3.0, fy=3.0, interpolation=cv2.INTER_CUBIC)
            up_lines = screen_ai_ocr.ocr_pil_image_lines(bgr_to_pil(sup_up))
            for uln in up_lines:
                m = re.search(r"Lv\.?\s*(\d{1,3})", str(uln.get("text", "")), re.IGNORECASE)
                if m:
                    val = _parse_int_token(m.group(1))
                    if val is not None and 1 <= val <= 160:
                        support_level = val
                        break
        if support_level is None:
            for ln in _lines_in_box(
                lines,
                755 + support_dx,
                380 + support_dy,
                895 + support_dx,
                450 + support_dy,
            ):
                m = re.search(r"Lv\.?\s*(\d{1,3})", str(ln.get("text", "")), re.IGNORECASE)
                if m:
                    val = _parse_int_token(m.group(1))
                    if val is not None and 1 <= val <= 160:
                        support_level = val
                        break

    return {
        "mainLevel": main_level,
        "mainAscension": main_ascension,
        "mainMagicLevel": main_magic_level,
        "supportLevel": support_level,
        "detailStats": detail_stats,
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
    h, w = bgr.shape[:2]
    anchors = _locate_detail_right_anchors(master, bgr, lines)
    dx_p = int(anchors["portraitDx"])
    dy_p = int(anchors["portraitDy"])
    dx_s = int(anchors["supportDx"])
    dy_s = int(anchors["supportDy"])
    sy = int(anchors["supportY"])

    # メインキオク (x=20..450, y=145..225)
    main_lines = _lines_in_box(lines, 16, 145, 480, 226)
    kioku_name = str(main_lines[0]["text"]).strip() if len(main_lines) >= 1 else ""
    char_name = str(main_lines[1]["text"]).strip() if len(main_lines) >= 2 else ""
    main_cands, main_conf, main_review = match_main_kioku(master, kioku_name, char_name)
    main_id = main_cands[0]["id"] if main_cands else None
    main_char = master.char_by_id.get(main_id) if main_id else None
    if main_review:
        slot_warnings.append(f"メインキオク名の信頼度が低めです（OCR: {kioku_name}/{char_name}）")

    # ポートレイト（テキスト主＋画像補助、見出し位置ベース）
    p_name_y1 = 134 + dy_p
    p_name_y2 = max(p_name_y1 + 11, min(sy - 12, 180 + dy_p))
    p_name_lines = _lines_in_box(lines, 880 + dx_p, p_name_y1, 1380 + dx_p, p_name_y2)
    raw_p_name = "".join(str(ln.get("text", "")).strip() for ln in p_name_lines).strip()
    clean_p_name = _PORTRAIT_PLUS_RE.sub("", raw_p_name).strip()

    p_crop = bgr[
        max(0, 148 + dy_p) : min(h, 212 + dy_p),
        max(0, 770 + dx_p) : min(w, 878 + dx_p),
    ]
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

    # サポートキオク（テキスト＋装備条件＋数値一致＋画像補助のハイブリッド、見出し位置ベース）
    sup_region = _lines_in_box(lines, 760 + dx_s, 320 + dy_s, 1400 + dx_s, min(h, 600 + dy_s))
    sup_name_lines = _lines_in_box(lines, 930 + dx_s, 322 + dy_s, 1360 + dx_s, 368 + dy_s)
    sup_name = "".join(str(ln.get("text", "")).strip() for ln in sup_name_lines).strip()
    has_sup_lv = any(_LV_RE.search(str(ln.get("text", ""))) for ln in sup_region)

    if not sup_name and not has_sup_lv:
        sup_id = None
        sup_cands: list[dict[str, Any]] = []
        sup_conf = 1.0
        sup_review = False
    else:
        desc_lines = _lines_in_box(lines, 780 + dx_s, 418 + dy_s, 1400 + dx_s, min(h, 660 + dy_s))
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

        sup_crop = bgr[
            max(0, 332 + dy_s) : min(h, 388 + dy_s),
            max(0, 788 + dx_s) : min(w, 844 + dx_s),
        ]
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

    parsed_crystals: list[dict[str, Any] | None] | None = None
    growth_info: dict[str, Any] = {
        "mainLevel": None,
        "mainAscension": None,
        "mainMagicLevel": None,
        "supportLevel": None,
        "detailStats": None,
    }
    if active_tab == "crystal":
        parsed_crystals = parse_crystal_tab(master, lines, main_char, slot_warnings)
    elif active_tab == "detail":
        growth_info = _parse_detail_growth_and_stats(
            bgr,
            lines,
            has_support=(sup_id is not None),
            support_dx=dx_s,
            support_dy=dy_s,
        )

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
        "mainLevel": growth_info["mainLevel"],
        "mainAscension": growth_info["mainAscension"],
        "mainMagicLevel": growth_info["mainMagicLevel"],
        "supportLevel": growth_info["supportLevel"],
        "detailStats": growth_info["detailStats"],
        "crystalSlots": ["generic", "generic", "generic"],
        "parsedCrystals": parsed_crystals,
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


def _create_debug_session_dir(tag: str) -> str:
    ts = datetime.now().strftime("%Y%m%d_%H%M%S_%f")[:19]
    safe_tag = re.sub(r"[^a-zA-Z0-9_-]+", "_", tag).strip("_") or "session"
    session_dir = os.path.join(DEBUG_LOG_ROOT, f"{ts}_{safe_tag}")
    os.makedirs(session_dir, exist_ok=True)
    return session_dir


def _to_repo_rel_posix(abs_path: str) -> str:
    return os.path.relpath(abs_path, REPO_ROOT).replace("\\", "/")


def _save_debug_step(
    session_dir: str,
    step_name: str,
    pil_img: Image.Image,
    ocr_lines: list[dict[str, Any]],
    result: dict[str, Any],
) -> None:
    try:
        safe_step = re.sub(r"[^a-zA-Z0-9_-]+", "_", step_name).strip("_") or "step"
        webp_path = os.path.join(session_dir, f"{safe_step}.webp")
        json_path = os.path.join(session_dir, f"{safe_step}.json")
        pil_img.convert("RGB").save(webp_path, format="WEBP", quality=80, method=4)
        payload = {
            "step": safe_step,
            "ocrLines": ocr_lines,
            "result": result,
        }
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
    except Exception as exc:
        log_err(f"Failed to save debug step {step_name}: {exc}")


def _analyze_pil_image_internal(
    master: MasterIndex, pil_img: Image.Image, filename: str | None = None
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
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
    return res, lines


def analyze_pil_image(
    master: MasterIndex, pil_img: Image.Image, filename: str | None = None
) -> dict[str, Any]:
    res, _lines = _analyze_pil_image_internal(master, pil_img, filename=filename)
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


def _grab_client_pil(bbox: tuple[int, int, int, int]) -> Image.Image:
    origin_x, origin_y, right, bottom = bbox
    width = right - origin_x
    height = bottom - origin_y
    if width < MIN_WINDOW_CLIENT_W or height < MIN_WINDOW_CLIENT_H:
        raise RuntimeError(f"ゲーム画面サイズが小さすぎます ({width}x{height})。")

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


def _get_client_bbox(hwnd: int) -> tuple[int, int, int, int]:
    left, top, right, bottom = win32gui.GetClientRect(hwnd)
    width = right - left
    height = bottom - top
    origin_x, origin_y = win32gui.ClientToScreen(hwnd, (left, top))
    return (origin_x, origin_y, origin_x + width, origin_y + height)


def _wait_for_game_foreground(
    hwnd: int,
    timeout_s: float = 12.0,
    poll_s: float = 0.1,
    click_effect_wait_s: float = 1.0,
) -> tuple[int, int, int, int]:
    """ユーザーが手動でゲーム画面を前面にするまで待機し、クリックエフェクト消しのため 1 秒待ってから返す."""
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if win32gui.IsIconic(hwnd):
            time.sleep(poll_s)
            continue
        if win32gui.GetForegroundWindow() == hwnd:
            time.sleep(click_effect_wait_s)
            if win32gui.IsIconic(hwnd) or win32gui.GetForegroundWindow() != hwnd:
                raise RuntimeError(
                    "待機中にゲーム画面からフォーカスが外れたため中止しました。前面にしたままお待ちください。"
                )
            return _get_client_bbox(hwnd)
        time.sleep(poll_s)
    raise RuntimeError(
        f"{int(timeout_s)} 秒以内にゲーム画面が前面にならなかったため中止しました。ボタンを押したあとゲーム画面をクリックしてください。"
    )


def _assert_still_foreground(hwnd: int) -> None:
    if win32gui.IsIconic(hwnd) or win32gui.GetForegroundWindow() != hwnd:
        raise RuntimeError("巡回中にゲーム画面からフォーカスが外れたため安全中止しました。")


def _beep_done() -> None:
    try:
        import winsound

        winsound.Beep(880, 110)
    except Exception:
        pass


def _send_mouse_wheel(notches: int, delta_per_notch: int = WHEEL_DELTA, interval_ms: int = 18) -> None:
    count = abs(int(notches))
    if count == 0:
        return
    step_delta = int(delta_per_notch) if notches > 0 else -int(delta_per_notch)
    sleep_sec = max(0.0, interval_ms / 1000.0)
    for idx in range(count):
        inp = _INPUT()
        inp.type = INPUT_MOUSE
        inp.union.mi = _MOUSEINPUT(
            dx=0, dy=0, mouseData=step_delta, dwFlags=MOUSEEVENTF_WHEEL, time=0, dwExtraInfo=0
        )
        sent = ctypes.windll.user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(_INPUT))
        if sent != 1:
            raise RuntimeError("SendInput によるホイール送信がブロックされました。")
        if sleep_sec > 0 and idx + 1 < count:
            time.sleep(sleep_sec)


def _send_key_press(vk: int, hold_ms: int = 45) -> None:
    scan = int(ctypes.windll.user32.MapVirtualKeyW(int(vk), 0))
    inp_down = _INPUT()
    inp_down.type = INPUT_KEYBOARD
    inp_down.union.ki = _KEYBDINPUT(wVk=int(vk), wScan=scan, dwFlags=0, time=0, dwExtraInfo=0)
    sent_d = ctypes.windll.user32.SendInput(1, ctypes.byref(inp_down), ctypes.sizeof(_INPUT))
    if sent_d != 1:
        raise RuntimeError("SendInput によるキー送信がブロックされました。")
    time.sleep(max(0.015, hold_ms / 1000.0))
    inp_up = _INPUT()
    inp_up.type = INPUT_KEYBOARD
    inp_up.union.ki = _KEYBDINPUT(
        wVk=int(vk), wScan=scan, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0
    )
    ctypes.windll.user32.SendInput(1, ctypes.byref(inp_up), ctypes.sizeof(_INPUT))


def _crop_rel_gray(pil_img: Image.Image, rel_rect: tuple[float, float, float, float]) -> np.ndarray:
    w, h = pil_img.size
    x1 = max(0, min(w - 1, int(round(w * rel_rect[0]))))
    y1 = max(0, min(h - 1, int(round(h * rel_rect[1]))))
    x2 = max(x1 + 1, min(w, int(round(w * rel_rect[2]))))
    y2 = max(y1 + 1, min(h, int(round(h * rel_rect[3]))))
    sub = np.asarray(pil_img.crop((x1, y1, x2, y2)), dtype=np.uint8)
    return cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY)


def _wait_for_region_stable(
    bbox: tuple[int, int, int, int],
    rel_rect: tuple[float, float, float, float] = (0.04, 0.27, 0.48, 0.85),
    timeout_s: float = 0.75,
    poll_s: float = 0.055,
    mad_thresh: float = 1.8,
) -> Image.Image:
    time.sleep(0.08)
    prev_img = _grab_client_pil(bbox)
    prev_gray = _crop_rel_gray(prev_img, rel_rect)
    stable_count = 0
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        time.sleep(poll_s)
        cur_img = _grab_client_pil(bbox)
        cur_gray = _crop_rel_gray(cur_img, rel_rect)
        if cur_gray.shape == prev_gray.shape:
            mad = float(np.mean(np.abs(cur_gray.astype(np.float32) - prev_gray.astype(np.float32))))
            if mad <= mad_thresh:
                stable_count += 1
                if stable_count >= 2:
                    return cur_img
            else:
                stable_count = 0
        prev_img = cur_img
        prev_gray = cur_gray
    return prev_img


def _wait_for_slot_change(
    bbox: tuple[int, int, int, int],
    prev_pos: int,
    timeout_s: float = 1.2,
    poll_s: float = 0.05,
) -> tuple[int, Image.Image]:
    deadline = time.monotonic() + timeout_s
    last_img = _grab_client_pil(bbox)
    while time.monotonic() < deadline:
        time.sleep(poll_s)
        cur_img = _grab_client_pil(bbox)
        norm_bgr, _ = normalize_screenshot_frame(pil_to_bgr(cur_img))
        new_pos, _ = detect_detail_focused_slot(norm_bgr)
        if new_pos != prev_pos:
            time.sleep(0.08)
            settled = _grab_client_pil(bbox)
            settled_bgr, _ = normalize_screenshot_frame(pil_to_bgr(settled))
            settled_pos, _ = detect_detail_focused_slot(settled_bgr)
            return settled_pos, settled
        last_img = cur_img
    return prev_pos, last_img


def _needs_middle_crystal_frame(
    res_top: dict[str, Any], res_bot: dict[str, Any]
) -> bool:
    top_arr = ((res_top.get("slots") or [{}])[0] or {}).get("parsedCrystals") or [None, None, None]
    bot_arr = ((res_bot.get("slots") or [{}])[0] or {}).get("parsedCrystals") or [None, None, None]
    t2 = top_arr[1] if len(top_arr) >= 2 else None
    b2 = bot_arr[1] if len(bot_arr) >= 2 else None
    if t2 is None and b2 is None:
        return True
    max_b = 3
    ref = t2 or b2
    if ref and ref.get("rarity") == "A":
        max_b = 2
    elif ref and ref.get("rarity") == "B":
        max_b = 1
    top_ok = t2 is not None and (not t2.get("isClippedBottom") or len(t2.get("boosts") or []) >= max_b)
    bot_ok = b2 is not None and (not b2.get("isClippedTop") or len(b2.get("boosts") or []) >= max_b)
    return not (top_ok or bot_ok)


def capture_game_window_pil(target_exe: str = TARGET_GAME_EXE) -> Image.Image:
    _set_dpi_awareness()
    hwnd, err = _find_game_window(target_exe)
    if err or hwnd is None:
        raise RuntimeError(err or "ゲームウィンドウを特定できませんでした。")
    bbox = _get_client_bbox(hwnd)
    return _grab_client_pil(bbox)


def capture_party_tour(
    master: MasterIndex,
    include_crystals: bool = False,
    tour_mode: str | None = None,
    save_debug_log: bool = True,
    target_exe: str = TARGET_GAME_EXE,
) -> tuple[list[dict[str, Any]], str, str | None]:
    _set_dpi_awareness()
    if not is_capture_supported() or win32api is None:
        raise RuntimeError("この環境では自動巡回キャプチャに対応していません。")

    resolved_mode = tour_mode if tour_mode in ("detail", "crystal", "full") else (
        "crystal" if include_crystals else "detail"
    )

    hwnd, err = _find_game_window(target_exe)
    if err or hwnd is None:
        raise RuntimeError(err or "ゲームウィンドウを特定できませんでした。")

    # ウィンドウ強制操作は一切行わず、ユーザーが前面にするのを待機（＋クリックエフェクト消し 1 秒）
    bbox = _wait_for_game_foreground(hwnd, timeout_s=12.0, click_effect_wait_s=1.0)
    orig_cursor = win32api.GetCursorPos()
    session_dir: str | None = None
    if save_debug_log:
        session_dir = _create_debug_session_dir(f"tour_{resolved_mode}")

    results: list[dict[str, Any]] = []
    last_img: Image.Image | None = None

    left, top, right, bottom = bbox
    win_w = right - left
    win_h = bottom - top
    scroll_pos = (left + int(win_w * 0.25), top + int(win_h * 0.55))
    park_pos = (left + int(win_w * 0.88), top + int(win_h * 0.78))

    def _scroll_and_park(notches: int) -> None:
        _assert_still_foreground(hwnd)
        win32api.SetCursorPos(scroll_pos)
        time.sleep(0.03)
        _send_mouse_wheel(notches)
        win32api.SetCursorPos(park_pos)
        time.sleep(0.02)

    def _switch_to_tab(target_tab: str, cur_res: dict[str, Any], cur_img: Image.Image) -> tuple[dict[str, Any], Image.Image, list[dict[str, Any]]]:
        cur_lines: list[dict[str, Any]] = []
        if cur_res.get("activeTab") == target_tab:
            return cur_res, cur_img, cur_lines
        first_vk = VK_Q
        second_vk = VK_E
        if target_tab == "crystal":
            first_vk = VK_Q if cur_res.get("activeTab") == "detail" else VK_E
            second_vk = VK_E if first_vk == VK_Q else VK_Q
        elif target_tab == "detail":
            first_vk = VK_E if cur_res.get("activeTab") == "crystal" else VK_Q
            second_vk = VK_Q if first_vk == VK_E else VK_E

        for attempt, vk in enumerate((first_vk, second_vk), start=1):
            _assert_still_foreground(hwnd)
            _send_key_press(vk)
            time.sleep(0.25)
            cur_img = _grab_client_pil(bbox)
            cur_res, cur_lines = _analyze_pil_image_internal(master, cur_img, filename=f"tab_{target_tab}_{attempt}.webp")
            if cur_res.get("activeTab") == target_tab:
                return cur_res, cur_img, cur_lines

        label_jp = "能力晶花" if target_tab == "crystal" else "詳細"
        if session_dir:
            _save_debug_step(session_dir, f"aborted_tab_{target_tab}", cur_img, cur_lines, cur_res)
        raise RuntimeError(
            f"「{label_jp}」タブへの自動切替に失敗しました。手動で{label_jp}タブを開いてからお試しください。"
        )

    def _run_detail_loop(start_res: dict[str, Any], start_img: Image.Image, start_lines: list[dict[str, Any]]) -> tuple[dict[str, Any], Image.Image]:
        cur_res, cur_img, cur_lines = start_res, start_img, start_lines
        nonlocal last_img
        for step in range(5):
            cur_pos = int(((cur_res.get("slots") or [{}])[0] or {}).get("position") or (step + 1))
            fname = f"slot{cur_pos}_detail.webp"
            cur_res["sourceFilename"] = fname
            for sl in cur_res.get("slots") or []:
                if sl is not None:
                    sl["sourceFilename"] = fname
            results.append(cur_res)
            last_img = cur_img
            if session_dir:
                _save_debug_step(session_dir, f"slot{cur_pos}_detail", cur_img, cur_lines, cur_res)

            if step < 4:
                _assert_still_foreground(hwnd)
                _send_key_press(VK_D)
                _new_pos, next_img = _wait_for_slot_change(bbox, cur_pos)
                cur_res, cur_lines = _analyze_pil_image_internal(master, next_img, filename=fname)
                cur_img = next_img
        return cur_res, cur_img

    def _run_crystal_loop() -> None:
        nonlocal last_img
        for step in range(5):
            # 上端へリセットして退避後に撮影
            _scroll_and_park(+14)
            img_top = _wait_for_region_stable(bbox)
            res_top, lines_top = _analyze_pil_image_internal(master, img_top, filename="tour_top.webp")
            cur_pos = int(((res_top.get("slots") or [{}])[0] or {}).get("position") or (step + 1))
            fname_top = f"slot{cur_pos}_top.webp"
            res_top["sourceFilename"] = fname_top
            for sl in res_top.get("slots") or []:
                if sl is not None:
                    sl["sourceFilename"] = fname_top
            results.append(res_top)
            last_img = img_top
            if session_dir:
                _save_debug_step(session_dir, f"slot{cur_pos}_top", img_top, lines_top, res_top)

            # 下端までスクロールして退避後に撮影
            _scroll_and_park(-16)
            img_bot = _wait_for_region_stable(bbox)
            fname_bot = f"slot{cur_pos}_bot.webp"
            res_bot, lines_bot = _analyze_pil_image_internal(master, img_bot, filename=fname_bot)
            results.append(res_bot)
            last_img = img_bot
            if session_dir:
                _save_debug_step(session_dir, f"slot{cur_pos}_bot", img_bot, lines_bot, res_bot)

            # スロット2が上下で見切れた極端なケースのみ中間 3 枚目を追加撮影
            if _needs_middle_crystal_frame(res_top, res_bot):
                _scroll_and_park(+6)
                img_mid = _wait_for_region_stable(bbox)
                fname_mid = f"slot{cur_pos}_mid.webp"
                res_mid, lines_mid = _analyze_pil_image_internal(master, img_mid, filename=fname_mid)
                results.append(res_mid)
                last_img = img_mid
                if session_dir:
                    _save_debug_step(session_dir, f"slot{cur_pos}_mid", img_mid, lines_mid, res_mid)

            if step < 4:
                _assert_still_foreground(hwnd)
                _send_key_press(VK_D)
                _wait_for_slot_change(bbox, cur_pos)

    try:
        # 初期撮影前にクリック位置のカーソルを右下の余白へ退避（詳細・晶花両モード共通）
        _assert_still_foreground(hwnd)
        win32api.SetCursorPos(park_pos)
        time.sleep(0.03)

        init_img = _grab_client_pil(bbox)
        init_res, init_lines = _analyze_pil_image_internal(master, init_img, filename="tour_init.jpg")
        last_img = init_img

        if init_res.get("screenType") != "party_detail":
            if session_dir:
                _save_debug_step(session_dir, "aborted_not_detail", init_img, init_lines, init_res)
            raise RuntimeError(
                "ゲーム画面が「パーティ詳細」画面ではありません。対戦相手のパーティ詳細画面を開いてから実行してください。"
            )

        if resolved_mode == "detail":
            cur_res, cur_img, cur_lines = _switch_to_tab("detail", init_res, init_img)
            if init_res.get("activeTab") == "detail":
                cur_lines = init_lines
            _run_detail_loop(cur_res, cur_img, cur_lines)
        elif resolved_mode == "crystal":
            _switch_to_tab("crystal", init_res, init_img)
            _run_crystal_loop()
        else:
            # resolved_mode == "full": 詳細タブ D×5 → Q で能力晶花へ → 能力晶花タブ D×5
            cur_res, cur_img, cur_lines = _switch_to_tab("detail", init_res, init_img)
            if init_res.get("activeTab") == "detail":
                cur_lines = init_lines
            last_detail_res, last_detail_img = _run_detail_loop(cur_res, cur_img, cur_lines)
            _switch_to_tab("crystal", last_detail_res, last_detail_img)
            _run_crystal_loop()
    finally:
        try:
            win32api.SetCursorPos(orig_cursor)
        except Exception:
            pass

    _beep_done()
    preview = make_preview_data_url(last_img, max_width=480) if last_img is not None else ""
    rel_dir = _to_repo_rel_posix(session_dir) if session_dir else None
    return results, preview, rel_dir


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
        f"charTmpl={len(master.char_templates)}, portraitTmpl={len(master.portrait_templates)}, "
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
                save_debug = bool(req.get("saveDebugLog"))
                pil_img = decode_base64_image(req.get("imageBase64", ""))
                fname = req.get("filename")
                result, ocr_lines = _analyze_pil_image_internal(master, pil_img, filename=fname)
                debug_rel_dir: str | None = None
                if save_debug:
                    sdir = _create_debug_session_dir("analyze")
                    _save_debug_step(sdir, os.path.splitext(os.path.basename(fname or "image"))[0], pil_img, ocr_lines, result)
                    debug_rel_dir = _to_repo_rel_posix(sdir)
                _emit_json_line(
                    {
                        "id": req_id,
                        "ok": True,
                        "result": result,
                        "debugLogDir": debug_rel_dir,
                    }
                )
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
                save_debug = bool(req.get("saveDebugLog"))
                pil_img = capture_game_window_pil()
                result, ocr_lines = _analyze_pil_image_internal(
                    master, pil_img, filename="game_capture.jpg"
                )
                debug_rel_dir = None
                if save_debug:
                    sdir = _create_debug_session_dir("capture")
                    _save_debug_step(sdir, "capture", pil_img, ocr_lines, result)
                    debug_rel_dir = _to_repo_rel_posix(sdir)
                preview = make_preview_data_url(pil_img, max_width=480)
                _emit_json_line(
                    {
                        "id": req_id,
                        "ok": True,
                        "result": result,
                        "previewDataUrl": preview,
                        "debugLogDir": debug_rel_dir,
                    }
                )
            elif action == "capture_party_tour":
                if not screen_ai_ok:
                    _emit_json_line(
                        {
                            "id": req_id,
                            "ok": False,
                            "error": "ChromeScreenAI (chrome_screen_ai.dll) が見つかりませんでした。",
                        }
                    )
                    continue
                include_crystals = bool(req.get("includeCrystals"))
                tour_mode = req.get("tourMode")
                if tour_mode not in ("detail", "crystal", "full"):
                    tour_mode = "crystal" if include_crystals else "detail"
                save_debug = bool(req.get("saveDebugLog"))
                tour_results, preview, debug_rel_dir = capture_party_tour(
                    master,
                    include_crystals=include_crystals,
                    tour_mode=tour_mode,
                    save_debug_log=save_debug,
                )
                _emit_json_line(
                    {
                        "id": req_id,
                        "ok": True,
                        "results": tour_results,
                        "capturedFrames": len(tour_results),
                        "previewDataUrl": preview,
                        "debugLogDir": debug_rel_dir,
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
