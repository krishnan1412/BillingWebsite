from datetime import datetime
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..db import get_db
from .. import models
from ..auth import get_current_user

router = APIRouter(prefix="/api/settings", tags=["settings"])


class StoreSettingsIn(BaseModel):
    store_name: str = "VK Malligai Kadai"
    store_name_tamil: str = "வி.கே. மளிகை கடை"
    tagline: str = "Department Store & Groceries"
    address: str = ""
    phone: str = ""
    gstin: str = ""
    upi_id: str = ""
    receipt_footer: str = "Thank you for shopping with us! Visit again."
    site_url: str = ""
    shop_open_hour: int = 7
    shop_close_hour: int = 22
    delivery_fee: float = 0.0
    free_delivery_min: float = 500.0
    bot_enabled: bool = True
    bot_welcome_text: str = (
        "🙏 Welcome to {store_name}! / வணக்கம்!\n"
        "How can we help you today?\n\n"
        "Please choose your language / மொழியைத் தேர்ந்தெடுக்கவும்:\n"
        "*1* — English\n*2* — தமிழ் (Tamil)"
    )


class StoreSettingsOut(StoreSettingsIn):
    id: int
    updated_at: datetime | None = None

    class Config:
        from_attributes = True


def _get_or_create_settings(db: Session) -> models.StoreSettings:
    obj = db.query(models.StoreSettings).first()
    if not obj:
        obj = models.StoreSettings()
        db.add(obj)
        db.commit()
        db.refresh(obj)
    return obj


@router.get("", response_model=StoreSettingsOut)
def get_settings(db: Session = Depends(get_db)):
    return _get_or_create_settings(db)


@router.put("", response_model=StoreSettingsOut)
def update_settings(payload: StoreSettingsIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    obj = _get_or_create_settings(db)
    for k, v in payload.model_dump().items():
        setattr(obj, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(obj)
    return obj
