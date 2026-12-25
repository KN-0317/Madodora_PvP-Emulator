"""ChromeScreenAI (chrome_screen_ai.dll) 最小自己完結ローカル OCR ラッパー.

Based on clv-locro (MIT License, Copyright (c) 2026 Sergio Correia):
https://github.com/sergiocorreia/clv-locro
"""

from __future__ import annotations

import ctypes
import logging
import os
from pathlib import Path
import re
import struct
import sys
import threading

from PIL import Image

log = logging.getLogger(__name__)

LIB_NAME = "chrome_screen_ai.dll" if sys.platform == "win32" else "libchromescreenai.so"

_kBGRA_8888 = 6  # SkColorType (kN32 on little-endian)
_kPremul = 2     # SkAlphaType

_LOCK = threading.Lock()
_CLIENT: "ScreenAIClient | None" = None
_ACTIVE_MODEL_DIR: Path | None = None
_FILE_CACHE: dict[str, bytes] = {}
_NATIVE_STDERR_SUPPRESSED = False


def _suppress_native_stderr() -> None:
    """初回 DLL ロード前に fd 2 への C++ ネイティブ出力を安全に抑制する（Python stderr は退避先に維持）."""
    global _NATIVE_STDERR_SUPPRESSED
    if _NATIVE_STDERR_SUPPRESSED:
        return
    if str(os.environ.get("SCREEN_AI_DEBUG") or os.environ.get("IMEKORA_SCREEN_AI_DEBUG") or "").strip() == "1":
        _NATIVE_STDERR_SUPPRESSED = True
        return
    _NATIVE_STDERR_SUPPRESSED = True

    for var in ("GLOG_minloglevel", "TF_CPP_MIN_LOG_LEVEL", "ABSL_MIN_LOG_LEVEL"):
        os.environ.setdefault(var, "3")

    try:
        orig_err = sys.stderr
        is_real_fd2 = False
        if orig_err is not None and hasattr(orig_err, "fileno"):
            try:
                is_real_fd2 = orig_err.fileno() == 2
            except Exception:
                is_real_fd2 = False

        if orig_err is not None and hasattr(orig_err, "flush"):
            try:
                orig_err.flush()
            except Exception:
                pass
        if sys.platform == "win32":
            try:
                ctypes.cdll.msvcrt.fflush(None)
            except Exception:
                pass

        saved_err = os.dup(2)
        devnull_fd = os.open(os.devnull, os.O_WRONLY)
        try:
            os.dup2(devnull_fd, 2)
        finally:
            os.close(devnull_fd)

        real_stderr = os.fdopen(saved_err, "w", encoding="utf-8", errors="replace", closefd=False)
        for handler in logging.root.handlers:
            if isinstance(handler, logging.StreamHandler) and handler.stream is orig_err:
                handler.stream = real_stderr
        if is_real_fd2:
            sys.stderr = real_stderr
    except Exception:
        # pythonw.exe 等で fd 2 が存在しない環境はそのまま安全に続行
        pass


def _version_sort_key(name: str) -> tuple[tuple[int, ...], str]:
    """バージョンフォルダ名を数値タプル優先で比較可能なキーへ変換する（例: '153.8' > '99.0'）."""
    nums = tuple(int(p) for p in re.findall(r"\d+", str(name)))
    return (nums if nums else (0,), str(name))


def _default_component_bases() -> list[Path]:
    """OS ごとの Chrome/Edge 系 screen_ai コンポーネント配置ベースディレクトリ候補を返す."""
    if sys.platform == "win32":
        local_app = os.environ.get("LOCALAPPDATA")
        base_local = Path(local_app) if local_app else (Path.home() / "AppData" / "Local")
        return [
            base_local / "Google" / "Chrome" / "User Data" / "screen_ai",
            base_local / "Google" / "Chrome Beta" / "User Data" / "screen_ai",
            base_local / "Microsoft" / "Edge" / "User Data" / "screen_ai",
            base_local / "Chromium" / "User Data" / "screen_ai",
        ]
    if sys.platform == "darwin":
        return [
            Path.home() / "Library" / "Application Support" / "Google" / "Chrome" / "screen_ai",
            Path.home() / "Library" / "Application Support" / "Chromium" / "screen_ai",
        ]
    return [
        Path.home() / ".config" / "google-chrome" / "screen_ai",
        Path.home() / ".config" / "chromium" / "screen_ai",
    ]


def find_screen_ai_dir(extra_dirs=None) -> Path | None:
    """有効な chrome_screen_ai.dll が存在する最新バージョンディレクトリを返す（未検出時は None）."""
    candidates: list[Path] = []
    if extra_dirs is not None:
        for item in extra_dirs:
            if item:
                candidates.append(Path(item))
    else:
        env_dir = str(
            os.environ.get("SCREEN_AI_DIR")
            or os.environ.get("IMEKORA_SCREEN_AI_DIR")
            or ""
        ).strip()
        if env_dir:
            candidates.append(Path(env_dir))
        candidates.extend(_default_component_bases())

    for base in candidates:
        if not base.exists():
            continue
        if (base / LIB_NAME).is_file():
            return base
        if base.is_dir():
            subdirs = [p for p in base.iterdir() if p.is_dir()]
            subdirs.sort(key=lambda p: _version_sort_key(p.name), reverse=True)
            for sub in subdirs:
                if (sub / LIB_NAME).is_file():
                    return sub
    return None


def is_screen_ai_available(extra_dirs=None) -> bool:
    """ScreenAI DLL が探索可能かどうかを返す（軽量チェック・ロードは行わない）."""
    return find_screen_ai_dir(extra_dirs=extra_dirs) is not None


# ---------------------------------------------------------------------------
# Protobuf wire-format decoder for chrome_screen_ai.VisualAnnotation
# ---------------------------------------------------------------------------


def _decode_varint(data: bytes, pos: int) -> tuple[int, int]:
    result = shift = 0
    while True:
        b = data[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7


def _decode_raw(data: bytes) -> list[tuple[int, int, object]]:
    pos = 0
    items: list[tuple[int, int, object]] = []
    while pos < len(data):
        try:
            tag, pos = _decode_varint(data, pos)
        except (IndexError, ValueError):
            break
        fn, wt = tag >> 3, tag & 7
        if wt == 0:
            val, pos = _decode_varint(data, pos)
        elif wt == 1:
            if pos + 8 > len(data):
                break
            val = struct.unpack("<d", data[pos:pos + 8])[0]
            pos += 8
        elif wt == 2:
            try:
                length, pos = _decode_varint(data, pos)
            except (IndexError, ValueError):
                break
            if pos + length > len(data):
                break
            val = data[pos:pos + length]
            pos += length
        elif wt == 5:
            if pos + 4 > len(data):
                break
            val = struct.unpack("<f", data[pos:pos + 4])[0]
            pos += 4
        else:
            break
        items.append((fn, wt, val))
    return items


def _parse_rect(data: bytes) -> tuple[int, int, int, int, float]:
    x = y = w = h = 0
    angle = 0.0
    for fn, wt, val in _decode_raw(data):
        if fn == 1 and wt == 0:
            x = int(val)
        elif fn == 2 and wt == 0:
            y = int(val)
        elif fn == 3 and wt == 0:
            w = int(val)
        elif fn == 4 and wt == 0:
            h = int(val)
        elif fn == 5 and wt == 5:
            angle = float(val)
    return x, y, w, h, angle


def _parse_word_confidence(data: bytes) -> float | None:
    conf: float | None = None
    for fn, wt, val in _decode_raw(data):
        if fn == 15 and wt == 5:
            conf = float(val)
    return conf


def _parse_line_dict(data: bytes) -> dict:
    text = ""
    language = ""
    block_id = 0
    confidence: float | None = None
    word_confs: list[float] = []
    x = y = w = h = 0
    angle = 0.0

    for fn, wt, val in _decode_raw(data):
        if fn == 1 and wt == 2:
            wc = _parse_word_confidence(val)
            if wc is not None and wc > 0.0:
                word_confs.append(wc)
        elif fn == 2 and wt == 2:
            x, y, w, h, angle = _parse_rect(val)
        elif fn == 3 and wt == 2:
            text = bytes(val).decode("utf-8", errors="replace")
        elif fn == 4 and wt == 2:
            language = bytes(val).decode("utf-8", errors="replace")
        elif fn == 5 and wt == 0:
            block_id = int(val)
        elif fn == 10 and wt == 5:
            confidence = float(val)

    if (confidence is None or confidence <= 0.0) and word_confs:
        confidence = sum(word_confs) / len(word_confs)

    return {
        "text": text,
        "language": language,
        "block_id": block_id,
        "confidence": confidence,
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "angle": angle,
    }


def _parse_visual_annotation(data: bytes) -> list[dict]:
    return [_parse_line_dict(val) for fn, wt, val in _decode_raw(data) if fn == 2 and wt == 2]


# ---------------------------------------------------------------------------
# ctypes DLL bindings & SkBitmap layout
# ---------------------------------------------------------------------------

_GetFileSizeFn = ctypes.CFUNCTYPE(ctypes.c_uint32, ctypes.c_char_p)
_GetFileContentFn = ctypes.CFUNCTYPE(None, ctypes.c_char_p, ctypes.c_uint32, ctypes.c_void_p)


def _read_model_file(relative_path: str) -> bytes:
    if relative_path in _FILE_CACHE:
        return _FILE_CACHE[relative_path]
    if _ACTIVE_MODEL_DIR is None:
        return b""
    full_path = _ACTIVE_MODEL_DIR / relative_path
    if not full_path.exists():
        log.warning("ScreenAI model file not found: %s", full_path)
        return b""
    data = full_path.read_bytes()
    _FILE_CACHE[relative_path] = data
    return data


@_GetFileSizeFn
def _get_file_size_cb(path: ctypes.c_char_p) -> int:
    s = path.decode("utf-8") if isinstance(path, bytes) else str(path or "")
    return len(_read_model_file(s))


@_GetFileContentFn
def _get_file_content_cb(path: ctypes.c_char_p, buf_size: int, buf: ctypes.c_void_p) -> None:
    s = path.decode("utf-8") if isinstance(path, bytes) else str(path or "")
    data = _read_model_file(s)
    n = min(len(data), buf_size)
    if n > 0 and buf:
        ctypes.memmove(buf, data[:n], n)


class _SkImageInfo(ctypes.Structure):
    _fields_ = [
        ("fColorSpace", ctypes.c_void_p),
        ("fColorType", ctypes.c_int32),
        ("fAlphaType", ctypes.c_int32),
        ("fWidth", ctypes.c_int32),
        ("fHeight", ctypes.c_int32),
    ]


class _SkPixmap(ctypes.Structure):
    _fields_ = [
        ("fPixels", ctypes.c_void_p),
        ("fRowBytes", ctypes.c_size_t),
        ("fInfo", _SkImageInfo),
    ]


class _SkBitmap(ctypes.Structure):
    _fields_ = [
        ("fPixelRef", ctypes.c_void_p),
        ("fPixmap", _SkPixmap),
        ("fFlags", ctypes.c_uint8),
    ]


class _FakeSkPixelRef(ctypes.Structure):
    """SkBitmap::isNull() が false を返すための最小スタブ."""

    _fields_ = [
        ("vtable_ptr", ctypes.c_void_p),
        ("refcount", ctypes.c_int32),
        ("_pad", ctypes.c_int32),
        ("fWidth", ctypes.c_int32),
        ("fHeight", ctypes.c_int32),
        ("fPixels", ctypes.c_void_p),
        ("fRowBytes", ctypes.c_size_t),
        ("_extra", ctypes.c_uint8 * 64),
    ]


_FAKE_VTABLE = (ctypes.c_void_p * 16)()


def _make_bitmap(pixels: bytes, width: int, height: int) -> _SkBitmap:
    row_bytes = width * 4
    pixel_buf = ctypes.create_string_buffer(pixels, len(pixels))
    addr = ctypes.addressof(pixel_buf)

    info = _SkImageInfo(
        fColorSpace=0,
        fColorType=_kBGRA_8888,
        fAlphaType=_kPremul,
        fWidth=width,
        fHeight=height,
    )
    pixmap = _SkPixmap(fPixels=addr, fRowBytes=row_bytes, fInfo=info)
    pxref = _FakeSkPixelRef(
        vtable_ptr=ctypes.addressof(_FAKE_VTABLE),
        refcount=1,
        fWidth=width,
        fHeight=height,
        fPixels=addr,
        fRowBytes=row_bytes,
    )
    bm = _SkBitmap(fPixelRef=ctypes.addressof(pxref), fPixmap=pixmap, fFlags=0)
    bm._prevent_gc = (pixel_buf, pxref)
    return bm


class ScreenAIClient:
    """ChromeScreenAI DLL クライアント（標準・日本語対応モード固定）."""

    def __init__(self, model_dir: Path):
        global _ACTIVE_MODEL_DIR
        _suppress_native_stderr()

        lib_path = model_dir / LIB_NAME
        if not lib_path.is_file():
            raise FileNotFoundError(f"ScreenAI library not found: {lib_path}")

        _ACTIVE_MODEL_DIR = model_dir
        _FILE_CACHE.clear()

        self.model_dir = model_dir
        self._dll = ctypes.CDLL(str(lib_path))
        self._bind()

        # 日本語認識を壊す SetOCRLightMode(True) は絶対に呼ばない
        self._dll.SetFileContentFunctions(_get_file_size_cb, _get_file_content_cb)
        if not bool(self._dll.InitOCRUsingCallback()):
            raise RuntimeError(f"Failed to initialize ChromeScreenAI pipeline from {model_dir}")
        self._max_dim = max(64, int(self._dll.GetMaxImageDimension() or 2048))

    def _bind(self) -> None:
        d = self._dll
        d.GetLibraryVersion.argtypes = [ctypes.POINTER(ctypes.c_uint32), ctypes.POINTER(ctypes.c_uint32)]
        d.GetLibraryVersion.restype = None
        d.SetFileContentFunctions.argtypes = [_GetFileSizeFn, _GetFileContentFn]
        d.SetFileContentFunctions.restype = None
        d.InitOCRUsingCallback.argtypes = []
        d.InitOCRUsingCallback.restype = ctypes.c_bool
        d.GetMaxImageDimension.argtypes = []
        d.GetMaxImageDimension.restype = ctypes.c_uint32
        d.PerformOCR.argtypes = [ctypes.POINTER(_SkBitmap), ctypes.POINTER(ctypes.c_uint32)]
        d.PerformOCR.restype = ctypes.c_void_p
        d.FreeLibraryAllocatedCharArray.argtypes = [ctypes.c_void_p]
        d.FreeLibraryAllocatedCharArray.restype = None

    @property
    def version(self) -> tuple[int, int]:
        major, minor = ctypes.c_uint32(), ctypes.c_uint32()
        self._dll.GetLibraryVersion(ctypes.byref(major), ctypes.byref(minor))
        return int(major.value), int(minor.value)

    @property
    def max_image_dimension(self) -> int:
        return self._max_dim

    def ocr_pil_image_lines(self, pil_img: Image.Image) -> list[dict]:
        """PIL 画像に対して OCR を実行し、行辞書リストを返す."""
        img = pil_img
        w, h = img.size
        if w <= 0 or h <= 0:
            return []
        if max(w, h) > self._max_dim:
            scale = float(self._max_dim) / float(max(w, h))
            nw = max(1, int(round(w * scale)))
            nh = max(1, int(round(h * scale)))
            img = img.resize((nw, nh), Image.Resampling.LANCZOS)

        rgba = img if img.mode == "RGBA" else img.convert("RGBA")
        width, height = rgba.size
        bgra_bytes = rgba.tobytes("raw", "BGRA")

        with _LOCK:
            bm = _make_bitmap(bgra_bytes, width, height)
            out_len = ctypes.c_uint32(0)
            ptr = self._dll.PerformOCR(ctypes.byref(bm), ctypes.byref(out_len))
            if not ptr:
                return []
            try:
                raw = ctypes.string_at(ptr, int(out_len.value))
            finally:
                self._dll.FreeLibraryAllocatedCharArray(ptr)

        return _parse_visual_annotation(raw)

    def ocr_pil_image_text(self, pil_img: Image.Image) -> str:
        """PIL 画像内の認識テキストを行ごとに改行結合して返す."""
        lines = self.ocr_pil_image_lines(pil_img)
        return "\n".join(str(ln.get("text") or "") for ln in lines if str(ln.get("text") or "").strip())


def get_screen_ai_client(extra_dirs=None) -> ScreenAIClient:
    """初期化済みの ScreenAIClient シングルトンを返す（失敗時はキャッシュしない）."""
    global _CLIENT
    with _LOCK:
        if _CLIENT is not None:
            return _CLIENT
        model_dir = find_screen_ai_dir(extra_dirs=extra_dirs)
        if model_dir is None:
            raise FileNotFoundError("chrome_screen_ai.dll が見つかりませんでした。")
        client = ScreenAIClient(model_dir)
        _CLIENT = client
        return client


def ocr_pil_image_lines(pil_img: Image.Image, extra_dirs=None) -> list[dict]:
    """シングルトン ScreenAIClient を使って PIL 画像の行リストを認識する."""
    client = get_screen_ai_client(extra_dirs=extra_dirs)
    return client.ocr_pil_image_lines(pil_img)


def ocr_pil_image_text(pil_img: Image.Image, extra_dirs=None) -> str:
    """シングルトン ScreenAIClient を使って PIL 画像の認識文字列を返す."""
    client = get_screen_ai_client(extra_dirs=extra_dirs)
    return client.ocr_pil_image_text(pil_img)
