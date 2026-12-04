from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models import Script, ScriptStep
from schemas import ScriptCreate, ScriptUpdate, ScriptResponse, ScriptStepCreate, ScriptStepUpdate, ScriptStepResponse

router = APIRouter(prefix="/scripts", tags=["scripts"])


@router.get("/", response_model=list[ScriptResponse])
def list_scripts(db: Session = Depends(get_db)):
    return db.query(Script).order_by(Script.created_at).all()


@router.post("/", response_model=ScriptResponse)
def create_script(data: ScriptCreate, db: Session = Depends(get_db)):
    script = Script(**data.model_dump())
    db.add(script)
    db.commit()
    db.refresh(script)
    return script


@router.patch("/{script_id}", response_model=ScriptResponse)
def update_script(script_id: str, data: ScriptUpdate, db: Session = Depends(get_db)):
    script = db.query(Script).filter(Script.id == script_id).first()
    if not script:
        raise HTTPException(status_code=404, detail="Script not found")
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(script, key, value)
    db.commit()
    db.refresh(script)
    return script


@router.delete("/{script_id}")
def delete_script(script_id: str, db: Session = Depends(get_db)):
    script = db.query(Script).filter(Script.id == script_id).first()
    if not script:
        raise HTTPException(status_code=404, detail="Script not found")
    db.delete(script)
    db.commit()
    return {"ok": True}


# Steps

@router.post("/{script_id}/steps", response_model=ScriptStepResponse)
def create_step(script_id: str, data: ScriptStepCreate, db: Session = Depends(get_db)):
    script = db.query(Script).filter(Script.id == script_id).first()
    if not script:
        raise HTTPException(status_code=404, detail="Script not found")
    # posição padrão = depois do último passo existente
    if data.position == 0 and script.steps:
        data = data.model_copy(update={"position": len(script.steps)})
    step = ScriptStep(script_id=script_id, **data.model_dump())
    db.add(step)
    db.commit()
    db.refresh(step)
    return step


@router.patch("/steps/{step_id}", response_model=ScriptStepResponse)
def update_step(step_id: str, data: ScriptStepUpdate, db: Session = Depends(get_db)):
    step = db.query(ScriptStep).filter(ScriptStep.id == step_id).first()
    if not step:
        raise HTTPException(status_code=404, detail="Step not found")
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(step, key, value)
    db.commit()
    db.refresh(step)
    return step


@router.delete("/steps/{step_id}")
def delete_step(step_id: str, db: Session = Depends(get_db)):
    step = db.query(ScriptStep).filter(ScriptStep.id == step_id).first()
    if not step:
        raise HTTPException(status_code=404, detail="Step not found")
    db.delete(step)
    db.commit()
    return {"ok": True}
