"""Eng sodda hodisa shinasi. 9-qadamda WebSocket manager shu yerga subscribe bo'ladi.
Hodisalar faqat tranzaksiya COMMIT bo'lgandan keyin yuboriladi; tinglovchi xatosi asosiy jarayonni buzmaydi.
Hodisa shakllari: 00-hujjat 9.2."""
import logging
from typing import Callable

_listeners: list[Callable[[dict], None]] = []
log = logging.getLogger("karvon.events")


def subscribe(fn: Callable[[dict], None]) -> None:
    _listeners.append(fn)


def unsubscribe(fn: Callable[[dict], None]) -> None:
    if fn in _listeners:
        _listeners.remove(fn)


def publish(event: dict) -> None:
    for fn in list(_listeners):
        try:
            fn(event)
        except Exception:  # noqa: BLE001
            log.exception("hodisa tinglovchisi xatosi: %s", event.get("type"))
