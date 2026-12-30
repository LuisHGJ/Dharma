import os
import threading
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from database import engine, Base, SessionLocal
from models import Column
from routers import columns, cards, checklists, backup, labels, songs, goals, settings, scripts, pipeline, applications, job_search, search, finance, leetcode
from routers.backup import generate_backup

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)


def create_default_columns():
    db = SessionLocal()
    try:
        if db.query(Column).count() == 0:
            defaults = ["Backlog", "A Fazer", "Fazendo", "Feito"]
            for i, name in enumerate(defaults):
                db.add(Column(name=name, position=i))
            db.commit()
    finally:
        db.close()


def run_migrations():
    """Adiciona colunas novas em bancos já existentes (create_all não altera tabelas criadas)."""
    statements = [
        "ALTER TABLE cards ADD COLUMN IF NOT EXISTS cover_data BYTEA",
        "ALTER TABLE cards ADD COLUMN IF NOT EXISTS cover_content_type VARCHAR",
        "ALTER TABLE cards ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE investments ADD COLUMN IF NOT EXISTS bank VARCHAR NOT NULL DEFAULT ''",
        "ALTER TABLE investments DROP COLUMN IF EXISTS category",
        "ALTER TABLE investments ADD COLUMN IF NOT EXISTS date VARCHAR NOT NULL DEFAULT ''",
        "ALTER TABLE investments DROP COLUMN IF EXISTS institution",
        "ALTER TABLE leetcode_problems DROP COLUMN IF EXISTS needed_help",
    ]
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))


def create_startup_backup():
    """Gera um backup sempre que a API inicia, sem segurar o start."""
    db = SessionLocal()
    try:
        filename = generate_backup(db)
        print(f"[backup] criado ao iniciar: {filename}")
    except Exception as exc:  # pg_dump ausente ou banco fora: só avisa
        print(f"[backup] falhou ao iniciar: {exc}")
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    run_migrations()
    create_default_columns()
    # backup automático no start (desligue com DHARMA_BACKUP_ON_START=0)
    if os.getenv("DHARMA_BACKUP_ON_START", "1") != "0":
        threading.Thread(target=create_startup_backup, daemon=True).start()
    yield


app = FastAPI(title="Dharma API", lifespan=lifespan)

# Origens liberadas no CORS, separadas por vírgula (ex.: "https://dharma.vercel.app,http://localhost:3003")
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3003").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

app.include_router(columns.router)
app.include_router(cards.router)
app.include_router(checklists.router)
app.include_router(backup.router)
app.include_router(labels.router)
app.include_router(songs.router)
app.include_router(goals.router)
app.include_router(settings.router)
app.include_router(scripts.router)
app.include_router(pipeline.router)
app.include_router(applications.router)
app.include_router(job_search.router)
app.include_router(search.router)
app.include_router(finance.router)
app.include_router(leetcode.router)


@app.get("/")
def root():
    return {"message": "Dharma API"}


@app.get("/health")
def health():
    return {"status": "ok"}
