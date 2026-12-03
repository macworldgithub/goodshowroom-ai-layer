"""Single-process turn admission, rate limits, and per-chat exclusion."""

import asyncio
from collections import deque
from collections.abc import Callable
from contextlib import asynccontextmanager
from time import monotonic
from uuid import UUID

from goodshowroom_ai.api_contracts import ErrorCode
from goodshowroom_ai.api_http import ApiProblem
from goodshowroom_ai.execution import DEFAULT_LIMITS, ExecutionLimits


class AdmissionController:
    """Reject busy chats and excess user turns before paid or source work."""

    def __init__(
        self,
        *,
        limits: ExecutionLimits = DEFAULT_LIMITS,
        clock: Callable[[], float] = monotonic,
    ):
        if not isinstance(limits, ExecutionLimits) or not callable(clock):
            raise ValueError("Admission configuration is invalid")
        self._limits = limits
        self._clock = clock
        self._window = 60.0
        self._guard = asyncio.Lock()
        self._chat_locks: dict[tuple[UUID, UUID], asyncio.Lock] = {}
        self._user_turns: dict[UUID, deque[float]] = {}
        self._next_sweep = 0.0
        self._access_requests: dict[UUID, deque[float]] = {}
        self._admin_requests: dict[UUID, deque[float]] = {}
        self._admin_reads: dict[UUID, deque[float]] = {}
        self._saved_status_requests: dict[UUID, deque[float]] = {}
        self._saved_chat_requests: dict[UUID, deque[float]] = {}
        self._temporary_requests: dict[UUID, deque[float]] = {}

    async def admit_access_request(self, user_id: UUID):
        """Rate-limit an already authenticated user before access mutations."""
        await self._admit_access_window(user_id, self._access_requests)

    async def admit_admin_request(self, user_id: UUID, *, read: bool = False):
        """Limit administrator operations separately from own-access requests.

        Reads (lists, options, settings, review) get a larger budget than
        changes, so moving between admin screens is not refused.
        """
        if read:
            await self._admit_access_window(
                user_id,
                self._admin_reads,
                self._limits.admin_reads_per_user_per_minute,
            )
        else:
            await self._admit_access_window(user_id, self._admin_requests)

    async def admit_saved_chat(self, user_id: UUID):
        await self._admit_access_window(user_id, self._saved_chat_requests)

    async def admit_saved_status(self, user_id: UUID):
        await self._admit_access_window(user_id, self._saved_status_requests)

    async def admit_temporary_request(self, user_id: UUID):
        """Limit temporary create, status and end calls apart from saved chats."""
        await self._admit_access_window(user_id, self._temporary_requests)

    async def _admit_access_window(self, user_id, windows, limit=None):
        if type(user_id) is not UUID:
            raise ApiProblem(ErrorCode.INVALID_REQUEST)
        async with self._guard:
            now = self._clock()
            cutoff = now - self._window
            for known_user, timestamps in tuple(windows.items()):
                while timestamps and timestamps[0] <= cutoff:
                    timestamps.popleft()
                if not timestamps:
                    windows.pop(known_user, None)
            timestamps = windows.setdefault(user_id, deque())
            maximum = (
                self._limits.access_requests_per_user_per_minute
                if limit is None
                else limit
            )
            if len(timestamps) >= maximum:
                raise ApiProblem(ErrorCode.RATE_LIMITED)
            timestamps.append(now)

    @asynccontextmanager
    async def admit_turn(self, user_id: UUID, chat_id: UUID):
        if type(user_id) is not UUID or type(chat_id) is not UUID:
            raise ApiProblem(ErrorCode.INVALID_REQUEST)

        key = (user_id, chat_id)
        acquired = False
        async with self._guard:
            now = self._clock()
            if now >= self._next_sweep:
                cutoff = now - self._window
                for known_user, known_turns in tuple(self._user_turns.items()):
                    while known_turns and known_turns[0] <= cutoff:
                        known_turns.popleft()
                    if not known_turns:
                        self._user_turns.pop(known_user, None)
                self._next_sweep = now + min(self._window, 30.0)

            lock = self._chat_locks.setdefault(key, asyncio.Lock())
            if lock.locked():
                raise ApiProblem(ErrorCode.REQUEST_IN_PROGRESS)

            timestamps = self._user_turns.setdefault(user_id, deque())
            cutoff = now - self._window
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if len(timestamps) >= self._limits.turns_per_user_per_minute:
                raise ApiProblem(ErrorCode.RATE_LIMITED)

            await lock.acquire()
            acquired = True
            timestamps.append(now)

        try:
            yield
        finally:
            if acquired:
                lock.release()
                async with self._guard:
                    if not lock.locked() and self._chat_locks.get(key) is lock:
                        self._chat_locks.pop(key, None)
                    timestamps = self._user_turns.get(user_id)
                    if timestamps is not None and not timestamps:
                        self._user_turns.pop(user_id, None)
