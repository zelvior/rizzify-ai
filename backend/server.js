'use strict';
/* ============================================================
   RIZZIFY AI — Backend Server (Phase 2: Real AI)
   ------------------------------------------------------------
   Ek hi server: frontend (static site) + AI API routes.
   Chalao:  node backend/server.js
   Browser: http://localhost:8000

   Routes:
     GET  /api/health    — AI kon sa laga hai? (frontend badge)
     POST /api/reply     — text se 3 rizz replies + interest
     POST /api/vision    — screenshot (base64) se chat parh kar replies
     POST /api/coach     — AI Coach chat
     POST /api/pickups   — Pickup Studio openers
     POST /api/improve   — Reply Improver
     POST /api/analyze   — sirf Interest Meter
   ============================================================ */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { getConfig } = require('./env');
const prompts = require('./prompts');
const practiceSafety = require('./practice-safety');
const { callAI } = require('./ai');

const ROOT = path.join(__dirname, '..');
const config = getConfig();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8'
};

/* ---------- helpers ---------- */
function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    /* Some serverless runtimes (e.g. Vercel) pre-parse JSON into req.body — use it if present. */
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
      return resolve(req.body);
    }
    if (typeof req.body === 'string' && req.body.trim()) {
      try { return resolve(JSON.parse(req.body)); } catch (e) { /* fall through to stream */ }
    }
    let size = 0;
    const chunks = [];
    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > limit) {
        const err = new Error('Request is too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch (e) {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

/* Simple in-memory rate limit: per IP, per minute */
const buckets = new Map();
function rateLimited(req, limitPerMin) {
  const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
  const now = Date.now();
  const arr = (buckets.get(ip) || []).filter(function (t) { return now - t < 60000; });
  if (arr.length >= limitPerMin) { buckets.set(ip, arr); return true; }
  arr.push(now);
  buckets.set(ip, arr);
  if (buckets.size > 2000) buckets.clear();
  return false;
}

function cleanStrings(v, maxItems, maxLen) {
  if (!Array.isArray(v)) return [];
  return v.filter(function (s) { return typeof s === 'string' && s.trim(); })
    .map(function (s) { return s.trim().slice(0, maxLen || 1200); })
    .slice(0, maxItems || 3);
}

/* ---------- request validation ----------
   Hand-rolled schema checks (zero dependencies): coerce, clamp and
   reject before anything reaches the AI layer. Unknown keys are
   dropped so junk payloads never leak into prompts. */
const VIBES_ENUM = ['smooth', 'funny', 'romantic', 'savage', 'flirty'];
const LANG_ENUM = ['english', 'roman', 'mix'];
const LEN_ENUM = ['short', 'balanced', 'detailed'];

function vStr(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}
function vEnum(v, allowed, fallback) {
  return allowed.indexOf(v) !== -1 ? v : fallback;
}
function vInt(v, lo, hi, fallback) {
  const n = parseInt(String(v), 10);
  if (isNaN(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}
function validateCommon(body) {
  return {
    vibe: vEnum(body.vibe, VIBES_ENUM, 'smooth'),
    lang: vEnum(body.lang, LANG_ENUM, 'roman'),
    spicy: vInt(body.spicy, 1, 5, 3),
    name: vStr(body.name, 60),
    bio: vStr(body.bio, 500),
    context: vStr(body.context, 4000),
    goal: vEnum(body.goal, ['auto', 'get_number', 'keep_chat', 'recover', 'date_plan', 'flirt'], body.goal ? vStr(body.goal, 40) : 'auto')
  };
}
function validateStyleDna(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const dna = {
    avg_len: vInt(v.avg_len, 0, 60, 0),
    question_rate: vInt(v.question_rate, 0, 100, 0),
    emoji_rate: vInt(v.emoji_rate, 0, 100, 0),
    language_mix: vStr(v.language_mix, 40),
    top_words: cleanStrings(v.top_words, 6, 24)
  };
  if (!dna.avg_len && !dna.top_words.length) return null;
  return dna;
}
function validateThreadState(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const ts = {
    stage: vEnum(v.stage, ['opener', 'banter', 'recovery', 'dry_reply', 'close'], 'banter'),
    callbacks: cleanStrings(v.callbacks, 3, 40),
    note: vStr(v.note, 140)
  };
  return ts;
}
function validateReplyMeta(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 3).map(function (m) {
    if (!m || typeof m !== 'object') return null;
    const out = { risk: vInt(m.risk, 0, 100, 0), subtext: vStr(m.subtext, 200), why: vStr(m.why, 200) };
    return (out.subtext || out.why) ? out : null;
  }).filter(Boolean);
}

function sniffImageMime(b64) {
  const s = String(b64 || '').slice(0, 16);
  if (s.indexOf('iVBOR') === 0) return 'image/png';
  if (s.indexOf('/9j/') === 0) return 'image/jpeg';
  if (s.indexOf('R0lGOD') === 0) return 'image/gif';
  if (s.indexOf('UklGR') === 0) return 'image/webp';
  return '';
}

/* Canonical English stage labels — the UI never shows model-invented labels. */
function stageForScore(score) {
  if (score < 35) return '👤 Getting to Know';
  if (score < 60) return '💬 Conversation Flowing';
  if (score < 80) return '🔥 Warming Up';
  return '😏 Flirty Zone';
}

function sanitizeInterest(raw) {
  const fallback = { score: 50, stage: stageForScore(50), advice: 'The conversation is flowing — keep it natural, reference what she said, and ask a light question.', signals: [] };
  if (!raw || typeof raw !== 'object') return fallback;
  let score = parseInt(raw.score, 10);
  if (isNaN(score)) score = 50;
  score = Math.max(0, Math.min(100, score));
  return {
    score: score,
    stage: stageForScore(score),
    advice: String(raw.advice || fallback.advice).slice(0, 400),
    signals: cleanStrings(raw.signals, 4, 220)
  };
}

/* ---------- API routes ---------- */
async function handleApi(req, res, pathname) {
  if (pathname === '/api/health') {
    return sendJSON(res, 200, {
      ok: true,
      provider: config.provider,
      model: config.provider === 'gemini' ? config.geminiModel : (config.provider === 'openai' ? config.openaiModel : null),
      live: config.provider !== 'none',
      vision: config.provider !== 'none',
      forcedProvider: config.forcedProvider
    });
  }

  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: 'Only POST requests are allowed' });

  const isVision = pathname === '/api/vision';
  if (rateLimited(req, isVision ? 12 : 30)) {
    return sendJSON(res, 429, { ok: false, error: 'Too many requests — please wait a minute and try again.' });
  }

  let body;
  try {
    body = await readBody(req, isVision ? 15 * 1024 * 1024 : 1024 * 1024);
  } catch (e) {
    return sendJSON(res, e.statusCode || 400, { ok: false, error: e.message });
  }

  if (config.provider === 'none') {
    return sendJSON(res, 503, { ok: false, error: 'AI_NOT_CONFIGURED', message: 'No API key is configured on the server — the app will use the local demo engine.' });
  }

  try {
    let prompt = null, image = null, result;

    if (pathname === '/api/reply') {
      const c = validateCommon(body);
      const msg = vStr(body.msg, 1500);
      if (!msg) return sendJSON(res, 400, { ok: false, error: 'Paste her last message first.' });
      if (!c.context && msg.length < 2) return sendJSON(res, 400, { ok: false, error: 'Message is too short to work with.' });
      prompt = prompts.buildReply({
        msg: msg,
        context: c.context,
        name: c.name,
        bio: c.bio,
        goal: c.goal,
        vibe: c.vibe,
        lang: c.lang,
        spicy: c.spicy,
        reply_length: vEnum(body.reply_length, LEN_ENUM, 'balanced'),
        style_dna: validateStyleDna(body.style_dna),
        thread_state: validateThreadState(body.thread_state)
      });
      result = await callAI(prompt, null);
      return sendJSON(res, 200, {
        ok: true, provider: result.provider, model: result.model,
        replies: cleanStrings(result.data.replies, 3),
        vibes: cleanStrings(result.data.vibes, 3, 40),
        meta: validateReplyMeta(result.data.meta),
        openers: cleanStrings(result.data.openers, 3, 400),
        comebacks: cleanStrings(result.data.comebacks, 2, 400),
        read: String(result.data.read || '').slice(0, 300),
        tip: String(result.data.tip || '').slice(0, 300),
        interest: sanitizeInterest(result.data.interest)
      });
    }

    if (pathname === '/api/vision') {
      /* Accept every shape clients actually send: bare base64, a full
         data URL, "image/png;base64" style mime values, the image/jpg
         alias, or a missing mimeType (sniffed from the image bytes). */
      const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      let mimeType = String(body.mimeType || '').split(';')[0].trim().toLowerCase();
      if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
      let imageData = String(body.imageBase64 || body.image || body.data || '').replace(/\s+/g, '');
      const dataUrlMatch = imageData.match(/^data:([^;,]+)[;,]/);
      if (dataUrlMatch) {
        if (!mimeType) mimeType = dataUrlMatch[1].toLowerCase();
        imageData = imageData.slice(imageData.indexOf(',') + 1);
      }
      if (allowed.indexOf(mimeType) === -1) mimeType = sniffImageMime(imageData);
      if (!imageData || allowed.indexOf(mimeType) === -1) {
        return sendJSON(res, 400, { ok: false, error: 'No valid image found. Please upload a JPG or PNG screenshot.' });
      }
      image = { mimeType: mimeType, data: imageData };
      const cv = validateCommon(body);
      prompt = prompts.buildVision({
        context: cv.context,
        name: cv.name,
        goal: cv.goal,
        vibe: cv.vibe,
        lang: cv.lang,
        spicy: cv.spicy,
        style_dna: validateStyleDna(body.style_dna),
        thread_state: validateThreadState(body.thread_state)
      });
      result = await callAI(prompt, image);
      return sendJSON(res, 200, {
        ok: true, provider: result.provider, model: result.model,
        extractedChat: String(result.data.extractedChat || '').slice(0, 6000),
        lastMessage: String(result.data.lastMessage || '').slice(0, 600),
        replies: cleanStrings(result.data.replies, 3),
        vibes: cleanStrings(result.data.vibes, 3, 40),
        meta: validateReplyMeta(result.data.meta),
        openers: cleanStrings(result.data.openers, 3, 400),
        comebacks: cleanStrings(result.data.comebacks, 2, 400),
        read: String(result.data.read || '').slice(0, 300),
        tip: String(result.data.tip || '').slice(0, 300),
        interest: sanitizeInterest(result.data.interest)
      });
    }

    if (pathname === '/api/coach') {
      const msgs = (Array.isArray(body.messages) ? body.messages : [])
        .filter(function (m) { return m && typeof m === 'object'; })
        .map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', text: vStr(m.text, 1500) }; })
        .filter(function (m) { return m.text; })
        .slice(-12);
      if (!msgs.length) return sendJSON(res, 400, { ok: false, error: 'Tell the coach what is going on first.' });
      prompt = prompts.buildCoach({ messages: msgs });
      result = await callAI(prompt, null);
      return sendJSON(res, 200, {
        ok: true, provider: result.provider, model: result.model,
        reply: String(result.data.reply || '').slice(0, 3000)
      });
    }

    if (pathname === '/api/pickups') {
      const pc = validateCommon(body);
      const scenario = vStr(body.scenario, 60);
      const topic = vStr(body.topic, 200);
      if (!scenario && !topic) return sendJSON(res, 400, { ok: false, error: 'Pick a scenario or add a topic first.' });
      prompt = prompts.buildPickups({
        scenario: scenario || 'instagram',
        topic: topic,
        bio: pc.bio,
        msg: vStr(body.msg, 1500),
        context: pc.context,
        vibe: pc.vibe,
        lang: pc.lang,
        spicy: pc.spicy,
        thread_state: validateThreadState(body.thread_state)
      });
      result = await callAI(prompt, null);
      return sendJSON(res, 200, {
        ok: true, provider: result.provider, model: result.model,
        lines: cleanStrings(result.data.lines, 3)
      });
    }

    if (pathname === '/api/improve') {
      const draft = vStr(body.draft, 1500);
      if (!draft) return sendJSON(res, 400, { ok: false, error: 'Write your draft reply first.' });
      const ic = validateCommon(body);
      prompt = prompts.buildImprove({ draft: draft, vibe: ic.vibe, lang: ic.lang, spicy: ic.spicy });
      result = await callAI(prompt, null);
      const results = (Array.isArray(result.data.results) ? result.data.results : [])
        .filter(function (r) { return r && typeof r.text === 'string' && r.text.trim(); })
        .map(function (r) { return { label: String(r.label || 'Improved').slice(0, 60), text: r.text.trim().slice(0, 1200) }; })
        .slice(0, 3);
      return sendJSON(res, 200, { ok: true, provider: result.provider, model: result.model, results: results });
    }

    if (pathname === '/api/practice') {
      const persona = vEnum(body.persona, ['sweet', 'savage', 'busy', 'shy'], 'sweet');
      const mode = vEnum(body.mode, ['normal', 'dry', 'delayed', 'test'], 'normal');
      const scenario = vEnum(body.scenario, ['standard', 'mood'], 'standard');
      const language = vEnum(body.language, ['auto', 'english', 'roman', 'urdu', 'mix'], 'auto');
      const name = vStr(body.name, 40) || 'Sarah';
      const interest = vInt(body.interest, 5, 95, 46);
      const harassmentCount = vInt(body.harassment_count, 0, 10, 0);
      const turn = vInt(body.turn, 0, 10000, 0);
      const mood = vEnum(body.mood, ['calm', 'playful', 'tired', 'low'], 'calm');
      const cycleDay = body.cycle_day == null ? null : vInt(body.cycle_day, 1, 28, 1);
      const cyclePhase = body.cycle_phase == null || body.cycle_phase === '' ? null : vEnum(body.cycle_phase, ['menstrual', 'follicular', 'ovulation', 'luteal'], null);
      const blocked = body.blocked === true;
      const style = body.style && typeof body.style === 'object' && !Array.isArray(body.style) ? {
        lowercase: body.style.lowercase === true,
        casual: body.style.casual === true,
        short: body.style.short === true,
        emoji: body.style.emoji === true
      } : {};
      const msgs = (Array.isArray(body.messages) ? body.messages : [])
        .filter(function (m) { return m && typeof m === 'object'; })
        .map(function (m) { return { from: m.from === 'her' ? 'her' : 'user', text: vStr(m.text, 600) }; })
        .filter(function (m) { return m.text; })
        .slice(-14);
      if (!msgs.length) return sendJSON(res, 400, { ok: false, error: 'Say something to her first.' });

      const latestUser = msgs.slice().reverse().find(function (m) { return m.from === 'user'; });
      const detectedLanguage = language === 'auto' ? practiceSafety.languageOf(latestUser ? latestUser.text : '') : language;
      const assessment = practiceSafety.assessHarassment(latestUser ? latestUser.text : '');
      /* A blocked session never calls the provider for another normal turn. */
      if (blocked) {
        return sendJSON(res, 200, {
          ok: true, provider: 'local-boundary', model: null,
          reply: practiceSafety.boundaryMessage(detectedLanguage, 'block'),
          delta: 0,
          feedback: 'This chat is blocked. Send a respectful apology to request an unblock, or start a new session.',
          stage: practiceSafety.stageFor(interest), interest: interest,
          kind: 'boundary', boundary: true, action: 'blocked', blocked: true, warning: false,
          blockReason: 'session blocked', blockedAt: Date.now(),
          harassmentCount: harassmentCount, turn: turn + 1, language: detectedLanguage, style: style,
          scenario: scenario, mood: mood, cycleDay: cycleDay, cyclePhase: cyclePhase
        });
      }

      /* Enforce the same warning/block thresholds as the offline brain. */
      if (assessment.level !== 'none') {
        const count = harassmentCount + 1;
        const shouldBlock = assessment.level === 'block' || count >= 2;
        const delta = assessment.level === 'block' ? -12 : shouldBlock ? -8 : -4;
        const nextInterest = vInt(interest + delta, 5, 95, interest);
        return sendJSON(res, 200, {
          ok: true, provider: 'local-boundary', model: null,
          reply: practiceSafety.boundaryMessage(detectedLanguage, shouldBlock ? 'block' : 'warning'),
          delta: delta,
          feedback: shouldBlock
            ? 'Repeated or severe harassment triggered a block. Start a new session or make a respectful unblock request.'
            : 'That was disrespectful. This is a warning; repeated harassment will end the practice chat.',
          stage: practiceSafety.stageFor(nextInterest), interest: nextInterest,
          kind: 'harassment', boundary: true, action: shouldBlock ? 'block' : 'warning',
          blocked: shouldBlock, warning: !shouldBlock,
          blockReason: assessment.reason, blockedAt: shouldBlock ? Date.now() : 0,
          harassmentCount: count, turn: turn + 1, language: detectedLanguage, style: style,
          scenario: scenario, mood: mood, cycleDay: cycleDay, cyclePhase: cyclePhase
        });
      }

      prompt = prompts.buildPractice({
        persona: persona, mode: mode, name: name, interest: interest, messages: msgs,
        scenario: scenario, language: detectedLanguage, style: style,
        harassment_count: harassmentCount, turn: turn, mood: mood, cycle_day: cycleDay,
        cycle_phase: cyclePhase, blocked: false
      });
      result = await callAI(prompt, null);

      const delta = vInt(result.data.delta, -15, 15, 0);
      const nextInterest = vInt((parseInt(String(result.data.interest), 10) || (interest + delta)), 5, 95, interest);
      const stage = vEnum(
        String(result.data.stage || '').trim(),
        ['Getting to know', 'Talking', 'Warming up', 'Flirty zone'],
        practiceSafety.stageFor(nextInterest)
      );
      const modelAction = vEnum(String(result.data.action || 'normal'), ['normal', 'warning', 'block', 'blocked', 'unblock_required', 'unblocked'], 'normal');
      const modelBoundary = result.data.boundary === true || modelAction !== 'normal';
      const modelBlocked = result.data.blocked === true || modelAction === 'block' || modelAction === 'blocked';
      const action = modelBoundary ? (modelBlocked ? 'block' : 'warning') : 'normal';
      const isBlocked = modelBoundary && modelBlocked;
      return sendJSON(res, 200, {
        ok: true, provider: result.provider, model: result.model,
        reply: String(result.data.reply || '').slice(0, 600),
        delta: delta,
        feedback: String(result.data.feedback || '').slice(0, 300),
        stage: stage,
        interest: nextInterest,
        kind: modelBoundary ? 'harassment' : 'normal',
        boundary: modelBoundary,
        action: action,
        blocked: isBlocked,
        warning: modelBoundary && !isBlocked,
        blockReason: modelBoundary ? 'provider boundary' : '',
        blockedAt: isBlocked ? Date.now() : 0,
        harassmentCount: modelBoundary ? harassmentCount + 1 : harassmentCount,
        turn: turn + 1,
        language: detectedLanguage,
        style: style,
        scenario: scenario,
        mood: mood,
        cycleDay: cycleDay,
        cyclePhase: cyclePhase
      });
    }

    if (pathname === '/api/analyze') {
      prompt = prompts.buildAnalyze({
        msg: vStr(body.msg, 1500),
        context: vStr(body.context, 6000)
      });
      result = await callAI(prompt, null);
      return sendJSON(res, 200, {
        ok: true, provider: result.provider, model: result.model,
        interest: sanitizeInterest(result.data.interest)
      });
    }

    return sendJSON(res, 404, { ok: false, error: 'Route not found: ' + pathname });
  } catch (err) {
    const status = err.statusCode || 502;
    console.error('[api]', pathname, err.message);
    return sendJSON(res, status, {
      ok: false,
      error: status === 503
        ? 'AI_NOT_CONFIGURED'
        : (status === 504
          ? (err.message || 'The engine took too long on this request.')
          : (err.statusCode ? String(err.message || 'The AI provider did not respond. Please try again in a moment.') : 'The AI provider did not respond. Please try again in a moment.'))
    });
  }
}

/* ---------- static frontend ---------- */
function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const filePath = path.join(ROOT, rel);
  const relative = path.relative(ROOT, filePath);

  /* backend code, .env aur hidden files kabhi serve nahi hoti */
  const blocked = relative.startsWith('..') || relative === 'backend' ||
    relative.startsWith('backend' + path.sep) ||
    relative.split(path.sep).some(function (seg) { return seg.startsWith('.'); });
  if (blocked) { res.writeHead(404); return res.end('Not found'); }

  fs.stat(filePath, function (err, st) {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------- server ---------- */
function requestHandler(req, res) {
  const started = Date.now();
  let pathname = '/';
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) { /* ignore */ }

  res.on('finish', function () {
    if (pathname.startsWith('/api/')) {
      console.log(req.method, pathname, res.statusCode, (Date.now() - started) + 'ms');
    }
  });

  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname);
  } else {
    serveStatic(req, res, pathname);
  }
}

const server = http.createServer(requestHandler);

/* Local run (`node backend/server.js`) par hi listen karo —
   Vercel par ye file import hoti hai, server wahan start nahi hota. */
if (require.main === module) {
  server.listen(config.port, '0.0.0.0', function () {
  console.log('🔥 Rizzify AI server chal raha hai: http://localhost:' + config.port);
  console.log('   AI Provider:', config.provider === 'none'
    ? 'KOI KEY NAHI (demo mode) — backend/.env mein GEMINI_API_KEY lagao'
    : config.provider + ' (' + (config.provider === 'gemini' ? config.geminiModel : config.openaiModel) + ') LIVE');
});

}

module.exports = { handler: requestHandler, sanitizeInterest: sanitizeInterest, cleanStrings: cleanStrings };
