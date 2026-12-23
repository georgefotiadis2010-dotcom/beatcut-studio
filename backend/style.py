"""Look and edit settings for a project's videos."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field


class Style(BaseModel):
    cut_density: Literal["1", "2", "4", "dynamic"] = "2"  # beats per cut

    hook_text: str = Field("", max_length=120)
    # Extra hooks; versions take turns through hook_text and these.
    more_hooks: list[Annotated[str, Field(max_length=120)]] = Field([], max_length=4)
    hook_size: int = Field(84, ge=48, le=140)  # pixels in the 1080x1920 video
    hook_position: Literal["top", "upper-mid", "center"] = "top"

    caption_style: Literal["bold", "minimal", "karaoke"] = "bold"
    accent: str = Field("#ffd400", pattern=r"^#[0-9a-fA-F]{6}$")
    safe_zone: bool = True

    beat_zoom: bool = True
    dark_overlay: int = Field(15, ge=0, le=50)  # percent
    variant_count: Literal[1, 3, 5] = 3
