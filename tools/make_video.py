#!/usr/bin/env python
"""make_video.py — demo-video assembler skeleton for video/script.md (P6 production tool).

Modes:
  --dry  (DEFAULT): validate scene config, list missing screenshots, print the
            consolidated TTS block. Exit 0 on valid config REGARDLESS of missing frames.
  --build (implemented, NOT run until deploy + screenshots exist): refuses when any
            screenshot is missing; hard-asserts total <= 180 s; renders frames with PIL,
            narrates via PowerShell System.Speech, assembles with the imageio-ffmpeg binary.

SCENES below is TRANSCRIBED from video/script.md — keep in sync (any change to either
must be made in both places; script.md remains the human-owned source of truth).
"""
from __future__ import annotations

from pathlib import Path

# ---------------------------------------------------------------------------
# Transcribed from video/script.md; keep in sync.
# Runtime math from script.md ("proof of <= 3:00"): S1..S11 =
#   20+10+20+15+20+15+20+10+20+15+15 = 180 s = exactly the 3:00 cap.
# Pre-decided trim rule if the record overruns (verbatim from script.md): shorten S9
# to 15 s (drop the cost-table hold) and S2 to 8 s, buying 7 s of slack without
# touching the Revision-2 headline order. Apply the trim HERE (and in script.md)
# before any --build; this tool hard-asserts total <= 180 regardless.
# Scenes with multiple screenshots split their seconds evenly across frame holds
# (deterministic; no motion — still frames only).
#
# v2.1 RECUT (synced with video/script.md S6): the old "RM2/week" beat referenced a tier
# that does not exist in the shipped ladder (RM25/RM50/RM100 are one-time campaign asks;
# recurring weekly amounts come from patronMatch's documented heuristic). S6 narration now
# uses the patron-pledge framing with the heuristic label visible in-frame. Scene seconds,
# ids, and screenshot filenames are UNCHANGED (total still exactly 180 s); every scene slot
# maps to a producible capture state per script.md's "Scene <-> UI-state mapping".
#
# v2.2 FACT-CHECK (synced with video/script.md): S7 narration aligned to shipped donor.js —
# the resurface panel ranks the seeded SYNTHETIC demo-donor sample (top 10, no replay handler,
# rows are donors not pets) and renders the pedigree + weak-signal honesty band-note verbatim;
# the old "brings Luna back / modeled reason" beat described unshipped behavior. Model-chip
# language canonicalized to "gbdt-v1 sha256-pinned JSON trees + rules-arm coefficients,
# manifest-verified". Seconds/ids/filenames unchanged (total still exactly 180 s).
# ---------------------------------------------------------------------------

SCENES = [
    {"id": "S1", "seconds": 20,
     "screenshots": ["s01_photolab_initial_kuro.png", "s01b_photolab_midscrub_kuro.png"],
     "narration": "This editor runs on shipped JSON model files. Every knob moves a fitted score inside an honest band."},
    {"id": "S2", "seconds": 10,
     "screenshots": ["s02_photolab_provenance_hover_kuro.png"],
     "narration": "Hover any number to see its dataset, validation scheme, metric, and trust tier. Failures stay visible."},
    {"id": "S3", "seconds": 20,
     "screenshots": ["s03_triage_decline_pixel.png"],
     "narration": "Pixel is calm and photogenic. The triage card declines fundraising for him. Visibility only, costs RM0."},
    {"id": "S4", "seconds": 15,
     "screenshots": ["s04_triage_route_kuro_photohelp.png"],
     "narration": "Kuro waits longer and his photos undersell him. The card routes him to photo help first."},
    {"id": "S5", "seconds": 20,
     "screenshots": ["s05_patronmatch_luna_result.png"],
     "narration": "A short quiz maps your giving style to one pet. Your match: Luna, with a reason."},
    {"id": "S6", "seconds": 15,
     "screenshots": ["s06_checkout_simulated_luna.png", "s06b_streak_week1_donorhome.png"],
     "narration": "The suggested weekly ask is a labeled heuristic. Checkout stays simulated and clearly marked."},
    {"id": "S7", "seconds": 20,
     "screenshots": ["s07_resurface_panel_week2.png"],
     "narration": "Return visits grow your streak, and the panel surfaces at-risk donors with honest, labeled scores."},
    {"id": "S8", "seconds": 10,
     "screenshots": ["s08_urgency_board.png"],
     "narration": "One model ranks every listing by long-stay risk, trained on real adoption records."},
    {"id": "S9", "seconds": 20,
     "screenshots": ["s09a_cost_table.png", "s09b_botburst_flags.png"],
     "narration": "Hosting costs nothing because scoring runs in your browser. Bot bursts get flagged."},
    {"id": "S10", "seconds": 15,
     "screenshots": ["s10_honesty_close.png"],
     "narration": "We label what is real, what is simulated, and what we do not claim."},
    {"id": "S11", "seconds": 15,
     "screenshots": ["s11_title_card.png"],
     "narration": "Everything is public: the writeup, notebook, code, and live site."},
]

# Optional checklist item from script.md that is NOT part of any scene (captured only
# if the operator confirms starter-photo usage; thread 770040):
OPTIONAL_SCREENSHOT = "s16_attributed_starter_pet.png"

SCREENSHOT_DIR = "docs/screenshots"
OUTPUT_MP4 = "video/brightpaws_walkthrough.mp4"
TOTAL_CAP_S = 180
FRAME_SIZE = (1280, 720)


def validate_config():
    """Returns (errors, warnings). Hard config errors make even --dry exit non-zero."""
    errors, warnings = [], []
    ids = [s["id"] for s in SCENES]
    if len(set(ids)) != len(ids):
        errors.append("duplicate scene ids")
    expected = [f"S{i}" for i in range(1, 12)]
    if ids != expected:
        warnings.append(f"scene id order {ids} differs from S1..S11 (transcription drift?)")
    names = []
    for s in SCENES:
        if not isinstance(s["seconds"], int) or s["seconds"] <= 0:
            errors.append(f"{s['id']}: seconds must be a positive int, got {s['seconds']!r}")
        if not s.get("narration", "").strip():
            errors.append(f"{s['id']}: empty narration")
        for shot in s["screenshots"]:
            names.append(shot)
    dupes = sorted({n for n in names if names.count(n) > 1})
    if dupes:
        errors.append(f"screenshot names not unique across scenes: {dupes}")
    total = sum(s["seconds"] for s in SCENES)
    if total > TOTAL_CAP_S:
        errors.append(f"scene seconds sum to {total} > cap {TOTAL_CAP_S}; apply the pre-decided trim rule (S9->15, S2->8)")
    return errors, warnings


def missing_screenshots(root):
    d = root / "docs" / "screenshots"
    required = [shot for s in SCENES for shot in s["screenshots"]]
    if not d.exists():
        return required, True  # directory itself absent
    return [shot for shot in required if not (d / shot).exists()], False


def dry(root):
    errors, warnings = validate_config()
    total = sum(s["seconds"] for s in SCENES)
    print("=" * 74)
    print("SCENE CONFIG (transcribed from video/script.md)")
    print("=" * 74)
    cum = 0
    for s in SCENES:
        cum += s["seconds"]
        shots = ", ".join(s["screenshots"])
        print(f"  {s['id']:<4} {s['seconds']:>3}s (cum {cum:>3}s)  shots: {shots}")
    print(f"  TOTAL {total}s / cap {TOTAL_CAP_S}s -> {'OK' if total <= TOTAL_CAP_S else 'OVER CAP'}")
    print("  trim rule on record (pre-decided, script.md): S9 20->15s and S2 10->8s buys 7s slack")
    for w in warnings:
        print(f"  [warn] {w}")
    for e in errors:
        print(f"  [ERROR] {e}")

    missing, dir_absent = missing_screenshots(root)
    print()
    print("=" * 74)
    print(f"SCREENSHOTS ({'directory ABSENT' if dir_absent else 'checked'} under docs/screenshots/)")
    print("=" * 74)
    all_names = [shot for s in SCENES for shot in s["screenshots"]]
    print(f"  required by scenes: {len(all_names)} | missing: {len(missing)}")
    for m_ in missing:
        print(f"    MISSING {m_}")
    if not dir_absent:
        extra = sorted(p.name for p in (root / "docs" / "screenshots").glob("*.png"))
        unused = [e for e in extra if e not in all_names and e != OPTIONAL_SCREENSHOT]
        if unused:
            print(f"  [info] present but unused by scenes: {unused}")
    print(f"  optional checklist item (not scene-bound): {OPTIONAL_SCREENSHOT}")

    print()
    print("=" * 74)
    print("CONSOLIDATED TTS TEXT (one line per scene, in order; feed to PowerShell System.Speech)")
    print("=" * 74)
    for s in SCENES:
        print(s["narration"])

    ok = not errors and total <= TOTAL_CAP_S
    print(f"\nDRY RESULT: {'PASS (exit 0)' if ok else 'FAIL: ' + str(errors)} — "
          f"{len(missing)} screenshot(s) still missing (expected before capture)")
    return 0 if ok else 1


# ---------------------------------------------------------------------------
# BUILD MODE — implemented per the brief; NOT run until deploy + screenshots exist.
# Pipeline: PIL frames (letterboxed 1280x720 stills, no motion) -> PowerShell
# System.Speech WAV narration per scene (+ .srt sidecar subtitles) -> ffmpeg
# fragments (imageio-ffmpeg binary; -loop 1 frame hold at exactly the scene's
# seconds, audio padded/trimmed to fit) -> concat demuxer -> final MP4.
# Multi-shot scenes split their seconds evenly across holds (deterministic).
# ---------------------------------------------------------------------------

def render_frame(src_png: Path, dst_png: Path):
    """Letterbox a screenshot onto an exact 1280x720 frame: contain-fit, never
    upscale (captures are 1920x1080 per script.md's checklist; smaller sources
    would be padded, not enlarged)."""
    from PIL import Image
    with Image.open(src_png) as im:
        im = im.convert("RGB")
        w, h = im.size
        scale = min(FRAME_SIZE[0] / w, FRAME_SIZE[1] / h, 1.0)
        nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
        canvas = Image.new("RGB", FRAME_SIZE, (12, 12, 16))
        canvas.paste(im.resize((nw, nh), Image.LANCZOS) if (nw, nh) != (w, h) else im,
                     ((FRAME_SIZE[0] - nw) // 2, (FRAME_SIZE[1] - nh) // 2))
        canvas.save(dst_png)


def render_title_card(lines, dst_png: Path):
    """Utility for card-only scenes / end-card regeneration (none of the current
    11 scenes are card-only; kept available per the production spec)."""
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGB", FRAME_SIZE, (12, 12, 16))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 40)
        small = ImageFont.truetype("arial.ttf", 26)
    except OSError:
        font = small = ImageFont.load_default()
    y = 120
    for i, line in enumerate(lines):
        draw.text((80, y), line, fill=(240, 240, 245), font=font if i == 0 else small)
        y += 70 if i == 0 else 48
    img.save(dst_png)


def synthesize_narration(text: str, wav_path: Path):
    """Per-scene narration WAV via PowerShell System.Speech (temp-file synthesis).

    'Subtitles method' interpretation (documented): SpeechSynthesizer has no subtitle
    API; we therefore ALSO emit a matching .srt sidecar per scene from the same text,
    giving the editor real captions alongside the audio. One line at a time per
    script.md's TTS section (~0.8 s pauses fall out of per-scene segment boundaries).
    """
    import subprocess
    ps = f'''
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToWaveFile("{wav_path}")
$synth.Speak("{text.replace('"', '`"')}")
$synth.Dispose()
'''
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True, capture_output=True)
    srt = wav_path.with_suffix(".srt")
    srt.write_text("1\n00:00:00,000 --> 00:00:%02d,000\n%s\n" % (max(1, round(wav_seconds_estimate(text))), text),
                   encoding="utf-8")


def wav_seconds_estimate(text: str) -> float:
    """Rough speech-duration estimate (~2.6 words/s at normal rate) for the sidecar only."""
    return len(text.split()) / 2.6


def build(root: Path):
    import shutil
    import subprocess
    import tempfile

    errors, _ = validate_config()
    if errors:
        print("BUILD REFUSED — config invalid:", errors)
        return 1
    total = sum(s["seconds"] for s in SCENES)
    assert total <= TOTAL_CAP_S, f"scene total {total}s exceeds cap {TOTAL_CAP_S}s (apply trim rule)"

    missing, _ = missing_screenshots(root)
    if missing:
        print(f"BUILD REFUSED — {len(missing)} screenshot(s) missing from docs/screenshots/:")
        for m_ in missing:
            print("   ", m_)
        return 1

    import imageio_ffmpeg
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    shot_dir = root / "docs" / "screenshots"
    out_mp4 = root / OUTPUT_MP4
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="bf_video_") as td:
        tmp = Path(td)
        frag_list = []
        for s in SCENES:
            n_shots = len(s["screenshots"])
            seg = s["seconds"] / n_shots          # even split across holds (deterministic)
            wav = tmp / f"{s['id']}.wav"
            synthesize_narration(s["narration"], wav)
            shutil.copyfile(wav.with_suffix(".srt"), out_mp4.parent / f"{s['id'].lower()}_narration.srt")
            for si, shot in enumerate(s["screenshots"]):
                frame = tmp / f"{s['id']}_{si}.png"
                render_frame(shot_dir / shot, frame)
                frag = tmp / f"{s['id']}_{si}.mp4"
                # still-frame hold of exactly `seg` seconds; narration padded/trimmed to fit
                cmd = [ffmpeg, "-y",
                       "-loop", "1", "-framerate", "24", "-t", f"{seg:.3f}", "-i", str(frame),
                       "-i", str(wav),
                       "-filter_complex", "[1:a]apad[a]",
                       "-map", "0:v", "-map", "[a]", "-t", f"{seg:.3f}",
                       "-vf", f"scale={FRAME_SIZE[0]}:{FRAME_SIZE[1]}:force_original_aspect_ratio=decrease,pad={FRAME_SIZE[0]}:{FRAME_SIZE[1]}:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
                       "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-r", "24",
                       "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
                       str(frag)]
                subprocess.run(cmd, check=True, capture_output=True)
                frag_list.append(frag)
        concat_txt = tmp / "concat.txt"
        concat_txt.write_text("".join(f"file '{f.as_posix()}'\n" for f in frag_list), encoding="utf-8")
        subprocess.run([ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                        "-c", "copy", str(out_mp4)], check=True, capture_output=True)

    # duration verification: config sum is the source of truth; assert cap holds
    assert out_mp4.exists() and out_mp4.stat().st_size > 0, "assembly produced no output"
    print(f"BUILT {out_mp4.relative_to(root).as_posix()} — total {total}s (cap {TOTAL_CAP_S}s), "
          f"{sum(len(s['screenshots']) for s in SCENES)} frame holds, narration sidecars .srt copied to {out_mp4.parent.name}/")
    return 0


def main() -> int:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__)
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--dry", action="store_true", help="validate + report only (default)")
    mode.add_argument("--build", action="store_true", help="production assembly (refuses without all screenshots)")
    args = ap.parse_args()

    if args.build:
        return build(Path(__file__).resolve().parent.parent)
    return dry(Path(__file__).resolve().parent.parent)


if __name__ == "__main__":
    raise SystemExit(main())