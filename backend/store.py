"""JSON metadata files in the workspace, each keyed by id."""

import json
import os
import tempfile
import threading
from collections.abc import Callable
from pathlib import Path

import config

_lock = threading.Lock()


def _read(path: Path) -> dict:
    return json.loads(path.read_text())


def _write(path: Path, items: dict) -> None:
    # Write to a temp file in the same dir, fsync, then swap atomically.
    fd, raw_temp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.stem}-", suffix=".tmp")
    temp = Path(raw_temp)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(items, handle)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, path)
    except BaseException:
        temp.unlink(missing_ok=True)
        raise


def _list(path: Path) -> list[dict]:
    with _lock:
        return list(_read(path).values())


def _get(path: Path, item_id: str) -> dict | None:
    with _lock:
        return _read(path).get(item_id)


def _save(path: Path, item: dict) -> None:
    with _lock:
        items = _read(path)
        items[item["id"]] = item
        _write(path, items)


def _delete(path: Path, item_id: str) -> None:
    with _lock:
        items = _read(path)
        items.pop(item_id, None)
        _write(path, items)


def list_projects() -> list[dict]:
    return _list(config.PROJECTS_FILE)


def get_project(project_id: str) -> dict | None:
    return _get(config.PROJECTS_FILE, project_id)


def save_project(project: dict) -> None:
    _save(config.PROJECTS_FILE, project)


def mutate_project(project_id: str, updater: Callable[[dict], None]) -> dict | None:
    """Atomically read, mutate in place, and save one project under _lock."""
    with _lock:
        projects = _read(config.PROJECTS_FILE)
        project = projects.get(project_id)
        if project is None:
            return None
        updater(project)
        _write(config.PROJECTS_FILE, projects)
        return project


def update_project(project_id: str, changes: dict) -> dict | None:
    return mutate_project(project_id, lambda project: project.update(changes))


def delete_project(project_id: str) -> None:
    _delete(config.PROJECTS_FILE, project_id)


def list_clips() -> list[dict]:
    return _list(config.CLIPS_FILE)


def get_clip(clip_id: str) -> dict | None:
    return _get(config.CLIPS_FILE, clip_id)


def save_clip(clip: dict) -> None:
    _save(config.CLIPS_FILE, clip)


def delete_clip(clip_id: str) -> None:
    _delete(config.CLIPS_FILE, clip_id)


def list_boards() -> list[dict]:
    return _list(config.BOARDS_FILE)


def save_board(board: dict) -> None:
    _save(config.BOARDS_FILE, board)


def delete_board(board_id: str) -> None:
    _delete(config.BOARDS_FILE, board_id)


def list_templates() -> list[dict]:
    return _list(config.TEMPLATES_FILE)


def save_template(template: dict) -> None:
    _save(config.TEMPLATES_FILE, template)


def delete_template(template_id: str) -> None:
    _delete(config.TEMPLATES_FILE, template_id)
