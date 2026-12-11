# Running Quillkeep on your own server (Proxmox)

The server is the same app in a web browser. Your library (stories, cards, images) lives on the
server, and you can open it from any browser on your network, or from the Windows app
(**File → Connect to Server…**).

There are three ways to use Quillkeep:

| Mode | How | Library is on | Password |
|---|---|---|---|
| Windows app | `npm start` / installer | this computer | none |
| Web app on this computer | `npm run web` | this computer (same library as the Windows app) | none, only reachable from this computer |
| Home server | Docker or Node on Proxmox | the server | required |

Only one program can have a library open at a time, so close the Windows app before `npm run web`
(it tells you if you forget).

## 1. Create a container on Proxmox

1. In the Proxmox web UI: **Create CT** with a **Debian 12** template.
   2 CPU cores, 2 GB RAM and 16 GB disk (more if you have lots of images) is plenty.
   Under Network choose DHCP or a fixed IP (e.g. `192.168.1.50/24`). A fixed IP is easier to find later.
2. For Docker inside the container: on the container's **Options → Features**, tick **Nesting** (and
   **keyctl** for an unprivileged container).
3. Start it, open its **Console** and log in as root.

## 2a. Install with Docker (recommended)

```bash
apt update && apt install -y docker.io docker-compose git
git clone https://github.com/BrianA1995/Quillkeep.git /opt/ai-story-telling
cd /opt/ai-story-telling
echo "STORY_PASSWORD=choose-a-long-password" > .env
chmod 600 .env
docker-compose up -d --build
```

Open `http://<container-ip>:8080` and sign in with that password.

Update later with:

```bash
cd /opt/ai-story-telling && git pull && docker-compose up -d --build
```

## 2b. Install without Docker (Node + systemd)

```bash
apt update && apt install -y curl git
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs
git clone https://github.com/BrianA1995/Quillkeep.git /opt/ai-story-telling
cd /opt/ai-story-telling
npm ci && npx vite build && npm prune --omit=dev && npm install --no-save sharp
useradd --system --home /var/lib/ai-story-telling story
mkdir -p /var/lib/ai-story-telling && chown story:story /var/lib/ai-story-telling
echo "STORY_PASSWORD=choose-a-long-password" > /etc/ai-story-telling.env && chmod 600 /etc/ai-story-telling.env
cp server/story-server.service /etc/systemd/system/
systemctl enable --now story-server
```

Logs: `journalctl -u story-server -f`.

## 3. Move your existing library to the server

Your stories so far are in `Documents\Quillkeep Library` on Windows.

1. Close the Windows app.
2. Stop the server (`docker-compose stop`, or `systemctl stop story-server`).
3. Copy the **contents** of that folder (`library.db`, `images`, `thumbs`, `backups`) into
   `/opt/ai-story-telling/data/library/` (Docker) or `/var/lib/ai-story-telling/library/` (systemd),
   for example with WinSCP, or from PowerShell:
   ```powershell
   scp -r "$env:USERPROFILE\Documents\Quillkeep Library\*" root@192.168.1.50:/opt/ai-story-telling/data/library/
   ```
4. Docker only: `chown -R 1000:1000 /opt/ai-story-telling/data` (the container runs as user 1000).
5. Start the server again.

## 4. AI on the server

Choose the provider in **Preferences → AI**. API keys you enter there are stored on the server
(`settings.json` in the data folder, readable only by the server) and never sent back to the browser.

- **On the server itself:** put `llama-server` and your models in the models folder (`models` inside the
  data folder, or `STORY_MODELS`). `LLAMA_SERVER` can name the program instead. The Docker image does
  not include it.
- **Ollama** or LM Studio on another machine: choose the OpenAI-compatible service and set the address to
  `http://<ollama-ip>:11434/v1`. For Ollama, set `OLLAMA_HOST=0.0.0.0` so other machines can reach it.
- **Anthropic, OpenAI, Gemini**: paste an API key. The server needs internet access.

## 5. Reaching it from outside your home

Don't forward port 8080 on your router. Instead, either:

- **Tailscale** (simplest): install Tailscale in the container and on your devices, then use
  `http://<container-name>:8080` from anywhere.
- **Reverse proxy with HTTPS** (Caddy, Nginx Proxy Manager or Cloudflare Tunnel). Caddy example:
  ```
  stories.example.com {
      reverse_proxy 192.168.1.50:8080
  }
  ```
  The server marks its sign-in cookie as secure when the proxy says the connection is HTTPS.

## 6. Backups

- The server backs up the database once a day into `library/backups/` (the last 10 are kept).
- Add the container to a Proxmox backup job (**Datacenter → Backup**) for full copies including images.

## Settings reference

| Variable | Default | Meaning |
|---|---|---|
| `STORY_PASSWORD` | (required) | Password for signing in. Changing it signs everyone out. |
| `STORY_DATA` | `/data` in Docker | Folder for settings and the library |
| `STORY_LIBRARY` | `$STORY_DATA/library` | Use a library folder somewhere else |
| `PORT` | `8080` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on. With `127.0.0.1` the password is optional. |
