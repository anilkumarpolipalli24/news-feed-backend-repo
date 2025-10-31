import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

dotenv.config()

const app = express()
app.use(cors())
app.use(express.json())

const PORT = process.env.PORT || 4000
const NEWSAPI_KEY = process.env.NEWSAPI_KEY

const samplePath = path.join(process.cwd(), 'sampleNews.json')
let sampleData = { articles: [] }
try {
  sampleData = JSON.parse(fs.readFileSync(samplePath, 'utf-8'))
} catch (e) {
  console.warn('No sampleNews.json found in backend; returning empty list')
}

app.get('/api/news', async (req, res) => {
  try {
    const { q, category, page = 1, pageSize = 8 } = req.query

    if (!NEWSAPI_KEY) {
      // Return sample data if no key configured
      return res.json({ articles: sampleData.articles || [], fallback: true, reason: 'No NEWSAPI_KEY configured on server' })
    }

    const params = new URLSearchParams()
    params.set('pageSize', pageSize)
    params.set('page', page)
    params.set('country', 'us')
    if (q) params.set('q', q)
    if (category) params.set('category', category)
    params.set('apiKey', NEWSAPI_KEY)

    const url = `https://newsapi.org/v2/top-headlines?${params.toString()}`

    const r = await fetch(url)
      if (!r.ok) {
      // Primary API failed (rate limit or other)
      console.warn('Primary API failed, status', r.status)
    } else {
      const data = await r.json()
      // If no articles and key looks like a different provider's key, try GNews
      if ((data.articles && data.articles.length > 0) || !NEWSAPI_KEY?.startsWith('pub_')) {
        return res.json(Object.assign({}, data, { fallback: false }))
      }
      // otherwise fall through to try GNews below
    }

    // Fallback: try GNews (some keys, e.g., pub_... belong to other providers)
    try {
      const gparams = new URLSearchParams()
      if (q) gparams.set('q', q)
      if (category) gparams.set('topic', category)
      gparams.set('token', NEWSAPI_KEY)
      gparams.set('lang', 'en')
      gparams.set('max', pageSize)
      const gurl = `https://gnews.io/api/v4/top-headlines?${gparams.toString()}`
      const gr = await fetch(gurl)
      if (gr.ok) {
        const gdata = await gr.json()
        // GNews returns { articles: [...] } similar shape — return it
        return res.json({ articles: gdata.articles || [], fallback: false })
      }
      console.warn('GNews fallback failed', gr.status)
    } catch (e) {
      console.warn('GNews fallback error', e.message)
    }

  // Another fallback: try NewsData.io (some public keys are for this provider)
    try {
      const nd = new URLSearchParams()
      if (q) nd.set('q', q)
      if (category) nd.set('category', category)
      nd.set('language', 'en')
      nd.set('apikey', NEWSAPI_KEY)
      nd.set('page', page)
      const ndurl = `https://newsdata.io/api/1/news?${nd.toString()}`
      const nr = await fetch(ndurl)
      if (nr.ok) {
        const ndata = await nr.json()
        // newsdata.io returns 'results' array
        const results = ndata.results || []
        return res.json({ articles: results.map((r) => ({ title: r.title, description: r.description, url: r.link, urlToImage: r.image_url, source: { name: r.source_id }, publishedAt: r.pubDate })), fallback: false })
      }
      console.warn('NewsData fallback failed', nr.status)
    } catch (e) {
      console.warn('NewsData fallback error', e.message)
    }
    // If a category is provided, prefer subreddits that match the category so categories return different content
    const REDDIT_SUBREDDITS = {
      general: 'news',
      technology: 'technology',
      business: 'business',
      sports: 'sports',
      health: 'health',
      science: 'science',
      entertainment: 'entertainment'
    }

    if (category && REDDIT_SUBREDDITS[category]) {
      try {
        const sub = REDDIT_SUBREDDITS[category]
        // implement simple paging for subreddit: fetch page*pageSize then slice
        const redditLimit = Math.max(1, parseInt(page, 10)) * pageSize
        const rr = await fetch(`https://www.reddit.com/r/${sub}/top.json?limit=${redditLimit}&t=day`)
        if (rr.ok) {
          const rdata = await rr.json()
          const items = (rdata.data?.children || []).map((c) => c.data || {})
          const start = (Math.max(1, parseInt(page, 10)) - 1) * pageSize
          const pageItems = items.slice(start, start + pageSize)
          const rArticles = pageItems.map((d) => ({
            title: d.title,
            description: d.selftext || '',
            url: d.url,
            urlToImage: (d.preview && d.preview.images && d.preview.images[0] && d.preview.images[0].source && d.preview.images[0].source.url) ? d.preview.images[0].source.url.replace(/&amp;/g, '&') : ((d.thumbnail && d.thumbnail.startsWith('http')) ? d.thumbnail : ''),
            source: { name: `Reddit /r/${d.subreddit}` },
            publishedAt: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : ''
          }))
          if (rArticles.length > 0) return res.json({ articles: rArticles, fallback: false, source: `reddit/r/${sub}` })
        }
      } catch (e) {
        console.warn('Reddit subreddit fetch failed', e.message)
      }
    }

    // Try public no-key sources (Hacker News / Reddit) with pagination support
    try {
      // Hacker News (Algolia) - support page & hitsPerPage so pagination doesn't repeat
      const hnPage = Math.max(0, parseInt(page, 10) - 1)
      let hnUrl = `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${pageSize}&page=${hnPage}`
      if (q && q.length > 1) {
        hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=${pageSize}&page=${hnPage}`
      }
      const hn = await fetch(hnUrl)
      if (hn.ok) {
        const hndata = await hn.json()
        const hnArticles = (hndata.hits || []).map((h) => ({
          title: h.title || h.story_title || 'Hacker News',
          description: h.story_text || h.comment_text || '',
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
          urlToImage: '',
          source: { name: 'Hacker News' },
          publishedAt: h.created_at || ''
        }))
        if (hnArticles.length > 0) return res.json({ articles: hnArticles, fallback: false, source: 'hackernews' })
      }
    } catch (e) {
      console.warn('HackerNews fetch failed', e.message)
    }

    try {
      // Reddit r/news top posts (no API key required) - implement simple paging by fetching page*pageSize and slicing
      const redditLimit = Math.max(1, parseInt(page, 10)) * pageSize
      const rr = await fetch(`https://www.reddit.com/r/news/top.json?limit=${redditLimit}&t=day`)
      if (rr.ok) {
        const rdata = await rr.json()
        const items = (rdata.data?.children || []).map((c) => c.data || {})
        const start = (Math.max(1, parseInt(page, 10)) - 1) * pageSize
        const pageItems = items.slice(start, start + pageSize)
        const rArticles = pageItems.map((d) => ({
          title: d.title,
          description: d.selftext || '',
          url: d.url,
          urlToImage: (d.preview && d.preview.images && d.preview.images[0] && d.preview.images[0].source && d.preview.images[0].source.url) ? d.preview.images[0].source.url.replace(/&amp;/g, '&') : ((d.thumbnail && d.thumbnail.startsWith('http')) ? d.thumbnail : ''),
          source: { name: `Reddit /r/${d.subreddit}` },
          publishedAt: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : ''
        }))
        if (rArticles.length > 0) return res.json({ articles: rArticles, fallback: false, source: 'reddit' })
      }
    } catch (e) {
      console.warn('Reddit fetch failed', e.message)
    }

    // If all else fails, return sample data as a last resort and explain why
    return res.json({ articles: sampleData.articles || [], fallback: true, reason: 'All upstream providers failed (rate limit or invalid key)' })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Server error' })
  }
})

// Simple image proxy to avoid CORS issues for third-party thumbnails.
// Usage: /api/image?url=<encoded-image-url>
app.get('/api/image', async (req, res) => {
  try {
    const { url } = req.query || {}
    if (!url || typeof url !== 'string') return res.status(400).send('Missing url')
    if (!/^https?:\/\//i.test(url)) return res.status(400).send('Invalid url')
    // Basic length check to avoid abuse
    if (url.length > 2000) return res.status(400).send('Invalid url')

    const r = await fetch(url, { redirect: 'follow' })
    if (!r.ok) return res.status(502).send('Upstream fetch failed')
    const contentType = r.headers.get('content-type') || 'application/octet-stream'
    res.setHeader('content-type', contentType)
    // Stream the body
    const body = r.body
    if (body && typeof body.pipe === 'function') {
      body.pipe(res)
    } else {
      const arr = await r.arrayBuffer()
      res.end(Buffer.from(arr))
    }
  } catch (e) {
    console.error('Image proxy error', e.message)
    res.status(500).send('Proxy error')
  }
})

app.get("/", (req, res) => {
  res.send("✅ News Feed Backend is running successfully!");
});

app.listen(PORT, () => {
  console.log(`Backend proxy listening on http://localhost:${PORT}`)
})
