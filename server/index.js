
import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import crypto from 'node:crypto'
import multer from 'multer'
import pdf from 'pdf-parse/lib/pdf-parse.js'
import OpenAI from 'openai'
import pg from 'pg'

dotenv.config()

const { Pool } = pg

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL environment variable is required')
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5
})

const app = express()

app.use(cors())
app.use(express.json({ limit: '3mb' }))

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    cb(null, /\.pdf$/i.test(file.originalname))
})

const now = () => new Date().toISOString()
const id = () => crypto.randomUUID()

const slugify = value =>
  String(value || 'my-portfolio')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'my-portfolio'

const defaultContent = name => ({
  name,
  role: 'Creative Developer & UI/UX Designer',
  location: 'India',
  email: '',
  tagline: 'Designing thoughtful digital experiences.',
  about: 'Tell visitors who you are, what you create and what makes your approach different.',
  github: '',
  linkedin: '',
  website: '',
  skills: ['UI/UX Design', 'React', 'JavaScript', 'Figma'],
  projects: [{
    title: 'My first project',
    category: 'Web Development',
    description: 'Describe the challenge, your approach and the result.',
    year: String(new Date().getFullYear()),
    tone: 'pink',
    link: ''
  }],
  experience: [],
  education: []
})

let schemaReady

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS portfolios (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      theme TEXT NOT NULL,
      accent TEXT NOT NULL,
      content TEXT NOT NULL,
      published INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE INDEX IF NOT EXISTS portfolios_user_idx
    ON portfolios(user_id);

    CREATE INDEX IF NOT EXISTS sessions_user_idx
    ON sessions(user_id);
  `)
}

async function ready(req, res, next) {
  try {
    schemaReady ||= initializeDatabase()
    await schemaReady
    next()
  } catch (error) {
    console.error('Database initialization error:', error.message)
    res.status(503).json({ error: 'Database is temporarily unavailable.' })
  }
}

app.use(ready)

const query = async (sql, params = []) => {
  const result = await pool.query(sql, params)
  return result.rows
}

const run = async (sql, params = []) => {
  return pool.query(sql, params)
}

async function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || '')
      .replace(/^Bearer\s+/i, '')

    if (!token) {
      return res.status(401).json({
        error: 'Please sign in to continue.'
      })
    }

    const rows = await query(`
      SELECT users.id, users.email, users.name
      FROM sessions
      JOIN users ON users.id = sessions.user_id
      WHERE sessions.token = $1
    `, [token])

    if (!rows.length) {
      return res.status(401).json({
        error: 'Your session has expired. Please sign in again.'
      })
    }

    req.user = rows[0]
    req.token = token
    next()
  } catch (error) {
    next(error)
  }
}

async function ownedPortfolio(req, res, next) {
  try {
    const rows = await query(`
      SELECT * FROM portfolios
      WHERE id = $1 AND user_id = $2
    `, [req.params.id, req.user.id])

    if (!rows.length) {
      return res.status(404).json({
        error: 'Portfolio not found.'
      })
    }

    req.portfolio = rows[0]
    req.portfolio.content = JSON.parse(rows[0].content)
    next()
  } catch (error) {
    next(error)
  }
}

function openai() {
  if (!process.env.OPENAI_API_KEY) return null
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    database: 'connected',
    aiConfigured: Boolean(process.env.OPENAI_API_KEY)
  })
})

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {}

    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({
        error: 'Enter your name, a valid email and a password of at least 8 characters.'
      })
    }

    const normalized = email.trim().toLowerCase()

    const existing = await query(
      'SELECT id FROM users WHERE email = $1',
      [normalized]
    )

    if (existing.length) {
      return res.status(409).json({
        error: 'An account with this email already exists.'
      })
    }

    const userId = id()
    const token = crypto.randomBytes(32).toString('hex')
    const salt = crypto.randomBytes(16).toString('hex')
    const hash = crypto.scryptSync(password, salt, 64).toString('hex')

    await run(`
      INSERT INTO users(id,email,name,password_hash,created_at)
      VALUES($1,$2,$3,$4,$5)
    `, [userId, normalized, name.trim(), salt + ':' + hash, now()])

    await run(`
      INSERT INTO sessions(token,user_id,created_at)
      VALUES($1,$2,$3)
    `, [token, userId, now()])

    const content = defaultContent(name.trim())
    const pid = id()
    const slug = slugify(name) + '-' + crypto.randomBytes(3).toString('hex')

    await run(`
      INSERT INTO portfolios(
        id,user_id,title,slug,theme,accent,content,published,created_at,updated_at
      )
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    `, [
      pid, userId, 'My Portfolio', slug, 'bloom',
      '#bd8290', JSON.stringify(content), 0, now(), now()
    ])

    res.json({
      token,
      user: { id: userId, name: name.trim(), email: normalized },
      portfolios: [{
        id: pid,
        title: 'My Portfolio',
        slug,
        theme: 'bloom',
        accent: '#bd8290',
        published: 0,
        content
      }]
    })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'An account with this email already exists.'
      })
    }
    next(error)
  }
})

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {}

    const rows = await query(
      'SELECT * FROM users WHERE email = $1',
      [String(email || '').trim().toLowerCase()]
    )

    if (!rows.length) {
      return res.status(401).json({
        error: 'Email or password is incorrect.'
      })
    }

    const [salt, hash] = rows[0].password_hash.split(':')
    const actual = crypto.scryptSync(String(password || ''), salt, 64)

    if (!crypto.timingSafeEqual(actual, Buffer.from(hash, 'hex'))) {
      return res.status(401).json({
        error: 'Email or password is incorrect.'
      })
    }

    const token = crypto.randomBytes(32).toString('hex')

    await run(`
      INSERT INTO sessions(token,user_id,created_at)
      VALUES($1,$2,$3)
    `, [token, rows[0].id, now()])

    res.json({
      token,
      user: {
        id: rows[0].id,
        name: rows[0].name,
        email: rows[0].email
      }
    })
  } catch (error) {
    next(error)
  }
})

app.post('/api/auth/logout', auth, async (req, res, next) => {
  try {
    await run('DELETE FROM sessions WHERE token = $1', [req.token])
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

app.get('/api/me', auth, async (req, res, next) => {
  try {
    const portfolios = await query(`
      SELECT id,title,slug,theme,accent,published,updated_at
      FROM portfolios
      WHERE user_id = $1
      ORDER BY updated_at DESC
    `, [req.user.id])

    res.json({ user: req.user, portfolios })
  } catch (error) {
    next(error)
  }
})

app.get('/api/portfolios', auth, async (req, res, next) => {
  try {
    const rows = await query(`
      SELECT id,title,slug,theme,accent,published,updated_at
      FROM portfolios
      WHERE user_id = $1
      ORDER BY updated_at DESC
    `, [req.user.id])

    res.json(rows)
  } catch (error) {
    next(error)
  }
})

app.post('/api/portfolios', auth, async (req, res, next) => {
  try {
    const title = String(req.body.title || 'Untitled portfolio').slice(0, 80)
    const pid = id()
    const slug = slugify(title) + '-' + crypto.randomBytes(3).toString('hex')
    const content = defaultContent(req.user.name)

    await run(`
      INSERT INTO portfolios(
        id,user_id,title,slug,theme,accent,content,published,created_at,updated_at
      )
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    `, [
      pid, req.user.id, title, slug, 'bloom',
      '#bd8290', JSON.stringify(content), 0, now(), now()
    ])

    res.json({
      id: pid, title, slug, theme: 'bloom',
      accent: '#bd8290', published: 0, content
    })
  } catch (error) {
    next(error)
  }
})

app.get('/api/portfolios/:id', auth, ownedPortfolio, (req, res) => {
  res.json({
    ...req.portfolio,
    content: req.portfolio.content
  })
})

app.put('/api/portfolios/:id', auth, ownedPortfolio, async (req, res, next) => {
  try {
    const { title, theme, accent, content } = req.body || {}

    if (!content || typeof content !== 'object') {
      return res.status(400).json({
        error: 'Portfolio content is required.'
      })
    }

    await run(`
      UPDATE portfolios
      SET title=$1,theme=$2,accent=$3,content=$4,updated_at=$5
      WHERE id=$6 AND user_id=$7
    `, [
      String(title || req.portfolio.title).slice(0, 80),
      String(theme || 'bloom'),
      String(accent || '#bd8290'),
      JSON.stringify(content),
      now(),
      req.params.id,
      req.user.id
    ])

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

app.delete('/api/portfolios/:id', auth, ownedPortfolio, async (req, res, next) => {
  try {
    await run(
      'DELETE FROM portfolios WHERE id=$1 AND user_id=$2',
      [req.params.id, req.user.id]
    )
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

app.post('/api/portfolios/:id/publish', auth, ownedPortfolio, async (req, res, next) => {
  try {
    let slug = slugify(
      req.body.slug || req.portfolio.content.name || req.portfolio.title
    )

    const collision = await query(
      'SELECT id FROM portfolios WHERE slug=$1 AND id<>$2',
      [slug, req.params.id]
    )

    if (collision.length) {
      slug += '-' + crypto.randomBytes(2).toString('hex')
    }

    await run(`
      UPDATE portfolios
      SET published=1,slug=$1,updated_at=$2
      WHERE id=$3
    `, [slug, now(), req.params.id])

    res.json({
      published: true,
      slug,
      url: `${process.env.PUBLIC_BASE_URL || ''}/p/${slug}`
    })
  } catch (error) {
    next(error)
  }
})

app.post('/api/portfolios/:id/unpublish', auth, ownedPortfolio, async (req, res, next) => {
  try {
    await run(
      'UPDATE portfolios SET published=0,updated_at=$1 WHERE id=$2',
      [now(), req.params.id]
    )
    res.json({ published: false })
  } catch (error) {
    next(error)
  }
})

app.post('/api/ai/generate', auth, async (req, res) => {
  try {
    const client = openai()

    if (!client) {
      return res.status(503).json({
        error: 'AI writing is unavailable because no AI API key is configured. You can still edit and save your portfolio manually.'
      })
    }

    const { kind = 'about', prompt = '', context = {} } = req.body || {}

    const instructions = {
      about: 'Write a polished first-person professional portfolio summary. Keep it authentic, specific, 90–130 words. Do not invent experience, awards or qualifications.',
      project: 'Write a concise portfolio project description (70–100 words) covering problem, approach, contribution and outcome. Do not invent metrics or outcomes.',
      skills: 'Suggest 8–12 relevant skills for this person. Return a concise comma-separated list. Do not claim proficiency not supported by the input.',
      headline: 'Write 5 concise portfolio headlines, one per line. Avoid generic hype.'
    }

    const response = await client.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are a careful portfolio writing assistant. Never fabricate facts.'
        },
        {
          role: 'user',
          content: `Task: ${instructions[kind] || instructions.about}
User context: ${JSON.stringify(context)}
Additional details: ${prompt}`
        }
      ],
      temperature: 0.7
    })

    res.json({
      text: response.choices?.[0]?.message?.content?.trim() || ''
    })
  } catch (error) {
    console.error('AI error:', error.message)
    res.status(502).json({
      error: 'The AI request failed. Check your API key, billing and network connection.'
    })
  }
})

app.post('/api/resume/parse', auth, upload.single('resume'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      error: 'Choose a PDF resume (maximum 8 MB).'
    })
  }

  try {
    const data = await pdf(req.file.buffer)
    const text = data.text.replace(/\s+/g, ' ').trim().slice(0, 16000)

    if (!text) {
      return res.status(422).json({
        error: 'No selectable text found. Try a text-based PDF rather than a scanned image.'
      })
    }

    res.json({ text, characters: text.length })
  } catch (error) {
    res.status(422).json({
      error: 'Could not read this PDF. Please try another text-based PDF resume.'
    })
  }
})

app.get('/p/:slug', async (req, res, next) => {
  try {
    const rows = await query(`
      SELECT title,theme,accent,content
      FROM portfolios
      WHERE slug=$1 AND published=1
    `, [req.params.slug])

    if (!rows.length) {
      return res.status(404).send(
        'This portfolio is not published or the link is incorrect.'
      )
    }

    const p = rows[0]
    const c = JSON.parse(p.content)

    const esc = value =>
      String(value || '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[char]))

    const cards = (c.projects || []).map(project => `
      <article class="card">
        <div class="art ${esc(project.tone)}">✳</div>
        <small>${esc(project.category)} · ${esc(project.year)}</small>
        <h3>${esc(project.title)}</h3>
        <p>${esc(project.description)}</p>
        ${project.link ? `<a href="${esc(project.link)}">View project ↗</a>` : ''}
      </article>
    `).join('')

    res.type('html').send(`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.name)} — Portfolio</title>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700&family=Playfair+Display:wght@500;600&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}
body{margin:0;background:#fbf6f3;color:#493c40;font:16px 'DM Sans',sans-serif}
.wrap{max-width:1050px;margin:auto;padding:35px 7%}
.nav{display:flex;justify-content:space-between;padding:14px 0;border-bottom:1px solid #eadedc;font-size:12px}
.nav b{font-size:19px}
.hero{padding:90px 0 75px}
.eyebrow,small{color:${esc(p.accent)};letter-spacing:1px;font-size:11px}
.hero h1{font:600 clamp(45px,8vw,85px)/1.05 'Playfair Display';margin:22px 0}
.hero h1 em{color:${esc(p.accent)}}
p{color:#8f8085;line-height:1.8}
.hero p{max-width:650px}
.btn{display:inline-block;background:${esc(p.accent)};color:white;text-decoration:none;padding:12px 19px;border-radius:30px;font-size:12px;margin-top:15px}
.section{padding:48px 0;border-top:1px solid #eadedc}
.section h2{font:600 34px 'Playfair Display'}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:17px}
.card{background:white;border:1px solid #eee2df;border-radius:17px;padding:19px}
.art{height:130px;border-radius:10px;background:linear-gradient(135deg,#e5bdc5,#bca8cd);display:grid;place-items:center;color:white;font-size:40px;margin-bottom:14px}
.art.peach{background:linear-gradient(135deg,#edc2a5,#d99da1)}
.art.lavender{background:linear-gradient(135deg,#c7b9dc,#a99cc9)}
.card h3{margin:8px 0}
.card p{font-size:13px}
.card a{color:${esc(p.accent)}}
.chips span{display:inline-block;border:1px solid #eadedd;border-radius:30px;padding:9px 13px;margin:5px;font-size:12px}
.footer{padding:30px 0;color:#99898e;font-size:12px}
@media(max-width:600px){.hero{padding:60px 0}.nav span{display:none}}
</style>
</head>
<body>
<main class="wrap">
<nav class="nav"><b>${esc(c.name.split(' ')[0])}<span style="color:${esc(p.accent)}">.</span></b><span>ABOUT　 WORK　 CONTACT</span></nav>
<section class="hero">
<div class="eyebrow">✦ ${esc(c.location).toUpperCase()} · PORTFOLIO</div>
<h1>${esc(c.name)}<br><em>${esc(c.tagline)}</em></h1>
<h3>${esc(c.role)}</h3>
<p>${esc(c.about)}</p>
<a class="btn" href="mailto:${esc(c.email)}">Let's connect ↗</a>
</section>
<section class="section">
<small>01 / SELECTED WORK</small>
<h2>Things I've created.</h2>
<div class="grid">${cards}</div>
</section>
<section class="section">
<small>02 / MY TOOLKIT</small>
<h2>Skills & strengths.</h2>
<div class="chips">${(c.skills || []).map(skill => `<span>${esc(skill)}</span>`).join('')}</div>
</section>
<section class="section">
<small>03 / SAY HELLO</small>
<h2>Let's make something meaningful.</h2>
<p>${esc(c.email)} · ${esc(c.location)}</p>
<a class="btn" href="mailto:${esc(c.email)}">Get in touch ↗</a>
</section>
<footer class="footer">Designed with care · ${esc(c.name)}</footer>
</main>
</body>
</html>`)
  } catch (error) {
    next(error)
  }
})

app.use((error, req, res, next) => {
  console.error('Server error:', error.message)
  res.status(500).json({ error: 'An unexpected server error occurred.' })
})

if (!process.env.VERCEL) {
  const PORT = Number(process.env.PORT || 4000)
  app.listen(PORT, () => {
    console.log(`PortfolioAI server running at http://localhost:${PORT}`)
  })
}

export default app
