import os
import sys
from pathlib import Path
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent.parent

if getattr(sys, "frozen", False):
    # Installed Windows EXE: store database safely on C: drive in AppData\Local (always writable, survives app updates)
    DATA_DIR = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "VK_Malligai_Kadai"
    DATA_DIR.mkdir(parents=True, exist_ok=True)
else:
    DATA_DIR = BASE_DIR


class Settings(BaseSettings):
    database_url: str = f"sqlite:///{(DATA_DIR / 'vk_malligai_kadai.db').as_posix()}"
    secret_key: str = "change-this-secret"
    access_token_expire_minutes: int = 480
    evolution_api_url: str = ""
    evolution_api_key: str = ""
    evolution_instance_name: str = ""
    whatsapp_bridge_url: str = ""
    whatsapp_bridge_secret: str = ""
    whatsapp_bridge_endpoint: str = "/send"
    whatsapp_bridge_session_id: str = "default"
    whatsapp_owner_phone: str = ""
    site_url: str = "http://localhost:8000"
    shop_open_hour: int = 7
    shop_close_hour: int = 22
    gemini_api_key: str = ""

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
