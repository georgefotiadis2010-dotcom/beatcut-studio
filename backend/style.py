"""Look and edit settings for a project's videos."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field


CaptionStyle = Literal[
    "bold", "minimal", "karaoke", "neon", "label", "poster",
    "film", "marker", "signal", "wire", "typed",
]


class Style(BaseModel):
    cut_density: Literal["1", "2", "4", "dynamic"] = "2"  # beats per cut

    hook_text: str = Field("", max_length=120)
    # Extra hooks; versions take turns through hook_text and these.
    more_hooks: list[Annotated[str, Field(max_length=120)]] = Field([], max_length=4)
    hook_size: int = Field(84, ge=48, le=140)  # pixels in the 1080x1920 video
    hook_position: Literal["top", "upper-mid", "center"] = "top"

    # Versions take turns through these.
    caption_styles: list[CaptionStyle] = Field(["bold"], min_length=1)
    show: Literal["both", "lyrics", "hook", "none"] = "both"
    text_color: str = Field("#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    accent: str = Field("#ffd400", pattern=r"^#[0-9a-fA-F]{6}$")
    safe_zone: bool = True

    beat_zoom: bool = True
    dark_overlay: int = Field(15, ge=0, le=50)  # percent
    bars: bool = False  # black strips, like a widescreen film
    grain: int = Field(0, ge=0, le=100)  # percent
    vignette: bool = False

    # Cover art shown for the last few seconds.
    ending: bool = False
    ending_text: str = Field("", max_length=60)
    ending_seconds: int = Field(3, ge=2, le=5)

    variant_count: int = Field(3, ge=1, le=50)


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
