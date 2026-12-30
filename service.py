"""Запуск AgroTech на своём компьютере одной командой: сервис дозы, сервер и сайт на одном адресе.

    python3 service.py          запустить и открыть в браузере
    python3 service.py stop     остановить
    python3 service.py app      сделать значок «AgroTech» для macOS рядом с папкой проекта
"""
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PARETO = Path(os.environ.get("PARETO_FIELD_PATH", ROOT.parent / "pareto-field"))
BACKEND, SITE = ROOT / "backend", ROOT / "agtech-app"
BACKEND_PYTHON, PARETO_PYTHON = BACKEND / ".venv/bin/python", PARETO / "api/.venv/bin/python"
BUILT = SITE / "dist-local"             # отдельно от dist: там сайт для другого адреса сервера
STATE = Path(os.environ.get("AGROTECH_STATE", Path.home() / "Library/Application Support/AgroTech"))
WAIT = 60


class Problem(Exception):
    """Причина, понятная без чтения кода."""


def answers(url: str) -> bool:
    try:
        # без прокси: сервисы стоят на этом же компьютере
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url, timeout=3) as response:
            return response.status == 200
    except OSError:
        return False


def free_port(wanted: int) -> int:
    for port in (wanted, 0):
        with socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", port))
                return s.getsockname()[1]
            except OSError:
                continue
    raise Problem("Не нашлось свободного порта.")


def running() -> dict | None:
    try:
        state = json.loads((STATE / "state.json").read_text())
    except (OSError, ValueError):
        return None
    return state if answers(state["health"]) and answers(state["url"]) else None


def is_ours(pid: int) -> bool:
    """Номер процесса мог достаться чужой программе: проверяется команда."""
    command = subprocess.run(["/bin/ps", "-ww", "-p", str(pid), "-o", "command="], capture_output=True, text=True).stdout
    return "pareto_field" in command or "manage.py runserver" in command


def stop() -> None:
    try:
        pids = json.loads((STATE / "state.json").read_text())["pids"]
    except (OSError, ValueError, KeyError):
        return
    pids = [pid for pid in pids if is_ours(pid)]
    for pid in pids:
        os.kill(pid, signal.SIGTERM)
    deadline = time.monotonic() + 8
    while (left := [pid for pid in pids if is_ours(pid)]) and time.monotonic() < deadline:
        time.sleep(0.2)
    for pid in left:
        os.killpg(pid, signal.SIGKILL)
    (STATE / "state.json").unlink(missing_ok=True)


def newest(*places: Path) -> float:
    files = [f for place in places for f in ([place] if place.is_file() else place.rglob("*")) if f.is_file()]
    return max((f.stat().st_mtime for f in files), default=0)


def build(folder: Path, out: Path, env: dict[str, str]) -> None:
    """Собирает сайт, если его нет или исходники новее. Готовый сайт работает и без Node.js."""
    index = out / "index.html"
    if index.exists() and index.stat().st_mtime >= newest(folder / "src", folder / "index.html", folder / "package.json"):
        return
    nvm = sorted((Path.home() / ".nvm/versions/node").glob("v*/bin"), key=lambda p: [int(x) for x in p.parent.name[1:].split(".")])
    path = os.pathsep.join([*map(str, reversed(nvm)), "/opt/homebrew/bin", "/usr/local/bin", os.environ.get("PATH", "")])
    npx = shutil.which("npx", path=path)
    if npx and (folder / "node_modules").exists():
        done = subprocess.run([npx, "vite", "build", "--outDir", str(out), "--emptyOutDir"], cwd=folder,
                              env=os.environ | env | {"PATH": path}, capture_output=True, text=True)
        if done.returncode == 0:
            return
        (STATE / "build.log").write_text(done.stdout + done.stderr)
    if not index.exists():
        raise Problem(f"Сайт не собран. Установите Node.js и выполните «npm ci» в папке {folder}.")


def launch(name: str, command: list, cwd: Path, env: dict[str, str]) -> int:
    with open(STATE / f"{name}.log", "w") as log:
        return subprocess.Popen(list(map(str, command)), cwd=cwd, env=os.environ | env, stdin=subprocess.DEVNULL,
                                stdout=log, stderr=log, start_new_session=True).pid


def start() -> str:
    if state := running():
        return state["url"]
    stop()          # то, что осталось от неудачного запуска
    for python in (BACKEND_PYTHON, PARETO_PYTHON):
        if not python.exists():
            raise Problem(f"Не найдено {python}. Как установить, написано в README.md.")
    STATE.mkdir(parents=True, exist_ok=True)
    build(SITE, BUILT, {"VITE_API_URL": ""})
    build(PARETO / "web", PARETO / "web/dist", {})

    dose, port = free_port(8010), free_port(8020)
    service, url = f"http://127.0.0.1:{dose}", f"http://127.0.0.1:{port}"
    env = {"PARETO_API_URL": service, "PARETO_SITE_URL": service, "SITE_DIR": str(BUILT), "PYTHONUNBUFFERED": "1"}
    openmp = next((BACKEND / ".venv/lib").glob("python3*/site-packages/sklearn/.dylibs"), None)
    if openmp:      # macOS без brew install libomp
        env["DYLD_LIBRARY_PATH"] = str(openmp)
    migrated = subprocess.run([BACKEND_PYTHON, "manage.py", "migrate", "-v0"], cwd=BACKEND, env=os.environ | env, capture_output=True, text=True)
    if migrated.returncode:
        (STATE / "site.log").write_text(migrated.stderr)
        raise Problem(f"База данных не открылась. Подробности: {STATE / 'site.log'}")

    pids = [launch("dose", [PARETO_PYTHON, "-m", "pareto_field"], PARETO / "api", {"HOST": "127.0.0.1", "PORT": str(dose)}),
            launch("site", [BACKEND_PYTHON, "manage.py", "runserver", "--noreload", f"127.0.0.1:{port}"], BACKEND, env)]
    state = dict(url=url, health=f"{service}/v1/meta", pids=pids)
    (STATE / "state.json").write_text(json.dumps(state))
    deadline = time.monotonic() + WAIT
    while not (answers(state["health"]) and answers(url)):
        if time.monotonic() > deadline or not all(map(is_ours, pids)):
            stop()
            raise Problem(f"Сервис не запустился. Подробности в папке {STATE}")
        time.sleep(0.3)
    return url


APPLET = '''
property command : %s

on launch_service()
	try
		do shell script command
	on error reason
		display alert "AgroTech не запустился" message reason as critical
		quit
	end try
end launch_service

on run
	display notification "Запускаю, это несколько секунд" with title "AgroTech"
	launch_service()
end run

on reopen
	launch_service()
end reopen

on quit
	try
		do shell script command & " stop"
	end try
	continue quit
end quit
'''


def make_app() -> Path:
    """Значок: щелчок запускает сервис и открывает сайт, повторный щелчок открывает сайт снова, «Завершить» всё выключает."""
    app = ROOT.parent / "AgroTech.app"
    quote = lambda path: "'" + str(path).replace("'", "'\\''") + "'"
    text = json.dumps(f"{quote(BACKEND_PYTHON)} {quote(Path(__file__).resolve())}", ensure_ascii=False)
    shutil.rmtree(app, ignore_errors=True)
    subprocess.run(["/usr/bin/osacompile", "-s", "-o", str(app), "-"], input=APPLET % text, text=True, check=True)
    icon = ROOT / "docs/AgroTech.icns"
    if icon.exists():
        shutil.copy(icon, app / "Contents/Resources/applet.icns")
        (app / "Contents/Resources/Assets.car").unlink(missing_ok=True)
        subprocess.run(["/usr/bin/plutil", "-remove", "CFBundleIconName", str(app / "Contents/Info.plist")], capture_output=True)
    subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", str(app)], check=True, capture_output=True)
    return app


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else "start"
    try:
        if action == "stop":
            stop()
        elif action == "app":
            print(make_app())
        elif action == "start":
            address = start()
            if not os.environ.get("AGROTECH_NO_BROWSER"):
                webbrowser.open(address)
            print(address)
        else:
            sys.exit(__doc__)
    except Problem as problem:
        sys.exit(str(problem))
