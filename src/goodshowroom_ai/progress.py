"""Display-only progress for saved turns (TICKET-059).

The saved-turn flow reports fixed stage names. Stages carry no model text,
numbers or records. The turn result stays the only source of the answer.
"""

import asyncio
import time
from collections.abc import AsyncIterator, Callable
from contextvars import ContextVar
from dataclasses import dataclass, field
from uuid import UUID

STAGES = ("received", "checking_access", "reading_data", "checking_answer", "saving")

Reporter = Callable[[str], None]

_reporter: ContextVar[Reporter | None] = ContextVar("turn_progress", default=None)


def report(stage: str) -> None:
    """Record a stage for the current turn. Does nothing outside a streamed turn."""
    reporter = _reporter.get()
    if reporter is not None and stage in STAGES:
        reporter(stage)


def use_reporter(reporter: Reporter | None):
    """Set the reporter for this task and the tasks it starts."""
    return _reporter.set(reporter)


def reset_reporter(token) -> None:
    _reporter.reset(token)


Key = tuple[UUID, UUID, UUID]  # owner, chat, request


@dataclass
class _Entry:
    stages: list[str] = field(default_factory=list)
    done: bool = False
    finished_at: float | None = None
    changed: asyncio.Event = field(default_factory=asyncio.Event)

    def notify(self) -> None:
        self.changed.set()
        self.changed = asyncio.Event()


class ProgressTooBusy(Exception):
    """Too many open progress streams for one user."""


class ProgressRegistry:
    """Bounded in-memory stage lists. One process only; lost on restart."""

    def __init__(
        self,
        *,
        max_entries: int = 1000,
        linger_seconds: float = 30.0,
        max_streams_per_user: int = 3,
        clock: Callable[[], float] = time.monotonic,
    ):
        self._entries: dict[Key, _Entry] = {}
        self._max_entries = max_entries
        self._linger = linger_seconds
        self._max_streams = max_streams_per_user
        self._open: dict[UUID, int] = {}
        self._clock = clock

    def _sweep(self) -> None:
        now = self._clock()
        for key, entry in list(self._entries.items()):
            if entry.done and now - (entry.finished_at or now) > self._linger:
                del self._entries[key]
        while len(self._entries) >= self._max_entries:
            finished = [k for k, e in self._entries.items() if e.done]
            victim = finished[0] if finished else next(iter(self._entries))
            old = self._entries.pop(victim)
            old.done = True
            old.notify()

    def start(self, key: Key) -> Reporter:
        """Begin (or restart, for a retry) a turn's stages. Returns its reporter."""
        self._sweep()
        previous = self._entries.get(key)
        entry = _Entry(stages=["received"])
        self._entries[key] = entry
        if previous is not None:
            previous.done = True
            previous.notify()

        def reporter(stage: str) -> None:
            if self._entries.get(key) is entry and not entry.done:
                if stage in STAGES and stage not in entry.stages:
                    entry.stages.append(stage)
                    entry.notify()

        return reporter

    def finish(self, key: Key) -> None:
        entry = self._entries.get(key)
        if entry is not None and not entry.done:
            entry.done = True
            entry.finished_at = self._clock()
            entry.notify()

    async def follow(
        self,
        key: Key,
        *,
        wait_for_start: float = 5.0,
        max_seconds: float = 130.0,
    ) -> AsyncIterator[str]:
        """Yield stages in order, then stop when the turn ends or time runs out."""
        owner = key[0]
        if self._open.get(owner, 0) >= self._max_streams:
            raise ProgressTooBusy()
        self._open[owner] = self._open.get(owner, 0) + 1
        try:
            deadline = self._clock() + max_seconds
            start_deadline = self._clock() + wait_for_start
            sent = 0
            entry = self._entries.get(key)
            while entry is None:
                remaining = start_deadline - self._clock()
                if remaining <= 0:
                    return
                await asyncio.sleep(min(0.1, remaining))
                entry = self._entries.get(key)
            while True:
                current = self._entries.get(key)
                if current is not entry:
                    if current is None:
                        return
                    entry, sent = current, 0  # a retry restarted the stages
                while sent < len(entry.stages):
                    yield entry.stages[sent]
                    sent += 1
                if entry.done:
                    return
                remaining = deadline - self._clock()
                if remaining <= 0:
                    return
                try:
                    await asyncio.wait_for(
                        entry.changed.wait(), timeout=min(remaining, 1.0)
                    )
                except TimeoutError:
                    pass
        finally:
            self._open[owner] -= 1
            if self._open[owner] <= 0:
                del self._open[owner]
