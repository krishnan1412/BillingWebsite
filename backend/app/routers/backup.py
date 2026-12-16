import shutil
import socket
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import FileResponse
from ..auth import require_admin
from ..config import BASE_DIR
from ..db import engine

router = APIRouter(prefix="/api/backup", tags=["backup"])

DB_PATH = BASE_DIR / "vk_malligai_kadai.db"
BACKUP_DIR = BASE_DIR / "backups"
BACKUP_DIR.mkdir(exist_ok=True)


def _ensure_sqlite():
    if not DB_PATH.exists():
        raise HTTPException(status_code=400, detail="Local SQLite database file not found.")


@router.get("/network-info")
def network_info():
    ip = "127.0.0.1"
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
    except Exception:
        pass
    return {"local_ip": ip, "mobile_url": f"http://{ip}:8000"}


@router.get("/list")
def list_backups(_=Depends(require_admin)):
    BACKUP_DIR.mkdir(exist_ok=True)
    files = sorted(BACKUP_DIR.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            "filename": f.name,
            "size_kb": round(f.stat().st_size / 1024, 1),
            "created_at": datetime.fromtimestamp(f.stat().st_mtime).isoformat(),
        }
        for f in files[:30]
    ]


@router.post("/create")
def create_backup(_=Depends(require_admin)):
    _ensure_sqlite()
    BACKUP_DIR.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = BACKUP_DIR / f"vk_backup_{stamp}.db"
    shutil.copy2(DB_PATH, dest)
    return {"filename": dest.name, "message": f"Backup created: {dest.name}"}


@router.get("/download")
def download_backup(_=Depends(require_admin)):
    _ensure_sqlite()
    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M")
    return FileResponse(
        path=str(DB_PATH),
        filename=f"VK_Malligai_Backup_{stamp}.db",
        media_type="application/octet-stream",
    )


@router.post("/restore/{filename}")
def restore_backup(filename: str, _=Depends(require_admin)):
    _ensure_sqlite()
    safe_name = Path(filename).name
    src = BACKUP_DIR / safe_name
    if not src.exists():
        raise HTTPException(status_code=404, detail="Backup file not found")

    # Save a safety copy before restoring
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    shutil.copy2(DB_PATH, BACKUP_DIR / f"pre_restore_{stamp}.db")

    engine.dispose()
    shutil.copy2(src, DB_PATH)
    return {"ok": True, "message": f"Database restored from {safe_name}. Refresh the page to see restored data."}


@router.post("/upload")
async def upload_and_restore(file: UploadFile = File(...), _=Depends(require_admin)):
    if not (file.filename or "").endswith(".db"):
        raise HTTPException(status_code=400, detail="Please upload a valid .db backup file")

    BACKUP_DIR.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    if DB_PATH.exists():
        shutil.copy2(DB_PATH, BACKUP_DIR / f"pre_restore_{stamp}.db")

    temp_path = BACKUP_DIR / f"uploaded_{stamp}.db"
    content = await file.read()
    temp_path.write_bytes(content)

    engine.dispose()
    shutil.copy2(temp_path, DB_PATH)
    return {"ok": True, "message": "Uploaded backup restored successfully. Refresh the page to see restored data."}
