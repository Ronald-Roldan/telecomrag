"""Arranque de Ollama + Cloudflared para Google Colab.

Usa la instalación manual oficial de Ollama porque el instalador basado en
systemd puede devolver código 1 dentro de un runtime efímero de Colab.
"""

import os
import re
import shutil
import subprocess
import time
import urllib.request


def run(command: str) -> None:
    print(f"\n$ {command}", flush=True)
    completed = subprocess.run(command, shell=True, text=True)
    if completed.returncode != 0:
        raise RuntimeError(f"El comando terminó con código {completed.returncode}: {command}")


def wait_for_ollama(timeout: int = 45) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen("http://127.0.0.1:11434/api/tags", timeout=3) as response:
                if response.status == 200:
                    print("Ollama responde correctamente en http://127.0.0.1:11434", flush=True)
                    return
        except Exception:
            time.sleep(1)
    raise RuntimeError("Ollama no respondió después de 45 segundos.")


def main() -> None:
    run("apt-get update -qq && apt-get install -y -qq zstd")
    run("curl -fsSL https://ollama.com/download/ollama-linux-amd64.tar.zst | tar --zstd -x -C /usr")
    if not shutil.which("ollama"):
        raise RuntimeError("La instalación manual terminó, pero el binario ollama no quedó en PATH.")

    ollama = subprocess.Popen(
        ["ollama", "serve"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.STDOUT,
        env={**os.environ, "OLLAMA_HOST": "0.0.0.0:11434"},
    )
    try:
        wait_for_ollama()
        run("ollama pull llama3.2")
        run("ollama pull nomic-embed-text")
        run("curl -L --fail --silent --show-error https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared")

        tunnel = subprocess.Popen(
            ["cloudflared", "tunnel", "--url", "http://127.0.0.1:11434", "--no-autoupdate"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        print("\nTelecomRAG está iniciando el túnel público…", flush=True)
        print("Copia la URL https://*.trycloudflare.com como OLLAMA_BASE_URL.\n", flush=True)
        assert tunnel.stdout is not None
        for line in tunnel.stdout:
            match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
            if match:
                print(f"\nOLLAMA_BASE_URL={match.group(0)}\n", flush=True)
            print(line, end="", flush=True)
    finally:
        ollama.terminate()


if __name__ == "__main__":
    main()

