"""Project metadata, kept in workspace/projects.json keyed by project id."""

import json
import os
import threading

import config

_lock = threading.Lock()


def save_project(project: dict) -> None:
    with _lock:
        projects = json.loads(config.PROJECTS_FILE.read_text())
        projects[project["id"]] = project
        # Write then swap, so a crash can't leave a half-written file.
        temp = config.PROJECTS_FILE.with_suffix(".tmp")
        temp.write_text(json.dumps(projects))
        os.replace(temp, config.PROJECTS_FILE)
