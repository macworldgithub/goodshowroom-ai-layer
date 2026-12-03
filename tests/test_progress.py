"""TICKET-059: display-only saved-turn progress registry."""

import asyncio
from uuid import uuid4

import pytest

from goodshowroom_ai.progress import (
    ProgressRegistry,
    ProgressTooBusy,
    report,
    reset_reporter,
    use_reporter,
)


def key():
    return (uuid4(), uuid4(), uuid4())


async def collect(registry, k, **kwargs):
    return [stage async for stage in registry.follow(k, **kwargs)]


@pytest.mark.asyncio
async def test_stages_arrive_in_order_once_and_end_with_the_turn():
    registry = ProgressRegistry()
    k = key()
    reporter = registry.start(k)
    follower = asyncio.create_task(collect(registry, k))
    await asyncio.sleep(0)
    for stage in ("checking_access", "checking_access", "not_a_stage", "saving"):
        reporter(stage)
    registry.finish(k)
    assert await follower == ["received", "checking_access", "saving"]


@pytest.mark.asyncio
async def test_late_follower_still_gets_stages_and_end():
    registry = ProgressRegistry()
    k = key()
    registry.start(k)("reading_data")
    registry.finish(k)
    assert await collect(registry, k) == ["received", "reading_data"]


@pytest.mark.asyncio
async def test_follower_that_connects_first_waits_briefly_then_gives_up():
    registry = ProgressRegistry()
    assert await collect(registry, key(), wait_for_start=0.05) == []
    k = key()
    follower = asyncio.create_task(collect(registry, k, wait_for_start=2))
    await asyncio.sleep(0.05)
    registry.start(k)
    registry.finish(k)
    assert await follower == ["received"]


@pytest.mark.asyncio
async def test_retry_restarts_the_stages_and_old_reporter_is_ignored():
    registry = ProgressRegistry()
    k = key()
    old = registry.start(k)
    new = registry.start(k)
    old("saving")
    new("checking_access")
    registry.finish(k)
    assert await collect(registry, k) == ["received", "checking_access"]


@pytest.mark.asyncio
async def test_another_owner_key_sees_nothing():
    registry = ProgressRegistry()
    owner, chat, request = key()
    registry.start((owner, chat, request))
    assert await collect(registry, (uuid4(), chat, request), wait_for_start=0.05) == []


@pytest.mark.asyncio
async def test_open_streams_per_user_are_capped():
    registry = ProgressRegistry(max_streams_per_user=1)
    k = key()
    registry.start(k)
    first = registry.follow(k)
    assert await anext(first) == "received"
    second = registry.follow((k[0], uuid4(), uuid4()))
    with pytest.raises(ProgressTooBusy):
        await anext(second)
    registry.finish(k)
    await first.aclose()
    third = registry.follow(k)
    assert await anext(third) == "received"
    await third.aclose()


@pytest.mark.asyncio
async def test_stream_stops_at_its_time_limit():
    registry = ProgressRegistry()
    k = key()
    registry.start(k)
    assert await collect(registry, k, max_seconds=0.05) == ["received"]


def test_entries_are_bounded_and_finished_ones_expire():
    now = [0.0]
    registry = ProgressRegistry(max_entries=2, linger_seconds=10, clock=lambda: now[0])
    a, b, c = key(), key(), key()
    registry.start(a)
    registry.finish(a)
    registry.start(b)
    registry.start(c)  # full: the finished entry goes first
    assert a not in registry._entries and b in registry._entries
    registry.finish(b)
    now[0] = 20
    registry.start(key())
    assert b not in registry._entries


def test_report_does_nothing_outside_a_streamed_turn():
    seen = []
    report("saving")
    token = use_reporter(seen.append)
    try:
        report("saving")
        report("model text 123")
    finally:
        reset_reporter(token)
    report("received")
    assert seen == ["saving"]
