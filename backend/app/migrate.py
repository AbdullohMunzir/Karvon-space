"""Sxemani migratsiyalar orqali yangilash: `python -m app.migrate`.

- bo'sh baza: 0001 dan oxirigacha
- eski (migratsiyasiz, create_all) baza: chizig'i 0001 ga mos bo'lgani uchun avval `stamp 0001`, keyin yangilanadi
- hech qachon jadval/ma'lumotni o'chirmaydi (faqat qo'shuvchi migratsiyalar)
"""
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from .database import engine

ROOT = Path(__file__).resolve().parent.parent


def alembic_config(url: str | None = None) -> Config:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    if url:
        import argparse
        cfg.cmd_opts = argparse.Namespace(x=[f"url={url}"])
    return cfg


def ensure_schema() -> str:
    tables = set(inspect(engine).get_table_names())
    cfg = alembic_config()
    if "alembic_version" not in tables and "venues" in tables:
        command.stamp(cfg, "0001")
        action = "eski baza 0001 deb belgilandi, "
    else:
        action = ""
    command.upgrade(cfg, "head")
    return action + "sxema yangilandi (head)"


if __name__ == "__main__":
    print(ensure_schema())
