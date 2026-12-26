from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models import FinanceTransaction, Investment, InvestmentSnapshot
from schemas import (
    FinanceTransactionCreate,
    FinanceTransactionUpdate,
    FinanceTransactionResponse,
    InvestmentCreate,
    InvestmentUpdate,
    InvestmentResponse,
    InvestmentSnapshotResponse,
)

router = APIRouter(prefix="/finance", tags=["finance"])


# ---------- Transações (receitas e despesas) ----------

@router.get("/transactions/", response_model=list[FinanceTransactionResponse])
def list_transactions(db: Session = Depends(get_db)):
    return (
        db.query(FinanceTransaction)
        .order_by(FinanceTransaction.date.desc(), FinanceTransaction.created_at.desc())
        .all()
    )


@router.post("/transactions/", response_model=FinanceTransactionResponse)
def create_transaction(data: FinanceTransactionCreate, db: Session = Depends(get_db)):
    if data.kind not in ("income", "expense"):
        raise HTTPException(status_code=400, detail="kind deve ser income ou expense")
    transaction = FinanceTransaction(**data.model_dump())
    db.add(transaction)
    db.commit()
    db.refresh(transaction)
    return transaction


@router.patch("/transactions/{transaction_id}", response_model=FinanceTransactionResponse)
def update_transaction(
    transaction_id: str, data: FinanceTransactionUpdate, db: Session = Depends(get_db)
):
    transaction = (
        db.query(FinanceTransaction).filter(FinanceTransaction.id == transaction_id).first()
    )
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    changes = data.model_dump(exclude_unset=True)
    if "kind" in changes and changes["kind"] not in ("income", "expense"):
        raise HTTPException(status_code=400, detail="kind deve ser income ou expense")
    for key, value in changes.items():
        setattr(transaction, key, value)
    db.commit()
    db.refresh(transaction)
    return transaction


@router.delete("/transactions/{transaction_id}")
def delete_transaction(transaction_id: str, db: Session = Depends(get_db)):
    transaction = (
        db.query(FinanceTransaction).filter(FinanceTransaction.id == transaction_id).first()
    )
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    db.delete(transaction)
    db.commit()
    return {"ok": True}


# ---------- Investimentos ----------

def _total_invested(db: Session) -> float:
    rows = db.query(Investment.amount).all()
    return round(sum(row[0] or 0 for row in rows), 2)


def _record_snapshot(db: Session):
    """Guarda o total investido depois de cada mudança (histórico do gráfico)."""
    db.add(InvestmentSnapshot(total=_total_invested(db)))


@router.get("/investments/", response_model=list[InvestmentResponse])
def list_investments(db: Session = Depends(get_db)):
    return db.query(Investment).order_by(Investment.amount.desc(), Investment.created_at).all()


@router.get("/investments/history", response_model=list[InvestmentSnapshotResponse])
def investment_history(db: Session = Depends(get_db)):
    snapshots = (
        db.query(InvestmentSnapshot).order_by(InvestmentSnapshot.created_at.asc()).all()
    )
    # o gráfico só precisa dos 200 pontos mais recentes
    return snapshots[-200:]


@router.post("/investments/", response_model=InvestmentResponse)
def create_investment(data: InvestmentCreate, db: Session = Depends(get_db)):
    investment = Investment(**data.model_dump())
    db.add(investment)
    db.flush()
    _record_snapshot(db)
    db.commit()
    db.refresh(investment)
    return investment


@router.patch("/investments/{investment_id}", response_model=InvestmentResponse)
def update_investment(
    investment_id: str, data: InvestmentUpdate, db: Session = Depends(get_db)
):
    investment = db.query(Investment).filter(Investment.id == investment_id).first()
    if not investment:
        raise HTTPException(status_code=404, detail="Investment not found")
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(investment, key, value)
    db.flush()
    _record_snapshot(db)
    db.commit()
    db.refresh(investment)
    return investment


@router.delete("/investments/{investment_id}")
def delete_investment(investment_id: str, db: Session = Depends(get_db)):
    investment = db.query(Investment).filter(Investment.id == investment_id).first()
    if not investment:
        raise HTTPException(status_code=404, detail="Investment not found")
    db.delete(investment)
    db.flush()
    _record_snapshot(db)
    db.commit()
    return {"ok": True}
