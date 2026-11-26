"""Boshqaruv buyruqlari: python -m app.cli create-admin --email a@b.uz --name "Ism"
Parol buyruq qatorida BERILMAYDI (tarixga tushadi): so'raladi yoki KARVON_ADMIN_PASSWORD muhit o'zgaruvchisidan olinadi."""
import argparse
import getpass
import os
import sys
from datetime import datetime, timezone

from . import models as m
from .database import SessionLocal
from .security import hash_password, normalize_email, password_problem, valid_email


def create_admin(email: str, name: str, password: str) -> str:
    email = normalize_email(email)
    if not valid_email(email):
        return "Email noto'g'ri"
    problem = password_problem(password, email)
    if problem:
        return problem
    with SessionLocal() as db:
        if db.query(m.User).filter_by(email=email).first():
            return "Bu email allaqachon mavjud"
        db.add(m.User(email=email, password_hash=hash_password(password), full_name=name, role="admin", is_active=1,
                      created_at=datetime.now(timezone.utc).isoformat(timespec="seconds")))
        db.commit()
    return ""


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="app.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ca = sub.add_parser("create-admin")
    ca.add_argument("--email", required=True)
    ca.add_argument("--name", required=True)
    args = ap.parse_args(argv)
    password = os.environ.get("KARVON_ADMIN_PASSWORD") or getpass.getpass("Parol: ")
    err = create_admin(args.email, args.name, password)
    print(err or "Administrator yaratildi")
    return 1 if err else 0


if __name__ == "__main__":
    sys.exit(main())
