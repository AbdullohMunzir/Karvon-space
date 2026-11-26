from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

connect_args = {"check_same_thread": False, "timeout": 30} if settings.database_url.startswith("sqlite") else {}
engine_kw = {"connect_args": connect_args}
if not settings.database_url.startswith("sqlite"):
    engine_kw["pool_pre_ping"] = True
engine = create_engine(settings.database_url, **engine_kw)


@event.listens_for(engine, "connect")
def _sqlite_fk_on(dbapi_conn, _):
    # SQLite da tashqi kalitlar sukut bo'yicha o'chiq va parallel threadlar uchun busy_timeout kerak
    if settings.database_url.startswith("sqlite"):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")
        dbapi_conn.execute("PRAGMA busy_timeout=15000")


SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
