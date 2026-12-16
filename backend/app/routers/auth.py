from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..db import get_db
from .. import models, schemas
from ..auth import verify_password, create_access_token, hash_password, get_current_user, require_admin

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=schemas.Token)
def login(payload: schemas.LoginRequest, db: Session = Depends(get_db)):
    uname = (payload.username or "").strip().lower()
    pwd = (payload.password or "").strip()
    user = db.query(models.User).filter(models.User.username == uname, models.User.active == True).first()
    if not user or not verify_password(pwd, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    token = create_access_token({"sub": user.username, "role": user.role.value})
    return {"access_token": token, "token_type": "bearer", "user": {"id": user.id, "name": user.name, "username": user.username, "role": user.role.value}}


@router.get("/me", response_model=schemas.UserOut)
def me(current=Depends(get_current_user)):
    return current


@router.post("/seed-admin")
def seed_admin(db: Session = Depends(get_db)):
    exists = db.query(models.User).filter(models.User.username == "admin").first()
    if exists:
        return {"message": "admin already exists"}
    user = models.User(name="Administrator", username="admin", password_hash=hash_password("admin123"), role=models.Role.admin)
    db.add(user)
    db.commit()
    return {"message": "admin created", "username": "admin", "password": "admin123"}


@router.get("/users", response_model=list[schemas.UserOut])
def list_users(db: Session = Depends(get_db), _=Depends(require_admin)):
    return db.query(models.User).order_by(models.User.id.asc()).all()


@router.post("/users", response_model=schemas.UserOut)
def create_user(payload: schemas.UserCreate, db: Session = Depends(get_db), _=Depends(require_admin)):
    uname = (payload.username or "").strip().lower()
    if not uname or not payload.password:
        raise HTTPException(status_code=400, detail="Username and password are required")
    if db.query(models.User).filter(models.User.username == uname).first():
        raise HTTPException(status_code=400, detail="Username already exists")
    role_val = models.Role.admin if payload.role == "admin" else models.Role.cashier
    u = models.User(
        name=payload.name.strip() or uname,
        username=uname,
        password_hash=hash_password(payload.password.strip()),
        role=role_val,
        active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


@router.delete("/users/{user_id}")
def delete_user(user_id: int, db: Session = Depends(get_db), current=Depends(require_admin)):
    if user_id == current.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own admin account")
    u = db.query(models.User).get(user_id)
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    db.delete(u)
    db.commit()
    return {"ok": True}
