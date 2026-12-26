from fastapi import APIRouter, Depends
from sqlalchemy import or_
from sqlalchemy.orm import Session
from database import get_db
from models import Card, Song, Script, JobApplication, Goal

router = APIRouter(prefix="/search", tags=["search"])

LIMIT = 5


@router.get("/")
def global_search(q: str = "", db: Session = Depends(get_db)):
    """Procura em cards, músicas, scripts, candidaturas e metas.

    Devolve listas curtas por tipo; o frontend monta a paleta (Ctrl+K).
    """
    term = (q or "").strip()
    if not term:
        return {"query": "", "cards": [], "songs": [], "scripts": [], "applications": [], "goals": []}

    like = f"%{term}%"

    cards = (
        db.query(Card)
        .filter(Card.archived.is_(False), or_(Card.title.ilike(like), Card.description.ilike(like)))
        .order_by(Card.updated_at.desc())
        .limit(LIMIT)
        .all()
    )
    songs = db.query(Song).filter(Song.name.ilike(like)).limit(LIMIT).all()
    scripts = db.query(Script).filter(Script.name.ilike(like)).limit(LIMIT).all()
    applications = (
        db.query(JobApplication)
        .filter(or_(JobApplication.company.ilike(like), JobApplication.role.ilike(like)))
        .order_by(JobApplication.applied_date.desc())
        .limit(LIMIT)
        .all()
    )
    goals = db.query(Goal).filter(Goal.name.ilike(like)).limit(LIMIT).all()

    return {
        "query": term,
        "cards": [{"id": c.id, "title": c.title, "column": c.column.name} for c in cards],
        "songs": [{"id": s.id, "name": s.name} for s in songs],
        "scripts": [{"id": s.id, "name": s.name, "steps": len(s.steps)} for s in scripts],
        "applications": [
            {"id": a.id, "company": a.company, "role": a.role, "stage": a.stage}
            for a in applications
        ],
        "goals": [
            {"id": g.id, "name": g.name, "category": g.category.name} for g in goals
        ],
    }
