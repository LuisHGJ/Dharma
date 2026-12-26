from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models import Checklist, ChecklistItem
from schemas import (
    ChecklistCreate, ChecklistUpdate, ChecklistResponse,
    ChecklistItemCreate, ChecklistItemUpdate, ChecklistItemResponse,
    ReorderRequest,
)

router = APIRouter(tags=["checklists"])


@router.get("/cards/{card_id}/checklists", response_model=list[ChecklistResponse])
def list_checklists(card_id: str, db: Session = Depends(get_db)):
    return (
        db.query(Checklist)
        .filter(Checklist.card_id == card_id)
        .order_by(Checklist.position, Checklist.created_at)
        .all()
    )


@router.post("/cards/{card_id}/checklists", response_model=ChecklistResponse)
def create_checklist(card_id: str, data: ChecklistCreate, db: Session = Depends(get_db)):
    payload = data.model_dump()
    if "position" not in data.model_fields_set:
        last = (
            db.query(Checklist.position)
            .filter(Checklist.card_id == card_id)
            .order_by(Checklist.position.desc())
            .first()
        )
        payload["position"] = last[0] + 1 if last else 0
    checklist = Checklist(card_id=card_id, **payload)
    db.add(checklist)
    db.commit()
    db.refresh(checklist)
    return checklist


@router.post("/checklists/{checklist_id}/duplicate", response_model=ChecklistResponse)
def duplicate_checklist(checklist_id: str, db: Session = Depends(get_db)):
    source = db.query(Checklist).filter(Checklist.id == checklist_id).first()
    if not source:
        raise HTTPException(status_code=404, detail="Checklist not found")
    last = (
        db.query(Checklist.position)
        .filter(Checklist.card_id == source.card_id)
        .order_by(Checklist.position.desc())
        .first()
    )
    copy = Checklist(
        card_id=source.card_id,
        name=f"{source.name} (cópia)",
        position=last[0] + 1 if last else 0,
    )
    db.add(copy)
    db.flush()
    for item in source.items:
        db.add(
            ChecklistItem(
                checklist_id=copy.id,
                text=item.text,
                is_checked=item.is_checked,
                position=item.position,
            )
        )
    db.commit()
    db.refresh(copy)
    return copy


@router.patch("/checklists/{checklist_id}", response_model=ChecklistResponse)
def update_checklist(checklist_id: str, data: ChecklistUpdate, db: Session = Depends(get_db)):
    checklist = db.query(Checklist).filter(Checklist.id == checklist_id).first()
    if not checklist:
        raise HTTPException(status_code=404, detail="Checklist not found")
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(checklist, key, value)
    db.commit()
    db.refresh(checklist)
    return checklist


@router.delete("/checklists/{checklist_id}")
def delete_checklist(checklist_id: str, db: Session = Depends(get_db)):
    checklist = db.query(Checklist).filter(Checklist.id == checklist_id).first()
    if not checklist:
        raise HTTPException(status_code=404, detail="Checklist not found")
    db.delete(checklist)
    db.commit()
    return {"ok": True}


@router.post("/checklists/{checklist_id}/items", response_model=ChecklistItemResponse)
def create_checklist_item(checklist_id: str, data: ChecklistItemCreate, db: Session = Depends(get_db)):
    payload = data.model_dump()
    if "position" not in data.model_fields_set:
        last = (
            db.query(ChecklistItem.position)
            .filter(ChecklistItem.checklist_id == checklist_id)
            .order_by(ChecklistItem.position.desc())
            .first()
        )
        payload["position"] = last[0] + 1 if last else 0
    item = ChecklistItem(checklist_id=checklist_id, **payload)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.patch("/checklist-items/{item_id}", response_model=ChecklistItemResponse)
def update_checklist_item(item_id: str, data: ChecklistItemUpdate, db: Session = Depends(get_db)):
    item = db.query(ChecklistItem).filter(ChecklistItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/checklist-items/{item_id}")
def delete_checklist_item(item_id: str, db: Session = Depends(get_db)):
    item = db.query(ChecklistItem).filter(ChecklistItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    db.delete(item)
    db.commit()
    return {"ok": True}


@router.post("/checklists/reorder")
def reorder_checklists(data: ReorderRequest, db: Session = Depends(get_db)):
    for index, cl_id in enumerate(data.ordered_ids):
        checklist = db.query(Checklist).filter(Checklist.id == cl_id).first()
        if checklist:
            checklist.position = index
    db.commit()
    return {"ok": True}


@router.post("/checklist-items/reorder")
def reorder_checklist_items(data: ReorderRequest, db: Session = Depends(get_db)):
    for index, item_id in enumerate(data.ordered_ids):
        item = db.query(ChecklistItem).filter(ChecklistItem.id == item_id).first()
        if item:
            item.position = index
    db.commit()
    return {"ok": True}
