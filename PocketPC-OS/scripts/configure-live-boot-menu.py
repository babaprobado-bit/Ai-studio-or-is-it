#!/usr/bin/env python3
"""Add a separate, opt-in persistence entry to a live-build ISOLINUX menu."""

from pathlib import Path
import re
import sys


NORMAL_LABEL = "live-@FLAVOUR@"
PERSISTENT_LABEL = "live-pocketpc-persistent"
PERSISTENCE_ARGUMENTS = ("persistence", "persistence-label=persistence")


def label_rows(lines):
    rows = []
    for index, line in enumerate(lines):
        match = re.match(r"^\s*label\s+(\S+)", line, re.IGNORECASE)
        if match:
            rows.append((index, match.group(1)))
    return rows


def add_persistent_entry(source):
    lines = source.splitlines()
    rows = label_rows(lines)
    if any(name == PERSISTENT_LABEL for _, name in rows):
        raise ValueError("PocketPC persistent entry already exists")

    normal_index = next(
        (index for index, name in rows if name == NORMAL_LABEL), None
    )
    if normal_index is None:
        raise ValueError(f"Could not find normal Live entry: {NORMAL_LABEL}")

    section_end = next(
        (index for index, _ in rows if index > normal_index), len(lines)
    )
    normal_section = lines[normal_index:section_end]
    persistent_section = []
    append_count = 0
    menu_label_found = False

    for line in normal_section:
        stripped = line.strip()
        if re.match(r"^label\s+", stripped, re.IGNORECASE):
            persistent_section.append(f"label {PERSISTENT_LABEL}")
            continue
        if re.match(r"^menu\s+default\s*$", stripped, re.IGNORECASE):
            continue
        if re.match(r"^menu\s+label\b", stripped, re.IGNORECASE):
            indent = line[:len(line) - len(line.lstrip())]
            persistent_section.append(
                f"{indent}menu label PocketPC Live (persistent storage)"
            )
            menu_label_found = True
            continue
        append_match = re.match(r"^(\s*)append(?:\s+)(.*)$", line, re.IGNORECASE)
        if append_match:
            if append_count:
                raise ValueError("Normal Live entry has multiple append directives")
            indent, arguments = append_match.groups()
            tokens = arguments.split()
            if any(token == "persistence" or token.startswith("persistence-label=")
                   for token in tokens):
                raise ValueError("Normal Live entry unexpectedly enables persistence")
            tokens.extend(PERSISTENCE_ARGUMENTS)
            persistent_section.append(f"{indent}append {' '.join(tokens)}")
            append_count += 1
            continue
        persistent_section.append(line)

    if append_count != 1:
        raise ValueError("Normal Live entry must contain exactly one append directive")
    if not menu_label_found:
        persistent_section.insert(
            1, "    menu label PocketPC Live (persistent storage)"
        )

    updated = (
        lines[:section_end]
        + [""]
        + persistent_section
        + lines[section_end:]
    )
    return "\n".join(updated).rstrip() + "\n"


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 1:
        print(f"Usage: {Path(sys.argv[0]).name} LIVE_CFG_TEMPLATE", file=sys.stderr)
        return 2
    path = Path(args[0])
    try:
        updated = add_persistent_entry(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"Could not configure PocketPC live menu: {exc}", file=sys.stderr)
        return 1
    path.write_text(updated, encoding="utf-8")
    print("Added opt-in PocketPC persistent Live entry.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
