from __future__ import annotations

import argparse
from pathlib import Path

DEFAULT_EXTENSIONS = {
    ".py",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".json",
    ".md",
    ".sql",
    ".yml",
    ".yaml",
    ".css",
    ".scss",
    ".html",
}

DEFAULT_EXCLUDES = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    "dist",
    "build",
    ".next",
    "coverage",
    "static",
    "migrations",
}


def should_skip(path: Path, extra_excludes: set[str]) -> bool:
    excludes = DEFAULT_EXCLUDES | extra_excludes
    return any(part in excludes for part in path.parts)


def pack_repo(
    root: Path,
    targets: list[str],
    output: Path,
    extensions: set[str],
    max_file_kb: int,
    extra_excludes: set[str],
) -> tuple[int, int]:
    files_written = 0
    total_bytes = 0
    max_bytes = max_file_kb * 1024

    output.parent.mkdir(parents=True, exist_ok=True)

    with output.open("w", encoding="utf-8") as out:
        for target in targets:
            base = (root / target).resolve()
            if not base.exists():
                out.write(f"=== MISSING TARGET: {target} ===\n\n")
                continue

            candidates = [base] if base.is_file() else sorted(base.rglob("*"))

            for file_path in candidates:
                if not file_path.is_file():
                    continue
                if file_path.resolve() == output.resolve():
                    continue
                if should_skip(file_path.relative_to(root), extra_excludes):
                    continue
                if file_path.suffix.lower() not in extensions:
                    continue
                if file_path.name.startswith(".env"):
                    continue

                size = file_path.stat().st_size
                rel = file_path.relative_to(root)

                if size > max_bytes:
                    out.write(
                        f"=== SKIPPED (>{max_file_kb} KB): {rel} ===\n\n"
                    )
                    continue

                try:
                    content = file_path.read_text(encoding="utf-8")
                except UnicodeDecodeError:
                    out.write(f"=== SKIPPED (BINARY/ENCODING): {rel} ===\n\n")
                    continue

                out.write(f"=== FILE: {rel} ===\n")
                out.write(content)
                if not content.endswith("\n"):
                    out.write("\n")
                out.write("\n")

                files_written += 1
                total_bytes += size

    return files_written, total_bytes


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Собирает код бэка и фронта в один дамп для AI-ревью."
    )
    parser.add_argument("--root", type=Path, default=Path("."), help="Корень репо")
    parser.add_argument(
        "--targets",
        nargs="+",
        default=["backend/src", "frontend/src", "SPEC_3.md"],
        help="Папки или файлы для упаковки",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("code_dump_full.txt"),
        help="Выходной файл",
    )
    parser.add_argument(
        "--max-kb",
        type=int,
        default=250,
        help="Максимальный размер одного файла в КБ",
    )
    parser.add_argument(
        "--exclude",
        nargs="*",
        default=[],
        help="Дополнительные папки/имена для исключения",
    )
    args = parser.parse_args()

    root = args.root.resolve()
    output = args.out if args.out.is_absolute() else root / args.out

    count, size = pack_repo(
        root=root,
        targets=args.targets,
        output=output,
        extensions=DEFAULT_EXTENSIONS,
        max_file_kb=args.max_kb,
        extra_excludes=set(args.exclude),
    )
    print(f"Готово: {count} файлов, ~{size / 1024:.1f} КБ -> {output}")


if __name__ == "__main__":
    main()