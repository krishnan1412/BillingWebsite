import os
import sys
import threading
import time
import webbrowser
import subprocess
import uvicorn
from app.main import app


def open_app_window():
    time.sleep(1.5)
    url = "http://127.0.0.1:8000"
    try:
        subprocess.Popen(["msedge", f"--app={url}"])
    except Exception:
        webbrowser.open(url)


if __name__ == "__main__":
    threading.Thread(target=open_app_window, daemon=True).start()
    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="warning")
