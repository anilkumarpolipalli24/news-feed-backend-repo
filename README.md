# News Feed Backend

Small Express server used as a proxy to NewsAPI.org. It keeps the API key on the server and returns JSON to the frontend.

Setup

1. Install dependencies:

```powershell
cd backend
npm install
```

2. Create a `.env` file (or set env vars) with:

```
NEWSAPI_KEY=your_newsapi_key_here
PORT=4000
```

3. Start the server:

```powershell
npm start
```

When no `NEWSAPI_KEY` is present, the server returns sample data from `sampleNews.json` for development.

Deploying the backend

1) Render or Railway (recommended):
	- Create a new web service and point it to this repo (or the `backend` folder).
	- Set the start command to `node index.js`.
	- Add environment variable `NEWSAPI_KEY` with your NewsAPI.org key.

2) Vercel (serverless):
	- Convert this server into serverless functions or move the proxy logic into an `/api` function inside the frontend project. Set `NEWSAPI_KEY` as an environment variable in the Vercel dashboard.

Notes:
- After deploying the backend, set `VITE_BACKEND_URL` in your frontend deployment to the backend's URL so the frontend can request `/api/news` via that host.
- Keep `NEWSAPI_KEY` secret (don't commit it). Use environment variables provided by your hosting provider.

