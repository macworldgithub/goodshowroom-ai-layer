# GoodShowRoom AI Layer

The AI Layer is a read-only chat assistant for Good Showroom staff. Staff sign in with Google. An administrator approves each person and sets the sites, records and fields they can see. The assistant answers business questions, such as lead counts, with checked numbers, cards and tables. It never changes operational records.

It has two parts:

- **Backend** (`src/goodshowroom_ai`): Python 3.13 and FastAPI. It checks identity and access, reads the source MongoDB databases, runs the AI agent, and stores app data (users, roles, saved chats, audit) in its own MongoDB database.
- **Frontend** (`frontend/`): Next.js 16 and React 19. It handles Google login (NextAuth) and the chat screens. The browser calls only the Next.js `/api/v1/*` routes. Next.js signs each request and forwards it to the backend.

Requirements, tickets and progress are in the [knowledge vault](../knowledge-vault/index.md). The full earlier README, with module-level details, is archived in [AI-LAYER-README-full.md](../knowledge-vault/raw/readme-2026-11-30/AI-LAYER-README-full.md).

## Configuration

Copy `.env.example` to `.env`. Put private local values in `.env.local`, which overrides `.env`. Both files stay out of Git. Never commit keys or database URIs.

| Setting | Purpose |
| --- | --- |
| `AI_LAYER_MONGO_URI`, `AI_LAYER_DB_NAME` | App database |
| `AI_LAYER_CURSOR_ENCRYPTION_KEY` | Fernet key that seals list cursors. Admin lists fail without it. Generate: `uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `LEAD_MONGO_URI`, `PANEL_MONGO_URI`, `DELIVERY_CENTER_MONGO_URI` | Read-only source databases |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | AI model |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`, `NEXTAUTH_URL` | Google login |
| `IDENTITY_ENABLED=true`, `IDENTITY_ISSUER`, `IDENTITY_AUDIENCE`, `IDENTITY_KEY_ID`, `IDENTITY_KEY_ACTIVATED_AT` | Signed requests from Next.js to the backend. Use the same values on both sides. |
| `IDENTITY_PUBLIC_KEY` (backend), `IDENTITY_PRIVATE_KEY` (Next.js only) | RSA 3072-bit key pair, PEM on one line with `\n` |
| `IDENTITY_BOOTSTRAP_EMAIL`, `IDENTITY_BOOTSTRAP_ROLE_ID`, `IDENTITY_BOOTSTRAP_SCOPE=[]` | First administrator |
| `APP_ENV` | `development`, `test` or `production` |

First administrator: create one active role in the app `roles` collection with `manage_access` and no `chat` capability and no grants. Put its ID in `IDENTITY_BOOTSTRAP_ROLE_ID`. The first Google login with the bootstrap email becomes that administrator.

In Google Cloud Console, add `<NEXTAUTH_URL>/api/auth/callback/google` as an authorized redirect URI. While the OAuth app is in testing, add each user as a test user.

## Development

Install Python 3.13 with uv, and Node.js 24 with npm.

```powershell
# Terminal 1: backend on http://127.0.0.1:8000
uv sync --locked
# Auto-reload on code changes (recommended for development):
uv run --locked uvicorn goodshowroom_ai.asgi:app --reload --host 127.0.0.1 --port 8000
# Or without reload:
uv run --locked python -m goodshowroom_ai

# Terminal 2: frontend on http://localhost:3000
cd frontend
npm ci
npm run dev
```

Run one backend process only, on port 8000 (the frontend proxy expects it). Temporary chats and progress live in that one process, so do not add `--workers`. Stop any running backend before you start another.

Set `NEXTAUTH_URL=http://localhost:3000` and open exactly that address. The frontend refuses other hosts, such as `127.0.0.1:3000`.

Checks:

```powershell
# Backend
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest --strict-markers -m "not integration and not live"

# Frontend (from frontend/)
npm run lint
npm run typecheck
npm run test:unit
npm run contracts:check
npm run check:setup
```

Tests use synthetic data. Integration and live tests (`-m integration`, `-m live`) touch real services. Run them only against isolated test resources.

## Production

Production deployment is not yet approved or verified. TICKET-058 owns the verified run procedure. The current build and start steps are:

```powershell
# Backend: one process, listens on 127.0.0.1:8000 only
$env:APP_ENV = 'production'
uv sync --locked
uv run --locked python -m goodshowroom_ai

# Frontend
cd frontend
npm ci
npm run build
npm start
```

Production rules:

- `NEXTAUTH_URL` must use `https://`. HTTP is accepted only on loopback.
- Keep the backend on loopback. Only the Next.js server may call it.
- Put a reviewed HTTPS reverse proxy in front of Next.js. The app checks the host, forwarded headers and origin against `NEXTAUTH_URL`.
- Generate a new production key pair and new secrets. Do not reuse development values.
- Prepare the app database indexes before first use. Startup does not create databases, roles or keys.
