# PortfolioAI — Full Stack Edition

A full-stack portfolio builder: React + Vite frontend, Express API, persistent SQLite database (via sql.js WebAssembly), account authentication, AI writing endpoints, PDF resume text extraction, multiple portfolios, publishing routes and HTML export.

## Requirements
- Node.js 20 or newer
- Internet access for first `npm install`
- OpenAI API key for live AI generation (optional until using AI features)

## Quick start on Windows
1. Extract the ZIP.
2. Open `PortfolioAI-Full-Stack`.
3. Double-click `start.bat`.
4. Wait for dependencies and both servers to start.
5. Open http://localhost:5173 and register an account.

Or PowerShell in this folder:
```powershell
npm install
npm run dev
```
Keep the terminal open. Frontend: port 5173. Express API: port 4000.

## Enable real AI
1. Open `.env` (created from `.env.example` automatically on first start).
2. Set `OPENAI_API_KEY=your_key_here`.
3. Save and restart.
4. Use AI Writing Studio.

The key stays server-side. Never put it in React source or commit `.env`. API usage may incur charges.

## Included features
- Profile, tagline, about, skills and social link editor
- Add/edit/delete projects
- Six portfolio styles, accent colors and live preview
- Save data in SQLite
- Real OpenAI generation for summaries, project descriptions, skills and headlines
- PDF resume text extraction (text-based PDFs, up to 8 MB)
- Register/login/logout and password hashing
- Multiple portfolios per account
- Publish/unpublish and public `/p/:slug` pages
- Download standalone HTML portfolio
- Responsive mobile/desktop UI

## Database and backup
Database file: `server/data/portfolioai.sqlite`. Back it up to preserve users and portfolios.

## Public deployment
Publishing creates a public route on the backend host. `localhost` URLs only work on your computer. For internet sharing, deploy the backend and frontend, set `PUBLIC_BASE_URL` to your backend's public URL, configure the production API URL, and use persistent storage for SQLite or migrate to managed PostgreSQL. Configure HTTPS, secure secrets, rate limiting, backups and password reset before real production use.

## Notes
- Without `OPENAI_API_KEY`, live AI requests show a setup message; no fake AI response is returned.
- PDF parsing supports selectable text. Scanned image-only PDFs require OCR, not included.
- Resume text is parsed by your local backend. It is sent to OpenAI only when you explicitly use an AI feature with resume context.


## Website Link
- https://portfolio-ai-builder-eight.vercel.app/
