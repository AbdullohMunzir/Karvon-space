"""Oddiy sirpanuvchi oyna cheklovi (jarayon ichida). LLM xarajatini suiiste'moldan himoya qiladi."""
import time
from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, per_minute_getter, clock=time.monotonic):
        self.get, self.clock, self.hits = per_minute_getter, clock, defaultdict(deque)

    def allow(self, key: str) -> bool:
        now, window = self.clock(), self.hits[key]
        while window and now - window[0] >= 60:
            window.popleft()
        if len(self.hits) > 10_000:  # xotira o'sishini cheklash
            self.hits = defaultdict(deque, {k: v for k, v in self.hits.items() if v and now - v[-1] < 60})
            window = self.hits[key]
        if len(window) >= self.get():
            return False
        window.append(now)
        return True
