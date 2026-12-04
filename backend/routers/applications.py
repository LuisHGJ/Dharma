from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models import JobApplication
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
    db.add(application)
    db.commit()
    db.refresh(application)
    return application


@router.patch("/{application_id}", response_model=JobApplicationResponse)
def update_application(application_id: str, data: JobApplicationUpdate, db: Session = Depends(get_db)):
    application = db.query(JobApplication).filter(JobApplication.id == application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(application, key, value)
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
