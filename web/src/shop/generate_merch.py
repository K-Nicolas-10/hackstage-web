#!/usr/bin/env python3
"""Generate 1-of-1 artsy festival merch from BPConnect Wrapped stats via Nano Banana 3."""

from __future__ import annotations

import argparse
import io
import os
from pathlib import Path

DEFAULT_MODEL = "gemini-3.1-flash-image-preview"


def build_prompt(
    stage: str,
    artist: str,
    archetype: str,
    energy: int,
    minutes: int,
    color: str,
    style: str,
) -> str:
    intensity = "explosive high-voltage" if energy >= 90 else "hypnotic rhythmic"
    return (
        f"High-fashion streetwear studio product photograph of a single 280gsm boxy "
        f"heavyweight cotton T-shirt in {color}, laid flat and centered on a matte "
        f"dark charcoal studio backdrop (#121417) with soft gallery lighting. "
        f"Screenprint artwork across the center inspired by a festival attendee's "
        f"Wrapped stats: {intensity} visual pulse ({energy}/100 energy), "
        f"{minutes} minutes of live music, '{archetype}' persona, channeling the "
        f"sonic atmosphere of {stage} and {artist}. "
        f"Art direction: {style}, tactile risograph halftone grain, acid-lime (#c1ff36) "
        f"and ultraviolet accents. Pure graphic artwork only, no text, no letters, "
        f"no hanger, no model, 1:1 square composition."
    )


def stamp_spec_footer(image_bytes: bytes, serial: str, stats_line: str) -> bytes:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return image_bytes

    base = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    w, h = base.size
    footer_h = max(72, h // 12)
    canvas = Image.new("RGB", (w, h + footer_h), (16, 18, 20))
    canvas.paste(base, (0, 0))
    draw = ImageDraw.Draw(canvas)
    draw.line([(28, h), (w - 28, h)], fill=(43, 46, 49), width=1)
    draw.text((28, h + 16), f"BPCONNECT WRAPPED ATELIER  ·  {serial}", fill=(188, 250, 85))
    draw.text((28, h + 40), stats_line, fill=(190, 196, 200))
    out = io.BytesIO()
    canvas.save(out, format="PNG")
    return out.getvalue()


def generate_tee(args: argparse.Namespace) -> Path:
    from google import genai
    from google.genai import types

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise SystemExit("Set GEMINI_API_KEY before running generate_merch.py")

    prompt = build_prompt(
        stage=args.stage,
        artist=args.artist,
        archetype=args.archetype,
        energy=args.energy,
        minutes=args.minutes,
        color=args.color,
        style=args.style,
    )
    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=args.model,
        contents=prompt,
        config=types.GenerateContentConfig(response_modalities=["IMAGE"]),
    )

    image_bytes: bytes | None = None
    for candidate in response.candidates or []:
        for part in candidate.content.parts or []:
            if part.inline_data and part.inline_data.data:
                image_bytes = part.inline_data.data
                break
        if image_bytes:
            break

    if not image_bytes:
        raise SystemExit("Model returned no image payload.")

    stage_code = "".join(c for c in args.stage if c.isalpha())[:3].upper().ljust(3, "X")
    serial = f"BP26-NB3-{stage_code}-{args.energy:03d}-{args.minutes:03d}"
    if args.stamp:
        stats_line = f"{args.stage}  ·  {args.artist}  ·  {args.energy}/100 PEAK  ·  {args.minutes} MIN"
        image_bytes = stamp_spec_footer(image_bytes, serial, stats_line)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(image_bytes)
    print(f"Saved {serial} -> {out_path}")
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate a 1-of-1 Wrapped T-shirt with Nano Banana 3.")
    parser.add_argument("--stage", default="Main Stage")
    parser.add_argument("--artist", default="Playboi Carti")
    parser.add_argument("--archetype", default="The front-row loyalist")
    parser.add_argument("--energy", type=int, default=96)
    parser.add_argument("--minutes", type=int, default=318)
    parser.add_argument("--color", default="washed charcoal black")
    parser.add_argument(
        "--style",
        default="avant-garde topographic soundwave contours and chrome brutalist sculpture",
    )
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--stamp", action="store_true", help="Append a woven spec footer with Pillow.")
    parser.add_argument("--output", default="wrapped-tee.png")
    generate_tee(parser.parse_args())


if __name__ == "__main__":
    main()
