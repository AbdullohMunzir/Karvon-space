"""Avtomatik fon SLA expiry ishchisi (FastAPI lifespan bilan ishga tushadi va toza yopiladi)."""
import asyncio
import logging

from ..config import settings
from ..database import SessionLocal
from . import booking_svc

log = logging.getLogger("karvon.scheduler")


class SlaScheduler:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        if settings.sla_sweep_interval_seconds <= 0:
            return
        self._task = loop.create_task(self._run())
        log.info("SLA fon tekshiruvchisi yoqildi (har %s soniyada)", settings.sla_sweep_interval_seconds)

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    def _sweep_once(self) -> int:
        with SessionLocal() as db:
            res = booking_svc.expire_stale_bookings(db)
            return int(res["expired_count"])

    async def _run(self) -> None:
        interval = max(15, int(settings.sla_sweep_interval_seconds))
        while True:
            try:
                await asyncio.sleep(interval)
                n = await asyncio.to_thread(self._sweep_once)
                if n > 0:
                    log.info("SLA scheduler: %s ta muddati tugagan bron bo‘shatildi", n)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("SLA scheduler davrida xatolik")


sla_scheduler = SlaScheduler()
