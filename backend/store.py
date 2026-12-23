"""Project metadata, kept in workspace/projects.json keyed by project id."""

import json
import os
import threading

import config

_lock = threading.Lock()


def _read() -> dict:
    return json.loads(config.PROJECTS_FILE.read_text())


def _write(projects: dict) -> None:
    # Write then swap, so a crash can't leave a half-written file.
    temp = config.PROJECTS_FILE.with_suffix(".tmp")
    temp.write_text(json.dumps(projects))
    os.replace(temp, config.PROJECTS_FILE)


def list_projects() -> list[dict]:
    with _lock:
        return list(_read().values())


def get_project(project_id: str) -> dict | None:
    with _lock:
        return _read().get(project_id)


def save_project(project: dict) -> None:
    with _lock:
        projects = _read()
        projects[project["id"]] = project
        _write(projects)


def update_project(project_id: str, changes: dict) -> dict:
    with _lock:
        projects = _read()
        projects[project_id].update(changes)
        _write(projects)
        return projects[project_id]
