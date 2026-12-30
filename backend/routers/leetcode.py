from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models import LeetCodeProblem, LeetCodeTopic
from schemas import (
    LeetCodeProblemCreate,
    LeetCodeProblemUpdate,
    LeetCodeProblemResponse,
    LeetCodeTopicUpdate,
    LeetCodeTopicResponse,
)

router = APIRouter(prefix="/leetcode", tags=["leetcode"])

TOPICS = [
    "Two Pointers",
    "Hash Map",
    "Sliding Window",
    "Binary Search",
    "Stack",
    "Linked List",
    "Trees",
    "Graphs",
    "Dynamic Programming",
]
DIFFICULTIES = ("Easy", "Medium", "Hard")
LEVELS = ("nao_iniciado", "aprendendo", "precisa_pratica", "bom_dominio")


def _ensure_topics(db: Session, names: list[str] | None = None) -> list[LeetCodeTopic]:
    existing = db.query(LeetCodeTopic).order_by(LeetCodeTopic.position, LeetCodeTopic.created_at).all()
    known = {t.name for t in existing}
    topic_names = names if names is not None else TOPICS
    missing = [name for name in topic_names if name not in known]
    if missing:
        next_pos = max((t.position for t in existing), default=-1) + 1
        for offset, name in enumerate(missing):
            db.add(LeetCodeTopic(name=name, level="nao_iniciado", position=next_pos + offset))
        db.commit()
        existing = db.query(LeetCodeTopic).order_by(LeetCodeTopic.position, LeetCodeTopic.created_at).all()
    return existing


@router.get("/problems/", response_model=list[LeetCodeProblemResponse])
def list_problems(db: Session = Depends(get_db)):
    return (
        db.query(LeetCodeProblem)
        .order_by(LeetCodeProblem.solved_date.desc(), LeetCodeProblem.created_at.desc())
        .all()
    )


@router.post("/problems/", response_model=LeetCodeProblemResponse)
def create_problem(data: LeetCodeProblemCreate, db: Session = Depends(get_db)):
    if not data.name.strip() or not data.topic.strip() or not data.solved_date:
        raise HTTPException(status_code=400, detail="Informe problema, assunto e data.")
    if data.difficulty not in DIFFICULTIES:
        raise HTTPException(status_code=400, detail="Dificuldade inválida.")
    _ensure_topics(db, [data.topic.strip()])
    payload = data.model_dump()
    payload["name"] = data.name.strip()
    payload["topic"] = data.topic.strip()
    payload["review_date"] = data.review_date or None
    problem = LeetCodeProblem(**payload)
    db.add(problem)
    db.commit()
    db.refresh(problem)
    return problem


@router.patch("/problems/{problem_id}", response_model=LeetCodeProblemResponse)
def update_problem(problem_id: str, data: LeetCodeProblemUpdate, db: Session = Depends(get_db)):
    problem = db.query(LeetCodeProblem).filter(LeetCodeProblem.id == problem_id).first()
    if not problem:
        raise HTTPException(status_code=404, detail="Problema não encontrado")
    changes = data.model_dump(exclude_unset=True)
    if "difficulty" in changes and changes["difficulty"] not in DIFFICULTIES:
        raise HTTPException(status_code=400, detail="Dificuldade inválida.")
    if changes.get("name") is not None:
        changes["name"] = changes["name"].strip()
    if changes.get("topic") is not None:
        changes["topic"] = changes["topic"].strip()
        if not changes["topic"]:
            raise HTTPException(status_code=400, detail="Informe o assunto.")
        _ensure_topics(db, [changes["topic"]])
    if "review_date" in changes and not changes["review_date"]:
        changes["review_date"] = None
    for key, value in changes.items():
        setattr(problem, key, value)
    db.commit()
    db.refresh(problem)
    return problem


@router.delete("/problems/{problem_id}")
def delete_problem(problem_id: str, db: Session = Depends(get_db)):
    problem = db.query(LeetCodeProblem).filter(LeetCodeProblem.id == problem_id).first()
    if not problem:
        raise HTTPException(status_code=404, detail="Problema não encontrado")
    db.delete(problem)
    db.commit()
    return {"ok": True}


@router.get("/topics", response_model=list[LeetCodeTopicResponse])
def list_topics(db: Session = Depends(get_db)):
    return _ensure_topics(db)


@router.patch("/topics/{topic_id}", response_model=LeetCodeTopicResponse)
def update_topic(topic_id: str, data: LeetCodeTopicUpdate, db: Session = Depends(get_db)):
    if data.level not in LEVELS:
        raise HTTPException(status_code=400, detail="Domínio inválido.")
    topic = db.query(LeetCodeTopic).filter(LeetCodeTopic.id == topic_id).first()
    if not topic:
        raise HTTPException(status_code=404, detail="Assunto não encontrado")
    topic.level = data.level
    db.commit()
    db.refresh(topic)
    return topic
