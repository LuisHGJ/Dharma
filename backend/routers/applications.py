from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models import JobApplication, ApplicationStageChange
from schemas import JobApplicationCreate, JobApplicationUpdate, JobApplicationResponse

router = APIRouter(prefix="/applications", tags=["applications"])


@router.get("/", response_model=list[JobApplicationResponse])
def list_applications(db: Session = Depends(get_db)):
    applications = (
        db.query(JobApplication)
        .order_by(JobApplication.applied_date.desc(), JobApplication.created_at.desc())
        .all()
    )
    return applications


@router.post("/", response_model=JobApplicationResponse)
def create_application(data: JobApplicationCreate, db: Session = Depends(get_db)):
    application = JobApplication(**data.model_dump())
    application.history.append(ApplicationStageChange(stage=application.stage))
    db.add(application)
    db.commit()
    db.refresh(application)
    return application


@router.patch("/{application_id}", response_model=JobApplicationResponse)
def update_application(application_id: str, data: JobApplicationUpdate, db: Session = Depends(get_db)):
    application = db.query(JobApplication).filter(JobApplication.id == application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    changes = data.model_dump(exclude_unset=True)
    old_stage = application.stage
    for key, value in changes.items():
        setattr(application, key, value)
    # registra a troca de etapa (some a duplicata quando o valor não mudou)
    if "stage" in changes and changes["stage"] and changes["stage"] != old_stage:
        application.history.append(ApplicationStageChange(stage=changes["stage"]))
    db.commit()
    db.refresh(application)
    return application


@router.delete("/{application_id}")
def delete_application(application_id: str, db: Session = Depends(get_db)):
    application = db.query(JobApplication).filter(JobApplication.id == application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    db.delete(application)
    db.commit()
    return {"ok": True}
