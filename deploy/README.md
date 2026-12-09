# Deploying Flowpad on one server

Docker Compose runs everything on one Linux server:

| Container     | What it does                                            | Public?           |
| ------------- | ------------------------------------------------------- | ----------------- |
| `caddy`       | HTTPS (free Let's Encrypt certificates), routes by path | yes, ports 80/443 |
| `web`         | Next.js app                                             | no                |
| `http-server` | API under `/api/v1`                                     | no                |
| `ws-server`   | WebSocket under `/ws`. **Exactly one instance**         | no                |
| `postgres`    | PostgreSQL 18, data in the `pgdata` volume              | no                |
| `migrate`     | Applies database migrations on every `up`, then exits   | no                |

Everything is served from one domain, so there is no CORS or cross-site cookie setup.

## What you need

- A Linux server with **at least 2 GB RAM** and Docker installed (for example, AWS Lightsail
  2 GB, Ubuntu 24.04). Install Docker with `curl -fsSL https://get.docker.com | sh`.
- Firewall: open **22** (SSH, ideally only your IP), **80** and **443** (TCP), and 443 UDP.
- A domain or subdomain whose DNS **A record** points at the server's public IP. Caddy
  needs it to get the certificate. HTTPS is required: production cookies are `Secure`.

## First deploy

```sh
git clone <your-repo-url> flowpad && cd flowpad
cp deploy/.env.example deploy/.env
nano deploy/.env          # set DOMAIN, POSTGRES_PASSWORD, JWT_SECRET, INTERNAL_SECRET (+ GEMINI_API_KEY)
docker compose -f deploy/compose.yml up -d --build
```

Check it:

```sh
docker compose -f deploy/compose.yml ps                  # migrate "exited (0)", the rest "running"
curl https://YOUR_DOMAIN/api/v1/health                   # {"ok":true}
docker compose -f deploy/compose.yml logs -f http-server # logs (also: ws-server, web, caddy)
```

Then sign up in the browser and open a canvas in two windows to see live sync.

## Small servers: build somewhere else

`next build` needs more memory than the running app. On a 1–2 GB server either:

- **Add swap** before the first build:

  ```sh
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
  ```

- **Or build the images on another machine** (your laptop or GitHub Actions), push them to a
  registry such as GHCR, set `IMAGE_PREFIX` and `IMAGE_TAG` in `deploy/.env`, then on the
  server run `docker compose -f deploy/compose.yml pull && docker compose -f deploy/compose.yml up -d`.
  The `web` image must be built with the production `DOMAIN` (it is baked into the bundle).
  Build for the server's CPU: an ARM server (AWS Graviton) needs `--platform linux/arm64`.

## Updating

```sh
git pull
docker compose -f deploy/compose.yml up -d --build
```

New migrations run automatically before the servers start. Changing `DOMAIN` requires a
rebuild of `web`.

## Backups (not automated yet)

All data (users, canvases, images) is in PostgreSQL. Make a backup:

```sh
docker compose -f deploy/compose.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > flowpad-$(date +%F).sql.gz
```

Copy backups off the server (S3, your laptop), or schedule the command with `cron`. Disk
snapshots of the server also work.

## Rules that keep it safe

- **Never run more than one `ws-server`**: two would overwrite each other's saves.
- **Never publish** ports 3000, 4000, 8080, 8081 or 5432. Only Caddy faces the internet.
- **Never enable a Caddy access log**: URLs carry share tokens and WebSocket tickets.
- Keep `deploy/.env` out of git. It is gitignored; rotate a secret if it ever leaks.
