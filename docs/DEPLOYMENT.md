# Deployment

## Vercel (preferred)

1. Import `Aayush10016/spotter-dispatch` into your Vercel account. Keep the repository root as the project root and select the Django preset if automatic detection does not select it.
2. The checked-in build command runs `npm ci --prefix frontend` and `npm run build --prefix frontend`. The `dispatch` service in `vercel.json` owns the Django build/runtime configuration. Native Django deployment runs `collectstatic` automatically. Do not select the Vite preset or set the project root to `frontend`: that would deploy only the interface.
3. Set `SECRET_KEY` to a generated random value and `DEBUG=false`. The application permits Vercel preview/production subdomains when `VERCEL` is set by the platform. For a custom domain, set `ALLOWED_HOSTS` to a comma-separated host list including that domain.
4. Deploy. The Django entrypoint is the root `wsgi.py`; `manage.py` at the root supplies the backend import path. `vercel.json` sets the planning function timeout to 300 seconds for external API batches.
5. Open the completed deployment. Visit `/api/health/`, then compare Chicago to Detroit at the default departure and 25-mile interval. Check map tiles, all route options, checkpoint popups, table, timeline and the browser console.

CLI alternative, after authentication:

```sh
npx vercel@latest deploy --prod
```

If using Vercel's temporary deployment flow, it may require sign-in or claiming the project. A temporary URL is not a durable submission until claimed. Never put authentication tokens in repository files or CLI arguments that will be committed.

## Render fallback

Import the repository as a Blueprint using `render.yaml`. The build installs Python/Node dependencies, compiles React and collects static files. Gunicorn serves Django and WhiteNoise serves static assets. Render supplies the hostname and a generated `SECRET_KEY`. Free instances can sleep and have cold starts; compare a route once before recording the walkthrough.

## Configuration

| Variable | Default / meaning |
| --- | --- |
| `DEBUG` | `false`; local runserver can use `true` |
| `SECRET_KEY` | Random process value fallback; set a stable random value for deployed environments |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1,testserver`; Render hostname and Vercel subdomains are added when running there |
| `SECURE_SSL_REDIRECT` | `false`; Render configuration sets `true`; HTTPS redirect and HSTS require a correctly configured proxy |
| `OSRM_URL` | `https://router.project-osrm.org`; replace with a supported OSRM endpoint for production |

No database migrations are required because the application does not persist trips. LocMem cache is per process and per serverless instance. Use Redis and request throttling before opening this assessment to significant public traffic.

## Release checks

- `pytest -q`, frontend tests/build, `python manage.py check`, `collectstatic`.
- Confirm `/api/health/` returns JSON `{"status":"ok"}` on the actual public domain.
- Confirm a real route query returns weather and that there are no placeholder map tiles.
- Confirm a keyboard user can choose a city, submit a trip, change route and use the timeline.
- Record the public URL and commit SHA used for the submission. Never invent a deployment URL or claim CI/deployment success without checking it.

For this release, GitHub auto-deployment connection was not available in the Vercel account. CLI deployments work; use the authenticated CLI command above for updates, or enable the Vercel GitHub integration for this repository in the account dashboard.
