# Proxmox LXC Docker Deployment

This app is intended to run as a Docker Compose service inside a Proxmox LXC.

## Recommended LXC Settings

Use a Debian or Ubuntu LXC with these minimum resources:

```text
CPU: 2 cores
RAM: 2 GB minimum, 4 GB recommended
Disk: 12 GB minimum, 20 GB recommended
Swap: 1-2 GB recommended
Features: nesting=1,keyctl=1
```

For an unprivileged LXC, Docker usually needs nesting enabled. In Proxmox this is under the container `Options` or `Features` panel.

If editing the LXC config directly on the Proxmox host, the relevant lines are typically:

```text
features: keyctl=1,nesting=1
```

## Install Docker In The LXC

Inside the LXC:

```bash
sudo apt update
sudo apt install -y ca-certificates curl gnupg git
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker
docker version
docker compose version
```

If your distro does not include the Compose plugin, install `docker-compose-plugin` from Docker's apt repository.

## Deploy

Clone or copy this repository into the LXC, then from the project directory:

```bash
cp .env.example .env
docker compose up -d --build
```

Open:

```text
http://<lxc-ip>:3000
```

Check status:

```bash
docker compose ps
docker compose logs -f --tail=100
```

Trigger a scrape:

```bash
curl -X POST http://127.0.0.1:3000/api/poll
```

## Configuration

Edit `.env` and restart:

```bash
docker compose up -d
```

Important values:

```text
HOST_PORT=3000
POLL_INTERVAL_SECONDS=900
RUN_INITIAL_POLL=true
RESULT_PAGE_SIZE=60
MAX_RESULT_PAGES=30
FETCH_DETAIL_PAGES=true
DETAIL_PAGE_CONCURRENCY=3
DETAIL_PAGE_LIMIT=48
SCRAPE_TIMEOUT_SECONDS=45
HEADLESS=true
```

`DETAIL_PAGE_LIMIT=48` keeps polling time reasonable by enriching the first 48 listings with detail-page data. Set `DETAIL_PAGE_LIMIT=0` to enrich every listing, but expect much slower polls.

`MAX_RESULT_PAGES=30` is a safety cap. With `RESULT_PAGE_SIZE=60`, this allows up to 1800 result cards before detail-page enrichment.

To override the Langtons URL, set `WATCH_URL` in `.env`. If it is blank, the built-in filtered URL is used.

## Update

From the repository directory:

```bash
git pull
docker compose up -d --build
docker image prune -f
```

## Health Check

Compose includes a health check against:

```text
GET /health
```

Manual check:

```bash
curl http://127.0.0.1:3000/health
```

Expected response:

```json
{"ok":true}
```

## Chromium Notes

The container runs Chromium via Playwright. The Docker setup includes:

```text
shm_size: 1gb
init: true
--no-sandbox
--disable-dev-shm-usage
```

These are intentional for Docker inside LXC. If Chromium still fails to launch, first confirm the LXC has `nesting=1,keyctl=1`, enough RAM, and enough disk space.

## Troubleshooting

If the UI loads but listings stay empty:

```bash
docker compose logs -f --tail=200
curl -X POST http://127.0.0.1:3000/api/poll
curl http://127.0.0.1:3000/api/status
```

If the container is unhealthy:

```bash
docker compose ps
docker inspect langtons-watcher --format '{{json .State.Health}}'
```

If polling is too slow:

```text
Set FETCH_DETAIL_PAGES=false, or reduce DETAIL_PAGE_LIMIT.
Reduce MAX_RESULT_PAGES if you only care about earlier pages.
Keep RESULT_PAGE_SIZE=60 to reduce result pagination.
```

If Docker will not start inside the LXC, fix the LXC nesting settings on the Proxmox host before changing the app container.
