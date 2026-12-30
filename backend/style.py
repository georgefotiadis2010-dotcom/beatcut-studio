"""Look and edit settings for a project's videos."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field


CaptionStyle = Literal[
    "simple", "tiktok", "brat", "bold", "subtitle", "blur", "ink",
    "glitch", "handwritten", "cursive", "elegant", "edgy", "hollow",
    # legacy aliases kept for backward compatibility with older projects
    "minimal", "karaoke", "neon", "label", "poster",
    "film", "marker", "signal", "wire", "typed",
]


class Style(BaseModel):
    cut_density: Literal["0.5", "1", "2", "4", "dynamic"] = "2"  # beats per cut

    hook_text: str = Field("", max_length=120)
    # Extra hooks; versions take turns through hook_text and these.
    more_hooks: list[Annotated[str, Field(max_length=120)]] = Field([], max_length=4)
    hook_size: int = Field(84, ge=48, le=140)  # pixels in the 1080x1920 video
    hook_position: Literal["top", "upper-mid", "center"] = "top"
    hook_duration: float = Field(0.0, ge=0.0, le=60.0)  # seconds (0 = full video)

    # Versions take turns through these.
    caption_styles: list[CaptionStyle] = Field(["blur", "brat", "bold"], min_length=1)
    show: Literal["both", "lyrics", "hook", "none"] = "lyrics"
    text_color: str = Field("#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    accent: str = Field("#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    invert: bool = False
    text_shadow: bool = False
    text_shadow_amount: float = Field(0.35, ge=0.0, le=1.0)
    lyric_scale: float = Field(1.0, ge=0.65, le=1.45)
    lyric_position: Literal["top", "center", "bottom"] = "center"
    safe_zone: bool = True

    beat_zoom: bool = True
    dark_overlay: int = Field(15, ge=0, le=50)  # percent
    bars: bool = False  # black strips, like a widescreen film
    bar_mode: Literal["cinematic", "subtle"] = "cinematic"
    video_filter: Literal[
        "none", "teal", "golden", "midnight", "matte", "digicam", "vhs",
        "dots", "godrays", "monitor", "bw", "flash", "film", "phosphor",
        # legacy aliases kept for backward compatibility with older projects
        "mono", "noir", "warm", "cool", "dream", "fade", "punch", "sepia",
    ] = "none"
    dots_size: float = Field(0.28, ge=0.0, le=1.0)
    dots_color: Literal["white", "color"] = "white"
    monitor_scheme: Literal["blue", "ice", "amber", "cyan", "pink", "rgb"] = "ice"
    phosphor_scheme: Literal["green", "amber", "cyan", "pink", "blue", "mono"] = "green"
    phosphor_mode: Literal["dot", "crt", "dither"] = "dot"
    phosphor_density: Literal["fine", "med", "bold"] = "med"
    flash_mode: Literal["noir", "trix", "strobe"] = "noir"
    flash_glow: float = Field(0.72, ge=0.0, le=1.0)
    filter_intensity: float = Field(1.0, ge=0.0, le=1.0)
    grain: int = Field(0, ge=0, le=100)  # percent
    vignette: bool = False

    # Cover art shown for the last few seconds.
    ending: bool = False
    ending_text: str = Field("", max_length=60)
    ending_seconds: int = Field(3, ge=2, le=5)

    variant_count: int = Field(3, ge=1, le=50)

    # Optional automation & polish settings
    seamless_loop: bool = False
    transition: Literal["none", "flash", "zoom", "glitch", "dip"] = "none"
    speed_ramp: bool = False
    auto_color_match: bool = False


def complete(saved: dict) -> dict:
    """Saved settings with anything added since filled in."""
    saved = dict(saved)
    if "caption_style" in saved:  # from when a project had just one
        saved.setdefault("caption_styles", [saved.pop("caption_style")])
        saved.pop("caption_style", None)
    return {**Style().model_dump(), **saved}


# These belong to a song, so templates leave them alone.
SONG_FIELDS = {"hook_text", "more_hooks", "ending", "ending_text"}


def as_template(style: Style) -> dict:
    return style.model_dump(exclude=SONG_FIELDS)
