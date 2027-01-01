/* ============================================================
   Rizzify — App UI Logic (v2.1)
   ------------------------------------------------------------
   This file handles only the interface: tabs, forms, screenshot
   reading, rendering results, save/history (localStorage), and
   the coach chat. Reply generation itself lives in engine.js.
   ============================================================ */

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------- localStorage helpers ---------- */
  var LS = {
    saves: 'rizzify_v2_saves',
    history: 'rizzify_v2_history',
    stats: 'rizzify_v2_stats',
    quota: 'rizzify_v2_quota',
    draft: 'rizzify_v2_draft'
  };
  function loadJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v != null ? v : fallback; }
    catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage full/blocked ho to chup raho */ }
  }

  var saves = loadJSON(LS.saves, []);
  var history = loadJSON(LS.history, []);
  var stats = loadJSON(LS.stats, { generated: 0 });
  var quota = loadJSON(LS.quota, { date: '', count: 0 });
  var todayStr = new Date().toDateString();
  if (quota.date !== todayStr) { quota = { date: todayStr, count: 0 }; saveJSON(LS.quota, quota); }

  var currentVibe = 'smooth';
  var currentLang = 'english';
  var currentLength = 'balanced';
  var currentScenario = 'instagram';
  var lastShotFile = null;
  var recentTexts = loadJSON('rizzify_v3_recent', []);

  /* ---------- shared client utilities (single source of truth) ----------
     toast / copyText / apiPost / health sync / screenshot preprocessing
     all live in js/shared.js — this file only aliases them. */
  var toast = window.RizzShared.toast;
  var copyText = function (txt) { window.RizzShared.copyText(txt, 'Copied to clipboard'); };
  var apiPost = window.RizzShared.apiPost;

  /* ---------- LIVE ENGINE CLIENT ----------
     Tries the backend first (/api/*); falls back to the local
     engine when live mode is unavailable, so the studio never
     goes down. Health is checked once via RizzShared.healthSync —
     wingman and this view share the same result, no racing calls. */
  var aiState = { checked: false, live: false, provider: 'none', vision: false, model: '', visionFailed: false };

  function updateAiBadge() {
    var dot = $('aiDot'), txt = $('aiStatusText');
    if (!dot || !txt) return;
    if (aiState.live) {
      dot.classList.remove('demo'); dot.classList.add('live');
      txt.textContent = 'Adaptive response engine active';
    } else if (aiState.checked) {
      dot.classList.add('demo'); dot.classList.remove('live');
      txt.textContent = 'Local engine';
    }
    if (typeof ocrBtn !== 'undefined' && ocrBtn && lastShotFile && aiState.live && aiState.vision && !aiState.visionFailed) {
      ocrBtn.textContent = 'Read Screenshot (Live Engine)';
    }
  }

  function parseDataUrl(dataUrl) {
    return window.RizzShared.parseDataUrl(dataUrl);
  }

  function resetOcrButton(oldText) {
    ocrBtn.disabled = false;
    ocrBtn.textContent = oldText || 'Read Chat from Screenshot';
  }

  /* Resize + re-encode the screenshot before upload: keeps the request
     small (serverless payload limit) and always sends a clean JPEG. */
  function imageToUploadPayload(file) {
    return window.RizzShared.imageToUploadPayload(file);
  }

  function handleVisionWithAI(oldText) {
    ocrStatus.className = 'inline-status working';
    $('shotWrap').classList.add('scanning');
    ocrStatus.textContent = 'Reading your screenshot with the live engine... this may take a moment.';
    imageToUploadPayload(lastShotFile)
      .then(function (payload) {
        return apiPost('/api/vision', {
          imageBase64: payload.imageBase64 || '',
          mimeType: payload.mimeType || 'image/jpeg',
          name: $('herName').value.trim(),
          goal: $('goalSel').value,
          vibe: currentVibe,
          lang: currentLang,
          spicy: parseInt(spicyRange.value, 10),
          context: $('contextTxt').value
        }, 90000);
      })
      .then(function (data) {
        if (data.extractedChat) $('contextTxt').value = data.extractedChat;
        if (data.lastMessage) {
          $('herMsg').value = String(data.lastMessage).slice(0, 300);
          updateCharCount(); saveDraft();
        }
        if (data.replies && data.replies.length) {
          renderCards($('results'), data.replies, { editable: true, vibe: currentVibe, meta: currentVibe + ' mode' });
          data.replies.forEach(function (l) { addHistory(l, currentVibe); });
          bumpUsage();
        }
        if (data.interest) renderMeter(data.interest);
        ocrStatus.className = 'inline-status';
        ocrStatus.textContent = 'Live engine read your chat! Replies are ready — check the results panel.';
        $('shotWrap').classList.remove('scanning');
        resetOcrButton(oldText);
        toast('Screenshot processed — replies generated');
      })
      .catch(function (err) {
        $('shotWrap').classList.remove('scanning');
        aiState.visionFailed = true;
        ocrStatus.className = 'inline-status error';
        ocrStatus.textContent = 'Live engine failed (' + (err.message || 'error') + '). Trying local OCR...';
        toast('Live engine failed — trying local OCR');
        setTimeout(function () { resetOcrButton(oldText); ocrBtn.click(); }, 500);
      });
  }

  /* ---------- stats / quota ---------- */
  function updateStatsUI() {
    $('statGenerated').textContent = stats.generated || 0;
    $('statSaved').textContent = saves.length;
    $('quotaText').textContent = Math.min(quota.count, 10) + ' / 10';
    $('quotaBar').style.width = Math.min(100, (quota.count / 10) * 100) + '%';
    $('savedCountTxt').textContent = saves.length ? (saves.length + ' saved') : 'Step 2';
  }
  function bumpUsage() {
    stats.generated = (stats.generated || 0) + 1;
    quota.count = (quota.count || 0) + 1;
    saveJSON(LS.stats, stats); saveJSON(LS.quota, quota);
    updateStatsUI();
  }
  function addHistory(text, vibe) {
    history.unshift({ id: Date.now() + '_' + Math.floor(Math.random() * 9999), text: text, vibe: vibe, ts: Date.now() });
    if (history.length > 60) history = history.slice(0, 60);
    saveJSON(LS.history, history);
  }
  function isSaved(text) { return saves.some(function (s) { return s.text === text; }); }
  function toggleSave(text, vibe) {
    var idx = -1;
    saves.forEach(function (s, i) { if (s.text === text) idx = i; });
    if (idx >= 0) {
      saves.splice(idx, 1); saveJSON(LS.saves, saves); updateStatsUI(); renderLibrary();
      return false;
    }
    saves.unshift({ id: Date.now() + '_' + Math.floor(Math.random() * 9999), text: text, vibe: vibe, ts: Date.now() });
    saveJSON(LS.saves, saves); updateStatsUI(); renderLibrary();
    return true;
  }

  /* ---------- tabs (sidebar navigation) ---------- */
  function switchView(name) {
    $$('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === name); });
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'library') renderLibrary();
  }
  $$('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.dataset.view); });
  });

  /* ---------- pills & segmented controls ---------- */
  function bindPills(containerId, attr, cb) {
    var box = $(containerId);
    if (!box) return;
    $$('button', box).forEach(function (btn) {
      btn.addEventListener('click', function () {
        $$('button', box).forEach(function (x) { x.classList.remove('active'); });
        btn.classList.add('active');
        cb(btn.dataset[attr]);
      });
    });
  }
  bindPills('vibes', 'vibe', function (v) { currentVibe = v; });
  bindPills('langs', 'lang', function (l) { currentLang = l; });
  bindPills('lengths', 'length', function (v) { currentLength = v; });
  bindPills('scenarios', 'scenario', function (s) { currentScenario = s; });

  /* ---------- spicy slider label ---------- */
  var SPICY_LABELS = { 1: 'Sweet (1/5)', 2: 'Soft (2/5)', 3: 'Smooth (3/5)', 4: 'Bold (4/5)', 5: 'Bold (5/5)' };
  var spicyRange = $('spicyRange');
  function updateSpicyLabel() { $('spicyLabel').textContent = SPICY_LABELS[spicyRange.value] || ''; }
  spicyRange.addEventListener('input', updateSpicyLabel);
  updateSpicyLabel();

  /* ---------- result cards (shared renderer) ---------- */
  function renderSkeletons(container) {
    container.innerHTML = '';
    for (var i = 0; i < 3; i++) {
      var card = document.createElement('div');
      card.className = 'skeleton-card';
      [92, 70, 82].forEach(function (w) {
        var bar = document.createElement('div');
        bar.className = 'skeleton-bar';
        bar.style.width = w + '%';
        card.appendChild(bar);
      });
      container.appendChild(card);
    }
  }

  function animateCount(el, target) {
    var start = null, dur = 700;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function renderCards(container, items, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (!items.length) {
      container.innerHTML = '<div class="empty"><p>Nothing generated — try again.</p></div>';
      return;
    }
    items.forEach(function (item, idx) {
      var text = typeof item === 'string' ? item : item.text;
      var label = typeof item === 'string' ? null : item.label;
      var currentText = text;
      var insight = (opts.metaList && opts.metaList[idx]) ? opts.metaList[idx] : null;

      var card = document.createElement('div');
      card.className = 'result-card' + (idx === 0 && !label ? ' best' : '');
      if (insight && insight.subtext) card.title = 'What she might read into it: ' + insight.subtext;

      var top = document.createElement('div'); top.className = 'r-top';
      var badge = document.createElement('span');
      badge.className = 'r-badge' + (idx === 0 && !label ? '' : ' plain');
      badge.textContent = label ? label : (idx === 0 ? (opts.badgeFirst || 'BEST RIZZ') : 'RIZZ #' + (idx + 1));
      var meta = document.createElement('span'); meta.className = 'r-label';
      meta.textContent = (item && typeof item === 'object' && item.meta) ? item.meta : (opts.meta || '');
      top.appendChild(badge); top.appendChild(meta);

      var p = document.createElement('p'); p.className = 'r-text'; p.textContent = currentText;

      if (insight && (insight.why || typeof insight.risk === 'number')) {
        var insightRow = document.createElement('div'); insightRow.className = 'r-insight';
        var risk = typeof insight.risk === 'number' ? insight.risk : null;
        insightRow.innerHTML = '';
        if (risk !== null) {
          var riskTag = document.createElement('span');
          riskTag.className = 'risk-tag' + (risk >= 55 ? ' hot' : risk >= 30 ? ' warm' : ' cool');
          riskTag.textContent = 'RISK ' + risk;
          insightRow.appendChild(riskTag);
        }
        if (insight.why) {
          var why = document.createElement('span');
          why.className = 'why-note';
          why.textContent = insight.why;
          insightRow.appendChild(why);
        }
      }

      var actions = document.createElement('div'); actions.className = 'r-actions';
      var copyBtn = document.createElement('button'); copyBtn.className = 'copy-btn'; copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', function () { copyText(currentText); });

      var saveBtn = document.createElement('button'); saveBtn.className = 'save-btn' + (isSaved(currentText) ? ' saved' : '');
      saveBtn.textContent = isSaved(currentText) ? 'Saved' : 'Save';
      saveBtn.addEventListener('click', function () {
        var nowSaved = toggleSave(currentText, opts.vibe || currentVibe);
        saveBtn.textContent = nowSaved ? 'Saved' : 'Save';
        saveBtn.classList.toggle('saved', nowSaved);
        toast(nowSaved ? 'Saved to your collection' : 'Removed from saved');
      });

      actions.appendChild(copyBtn);
      actions.appendChild(saveBtn);

      if (opts.editable) {
        var editBtn = document.createElement('button'); editBtn.textContent = 'Tweak';
        editBtn.addEventListener('click', function () {
          if (card.querySelector('.r-edit')) return;
          var ta = document.createElement('textarea');
          ta.className = 'r-edit'; ta.value = currentText;
          p.style.display = 'none';
          card.insertBefore(ta, actions);
          ta.focus(); ta.selectionStart = ta.value.length;

          var okBtn = document.createElement('button'); okBtn.className = 'copy-btn'; okBtn.textContent = 'Save';
          var cancelBtn = document.createElement('button'); cancelBtn.textContent = 'Cancel';
          actions.appendChild(okBtn); actions.appendChild(cancelBtn);

          function cleanup() { ta.remove(); okBtn.remove(); cancelBtn.remove(); p.style.display = ''; }
          okBtn.addEventListener('click', function () {
            var nv = ta.value.trim();
            if (nv) {
              if (isSaved(currentText)) {
                saves.forEach(function (s) { if (s.text === currentText) s.text = nv; });
                saveJSON(LS.saves, saves);
              }
              currentText = nv; p.textContent = nv;
              saveBtn.textContent = isSaved(nv) ? 'Saved' : 'Save';
              saveBtn.classList.toggle('saved', isSaved(nv));
              cleanup(); toast('Reply updated');
            }
          });
          cancelBtn.addEventListener('click', cleanup);
        });
        actions.appendChild(editBtn);
      }

      card.appendChild(top); card.appendChild(p);
      if (insight && (insight.why || typeof insight.risk === 'number')) card.appendChild(insightRow);
      card.appendChild(actions);
      card.style.animationDelay = (idx * 0.1) + 's';
      container.appendChild(card);
    });
  }

  /* ---------- interest meter ---------- */
  function renderMeter(result) {
    animateCount($('meterScore'), result.score);
    $('meterStage').textContent = result.stage;
    $('meterAdvice').textContent = result.advice;
    $('meterFill').style.width = result.score + '%';
    var ul = $('meterSignals'); ul.innerHTML = '';
    result.signals.forEach(function (s) {
      var li = document.createElement('li'); li.textContent = '• ' + s; ul.appendChild(li);
    });
    var sparkWrap = $('sparkWrap'), sparkSvg = $('sparkSvg');
    if (sparkWrap && sparkSvg) {
      var traj = result.trajectory || [];
      if (traj.length >= 2) {
        sparkWrap.classList.remove('hidden');
        sparkSvg.innerHTML = '';
        var W = 260, H = 64;
        var pts = traj.map(function (v, i) {
          return [Math.round(i * (W / (traj.length - 1))), Math.round(58 - (v / 100) * 52)];
        });
        var d = pts.map(function (pt, i) { return (i === 0 ? 'M' : 'L') + pt[0] + ' ' + pt[1]; }).join(' ');
        var area = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        area.setAttribute('d', d + ' L' + W + ' ' + H + ' L0 ' + H + ' Z');
        area.setAttribute('class', 'spark-area');
        var line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        line.setAttribute('d', d);
        line.setAttribute('class', 'spark-line');
        line.setAttribute('pathLength', '100');
        var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('cx', pts[pts.length - 1][0]);
        dot.setAttribute('cy', pts[pts.length - 1][1]);
        dot.setAttribute('r', '3.5');
        dot.setAttribute('class', 'spark-dot');
        sparkSvg.appendChild(area);
        sparkSvg.appendChild(line);
        sparkSvg.appendChild(dot);
      } else {
        sparkWrap.classList.add('hidden');
      }
    }
  }

  /* ---------- screenshot + OCR ---------- */
  var dropZone = $('dropZone'), shotInput = $('shotInput'), ocrBtn = $('ocrBtn'), ocrStatus = $('ocrStatus');
  dropZone.addEventListener('click', function () { shotInput.click(); });
  ['dragover', 'dragleave', 'drop'].forEach(function (ev) {
    dropZone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropZone.classList.toggle('drag', ev === 'dragover');
      if (ev === 'drop' && e.dataTransfer.files && e.dataTransfer.files[0]) handleShotFile(e.dataTransfer.files[0]);
    });
  });
  shotInput.addEventListener('change', function () {
    if (shotInput.files && shotInput.files[0]) handleShotFile(shotInput.files[0]);
  });
  function handleShotFile(file) {
    lastShotFile = file;
    var reader = new FileReader();
    reader.onload = function (e) {
      $('shotPreview').src = e.target.result;
      $('shotWrap').style.display = 'block';
      ocrBtn.classList.remove('hidden');
      ocrStatus.className = 'inline-status';
      ocrStatus.textContent = '✓ Screenshot received. use the button below to read it — or paste the message below.';
    };
    reader.readAsDataURL(file);
  }
  function loadTesseract() {
    return new Promise(function (resolve, reject) {
      if (window.Tesseract) return resolve(window.Tesseract);
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = function () { window.Tesseract ? resolve(window.Tesseract) : reject(new Error('load failed')); };
      s.onerror = function () { reject(new Error('network')); };
      document.head.appendChild(s);
    });
  }
  ocrBtn.addEventListener('click', function () {
    if (!lastShotFile) return;
    ocrBtn.disabled = true;
    var oldText = ocrBtn.textContent;
    ocrBtn.textContent = 'Reading...';
    ocrStatus.className = 'inline-status working';
    ocrStatus.textContent = 'OCR running... (Roman Urdu text works best with the English OCR model)';
    /* Live engine configured? Try the live reader first, OCR is the fallback */
    if (aiState.live && aiState.vision && !aiState.visionFailed) { handleVisionWithAI(oldText); return; }
    $('shotWrap').classList.add('scanning');
    loadTesseract()
      .then(function (T) {
        return T.recognize(lastShotFile, 'eng', {
          logger: function (m) {
            if (m.status === 'recognizing text' && m.progress != null) {
              ocrStatus.textContent = '🔍 Reading screenshot... ' + Math.round(m.progress * 100) + '%';
            }
          }
        });
      })
      .then(function (result) {
        var text = ((result.data && result.data.text) || '').trim();
        if (!text) throw new Error('empty');
        $('contextTxt').value = text;
        var lines = text.split('\n').map(function (s) { return s.trim(); })
          .filter(function (s) { return s.replace(/[^A-Za-z0-9]/g, '').length > 1; });
        var guessed = lines.length ? lines[lines.length - 1] : '';
        if (guessed) {
          $('herMsg').value = guessed.slice(0, 300);
          updateCharCount(); saveDraft();
        }
        ocrStatus.className = 'inline-status';
        ocrStatus.textContent = '✓ Chat read successfully! Check the context above — the last message has been guessed into the text box; fix it if wrong, then click Generate 🔥';
        renderMeter(window.RizzEngine.analyzeInterest(text));
        toast('Screenshot read successfully');
      })
      .catch(function () {
        ocrStatus.className = 'inline-status error';
        ocrStatus.textContent = '⚠️ OCR could not run right now (network or image quality issue). Try a clearer screenshot, or paste the message below — the Generator works from that too.';
      })
      .finally(function () {
        $('shotWrap').classList.remove('scanning');
        ocrBtn.disabled = false;
        ocrBtn.textContent = oldText;
      });
  });

  /* ---------- draft autosave + char count ---------- */
  var draftTimer = null;
  function updateCharCount() {
    var v = $('herMsg').value;
    $('charCount').textContent = v.length ? (v.length + ' chars') : '';
  }
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      saveJSON(LS.draft, { msg: $('herMsg').value, name: $('herName').value });
    }, 300);
  }
  $('herMsg').addEventListener('input', function () { updateCharCount(); saveDraft(); });
  $('herName').addEventListener('input', saveDraft);
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      var genVisible = $('view-generator').classList.contains('active');
      if (genVisible) { e.preventDefault(); $('generateBtn').click(); }
    }
  });

  /* ---------- example chips ---------- */
  $$('#exampleChips .chip').forEach(function (c) {
    c.addEventListener('click', function () {
      $('herMsg').value = c.dataset.msg;
      updateCharCount(); saveDraft();
      toast('Message added — pick a vibe and click Generate');
    });
  });

  /* ---------- GENERATE (main feature) ---------- */
  $('generateBtn').addEventListener('click', function () {
    var msg = $('herMsg').value.trim();
    if (!msg) { $('herMsg').focus(); toast('Paste her last message first'); return; }
    var btn = $('generateBtn');

    function finishWith(lines, interest, meta, toastMsg, metaList) {
      renderCards($('results'), lines, { editable: true, vibe: currentVibe, meta: meta, metaList: metaList || null });
      lines.forEach(function (l) { addHistory(typeof l === 'string' ? l : l.text, currentVibe); });
      lines.forEach(function (l) { recentTexts.push(typeof l === 'string' ? l : l.text); });
      recentTexts = recentTexts.slice(-40);
      saveJSON('rizzify_v3_recent', recentTexts);
      bumpUsage();
      if (interest) renderMeter(interest);
      else renderMeter(window.RizzEngine.analyzeInterest([$('contextTxt').value, msg].filter(Boolean).join('\n')));
      btn.disabled = false; btn.textContent = 'Generate Again';
      setTimeout(function () { btn.textContent = 'Generate Rizz'; }, 1400);
      toast(toastMsg);
    }
    function localFallback(toastMsg) {
      var lines = window.RizzEngine.generateReplies({
        msg: msg,
        name: $('herName').value.trim(),
        vibe: currentVibe,
        lang: currentLang,
        goal: $('goalSel').value,
        spicy: parseInt(spicyRange.value, 10),
        bio: $('bioTxt').value,
        length: currentLength,
        exclude: recentTexts.slice(-30)
      });
      finishWith(lines, null, currentVibe + ' mode (demo)', toastMsg || 'Your rizz is ready — copy the first one and send it');
    }

    btn.disabled = true;
    btn.textContent = 'Generating...';
    renderSkeletons($('results'));

    if (aiState.live) {
      var styleDNA = window.RizzStyleDNA || null;
      if (!styleDNA) {
        try { styleDNA = JSON.parse(localStorage.getItem('rizzify_style_dna') || 'null'); } catch (eDna) { styleDNA = null; }
      }
      var thread = window.RizzEngine.detectThreadState($('contextTxt').value, msg);
      apiPost('/api/reply', {
        msg: msg,
        context: $('contextTxt').value,
        name: $('herName').value.trim(),
        bio: $('bioTxt').value,
        reply_length: currentLength,
        vibe: currentVibe,
        lang: currentLang,
        goal: $('goalSel').value,
        spicy: parseInt(spicyRange.value, 10),
        style_dna: styleDNA || undefined,
        thread_state: thread || undefined
      }, 60000)
        .then(function (data) {
          if (!data.replies || !data.replies.length) throw new Error('empty replies');
          finishWith(data.replies, data.interest, currentVibe + ' mode', 'Fresh replies generated via live engine', Array.isArray(data.meta) ? data.meta : null);
        })
        .catch(function () {
          localFallback('Live engine unavailable — generated locally');
        });
    } else {
      setTimeout(localFallback, 420);
    }
  });

  /* ---------- PICKUP STUDIO ---------- */
  $('pickBtn').addEventListener('click', function () {
    var btn = $('pickBtn');
    var vibe = $('pickVibeSel').value;

    function finishWith(lines, meta, toastMsg) {
      renderCards($('pickResults'), lines, { editable: true, vibe: vibe, badgeFirst: 'BEST OPENER', meta: meta });
      lines.forEach(function (l) { addHistory(l, vibe); });
      bumpUsage();
      btn.disabled = false; btn.textContent = 'Create Openers';
      toast(toastMsg);
    }
    function localFallback() {
      var lines = window.RizzEngine.generatePickups({
        scenario: currentScenario,
        topic: $('pickTopic').value,
        bio: $('pickBio').value,
        vibe: vibe,
        lang: currentLang
      });
      finishWith(lines, currentScenario + ' opener (demo)', 'Openers ready — pick your favorite!');
    }

    btn.disabled = true;
    btn.textContent = 'Creating...';
    renderSkeletons($('pickResults'));

    if (aiState.live) {
      apiPost('/api/pickups', {
        scenario: currentScenario,
        topic: $('pickTopic').value,
        bio: $('pickBio').value,
        vibe: vibe,
        lang: currentLang
      }, 60000)
        .then(function (data) {
          if (!data.lines || !data.lines.length) throw new Error('empty lines');
          finishWith(data.lines, currentScenario + ' opener', 'Openers ready — pick your favorite!');
        })
        .catch(function () { localFallback(); });
    } else {
      setTimeout(localFallback, 350);
    }
  });

  /* ---------- REPLY IMPROVER ---------- */
  $('improveBtn').addEventListener('click', function () {
    var draft = $('draftTxt').value.trim();
    if (!draft) { $('draftTxt').focus(); toast('Write your draft first'); return; }
    var btn = $('improveBtn');
    var vibe = $('improveVibeSel').value;

    function finishWith(items, meta, toastMsg) {
      renderCards($('improveResults'), items, { editable: true, vibe: vibe, meta: meta });
      items.forEach(function (o) { addHistory(typeof o === 'string' ? o : o.text, vibe); });
      bumpUsage();
      btn.disabled = false; btn.textContent = 'Improve My Reply';
      toast(toastMsg);
    }
    function localFallback() {
      var improved = window.RizzEngine.improveReply({ draft: draft, vibe: vibe, lang: currentLang });
      finishWith(improved, 'improved (demo)', 'Improved version ready');
    }

    btn.disabled = true;
    btn.textContent = 'Improving...';
    renderSkeletons($('improveResults'));

    if (aiState.live) {
      apiPost('/api/improve', { draft: draft, vibe: vibe, lang: currentLang }, 60000)
        .then(function (data) {
          if (!data.results || !data.results.length) throw new Error('empty results');
          finishWith(data.results, 'improved', 'Improved version ready');
        })
        .catch(function () { localFallback(); });
    } else {
      setTimeout(localFallback, 350);
    }
  });

  /* ---------- COACH CHAT ---------- */
  function appendBubble(role, text) {
    var wrap = document.createElement('div');
    wrap.className = 'bubble ' + role;
    var avatar = document.createElement('span'); avatar.className = 'bubble-avatar';
    avatar.textContent = role === 'user' ? 'Y' : 'R';
    var body = document.createElement('div'); body.className = 'bubble-body'; body.textContent = text;
    wrap.appendChild(avatar); wrap.appendChild(body);
    var log = $('coachMsgs');
    log.appendChild(wrap);
    log.scrollTop = log.scrollHeight;
    return wrap;
  }
  var coachHistory = [];
  function sendCoach(raw) {
    var text = (raw || '').trim();
    if (!text) return;
    appendBubble('user', text);
    coachHistory.push({ role: 'user', text: text });
    if (coachHistory.length > 20) coachHistory = coachHistory.slice(-20);

    var typing = appendBubble('bot', '');
    typing.classList.add('typing');
    typing.querySelector('.bubble-body').innerHTML = '<span class="tdot"></span><span class="tdot"></span><span class="tdot"></span>';

    function finish(answer) {
      var bodyEl = typing.querySelector('.bubble-body');
      bodyEl.textContent = answer;
      typing.classList.remove('typing');
      coachHistory.push({ role: 'assistant', text: answer });
      var log = $('coachMsgs');
      log.scrollTop = log.scrollHeight;
    }
    function localFinish() { finish(window.RizzCoach.reply(text)); }

    if (aiState.live) {
      apiPost('/api/coach', { messages: coachHistory.slice(-12) }, 60000)
        .then(function (data) {
          if (!data.reply) throw new Error('empty reply');
          finish(data.reply);
        })
        .catch(function () { localFinish(); });
    } else {
      setTimeout(localFinish, 850);
    }
  }
  $('coachSend').addEventListener('click', function () {
    var v = $('coachInput').value;
    $('coachInput').value = '';
    sendCoach(v);
  });
  $('coachInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { $('coachSend').click(); }
  });
  $$('#coachChips .chip').forEach(function (c) {
    c.addEventListener('click', function () { sendCoach(c.dataset.q); });
  });

  /* ---------- LIBRARY (saved + history) ---------- */
  function fmtTime(ts) {
    try { return new Date(ts).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  function buildLibItem(record, onDelete) {
    var item = document.createElement('div'); item.className = 'lib-item';
    var p = document.createElement('p'); p.textContent = record.text;
    var metaRow = document.createElement('div'); metaRow.className = 'lib-meta';
    var small = document.createElement('small');
    small.textContent = (record.vibe || '') + ' • ' + fmtTime(record.ts);
    var actions = document.createElement('div'); actions.className = 'lib-actions';
    var copyB = document.createElement('button'); copyB.textContent = 'Copy';
    copyB.addEventListener('click', function () { copyText(record.text); });
    var delB = document.createElement('button'); delB.textContent = 'Delete';
    delB.addEventListener('click', onDelete);
    actions.appendChild(copyB); actions.appendChild(delB);
    metaRow.appendChild(small); metaRow.appendChild(actions);
    item.appendChild(p); item.appendChild(metaRow);
    return item;
  }
  function renderList(containerId, list, emptyMsg, onDelete) {
    var box = $(containerId);
    box.innerHTML = '';
    if (!list.length) {
      var e = document.createElement('div'); e.className = 'lib-empty'; e.textContent = emptyMsg;
      box.appendChild(e); return;
    }
    list.forEach(function (rec) {
      box.appendChild(buildLibItem(rec, function () { onDelete(rec.id); }));
    });
  }
  function renderLibrary() {
    var q = ($('libSearch').value || '').toLowerCase().trim();
    function filt(list) {
      return q ? list.filter(function (r) { return r.text.toLowerCase().indexOf(q) !== -1; }) : list;
    }
    renderList('savedList', filt(saves), 'Nothing saved yet. Click "Save" on any reply and it will appear here.', function (id) {
      saves = saves.filter(function (s) { return s.id !== id; });
      saveJSON(LS.saves, saves); updateStatsUI(); renderLibrary();
      toast('Removed from saved');
    });
    renderList('historyList', filt(history), 'History is empty. Generate your first reply and it will appear here.', function (id) {
      history = history.filter(function (s) { return s.id !== id; });
      saveJSON(LS.history, history); renderLibrary();
      toast('Removed from history');
    });
  }
  $('libSearch').addEventListener('input', renderLibrary);
  $('clearSaved').addEventListener('click', function () {
    saves = []; saveJSON(LS.saves, saves); updateStatsUI(); renderLibrary(); toast('Saved list cleared');
  });
  $('clearHistory').addEventListener('click', function () {
    history = []; saveJSON(LS.history, history); renderLibrary(); toast('History cleared');
  });

  /* ---------- install modal ---------- */
  $('installBtn').addEventListener('click', function () { $('installModal').classList.add('open'); });
  $('installClose').addEventListener('click', function () { $('installModal').classList.remove('open'); });
  $('installModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.remove('open');
  });

  /* ---------- PRACTICE MODE — live stage + voice notes + chat sim ---------- */
  var practiceState = null;
  var practicePersona = 'sweet';
  var practiceMode = 'normal';
  var practiceScenario = 'standard';
  bindPills('practicePersonas', 'persona', function (v) { practicePersona = v; startPractice(); });
  bindPills('practiceModes', 'mode', function (v) { practiceMode = v; startPractice(); });
  if ($('practiceScenario')) {
    $('practiceScenario').addEventListener('change', function () {
      practiceScenario = this.value === 'mood' ? 'mood' : 'standard';
      startPractice();
    });
  }

  function pickArr(a) { return a[Math.floor(Math.random() * a.length)]; }

  /* ---------- persona copy (drawer + stage caption) ---------- */
  function syncPersonaLabels() {
    var v = (window.RizzPractice.visuals || {})[practicePersona] || {};
    if ($('pvPersonaLabel')) $('pvPersonaLabel').textContent = v.label || '';
    if ($('waDrawerPersona')) $('waDrawerPersona').textContent = v.label || '';
    if ($('waDrawerLikes')) $('waDrawerLikes').textContent = v.likes || '';
    if ($('waDrawerHates')) $('waDrawerHates').textContent = v.hates || '';
  }

  /* ---------- shared TTS engine (her voice) ---------- */
  var Voice = (function () {
    var synth = window.speechSynthesis || null;
    var voice = null;
    var muted = false;
    function pickVoice() {
      if (!synth) return;
      var vs = [];
      try { vs = synth.getVoices() || []; } catch (eV) { }
      var prefs = ['samantha', 'zira', 'aria', 'jenny', 'google uk english female', 'google us english', 'female', 'woman'];
      for (var i = 0; i < prefs.length; i++) {
        for (var j = 0; j < vs.length; j++) {
          if (vs[j].name && vs[j].name.toLowerCase().indexOf(prefs[i]) !== -1) { voice = vs[j]; return; }
        }
      }
      for (var k = 0; k < vs.length; k++) { if (/^en/i.test(vs[k].lang || '')) { voice = vs[k]; return; } }
      voice = vs[0] || null;
    }
    if (synth) {
      pickVoice();
      if (synth.addEventListener) synth.addEventListener('voiceschanged', pickVoice);
      else synth.onvoiceschanged = pickVoice;
    }
    var MOOD_TUNE = {
      happy: { p: 0.08, r: 1.02 }, impressed: { p: 0.14, r: 1.06 }, annoyed: { p: -0.06, r: 1.05 },
      sarcastic: { p: 0.02, r: 0.98 }, shy: { p: 0.07, r: 0.92 }, thinking: { p: 0, r: 0.95 }
    };
    return {
      synth: synth,
      supported: !!synth,
      estSec: function (text) { return Math.max(2, Math.round(String(text || '').length / 13)); },
      setMuted: function (m) { muted = !!m; if (m) this.cancel(); },
      speak: function (text, persona, mood, rateMult, onend) {
        if (!synth || muted) { if (onend) setTimeout(onend, 0); return false; }
        try { synth.cancel(); } catch (eC) { }
        var u = new SpeechSynthesisUtterance(String(text));
        if (voice) u.voice = voice;
        var vp = ((window.RizzPractice.visuals || {})[persona] || {}).voice || { pitch: 1.3, rate: 1 };
        var mt = MOOD_TUNE[mood] || { p: 0, r: 1 };
        u.pitch = Math.max(0.1, Math.min(2, vp.pitch + mt.p));
        u.rate = Math.max(0.1, Math.min(2, vp.rate * mt.r * (rateMult || 1)));
        u.onend = function () { if (onend) onend(); };
        u.onerror = function () { if (onend) onend(); };
        synth.speak(u);
        return true;
      },
      cancel: function () { if (synth) { try { synth.cancel(); } catch (eC2) { } } }
    };
  })();
  window.RizzVoice = Voice;

  /* ---------- LIVE STAGE — vertical stare / reaction machine ----------
     States: idle_stare | listening | speaking | smile | smirk | annoyed.
     Each state tries assets/stage/<state>.mp4; if the clip is missing
     the cinematic poster falls back with a slow drift so the frame is
     never dead. All audio flows through Voice (mute-safe). */
  function practiceVisible() {
    var view = $('view-practice');
    return !!(view && view.classList.contains('active'));
  }

  var Stage = (function () {
    var shell = $('stageShell'), video = $('stageVideo'), poster = $('stagePoster');
    var stateEl = $('stageState'), capEl = $('stageCaption'), netEl = $('stageNet');
    var playBtn = $('stagePlay'), muteBtn = $('stageMute'), capsBtn = $('stageCaps'), speedBtn = $('stageSpeed'), exitBtn = $('stageExit');
    var state = 'idle_stare';
    var idleTimer = null, speakTimer = null;
    var missing = {};
    var RATES = [1, 1.25], rateIdx = 0;
    var LABEL = {
      idle_stare: 'idle · watching you', listening: 'listening…', speaking: 'speaking…',
      smile: 'smiling', smirk: 'smirking', annoyed: 'unimpressed'
    };
    var active = !!shell;

    function clearTimers() {
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      if (speakTimer) { clearTimeout(speakTimer); speakTimer = null; }
    }
    function loadClip(name) {
      video.src = 'assets/stage/' + name + '.mp4';
      video.load();
      var pr = video.play();
      if (pr && pr.catch) pr.catch(function () { /* autoplay guard — poster keeps drifting */ });
    }
    /* Media chain: <state>.mp4 -> idle_stare.mp4 (one clip drives every
       reaction via state tints) -> cinematic poster. Loop keeps it live. */
    function setState(s) {
      if (!active || state === s) return;
      state = s;
      shell.setAttribute('data-state', s);
      if (stateEl) stateEl.textContent = LABEL[s] || 'live';
      if (missing[s] && missing.idle_stare) { shell.classList.remove('video-live'); }
      else if (missing[s]) { try { loadClip('idle_stare'); } catch (eV1) { shell.classList.remove('video-live'); } }
      else { try { loadClip(s); } catch (eV) { shell.classList.remove('video-live'); } }
    }
    video.addEventListener('error', function () {
      if (state && state !== 'idle_stare' && !missing[state]) {
        /* this reaction has no clip of its own — reuse the stare clip */
        missing[state] = true;
        try { loadClip('idle_stare'); } catch (eF) { shell.classList.remove('video-live'); }
      } else {
        missing.idle_stare = true;
        missing[state] = true;
        shell.classList.remove('video-live');
      }
    });
    video.addEventListener('loadeddata', function () { shell.classList.add('video-live'); });

    function resetIdle(ms) {
      if (!active) return;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(function () { idleTimer = null; setState('idle_stare'); }, ms || 9000);
    }
    function listening() {
      if (!active) return;
      clearTimers();
      /* she pauses mid-sentence the moment you start typing */
      if (state === 'speaking') Voice.cancel();
      setState('listening');
    }
    function settleTo(s) {
      if (!active) return;
      if (speakTimer) { clearTimeout(speakTimer); speakTimer = null; }
      setState(s);
      resetIdle(9000); /* no activity -> smooth return to idle_stare */
    }
    function speak(text, settleState) {
      if (!active) return;
      clearTimers();
      setState('speaking');
      if (capEl) capEl.textContent = String(text || '');
      var settle = settleState || 'smile';
      var est = Voice.estSec(text);
      var t0 = Date.now();
      /* she must stay on screen at least this long, even when TTS is
         muted/unsupported (its onend fires instantly then) */
      var minShow = Math.max(1400, est * 620);
      var finished = false;
      function done() {
        if (finished) return;
        if (Date.now() - t0 < minShow) return;
        finished = true;
        settleTo(settle);
      }
      var mood = window.RizzPractice.moodForDelta(settleState === 'annoyed' ? -6 : (settleState === 'smile' ? 7 : 2), settleState === 'smirk' ? 'joke' : 'fallback', practicePersona);
      Voice.speak(text, practicePersona, mood, RATES[rateIdx], done);
      /* hard ceiling even if TTS never fires onend (stalled utterance) */
      speakTimer = setTimeout(done, Math.max(minShow, est * 1000 / (RATES[rateIdx] || 1)) + 700);
    }
    function flash(s) { settleTo(s); }
    function reset() {
      if (!active) return;
      clearTimers();
      Voice.cancel();
      try { video.pause(); } catch (eP) { }
      if (capEl) capEl.textContent = '';
      exitImmersive();
      state = null;
      setState('idle_stare');
    }
    function pause() {
      if (!active) return;
      Voice.cancel();
      try { video.pause(); } catch (eP2) { }
      exitImmersive();
    }

    /* ---------- video-player chrome ---------- */
    function setPlayIcon(playing) {
      var p = playBtn && playBtn.querySelector('.st-ic-play'), q = playBtn && playBtn.querySelector('.st-ic-pause');
      if (p) p.style.display = playing ? 'none' : '';
      if (q) q.style.display = playing ? '' : 'none';
    }
    if (playBtn) playBtn.addEventListener('click', function () {
      var paused = video.paused;
      if (paused) { try { video.play(); } catch (e3) { } } else { video.pause(); }
      poster.classList.toggle('frozen', !paused);
      setPlayIcon(paused);
    });
    function setMuteIcon(muted) {
      var w = muteBtn && muteBtn.querySelector('.st-ic-wave'), x = muteBtn && muteBtn.querySelector('.st-ic-x');
      if (w) w.style.display = muted ? 'none' : '';
      if (x) x.style.display = muted ? '' : 'none';
    }
    var listenTgl = $('practiceListen');
    function listenOn() { return !!(listenTgl && listenTgl.checked); }
    if (muteBtn) muteBtn.addEventListener('click', function () {
      var on = !listenOn();
      if (listenTgl) {
        listenTgl.checked = on;
        try { localStorage.setItem('rizzListenLive', on ? '1' : '0'); } catch (eL) { }
      }
      Voice.setMuted(!on);
      setMuteIcon(!on);
      toast(on ? 'Her voice on — replies speak live' : 'Muted — replies stay text only');
    });
    if (listenTgl) {
      try { listenTgl.checked = localStorage.getItem('rizzListenLive') !== '0'; } catch (eLS) { }
      listenTgl.addEventListener('change', function () {
        try { localStorage.setItem('rizzListenLive', listenTgl.checked ? '1' : '0'); } catch (eLS2) { }
        Voice.setMuted(!listenTgl.checked);
        setMuteIcon(!listenTgl.checked);
        if (!listenTgl.checked) Voice.cancel();
        toast(listenTgl.checked ? 'Listen Live — replies play as voice notes' : 'Text only — voice notes stay silent');
      });
      setMuteIcon(!listenTgl.checked);
    }
    function setCaps(on) {
      if (!shell) return;
      shell.classList.toggle('caps-on', !!on);
      try { localStorage.setItem('rizzStageCaps', on ? '1' : '0'); } catch (eC3) { }
      if (capsBtn) capsBtn.classList.toggle('on', !!on);
    }
    if (capsBtn) capsBtn.addEventListener('click', function () { setCaps(!shell.classList.contains('caps-on')); });
    try { if (localStorage.getItem('rizzStageCaps') === '1') setCaps(true); } catch (eC4) { }
    if (speedBtn) speedBtn.addEventListener('click', function () {
      rateIdx = (rateIdx + 1) % RATES.length;
      speedBtn.textContent = RATES[rateIdx] + 'x';
      toast('Her voice speed: ' + RATES[rateIdx] + 'x');
    });

    /* ---------- immersive full view ---------- */
    function enterImmersive() {
      if (!active || shell.classList.contains('immersive')) return;
      shell.classList.add('immersive');
      document.body.classList.add('stage-lock');
      if (exitBtn) exitBtn.classList.remove('hidden');
      if (video && !missing[state]) { try { video.play(); } catch (e4) { } }
      setPlayIcon(true);
    }
    function exitImmersive() {
      if (!active || !shell.classList.contains('immersive')) return;
      shell.classList.remove('immersive');
      document.body.classList.remove('stage-lock');
      if (exitBtn) exitBtn.classList.add('hidden');
    }
    if (exitBtn) exitBtn.addEventListener('click', exitImmersive);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') exitImmersive(); });

    /* simulated connection readout */
    if (netEl) setInterval(function () {
      netEl.textContent = 'HD • ' + (690 + Math.floor(Math.random() * 280)) + ' kbps';
    }, 2100);

    return { listening: listening, speak: speak, settleTo: settleTo, flash: flash, reset: reset, pause: pause, enterImmersive: enterImmersive, exitImmersive: exitImmersive };
  })();
  window.RizzStage = Stage;

  /* leaving the Practice view never leaks audio or video state */
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.nav-btn')) Stage.pause();
  });

  function waStatus(text, kind) {
    var el = $('waStatus');
    if (!el) return;
    el.textContent = text || 'online';
    el.classList.toggle('typing', kind === 'typing');
    el.classList.toggle('call', kind === 'call');
    el.classList.toggle('blocked', text === 'blocked');
  }

  /* WhatsApp header: call buttons open the immersive stage, info opens the drawer */
  var waVideoBtn = $('waVideoBtn'), waPhoneBtn = $('waPhoneBtn'), waInfoBtn = $('waInfoBtn');
  if (waVideoBtn) waVideoBtn.addEventListener('click', function () { Stage.enterImmersive(); });
  if (waPhoneBtn) waPhoneBtn.addEventListener('click', function () { Stage.enterImmersive(); });
  if (waInfoBtn) waInfoBtn.addEventListener('click', function () { $('waDrawer').classList.toggle('open'); });
  var waDrawerClose = $('waDrawerClose');
  if (waDrawerClose) waDrawerClose.addEventListener('click', function () { $('waDrawer').classList.remove('open'); });

  /* ---------- WhatsApp-style message pieces ---------- */
  function nowTime() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  var TICKS_SVG = '<svg viewBox="0 0 18 10" width="16" height="9"><path d="M1 6l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 6l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function msgMeta(isUser) {
    var meta = document.createElement('span');
    meta.className = 'msg-meta';
    var t = document.createElement('i');
    t.textContent = nowTime();
    meta.appendChild(t);
    if (isUser) {
      var tk = document.createElement('span');
      tk.className = 'ticks';
      tk.innerHTML = TICKS_SVG;
      meta.appendChild(tk);
    }
    return meta;
  }
  function markRead(bubble) {
    var t = bubble && bubble.querySelector('.ticks');
    if (t) t.classList.add('read');
  }
  function addReaction(bubble, emoji) {
    if (!bubble || !bubble.appendChild) return;
    var chip = document.createElement('span');
    chip.className = 'react-chip';
    chip.textContent = emoji;
    bubble.appendChild(chip);
  }

  function practiceBubble(role, text, opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'bubble ' + role + (opts.kind ? ' ' + opts.kind : '');
    var avatar = document.createElement('span');
    avatar.className = 'bubble-avatar';
    avatar.textContent = role === 'user' ? 'Y' : ((practiceState && practiceState.name) || 'H').charAt(0).toUpperCase();
    var body = document.createElement('div');
    body.className = 'bubble-body';
    var txt = document.createElement('span');
    txt.className = 'msg-text';
    txt.textContent = text;
    body.appendChild(txt);
    body.appendChild(msgMeta(role === 'user'));
    if (opts.audioUrl) body.appendChild(userVoiceBubble(opts.audioUrl));
    wrap.appendChild(avatar);
    wrap.appendChild(body);
    var log = $('practiceMsgs');
    log.appendChild(wrap);
    log.scrollTop = log.scrollHeight;
    return wrap;
  }

  /* ---------- voice-note bubble (her side): play, waveform, speed ---------- */
  function herVoiceBubble(text, persona, mood) {
    var row = document.createElement('div');
    row.className = 'vn-row';
    var playBtn = document.createElement('button');
    playBtn.className = 'vn-play';
    playBtn.title = 'Play voice note';
    playBtn.innerHTML = '<svg viewBox="0 0 12 12" width="10" height="10"><path class="vn-ic-play" d="M2 1l9 5-9 5z" fill="currentColor"/><path class="vn-ic-pause" d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" style="display:none"/></svg>';
    var bars = document.createElement('span');
    bars.className = 'vn-bars';
    var n = 22;
    for (var i = 0; i < n; i++) {
      var b = document.createElement('i');
      b.style.height = (3 + Math.round(Math.abs(Math.sin(i * 1.7)) * 9 + Math.random() * 4)) + 'px';
      b.style.animationDelay = (i * 0.045) + 's';
      bars.appendChild(b);
    }
    var dur = document.createElement('span');
    dur.className = 'vn-dur';
    var est = Voice.estSec(text);
    dur.textContent = '0:' + ('0' + est).slice(-2);
    var spd = document.createElement('button');
    spd.className = 'vn-speed';
    spd.title = 'Playback speed';
    var rates = [1, 1.5, 2], ri = 0;
    spd.textContent = '1x';
    row.appendChild(playBtn); row.appendChild(bars); row.appendChild(dur); row.appendChild(spd);
    var playing = false, left = est, tick = null;
    function setIcon(on) {
      var p = playBtn.querySelector('.vn-ic-play'), q = playBtn.querySelector('.vn-ic-pause');
      if (p) p.style.display = on ? 'none' : '';
      if (q) q.style.display = on ? '' : 'none';
      bars.classList.toggle('playing', on);
    }
    function stopUI() {
      playing = false;
      setIcon(false);
      if (tick) { clearInterval(tick); tick = null; }
      dur.textContent = '0:' + ('0' + est).slice(-2);
    }
    function start() {
      if (playing) { Voice.cancel(); stopUI(); return; }
      playing = true;
      setIcon(true);
      left = est;
      dur.textContent = '0:' + ('0' + left).slice(-2);
      tick = setInterval(function () {
        left = Math.max(0, left - 1);
        dur.textContent = '0:' + ('0' + left).slice(-2);
        if (left <= 0 && tick) { clearInterval(tick); tick = null; }
      }, 1000);
      Voice.speak(text, persona, mood, rates[ri], stopUI);
    }
    playBtn.addEventListener('click', start);
    spd.addEventListener('click', function () {
      ri = (ri + 1) % rates.length;
      spd.textContent = rates[ri] + 'x';
      if (playing) { Voice.cancel(); Voice.speak(text, persona, mood, rates[ri], stopUI); }
    });
    return { row: row, auto: start, stop: stopUI };
  }

  /* user voice-note playback (recorded audio) */
  function userVoiceBubble(url) {
    var row = document.createElement('div');
    row.className = 'vn-row vn-user';
    var playBtn = document.createElement('button');
    playBtn.className = 'vn-play';
    playBtn.innerHTML = '<svg viewBox="0 0 12 12" width="10" height="10"><path class="vn-ic-play" d="M2 1l9 5-9 5z" fill="currentColor"/><path class="vn-ic-pause" d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" style="display:none"/></svg>';
    var bars = document.createElement('span');
    bars.className = 'vn-bars';
    for (var i = 0; i < 18; i++) {
      var b = document.createElement('i');
      b.style.height = (3 + Math.round(Math.abs(Math.sin(i * 1.3)) * 8 + Math.random() * 3)) + 'px';
      bars.appendChild(b);
    }
    var dur = document.createElement('span');
    dur.className = 'vn-dur';
    dur.textContent = 'voice';
    row.appendChild(playBtn); row.appendChild(bars); row.appendChild(dur);
    var audio = null, playing = false;
    function setIcon(on) {
      var p = playBtn.querySelector('.vn-ic-play'), q = playBtn.querySelector('.vn-ic-pause');
      if (p) p.style.display = on ? 'none' : '';
      if (q) q.style.display = on ? '' : 'none';
      bars.classList.toggle('playing', on);
    }
    playBtn.addEventListener('click', function () {
      if (!url) return;
      if (playing) { try { audio.pause(); } catch (eP) { } setIcon(false); playing = false; return; }
      if (!audio) {
        audio = new Audio(url);
        audio.onended = function () { setIcon(false); playing = false; };
        audio.onloadedmetadata = function () {
          if (isFinite(audio.duration)) dur.textContent = '0:' + ('0' + Math.min(59, Math.round(audio.duration))).slice(-2);
        };
      }
      setIcon(true); playing = true;
      try { audio.play(); } catch (ePlay) { setIcon(false); playing = false; }
    });
    return row;
  }

  /* ---------- record a voice note (user side) ---------- */
  var MicRec = {
    rec: null, chunks: [], recog: null, finalText: '', stream: null, t0: 0, timer: null,
    active: false, onStop: null,
    recSupported: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder),
    txtSupported: !!(window.SpeechRecognition || window.webkitSpeechRecognition)
  };
  var micBtn = $('practiceMic'), micBar = $('micRec'), micTimeEl = $('micTime');
  function micFinish(url, send) {
    var transcript = (MicRec.finalText || '').trim();
    MicRec.finalText = '';
    try { if (MicRec.stream) MicRec.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (eT) { }
    MicRec.stream = null;
    if (send && transcript) sendPractice(transcript, { audioUrl: url });
    else if (send) toast('Voice clear nahi samajh aayi — text mein likh do');
    else toast('Recording cancelled');
  }
  function micStop(send) {
    if (!MicRec.active) return;
    MicRec.active = false;
    if (MicRec.timer) { clearInterval(MicRec.timer); MicRec.timer = null; }
    if (micBar) micBar.classList.add('hidden');
    micBtn.classList.remove('rec');
    MicRec.onStop = function (url) { micFinish(url, send); };
    var stopped = false;
    try { if (MicRec.rec && MicRec.rec.state !== 'inactive') { MicRec.rec.stop(); stopped = true; } } catch (eR) { }
    MicRec.rec = null;
    try { if (MicRec.recog) MicRec.recog.stop(); } catch (eR2) { }
    MicRec.recog = null;
    if (!stopped) MicRec.onStop(null);
  }
  if (micBtn) {
    if (!MicRec.recSupported) micBtn.classList.add('hidden');
    else micBtn.addEventListener('click', function () {
      if (MicRec.active) { micStop(true); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        MicRec.stream = stream;
        MicRec.chunks = [];
        MicRec.finalText = '';
        MicRec.active = true;
        MicRec.t0 = Date.now();
        try {
          MicRec.rec = new MediaRecorder(stream);
          MicRec.rec.ondataavailable = function (e) { if (e.data && e.data.size) MicRec.chunks.push(e.data); };
          MicRec.rec.onstop = function () {
            var url = null;
            try { url = URL.createObjectURL(new Blob(MicRec.chunks, { type: 'audio/webm' })); } catch (eB) { }
            MicRec.rec = null;
            if (MicRec.onStop) { var f = MicRec.onStop; MicRec.onStop = null; f(url); }
          };
          MicRec.rec.start();
        } catch (eM) { MicRec.rec = null; }
        if (MicRec.txtSupported) {
          try {
            var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
            MicRec.recog = new SR();
            MicRec.recog.lang = 'en-US';
            MicRec.recog.continuous = true;
            MicRec.recog.interimResults = true;
            MicRec.recog.onresult = function (e) {
              for (var i = e.resultIndex; i < e.results.length; i++) {
                if (e.results[i].isFinal) MicRec.finalText += e.results[i][0].transcript + ' ';
              }
            };
            MicRec.recog.onerror = function () { };
            MicRec.recog.start();
          } catch (eS) { MicRec.recog = null; }
        }
        micBtn.classList.add('rec');
        if (micBar) { micBar.classList.remove('hidden'); if (micTimeEl) micTimeEl.textContent = '0:00'; }
        MicRec.timer = setInterval(function () {
          var s = Math.floor((Date.now() - MicRec.t0) / 1000);
          if (micTimeEl) micTimeEl.textContent = '0:' + ('0' + Math.min(59, s)).slice(-2);
        }, 1000);
        Stage.listening();
        toast('Recording — tap the mic again to send');
      }).catch(function () { toast('Mic permission chahiye voice note ke liye'); });
    });
  }
  var micStopBtn = $('micStop');
  if (micStopBtn) micStopBtn.addEventListener('click', function () { micStop(true); });

  /* ---------- session lifecycle ---------- */
  function setPracticeRing(v) {
    var fg = $('practiceRingFg');
    if (fg) fg.style.strokeDashoffset = (327 * (1 - v / 100)).toFixed(1);
    $('practiceScore').textContent = v;
    var mini = $('waMiniFill');
    if (mini) mini.style.width = v + '%';
    var di = $('waDrawerInterest');
    if (di) di.textContent = v + '%';
  }
  function applyPracticeResult(session, res) {
    if (!session || !res) return;
    if (typeof res.blocked === 'boolean') {
      session.blocked = res.blocked;
      if (res.blocked && typeof res.blockedAt === 'number') session.blockedAt = res.blockedAt;
      if (!res.blocked && res.action === 'unblocked') session.blockedAt = 0;
    }
    ['harassmentCount', 'unblockRequests', 'respectCount', 'repeatCount', 'blockedAt', 'turn'].forEach(function (key) {
      if (typeof res[key] === 'number') session[key] = res[key];
    });
    if (typeof res.blockReason === 'string') session.blockReason = res.blockReason;
    if (typeof res.warning === 'boolean') session.warningActive = res.warning;
    if (typeof res.action === 'string') session.action = res.action;
    else if (!res.boundary) session.action = 'normal';
    if (typeof res.language === 'string') session.language = res.language;
    if (res.style && typeof res.style === 'object') session.style = res.style;
    if (typeof res.scenario === 'string') session.scenario = res.scenario;
    if (typeof res.mood === 'string') session.mood = res.mood;
    if (typeof res.cycleDay === 'number' || res.cycleDay === null) session.cycleDay = res.cycleDay;
    if (typeof res.cyclePhase === 'string' || res.cyclePhase === null) session.cyclePhase = res.cyclePhase;
  }

  function syncPracticeBoundaryUI(session) {
    var blocked = !!(session && session.blocked);
    var unblockBtn = $('practiceUnblock');
    if (unblockBtn) unblockBtn.classList.toggle('hidden', !blocked);
    var sendBtn = $('practiceSend');
    if (sendBtn) sendBtn.textContent = blocked ? 'Request unblock' : 'Send';
    var input = $('practiceInput');
    if (input) input.placeholder = blocked ? 'Write a respectful apology to request unblock…' : 'Type your message...';
    if (session) {
      $('practiceStage').textContent = blocked ? 'Blocked' : session.stage;
      if (!session.awaiting) waStatus(blocked ? 'blocked' : 'online');
      if (blocked) $('practiceToGenerator').classList.add('hidden');
    }
  }

  function isCurrentPractice(session) {
    return !!(session && practiceState === session && !session.cancelled);
  }
  function schedulePractice(session, fn, delay) {
    if (!isCurrentPractice(session)) return null;
    var timer = setTimeout(function () {
      if (isCurrentPractice(session)) fn();
    }, delay);
    session.timers.push(timer);
    return timer;
  }
  function snapshotPractice(session) {
    var copy = {};
    Object.keys(session).forEach(function (key) {
      if (key !== 'timers' && key !== 'controller' && key !== 'cancelled') copy[key] = session[key];
    });
    copy.history = (session.history || []).slice();
    return copy;
  }
  function cancelPractice(session) {
    if (!session) return;
    session.cancelled = true;
    (session.timers || []).forEach(function (timer) { clearTimeout(timer); });
    session.timers = [];
    if (session.controller) {
      try { session.controller.abort(); } catch (e) { /* already complete */ }
    }
  }
  function startPractice() {
    if ($('practiceScenario')) practiceScenario = $('practiceScenario').value === 'mood' ? 'mood' : 'standard';
    var name = $('practiceName').value.trim() || 'Sarah';
    cancelPractice(practiceState);
    /* full reset: video paused, TTS cancelled, stage back to idle_stare */
    Stage.reset();
    practiceState = window.RizzPractice.create(practicePersona, name, practiceMode, practiceScenario);
    practiceState.timers = [];
    practiceState.controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    practiceState.cancelled = false;
    $('practiceMsgs').innerHTML = '';
    $('practiceFeedback').textContent = {
      normal: 'Say something and she will reply. Watch the meter.',
      dry: 'Dry-texter mode — she answers "k", "lol", "hmm" unless your message is genuinely specific and well-sized.',
      delayed: 'Delayed mode — she takes her time. Double-text before she replies and interest drops.',
      test: 'Shit-test mode — every few turns she tests you. Playful and unbothered passes; over-explaining fails.'
    }[practiceState.mode] || 'Say something and she will reply. Watch the meter.';
    $('practiceToGenerator').classList.add('hidden');
    setPracticeRing(practiceState.interest);
    $('practiceStage').textContent = practiceState.stage;
    var letter = name.charAt(0).toUpperCase();
    if ($('waAvaLetter')) $('waAvaLetter').textContent = letter;
    if ($('waDrawerLetter')) $('waDrawerLetter').textContent = letter;
    if ($('waDrawerName')) $('waDrawerName').textContent = name;
    if ($('waName')) $('waName').textContent = name;
    if ($('pvName')) $('pvName').textContent = name;
    if ($('waModeBadge')) $('waModeBadge').textContent = practiceState.mode;
    syncPersonaLabels();
    waStatus('online');
    syncPracticeBoundaryUI(practiceState);
    practiceBubble('her', practiceState.greeting);
    var greet = herVoiceBubble(practiceState.greeting, practiceState.persona, (window.RizzPractice.visuals || {})[practiceState.persona].mood || 'happy');
    $('practiceMsgs').appendChild(greet.row);
    $('practiceMsgs').scrollTop = $('practiceMsgs').scrollHeight;
    if (practiceVisible()) Stage.speak(practiceState.greeting, 'smile');
  }

  function sendPractice(raw, extras) {
    extras = extras || {};
    var text = (raw || '').trim();
    var session = practiceState;
    if (!text || !session) return false;
    if (!session.blocked && session.awaiting && session.mode !== 'delayed') {
      toast('Wait for her reply before sending another message');
      return false;
    }

    var requestSeq = (session.requestSeq || 0) + 1;
    session.requestSeq = requestSeq;
    if (session.awaiting && session.controller) {
      try { session.controller.abort(); } catch (eAbortOld) { /* already complete */ }
    }

    var userB = practiceBubble('user', text, { audioUrl: extras.audioUrl });
    session.history.push({ from: 'user', text: text });
    session.history = session.history.slice(-16);

    /* Run the pure local brain on a preview snapshot first. Boundary
       decisions stay offline-safe even when a live provider is enabled;
       the separate fallback snapshot prevents double-counting a message. */
    var localState = snapshotPractice(session);
    var previewState = snapshotPractice(session);
    var localPreview = window.RizzPractice.reply(previewState, text);
    var forcedResult = localPreview && localPreview.boundary ? localPreview : null;
    session.lastUserText = text;
    if (localPreview) {
      if (typeof localPreview.language === 'string') session.language = localPreview.language;
      if (localPreview.style) session.style = localPreview.style;
      if (typeof localPreview.repeatCount === 'number') session.repeatCount = localPreview.repeatCount;
    }

    /* she is now fully attentive until her reply lands */
    Stage.listening();

    /* Delayed mode: sending while her reply is pending = double-texting. */
    if (!forcedResult && session.mode === 'delayed' && session.awaiting) {
      var dt = window.RizzPractice.doubleText(session);
      if (dt) {
        session.doubleTextDelta = (session.doubleTextDelta || 0) + dt.delta;
        var fbNow = $('practiceFeedback');
        fbNow.innerHTML = '';
        var dNow = document.createElement('span');
        dNow.className = 'fb-delta ' + (dt.delta >= 0 ? 'pos' : 'neg');
        dNow.textContent = (dt.delta >= 0 ? '+' : '') + dt.delta;
        fbNow.appendChild(dNow);
        fbNow.appendChild(document.createTextNode(' ' + dt.feedback));
        setPracticeRing(session.interest);
        $('practiceStage').textContent = session.stage;
        Stage.flash('annoyed');
        return true;
      }
    }

    session.awaiting = true;
    var apiStarted = Date.now();
    schedulePractice(session, function () { if (requestSeq === session.requestSeq) waStatus('typing…', 'typing'); }, 350);
    schedulePractice(session, function () { if (requestSeq === session.requestSeq) markRead(userB); }, 900);
    var typing = practiceBubble('her', '', { kind: 'typing' });
    typing.querySelector('.msg-text').innerHTML = '<span class="tdot"></span><span class="tdot"></span><span class="tdot"></span>';
    var typingGone = false;
    function clearTyping() {
      if (typingGone || !isCurrentPractice(session) || requestSeq !== session.requestSeq) return;
      typingGone = true;
      if (typing.parentNode) typing.parentNode.removeChild(typing);
      waStatus(session.blocked ? 'blocked' : 'online');
    }

    function done(res) {
      if (!isCurrentPractice(session) || requestSeq !== session.requestSeq) return;
      /* WhatsApp-realistic pacing: typing dots stay up 1.5s-3s, longer for longer replies */
      var need = window.RizzPractice.typingDelayMs(res.reply, session.mode) + Math.floor(Math.random() * 300);
      var wait = Math.max(0, need - (Date.now() - apiStarted));
      schedulePractice(session, function () {
        if (!session.awaiting || requestSeq !== session.requestSeq) return;
        clearTyping();
        session.awaiting = false;
        applyPracticeResult(session, res);
        if (session.scenario === 'mood' && typeof res.mood !== 'string') window.RizzPractice.advanceMood(session);
        session.history.push({ from: 'her', text: res.reply });
        session.history = session.history.slice(-16);
        var hadDoubleText = !!session.doubleTextDelta;
        var interest = hadDoubleText
          ? Math.max(5, Math.min(95, session.interest + (res.delta || 0)))
          : (typeof res.interest === 'number'
            ? Math.max(5, Math.min(95, res.interest))
            : Math.max(5, Math.min(95, session.interest + (res.delta || 0))));
        session.doubleTextDelta = 0;
        session.interest = interest;
        session.stage = hadDoubleText ? window.RizzPractice.stageOf(interest) : (res.stage || window.RizzPractice.stageOf(interest));
        setPracticeRing(session.interest);
        $('practiceStage').textContent = session.blocked ? 'Blocked' : session.stage;
        var fb = $('practiceFeedback');
        fb.innerHTML = '';
        var d = document.createElement('span');
        d.className = 'fb-delta ' + (res.delta >= 0 ? 'pos' : 'neg');
        d.textContent = (res.delta >= 0 ? '+' : '') + res.delta;
        fb.appendChild(d);
        fb.appendChild(document.createTextNode(' ' + (res.feedback || 'Watch her energy and keep the specifics coming.')));
        var isBoundary = !!(res.boundary || (res.action && res.action !== 'normal'));
        practiceBubble('her', res.reply, { kind: res.blocked ? 'blocked' : (res.warning ? 'warning' : '') });
        var mood = window.RizzPractice.moodForDelta(res.delta, res.kind, session.persona, session.mood);
        var settle = window.RizzPractice.stageStateFor(res.delta, res.kind, session.interest);
        var vn = herVoiceBubble(res.reply, session.persona, mood);
        var log = $('practiceMsgs');
        log.appendChild(vn.row);
        log.scrollTop = log.scrollHeight;
        if (!isBoundary && res.delta >= 8 && Math.random() < 0.6) addReaction(userB, pickArr(['❤️', '🔥']));
        else if (!isBoundary && res.delta >= 4 && Math.random() < 0.4) addReaction(userB, pickArr(['😊', '😂']));
        /* A block is a boundary notice, not another flirtatious audio line. */
        if (res.blocked && res.action !== 'unblocked') Stage.flash('annoyed');
        else Stage.speak(res.reply, settle);
        var btn = $('practiceToGenerator');
        if (isBoundary || res.blocked) btn.classList.add('hidden');
        else {
          btn.classList.remove('hidden');
          btn.dataset.text = res.reply;
        }
        syncPracticeBoundaryUI(session);
      }, wait);
    }

    /* Live sparring: the model plays her, fully aware of persona, mode,
       interest score and the running conversation. Boundary decisions are
       handled locally first; the API is only used for a normal turn. */
    if (forcedResult) {
      schedulePractice(session, function () { done(forcedResult); }, 250);
    } else if (aiState.live) {
      if (!session.controller || session.controller.signal.aborted) {
        session.controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      }
      apiPost('/api/practice', {
        persona: session.persona,
        mode: session.mode,
        name: session.name,
        interest: session.interest,
        scenario: session.scenario || 'standard',
        language: session.language || 'auto',
        style: session.style || {},
        harassment_count: session.harassmentCount || 0,
        turn: session.turn || 0,
        mood: session.mood || 'calm',
        cycle_day: session.cycleDay || null,
        cycle_phase: session.cyclePhase || '',
        messages: session.history.slice(-14)
      }, 45000, session.controller)
        .then(function (data) {
          if (!isCurrentPractice(session) || requestSeq !== session.requestSeq) return;
          if (!data || !data.reply || !String(data.reply).trim()) throw new Error('empty reply');
          done({
            reply: String(data.reply),
            delta: (typeof data.delta === 'number') ? data.delta : 0,
            feedback: String(data.feedback || ''),
            interest: (typeof data.interest === 'number') ? data.interest : null,
            stage: data.stage,
            kind: data.kind,
            boundary: data.boundary,
            action: data.action,
            blocked: data.blocked,
            warning: data.warning,
            blockReason: data.blockReason,
            blockedAt: data.blockedAt,
            harassmentCount: data.harassmentCount,
            unblockRequests: data.unblockRequests,
            respectCount: data.respectCount,
            repeatCount: data.repeatCount,
            language: data.language,
            style: data.style,
            scenario: data.scenario,
            turn: data.turn,
            mood: data.mood,
            cycleDay: data.cycleDay,
            cyclePhase: data.cyclePhase
          });
        })
        .catch(function (err) {
          if (!isCurrentPractice(session) || requestSeq !== session.requestSeq) return;
          done(window.RizzPractice.reply(localState, text));
        });
    } else {
      schedulePractice(session, function () {
        done(window.RizzPractice.reply(localState, text));
      }, 250);
    }
    return true;
  }

  $('practiceStart').addEventListener('click', startPractice);
  $('practiceSend').addEventListener('click', function () {
    var v = $('practiceInput').value;
    if (sendPractice(v) !== false) $('practiceInput').value = '';
  });
  $('practiceInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('practiceSend').click();
    else if (!practiceState.blocked) Stage.listening(); /* she glances up the moment you start typing */
  });
  if ($('practiceUnblock')) {
    $('practiceUnblock').addEventListener('click', function () {
      if (!practiceState || !practiceState.blocked) return;
      var apology = window.RizzPractice.unblockMessage(practiceState);
      $('practiceInput').value = apology;
      if (sendPractice(apology) !== false) $('practiceInput').value = '';
    });
  }
  $$('#practiceChips .chip').forEach(function (c) { c.addEventListener('click', function () { sendPractice(c.dataset.send); }); });
  $('practiceToGenerator').addEventListener('click', function () {
    $('herMsg').value = this.dataset.text || '';
    updateCharCount(); saveDraft();
    switchView('generator');
    toast('Her last reply is loaded in the Generator');
    $('generateBtn').click();
  });
  startPractice();

  /* ---------- CHAT REVIEW ---------- */
  $('reviewBtn').addEventListener('click', function () {
    var txt = $('reviewTxt').value.trim();
    if (!txt) { toast('Paste the conversation first'); $('reviewTxt').focus(); return; }
    var r = window.RizzEngine.analyzeChat(txt);
    $('reviewResults').classList.remove('hidden');
    $('reviewVerdict').textContent = r.verdict;
    $('reviewSummary').textContent = r.summary;
    $('effortYouFill').style.width = r.effortYou + '%';
    $('effortHerFill').style.width = r.effortHer + '%';
    $('effortYouTxt').textContent = 'You ' + r.effortYou + '%';
    $('effortHerTxt').textContent = 'Her ' + r.effortHer + '%';
    var grid = $('reviewStats');
    grid.innerHTML = '';
    [['Your avg message', r.yourAvg + ' words'], ['Her avg message', r.herAvg + ' words'], ['Questions you ask', r.yourQuestions + '%'], ['Questions from her', r.herQuestions + '%'], ['Your double-texts', r.doubleTextYou], ['Messages (you / her)', r.yourCount + ' / ' + r.herCount]].forEach(function (pair) {
      var card = document.createElement('div'); card.className = 'stat-mini';
      var b = document.createElement('b'); b.textContent = pair[1];
      var s = document.createElement('small'); s.textContent = pair[0];
      card.appendChild(b); card.appendChild(s); grid.appendChild(card);
    });
    var tl = $('reviewTimeline');
    tl.innerHTML = '';
    if (!r.timeline.length) {
      tl.innerHTML = '<div class="lib-empty">No messages from her found. Use the Her:/Me: format above.</div>';
    }
    r.timeline.forEach(function (item, i) {
      var row = document.createElement('div'); row.className = 'tl-item'; row.style.animationDelay = (i * 0.05) + 's';
      var t = document.createElement('span'); t.className = 'tl-text'; t.textContent = item.text;
      var track = document.createElement('div'); track.className = 'tl-track';
      var fill = document.createElement('div'); fill.className = 'tl-fill'; fill.style.width = item.score + '%';
      track.appendChild(fill);
      var sc = document.createElement('span'); sc.className = 'tl-score'; sc.textContent = item.score;
      row.appendChild(t); row.appendChild(track); row.appendChild(sc);
      tl.appendChild(row);
    });
    bumpUsage();
    toast('Conversation analyzed');
  });

  /* ---------- STYLE DNA ---------- */
  $('styleBtn').addEventListener('click', function () {
    var txt = $('styleTxt').value.trim();
    if (!txt) { toast('Paste your own messages first'); $('styleTxt').focus(); return; }
    var s = window.RizzEngine.analyzeStyle(txt);
    $('styleResults').classList.remove('hidden');
    $('styleAvgFill').style.width = Math.min(100, s.avgLen * 4) + '%';
    $('styleAvgVal').textContent = s.avgLen + ' words';
    $('styleQuestFill').style.width = s.questionRate + '%';
    $('styleQuestVal').textContent = s.questionRate + '% of lines';
    $('styleEmojiFill').style.width = s.emojiRate + '%';
    $('styleEmojiVal').textContent = s.emojiRate + '% of lines';
    $('styleLabelTxt').textContent = s.styleLabel;
    var tw = $('styleTopWords');
    tw.innerHTML = '';
    if (!s.topWords.length) tw.innerHTML = '<span class="chip">—</span>';
    s.topWords.forEach(function (w) {
      var chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = w; tw.appendChild(chip);
    });
    $('applyStyleBtn').dataset.length = s.suggestedLength;
    window.RizzStyleDNA = {
      avg_len: s.avgLen || 0,
      question_rate: s.questionRate || 0,
      emoji_rate: s.emojiRate || 0,
      language_mix: String(s.styleLabel || '').slice(0, 40),
      top_words: (s.topWords || []).slice(0, 6)
    };
    try { localStorage.setItem('rizzify_style_dna', JSON.stringify(window.RizzStyleDNA)); } catch (e) { /* private mode */ }
    toast('Style analyzed');
  });
  $('applyStyleBtn').addEventListener('click', function () {
    var len = this.dataset.length || 'balanced';
    currentLength = len;
    $$('#lengths button').forEach(function (b) { b.classList.toggle('active', b.dataset.length === len); });
    switchView('generator');
    toast('Your length preference (' + len + ') applied in the Generator');
  });

  /* ---------- COMMAND PALETTE (Ctrl+K) ---------- */
  var palActions = [
    { label: 'Go to Reply Generator', hint: 'Generator', run: function () { switchView('generator'); } },
    { label: 'Generate a reply now', hint: 'Action', run: function () { switchView('generator'); setTimeout(function () { $('generateBtn').click(); }, 80); } },
    { label: 'Go to Pickup Studio', hint: 'Studio', run: function () { switchView('studio'); } },
    { label: 'Go to Reply Improver', hint: 'Improver', run: function () { switchView('improver'); } },
    { label: 'Open Practice Mode', hint: 'Practice', run: function () { switchView('practice'); } },
    { label: 'Open Chat Review', hint: 'Review', run: function () { switchView('review'); } },
    { label: 'Ask Coach about no-reply', hint: 'Coach', run: function () { switchView('coach'); sendCoach('She is not replying, she leaves me on seen. What should I do?'); } },
    { label: 'Open Saved & History', hint: 'Library', run: function () { switchView('library'); } },
    { label: 'Clear history', hint: 'Library', run: function () { history = []; saveJSON(LS.history, history); renderLibrary(); toast('History cleared'); } },
    { label: 'Go Live — add your key', hint: 'Setup', run: function () { $('aiModal').classList.add('open'); } },
    { label: 'Install on phone', hint: 'App', run: function () { $('installModal').classList.add('open'); } }
  ];
  var palIndex = 0;
  var palFiltered = palActions;

  function renderPalItems() {
    var q = $('palInput').value.toLowerCase().trim();
    palFiltered = palActions.filter(function (a) { return !q || a.label.toLowerCase().indexOf(q) !== -1; });
    if (palIndex >= palFiltered.length) palIndex = Math.max(0, palFiltered.length - 1);
    var list = $('palList');
    list.innerHTML = '';
    if (!palFiltered.length) {
      list.innerHTML = '<div class="lib-empty">No commands match.</div>';
      return;
    }
    palFiltered.forEach(function (a, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pal-item' + (i === palIndex ? ' active' : '');
      var label = document.createElement('span'); label.textContent = a.label;
      var hint = document.createElement('span'); hint.className = 'pal-hint'; hint.textContent = a.hint;
      btn.appendChild(label); btn.appendChild(hint);
      btn.addEventListener('click', function () { closePal(); a.run(); });
      list.appendChild(btn);
    });
  }
  function openPal() {
    $('palModal').classList.add('open');
    $('palInput').value = '';
    palIndex = 0;
    renderPalItems();
    setTimeout(function () { $('palInput').focus(); }, 30);
  }
  function closePal() { $('palModal').classList.remove('open'); }
  function palIsOpen() { return $('palModal').classList.contains('open'); }

  $('paletteBtn').addEventListener('click', openPal);
  $('palInput').addEventListener('input', function () { palIndex = 0; renderPalItems(); });
  $('palModal').addEventListener('click', function (e) { if (e.target === this) closePal(); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (palIsOpen()) closePal(); else openPal();
      return;
    }
    if (!palIsOpen()) return;
    if (e.key === 'Escape') closePal();
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (palIndex < palFiltered.length - 1) palIndex++; renderPalItems(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (palIndex > 0) palIndex--; renderPalItems(); }
    else if (e.key === 'Enter') { e.preventDefault(); var a = palFiltered[palIndex]; if (a) { closePal(); a.run(); } }
  });

  /* ---------- init ---------- */
  (function init() {
    var draft = loadJSON(LS.draft, null);
    if (draft) {
      if (draft.msg) $('herMsg').value = draft.msg;
      if (draft.name) $('herName').value = draft.name;
    }
    updateCharCount();
    updateStatsUI();
    renderLibrary();

    /* Setup modal (add-key instructions) */
    var setupBtn = $('aiSetupBtn'), setupModal = $('aiModal');
    if (setupBtn && setupModal) {
      setupBtn.addEventListener('click', function () { setupModal.classList.add('open'); });
      $('aiClose').addEventListener('click', function () { setupModal.classList.remove('open'); });
      setupModal.addEventListener('click', function (e) { if (e.target === this) this.classList.remove('open'); });
    }

    /* Backend status for the sidebar badge — single shared health call
       (wingman.js subscribes to the same result, no racing requests). */
    window.RizzShared.healthSync(function (data) {
      aiState.checked = true;
      if (data && data.live) {
        aiState.live = true;
        aiState.provider = data.provider || 'none';
        aiState.model = data.model || '';
        aiState.vision = !!data.vision;
      }
      updateAiBadge();
      if (!data || !data.live) {
        var txt = $('aiStatusText');
        if (txt && !aiState.live) txt.textContent = 'Local engine — no live connection';
      }
    });
  })();
})();
