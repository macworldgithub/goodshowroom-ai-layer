"""ASGI entry point for uvicorn.

Run: uv run --locked uvicorn goodshowroom_ai.asgi:app --reload --host 127.0.0.1 --port 8000

The app is built from environment settings when this module is imported. Keep
it separate from `app.py` so tests can import the factory without side effects.
Use one worker only: temporary chats and progress live in one process.
"""

from goodshowroom_ai.app import create_app

app = create_app()
