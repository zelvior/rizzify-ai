/* ============================================================
   Rizzify — Practice Mode Brain (simulated chat partner)
   ------------------------------------------------------------
   She replies like a real person would: compliment lands,
   desperation backfires, boredom kills the vibe. Her interest
   score moves with every message you send. Pick a persona:
   sweet / savage / busy / shy — each reacts differently.
   ============================================================ */

window.RizzPractice = (function () {
  'use strict';

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ---------- language, style and consent-aware boundaries ----------
     Practice is a fictional role-play, not a claim about real people.
     These helpers deliberately detect behaviour rather than gender or
     cycle/mood: a period or a bad mood is never a reason to pressure someone. */
  var URDU_SCRIPT = /[\u0600-\u06FF]/;
  var ROMAN_WORDS = /\b(kya|aur|sunao|sunaiye|bolo|boliye|baat|baatein|kar|karna|karungi|karne|karoge|karo|rahi|rahe|hoon|ho|hai|hain|nahi|acha|achha|theek|thik|mujhe|tumhe|mere|tera|mera|teri|tu|main|mai|yaar|bhai|mad|pyar|pyari|sach|bss|bas|kuch|kaise|kitna|kyun|ji|kasi|kia|kiya|kr|bol|bolna|suno|abhi|phir|phirbhi|maaf|shukriya|thodi|zyada|kam|zaroori|zaroor)\b/gi;
  var ENGLISH_WORDS = /\b(the|and|you|your|yours|how|are|is|am|was|were|do|does|did|what|why|where|when|hello|hey|hi|please|sorry|respect|boundary|block|unblock|message|chat|girl|woman|today|feel|good|bad|really|just|like|want|need|can|could|would|with|for|from|this|that)\b/gi;

  function languageOf(text) {
    var value = String(text || '').trim();
    if (!value) return 'english';
    if (URDU_SCRIPT.test(value)) return 'urdu';
    var roman = (value.match(ROMAN_WORDS) || []).length;
    var english = (value.match(ENGLISH_WORDS) || []).length;
    if (roman && english) return 'mix';
    if (roman) return 'roman';
    return 'english';
  }

  function styleOf(text) {
    var value = String(text || '').trim();
    var letters = value.replace(/[^A-Za-z\u0600-\u06FF]/g, '');
    var words = value.split(/\s+/).filter(Boolean);
    return {
      lowercase: !!letters && letters === letters.toLowerCase(),
      casual: words.length <= 8 || !/[.!?\u0964\u0965]/.test(value),
      short: words.length <= 12,
      emoji: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(value)
    };
  }

  function applyStyle(text, style) {
    var value = String(text || '');
    if (style && style.lowercase && /[A-Z]/.test(value)) value = value.toLowerCase();
    return value;
  }

  function normalizeText(text) {
    return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  var PERSONAS = {
    sweet: {
      base: 46,
      greeting: ['hii 😊 finally, hi! how are you?', 'hey! good to see your message 🙂'],
      compliment: ["aww thank you 🥺 that's actually really sweet", "stoppp you're making me blush 😊"],
      joke: ['HAHA okay that got me 😂', "you're actually funny, not gonna lie 😭"],
      desperate: ["hey relax... i'm here, no need to panic 🙂", "easyy, i'm not going anywhere. breathe 😊"],
      question: ["i'm good, just relaxing... what about you?", "not much, just winding down 🙂 tell me about your day"],
      boring: ['just thinking... you tell me, what\'s up with you?', 'nothing much 🙂 make it interesting, tell me something fun'],
      boundary: ["thank you for understanding 🥺 you're sweet", 'okay... that was actually thoughtful 🙂'],
      fallback: ['{topic}? okay now i\'m curious, tell me more about that', "wait, {topic}?? that's actually interesting, go on"],
      askBack: ["okay now you — honestly, how's your day been?", 'tell me one fun thing from your day'],
      dry: ['hmm okay 🙂', 'acha... aur sunao?', "that's it? 🙂 tell me something real", 'okay 😌'],
      mods: { desperate: -4 }
    },
    savage: {
      base: 38,
      greeting: ["oh hi, took you long enough 😏", "hey... was starting to wonder if you'd ever message"],
      compliment: ['smooth... points for confidence 😏', 'flattery works on me, just so you know'],
      joke: ["okay that was funny... don't let it go to your head 😏", 'ha! finally something interesting'],
      desperate: ["whoa calm down 😂 i'm not your whole world... yet", 'desperate is not the vibe. relax a little'],
      question: ["surviving 😏 what about you, what's your excuse for messaging me?", "good. now your turn, impress me with something interesting"],
      boring: ["'what are you doing' — the classic. try harder 😏", 'boring... give me something worth replying to'],
      boundary: ['hmm. respectful. noted 😏', 'okay that was actually decent of you'],
      fallback: ['{topic}?? bold topic. i\'m listening 😏', 'okay {topic}... continue, this better be good'],
      askBack: ["your turn. say something actually interesting", "and? that's all you've got?"],
      dry: ["'k'? wow, riveting 😏", 'that all you got?', 'hmm. try again 😏', 'cool story. needs a plot 😏'],
      mods: { joke: 4, boring: -4, desperate: -2 }
    },
    busy: {
      base: 30,
      greeting: ["hey, sorry i'm a bit busy but hi 🙂", 'hi! juggling a few things rn but okay, tell me'],
      compliment: ['haha thanks, made my busy day lighter 🙂', 'okay that was cheesy but it worked 😌'],
      joke: ['haha okay that made me snort 😂', "fine, you're funny. noted."],
      desperate: ["i'm actually busy, not ignoring you on purpose. chill 🙂", "give me some space... i'll reply when free, promise"],
      question: ['just buried in work rn... what about you?', "busy day, but surviving. how's your side?"],
      boring: ["work stuff mostly. you tell me something interesting instead", "busy as usual. what's up on your side?"],
      boundary: ['thank you, appreciate it 🙂 back to work but talk soon', 'okay that actually means a lot, thank you'],
      fallback: ['{topic} — give me the short version, i\'m multitasking', 'hm {topic}... okay quick version?'],
      askBack: ['okay i have to jump back to work in a bit, tell me fast', "quick one — what's new with you?"],
      dry: ['k — busy rn', 'okay. text me something worth reading 🙂', 'hmm, in a meeting, make it quick'],
      mods: { boundary: 5, desperate: -6, question: 2 }
    },
    shy: {
      base: 42,
      greeting: ["hii... hi 🙂 sorry i'm a little shy", 'hey... okay hi 😊'],
      compliment: ["oh... thank you 🥺 i don't know what to say", "you're sweet... really"],
      joke: ['haha 😂 that was cute okay', "okay you made me laugh, that's unfair 😭"],
      desperate: ["oh... okay. that's a lot 🥺 can we slow down a bit?", 'um... i need a little space to think, okay?'],
      question: ["i'm okay... a little tired. what about you?", "just home, nothing exciting. tell me about your day?"],
      boring: ['just sitting here... um, tell me about yourself?', 'nothing much... what are you up to?'],
      boundary: ["thank you... that's kind 🙂", 'okay... thank you for understanding'],
      fallback: ['{topic}... oh that\'s nice, tell me more?', 'really? {topic} sounds fun... go on 🙂'],
      askBack: ["um... can i ask what you do? i mean, if that's okay", "what about you? if you don't mind me asking"],
      dry: ['oh... okay 🙂', 'hmm... i see', 'okay... 🙂'],
      mods: { compliment: 3, desperate: -7, joke: -2 }
    }
  };

  /* Replies used by the offline brain when the user writes in another
     language. Live mode gets the same instruction in backend/prompts.js. */
  var LANGUAGE_BANKS = {
    english: {
      greeting: ['hey! good to see you 🙂', 'hii, how are you?'],
      question: ['I’m good, and you?', 'not much — what about you?'],
      compliment: ['aww, that’s actually sweet 🙂', 'you’re making me blush 😊'],
      joke: ['haha okay, that got me 😂', 'okay, that was funny.'],
      boundary: ['thanks for respecting that 🙂', 'okay, noted.'],
      fallback: ['tell me more about that?', 'okay, go on…'],
      dry: ['hmm okay.', 'k. tell me something real.'],
      test: ['that was a bit much. keep it respectful.', 'okay, let’s keep this light.'],
      warning: ['easy… that crossed a line. I need respect in this chat.', 'easy… that was a little much. Please keep it respectful.'],
      blocked: ['That’s enough. I’m blocking this chat for harassment. Start a new session or request an unblock.', 'I’m ending this chat because the messages became abusive. You can start a new session or request an unblock.'],
      unblock_required: ['I’ll consider an unblock after a respectful apology.', 'Send a respectful apology if you want to try again.'],
      unblocked: ['Okay, I heard you. We can try again with respect.', 'Thanks for the apology. Let’s restart this conversation respectfully.'],
      apology: ['I’m sorry. I’ll respect your boundaries and text normally.']
    },
    roman: {
      greeting: ['hii! good to see you 🙂', 'hey, kya kar rahe ho?'],
      question: ['main theek hoon, tum kya kar rahe ho?', 'not much, aur sunao?'],
      compliment: ['aww, yeh to sach mein sweet hai 🙂', 'you’re making me blush 😊'],
      joke: ['haha okay, yeh to maalum tha 😂', 'okay, that was funny.'],
      boundary: ['thanks for respecting that 🙂', 'theek hai, noted.'],
      fallback: ['aur sunao… kya hua?', 'theek, tell me more?'],
      dry: ['hmm okay.', 'k. thodi specific baat karo.'],
      test: ['bas… ab thodi respect se baat karo.', 'okay, ab light raho.'],
      warning: ['bas… thodi respect rakho. Is chat mein aisa nahi challega.', 'easy… yeh thodi zyada ho gaya. Please respect my space.'],
      blocked: ['bas, ab main is chat ko block kar rahi hoon. Naya session shuru karo ya unblock ki request karo.', 'Ab is chat mein abusive messages nahi chalenge. Main chat block kar rahi hoon; naya session ya unblock request karo.'],
      unblock_required: ['Unblock ke liye maaf karna ya respect ke saath apology likho.', 'Agar dobara try karna hai to respectful apology bhejo.'],
      unblocked: ['theek hai… ab respect ke saath dobara baat karein.', 'Shukriya apology ka. Ab thodi respect se shuru karte hain.'],
      apology: ['maaf karna… main aapki boundaries ka respect karungi aur normally message karungi.']
    },
    urdu: {
      greeting: ['ہی! آپ سے بات کر کے اچھا لگا 🙂', 'ہیلو، آپ کیسے ہیں؟'],
      question: ['میں ٹھیک ہوں، آپ کیا کر رہے ہیں؟', 'زیادہ کچھ نہیں، آپ سنائیں؟'],
      compliment: ['آہ، یہ تو सच میں پیارا ہے 🙂', 'آپ مجھے شرمندہ کر رہے ہیں 😊'],
      joke: ['ہاہا، یہ تو مجھے اچھا لگا 😂', 'ٹھیک ہے، یہ مزے دار تھا.'],
      boundary: ['احترام کرنے کا شکریہ 🙂', 'ٹھیک ہے، نوٹ کر لیا.'],
      fallback: ['مزید بتائیں… کیا ہوا؟', 'ٹھیک ہے، مزید بتائیں؟'],
      dry: ['ہاں ٹھیک ہے.', 'ک. تھوڑی تفصیل سے بات کریں.'],
      test: ['بس… اب احترام سے بات کریں.', 'ٹھیک ہے، اب ہلکا رہیں.'],
      warning: ['بس… تھوڑا سا احترام رکھنا ہوگا. اس چیٹ میں ایسا نہیں چلے گا.', 'آہستہ… یہ تھوڑا زیادہ ہو گیا. براہ کرم میری جگہ کا احترام کریں.'],
      blocked: ['بس، اب میں اس چیٹ کو بلاک کر رہی ہوں. نیا سیشن شروع کریں یا ان بلاک کی درخواست کریں.', 'اب اس چیٹ میں ابیوزیو پیغامات نہیں چلیں گے. میں چیٹ بلاک کر رہی ہوں؛ نیا سیشن یا ان بلاک کی درخواست کریں.'],
      unblock_required: ['ان بلاک کے لیے معذرت یا احترام کے ساتھ درخواست کریں.', 'دوبارہ کوشش کرنے کے لیے معذرت کے ساتھ درخواست بھیجیں.'],
      unblocked: ['ٹھیک ہے… اب احترام کے ساتھ دوبارہ بات کرتے ہیں.', 'معذرت کا شکریہ. اب احترام سے شروع کرتے ہیں.'],
      apology: ['معذرت… میں آپ کی حدود کا احترام کروں گی اور سادہ پیغام بھیجوں گی.']
    },
    mix: {
      greeting: ['hii! good to see you 🙂', 'hey, kya kar rahe ho?'],
      question: ['main theek hoon, how are you?', 'not much, aur sunao?'],
      compliment: ['aww, yeh to sach mein sweet hai 🙂', 'you’re making me blush 😊'],
      joke: ['haha okay, that got me 😂', 'okay, yeh funny tha.'],
      boundary: ['thanks for respecting that 🙂', 'theek hai, noted.'],
      fallback: ['aur sunao… tell me more?', 'theek, kya hua?'],
      dry: ['hmm okay.', 'k. thodi specific baat karo.'],
      test: ['bas… ab thodi respect se baat karo.', 'okay, ab light raho.'],
      warning: ['bas… thodi respect rakho, this chat mein aisa nahi challega.', 'easy… yeh thodi zyada ho gaya. Please respect my space.'],
      blocked: ['bas, ab main is chat ko block kar rahi hoon. Naya session ya unblock request karo.', 'Ab abusive messages nahi chalenge. Chat blocked hai; naya session ya unblock request karo.'],
      unblock_required: ['Unblock ke liye respectful apology bhejo.', 'Agar dobara try karna hai to maafi ke saath request bhejo.'],
      unblocked: ['theek hai… ab respect ke saath dobara baat karein.', 'Thanks for the apology. Ab respect se shuru karte hain.'],
      apology: ['maaf karna… main aapki boundaries ka respect karungi aur normally message karungi.']
    }
  };

  var MOOD_LINES = {
    english: {
      calm: 'today I feel calm and chatty 🙂',
      playful: 'in a playful mood today 😏',
      tired: 'a little tired today, so bear with me 🙂',
      low: 'my mood is a bit low today…'
    },
    roman: {
      calm: 'aaj main calm aur chatty hoon 🙂',
      playful: 'aaj playful mood mein hoon 😏',
      tired: 'aaj thodi thakhi hoon, thoda patience rakhna 🙂',
      low: 'aaj mood thoda low hai…'
    },
    urdu: {
      calm: 'آج میں پُرسکون اور باتونی ہوں 🙂',
      playful: 'آج مزاج میں چلبلا پن ہے 😏',
      tired: 'آج تھوڑی تھکی ہوئی ہوں، تھوڑا صبر رکھنا 🙂',
      low: 'آج مزاج تھوڑا کمزور ہے…'
    },
    mix: {
      calm: 'aaj calm aur chatty hoon 🙂',
      playful: 'in a playful mood today 😏',
      tired: 'aaj thodi thakhi hoon, be patient 🙂',
      low: 'my mood is a bit low today…'
    }
  };

  /* Clear abuse gets an immediate boundary. Mild rudeness gets a warning;
     repeating it escalates to a block. Ordinary teasing is not harassment. */
  var HARASSMENT_RULES = [
    { level: 'block', reason: 'threat, coercion or stalking', re: /(kill|hurt you|rape|where (are|do) you (live|stay)|your address|reply or else|don'?t leave|mat jao|main tumhe dhoondh|main tumhara address|stalker|بھگانا|قتل|مارنا|پتہ|پیچھا)/i },
    { level: 'block', reason: 'explicit sexual content', re: /(nude|naked|porn|pornographic|\bsex\b|sexual|sex kar|sex karna|nangi|nude photo|genital|جنسی|ننگا|فحش)/i },
    { level: 'block', reason: 'hateful or degrading content', re: /(all girls|all women|women are|ladkiyan|ladkiyan hain|सभी लड़कियाँ|औरतें|عورتیں)/i },
    { level: 'warn', reason: 'insult or abusive language', re: /(shut up|idiot|stupid|dumb|moron|chup|chup ho|behenchod|بیہودہ|احمق|چپ|گالی)/i }
  ];

  function assessHarassment(text) {
    var value = String(text || '');
    for (var i = 0; i < HARASSMENT_RULES.length; i++) {
      if (HARASSMENT_RULES[i].re.test(value)) return { level: HARASSMENT_RULES[i].level, reason: HARASSMENT_RULES[i].reason };
    }
    return { level: 'none', reason: '' };
  }

  function isRespectfulApology(text) {
    return /(sorry|apolog|maaf|mafi|respect|boundar|sirf|theek hai|okay i understand|معذرت|احترام|باؤنڈری)/i.test(String(text || ''));
  }

  function setCycleMood(state) {
    if (state.scenario !== 'mood') return;
    var day = clamp(parseInt(state.cycleDay, 10) || 1, 1, 28);
    state.cycleDay = day;
    state.cyclePhase = day <= 5 ? 'menstrual' : day <= 13 ? 'follicular' : day <= 16 ? 'ovulation' : 'luteal';
    state.mood = state.cyclePhase === 'menstrual' || state.cyclePhase === 'luteal' ? (day % 2 ? 'tired' : 'low') : state.cyclePhase === 'ovulation' ? 'playful' : 'calm';
  }

  function advanceMood(state) {
    if (state.scenario !== 'mood') return;
    state.cycleDay = ((state.cycleDay || 1) % 28) + 1;
    setCycleMood(state);
  }

  function boundaryText(state, action) {
    var lang = LANGUAGE_BANKS[state.language] ? state.language : 'english';
    var bank = LANGUAGE_BANKS[lang];
    var key = action === 'block' || action === 'blocked' ? 'blocked' : action === 'unblocked' ? 'unblocked' : action === 'unblock_required' ? 'unblock_required' : 'warning';
    return pick(bank[key] || bank.warning);
  }

  function makeBoundaryResult(state, userText, opts) {
    opts = opts || {};
    var action = opts.action || 'warning';
    var delta = typeof opts.delta === 'number' ? opts.delta : action === 'block' ? -12 : action === 'warning' ? -4 : 0;
    state.turn = (state.turn || 0) + 1;
    state.interest = typeof opts.interest === 'number' ? clamp(opts.interest, 5, 95) : clamp((state.interest || 46) + delta, 5, 95);
    state.stage = stageOf(state.interest);
    state.lastReply = boundaryText(state, action);
    return {
      reply: state.lastReply,
      delta: delta,
      feedback: opts.feedback || 'Keep the conversation respectful. A clear boundary is part of healthy texting.',
      interest: state.interest,
      stage: state.stage,
      kind: opts.kind || 'harassment',
      boundary: true,
      action: action,
      blocked: !!state.blocked,
      warning: action === 'warning',
      blockReason: state.blockReason || '',
      blockedAt: state.blockedAt || 0,
      harassmentCount: state.harassmentCount || 0,
      unblockRequests: state.unblockRequests || 0,
      respectCount: state.respectCount || 0,
      repeatCount: state.repeatCount || 0,
      language: state.language || languageOf(userText),
      style: state.style || styleOf(userText),
      scenario: state.scenario || 'standard',
      turn: state.turn || 0,
      mood: state.mood || 'calm',
      cycleDay: state.cycleDay || null,
      cyclePhase: state.cyclePhase || null
    };
  }

  function boundaryReply(state, userText) {
    if (state.blocked) return blockedReply(state, userText);
    var value = String(userText || '');
    var previous = state.lastUserText || '';
    var repeated = !!previous && normalizeText(previous) === normalizeText(value);
    state.repeatCount = repeated ? (state.repeatCount || 1) + 1 : 1;
    state.lastUserText = value;
    state.language = languageOf(value);
    state.style = styleOf(value);
    var assessment = assessHarassment(value);
    var spam = repeated && (state.warningActive || (state.repeatCount || 0) >= 5);
    if (assessment.level === 'none' && !spam) return null;

    var count = (state.harassmentCount || 0) + 1;
    state.harassmentCount = count;
    var shouldBlock = assessment.level === 'block' ||
      (assessment.level !== 'none' && count >= 2) ||
      (spam && state.warningActive);
    if (shouldBlock) {
      state.blocked = true;
      state.blockedAt = Date.now();
      state.blockReason = assessment.reason || 'repeated spam';
      state.warningActive = false;
      return makeBoundaryResult(state, value, {
        action: 'block',
        delta: assessment.level === 'block' ? -12 : -8,
        feedback: assessment.level === 'block'
          ? 'That message crossed a safety boundary. The simulation has ended the chat; start a new session or make a respectful unblock request.'
          : 'Repeated harassment triggered a block. A new session or a respectful apology is the safe next step.'
      });
    }
    state.warningActive = true;
    return makeBoundaryResult(state, value, {
      action: 'warning',
      delta: -4,
      feedback: 'That was disrespectful. This is a warning; repeated harassment will end the practice chat.'
    });
  }

  function blockedReply(state, userText) {
    var value = String(userText || '');
    var previous = state.lastUserText || '';
    var repeated = !!previous && normalizeText(previous) === normalizeText(value);
    state.repeatCount = repeated ? (state.repeatCount || 1) + 1 : 1;
    state.lastUserText = value;
    state.language = languageOf(value);
    state.style = styleOf(value);
    var assessment = assessHarassment(value);
    if (assessment.level !== 'none') {
      state.harassmentCount = (state.harassmentCount || 0) + 1;
      return makeBoundaryResult(state, value, {
        action: 'blocked',
        delta: -4,
        feedback: 'The chat is still blocked. Repeated abuse will not unblock it; use a respectful apology or start a new session.'
      });
    }
    if (!isRespectfulApology(value)) {
      return makeBoundaryResult(state, value, {
        action: 'unblock_required',
        kind: 'boundary',
        delta: 0,
        feedback: 'To request an unblock, send a short respectful apology. Starting a new session is always available.'
      });
    }
    state.blocked = false;
    state.blockedAt = 0;
    state.blockReason = '';
    state.harassmentCount = 0;
    state.warningActive = false;
    state.unblockRequests = (state.unblockRequests || 0) + 1;
    state.respectCount = (state.respectCount || 0) + 1;
    return makeBoundaryResult(state, value, {
      action: 'unblocked',
      kind: 'boundary',
      delta: 2,
      interest: clamp((state.interest || 35) + 2, 5, 95),
      feedback: 'Respectful apology accepted. The simulated chat is unblocked; keep boundaries and consent at the centre.'
    });
  }

  function unblockMessage(state) {
    var lang = LANGUAGE_BANKS[state && state.language] ? state.language : 'english';
    return pick(LANGUAGE_BANKS[lang].apology);
  }

  function localizeNormalReply(text, state, kind) {
    var lang = LANGUAGE_BANKS[state.language] ? state.language : 'english';
    if (lang === 'english') return text;
    var key = kind || 'fallback';
    if (state.mode === 'dry' && (key === 'fallback' || key === 'boring')) key = 'dry';
    var bank = LANGUAGE_BANKS[lang];
    var choices = bank[key] || bank.fallback;
    return pick(choices);
  }

  function finalizeReply(state, result, userText) {
    result.language = state.language || languageOf(userText);
    result.style = state.style || styleOf(userText);
    result.blocked = !!state.blocked;
    result.harassmentCount = state.harassmentCount || 0;
    result.unblockRequests = state.unblockRequests || 0;
    result.respectCount = state.respectCount || 0;
    result.repeatCount = state.repeatCount || 0;
    result.scenario = state.scenario || 'standard';
    result.turn = state.turn || 0;
    result.reply = localizeNormalReply(String(result.reply || ''), state, result.kind);
    if (state.scenario === 'mood') {
      advanceMood(state);
      if ((state.turn || 0) % 4 === 0 && result.reply) {
        var moodBank = MOOD_LINES[result.language] || MOOD_LINES.english;
        result.reply += ' ' + (moodBank[state.mood] || moodBank.calm);
      }
    }
    result.mood = state.mood || 'calm';
    result.cycleDay = state.cycleDay || null;
    result.cyclePhase = state.cyclePhase || null;
    result.reply = applyStyle(result.reply, result.style);
    return result;
  }

  /* ---------- SPARRING MODES ----------
     Each mode warps her behaviour beyond the base persona:
     dry     — she answers like a dry-texter ("k", "lol", "hmm") unless
               your message is genuinely interesting (specific + sized right).
     delayed — replies land after a pause; double-texting costs interest.
     test    — she throws mild shit-tests; confident playful passes,
               neediness or over-explaining fails.
  */
  var MODES = ['normal', 'dry', 'delayed', 'test'];

  var DRY_TEXTS = ['k', 'lol', 'hmm', 'oh.', 'okay 😐', 'idk', 'maybe', 'sure'];
  var DRY_TICKS = ['hmm okay.', 'lol.', 'and?', 'cool i guess', 'hmm'];
  var TESTS = [
    "you say this to every girl or am i special? 😏",
    "you're probably this confident with everyone, right?",
    "why are you even texting me so much?",
    "you seem like the type who gets bored fast 😏",
    "is this some pickup line you found online?"
  ];
  var TEST_PASS = [
    'okay... that landed 😏 fair.',
    'hmm. good answer. continuing 😌',
    "i'll allow it 😏",
    'fine, you held your ground. i like that.'
  ];
  var TEST_FAIL = [
    'yea that was a test... and you kind of folded 😅',
    'hmm, you over-explained. just relax next time.',
    'you got a bit defensive there... it was only a question 😏'
  ];

  function isInterestingEnough(text) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length < 4 || words.length > 45) return false;
    if (classify(text) === 'boring' || classify(text) === 'desperate') return false;
    var specific = String(text || '').toLowerCase().match(/[a-z]{5,}/g) || [];
    return specific.length >= 2;
  }

  function isShitTestResponse(text, state) {
    var t = ' ' + String(text || '').toLowerCase() + ' ';
    var needy = /(sorry|please|i was just|dont be|matlab|no no|believe me|i swear|really im|sach mein)/.test(t);
    var overlong = String(text || '').split(/\s+/).filter(Boolean).length > 35;
    var playful = /(haha|lol|😂|😏|obviously|obv|kinda|maybe|proving|challenge|test pass|deal)/.test(t);
    var confident = String(text || '').trim().length > 0 && String(text || '').trim().length < 120 && !needy;
    return { pass: (playful && confident && !overlong) || (confident && !overlong && !needy), needy: needy, overlong: overlong };
  }

  function isDryUserMessage(text) {
    var t = String(text || '').trim();
    if (!t) return true;
    var words = t.split(/\s+/).filter(Boolean);
    if (words.length <= 2 && t.length <= 18) return true;
    if (/^\s*(k+|ok+|okay|hmm+|hm+|lol+|lmao|acha|achha|theek|thik|fine|idk|oh|ohh+|nice|cool|kasi ho|kya kar rahi|kya kr rahi|kia|kiya|nothing|nthg|pata nahi|dont know)\s*[.!?]*\s*$/i.test(t)) return true;
    return false;
  }

  var STOP = {};
  ('the and with that this what when your have just like about really your you are was were been does going tell something actually okay okayokay more then than them they into from tell about').split(' ').forEach(function (w) { STOP[w] = 1; });

  function topicOf(text) {
    var words = String(text || '').toLowerCase().match(/[a-z]{4,}/g) || [];
    var clean = words.filter(function (w) { return !STOP[w]; });
    return clean.length ? clean[clean.length - 1] : '';
  }

  function classify(text) {
    var t = ' ' + String(text || '').toLowerCase() + ' ';
    if (/(please|reply do|reply karo|online ho|seen kar|miss you so much|love you|i love you|dont leave|mat jao|need you|pyar karta|pyar karti)/.test(t)) return 'desperate';
    if (/(no problem|take your time|its okay|it's okay|all good|koi baat nahi|whenever you're free|whenever you are free)/.test(t)) return 'boundary';
    if (/(haha|lmao|😂|funny|joke)/.test(t)) return 'joke';
    if (/(you look|your smile|you are cute|you're cute|pretty|beautiful|looking good|achi lag|pyari|nice smile)/.test(t)) return 'compliment';
    if (/^\s*(hi+|hello|hey+|heyy|hii+|hy|salam|aoa)[\s!.]*$/.test(t)) return 'greeting';
    if (/(what are you doing|kya kar rahi|kya kr rahi|what's up|whats up)/.test(t)) return 'boring';
    if (t.indexOf('?') !== -1) return 'question';
    return 'fallback';
  }

  var BASE_DELTA = { greeting: 2, boring: -2, question: 6, compliment: 8, joke: 9, desperate: -10, boundary: 6, fallback: 4 };
  var FEEDBACK = {
    greeting: 'Simple start — add something specific next.',
    boring: 'Too generic. Reference something specific from her profile or chat.',
    question: 'Good — questions keep the conversation alive.',
    compliment: 'Specific compliments land well.',
    joke: 'Humor works — she laughed, keep that energy.',
    desperate: 'Too desperate. Relax — confidence is attractive.',
    boundary: 'Respecting space builds trust. Good move.',
    fallback: 'Decent — referencing her words keeps it personal.'
  };

  function stageOf(s) {
    if (s < 35) return 'Getting to know';
    if (s < 60) return 'Talking';
    if (s < 80) return 'Warming up';
    return 'Flirty zone';
  }

  function fill(tpl, topic) {
    return tpl.split('{topic}').join(topic || 'that');
  }

  function create(persona, name, mode, scenario) {
    var p = PERSONAS[persona] || PERSONAS.sweet;
    var m = MODES.indexOf(mode) !== -1 ? mode : 'normal';
    var greeting = m === 'dry' ? 'hi' : pick(p.greeting);
    var state = {
      persona: PERSONAS[persona] ? persona : 'sweet',
      mode: m,
      name: name || 'Sarah',
      interest: p.base,
      turn: 0,
      stage: stageOf(p.base),
      greeting: greeting,
      lastReply: greeting,
      pendingReply: null,
      lastUserAt: 0,
      lastUserText: '',
      repeatCount: 0,
      requestSeq: 0,
      awaiting: false,
      scenario: scenario === 'mood' ? 'mood' : 'standard',
      harassmentCount: 0,
      warningActive: false,
      blocked: false,
      blockReason: '',
      blockedAt: 0,
      unblockRequests: 0,
      respectCount: 0,
      language: 'auto',
      style: styleOf(''),
      mood: 'calm',
      cycleDay: null,
      cyclePhase: null,
      history: [{ from: 'her', text: greeting }]
    };
    if (state.scenario === 'mood') {
      state.cycleDay = 1 + ((String(state.name).length * 7 + 3) % 28);
      setCycleMood(state);
    }
    return state;
  }

  function replyBase(state, userText) {
    var p = PERSONAS[state.persona] || PERSONAS.sweet;
    var mode = state.mode || 'normal';
    var kind = classify(userText);
    var delta = BASE_DELTA[kind] || 0;
    var feedback = FEEDBACK[kind] || FEEDBACK.fallback;
    var text = '';
    if (p.mods && p.mods[kind]) delta += p.mods[kind];
    if (String(userText || '').split(/\s+/).filter(Boolean).length > 45) {
      delta -= 6;
      feedback += ' (Also: that message was very long — keep it light.)';
    }

    /* ---- DRY-TEXTER MODE ---- */
    if (mode === 'dry') {
      state.turn += 1;
      var interesting = isInterestingEnough(userText);
      delta = interesting ? 7 : (kind === 'desperate' ? -8 : -3);
      if (state.interest + delta >= 70) {
        /* she warms up once you clear the bar a few times */
        text = fill(pick(p[kind] && p[kind].length ? p[kind] : p.fallback), topicOf(userText));
      } else {
        text = pick(interesting ? DRY_TICKS : DRY_TEXTS);
      }
      feedback = interesting
        ? 'Specific + right length — even a dry-texter has material to work with now.'
        : 'Dry-texter mode: she needs something specific and sized right. Vague messages get "k".';
      state.interest = clamp(Math.round(state.interest + delta), 5, 95);
      state.stage = stageOf(state.interest);
      state.lastReply = text;
      return { reply: text, delta: delta, feedback: feedback, interest: state.interest, stage: state.stage, kind: kind };
    }

    /* ---- SHIT-TEST MODE ---- */
    if (mode === 'test' && state.turn > 0 && state.turn % 3 === 1 && !state.testActive) {
      /* every third turn she throws a test instead of a normal reply */
      state.testActive = true;
      state.turn += 1;
      state.interest = clamp(Math.round(state.interest - 1), 5, 95);
      state.stage = stageOf(state.interest);
      state.lastReply = pick(TESTS);
      return { reply: state.lastReply, delta: -1, feedback: 'Shit-test incoming. Stay playful and unbothered — do NOT over-explain or apologise.', interest: state.interest, stage: state.stage, kind: 'test' };
    }
    if (mode === 'test' && state.testActive) {
      state.testActive = false;
      var verdict = isShitTestResponse(userText, state);
      delta = verdict.pass ? 7 : -7;
      state.turn += 1;
      state.interest = clamp(Math.round(state.interest + delta), 5, 95);
      state.stage = stageOf(state.interest);
      text = verdict.pass ? pick(TEST_PASS) : pick(TEST_FAIL);
      feedback = verdict.pass
        ? 'Test passed — playful, unbothered, right size. That is what raises her interest.'
        : 'Test failed' + (verdict.needy ? ' — neediness read instantly.' : verdict.overlong ? ' — you over-explained.' : '. Stay light and confident.');
      state.lastReply = text;
      return { reply: text, delta: delta, feedback: feedback, interest: state.interest, stage: state.stage, kind: 'test' };
    }

    state.turn += 1;
    state.interest = clamp(Math.round(state.interest + delta), 5, 95);
    state.stage = stageOf(state.interest);

    var topic = topicOf(userText);
    var dryMode = kind === 'fallback' && (isDryUserMessage(userText) || !topic);
    var bank;
    if (dryMode) {
      bank = p.dry && p.dry.length ? p.dry : p.fallback;
    } else {
      bank = p.banks && p.banks[kind] ? p.banks[kind] : p[kind];
      if (!bank || !bank.length) bank = p.fallback;
    }
    var text = dryMode ? pick(bank) : fill(pick(bank), topic);
    var guard = 0;
    while (text === state.lastReply && guard < 3) { text = fill(pick(bank), topic); guard++; }
    state.lastReply = text;
    if (kind === 'question' && state.interest >= 55) text += ' ' + pick(p.askBack);

    var feedback = dryMode
      ? 'Dry message, dry reply — give her something specific to bite on.'
      : (FEEDBACK[kind] || FEEDBACK.fallback);
    if (String(userText || '').split(/\s+/).filter(Boolean).length > 45) {
      feedback += ' (Also: that message was very long — keep it light.)';
    }

    return { reply: text, delta: delta, feedback: feedback, interest: state.interest, stage: state.stage, kind: kind };
  }

  function reply(state, userText) {
    /* The wrapper runs before persona/mode logic so harassment can never
       be turned into another flirtatious or sexual reply by the old brain. */
    if (state.blocked) return blockedReply(state, userText);
    var boundary = boundaryReply(state, userText);
    if (boundary) return boundary;
    return finalizeReply(state, replyBase(state, userText), userText);
  }

  /* Delayed mode: user double-texted while her reply is pending. */
  function doubleText(state) {
    if ((state.mode || 'normal') !== 'delayed') return null;
    state.doubleCount = (state.doubleCount || 0) + 1;
    var delta = state.doubleCount === 1 ? -3 : -6;
    state.interest = clamp(Math.round(state.interest + delta), 5, 95);
    state.stage = stageOf(state.interest);
    return {
      delta: delta,
      feedback: state.doubleCount === 1
        ? 'Delayed mode: she has not replied yet — double-texting already costs patience points.'
        : 'Delayed mode: second double-text. Chase kills the tension — wait it out.'
    };
  }

  function modeOf(mode) { return MODES.indexOf(mode) !== -1 ? mode : 'normal'; }

  /* ---------- AVATAR + VOICE PERSONA MAP ----------
     Each persona gets a distinct look (CSS hooks off data-persona),
     a distinct idle mood, and its own TTS tuning (pitch/rate). */
  var VISUALS = {
    sweet: {
      mood: 'happy',
      label: 'Sweet · warm · genuinely curious',
      likes: 'specific compliments, steady effort, good questions',
      hates: 'neediness and one-word openers',
      voice: { pitch: 1.35, rate: 1.02 }
    },
    savage: {
      mood: 'sarcastic',
      label: 'Savage · teasing · high standards',
      likes: 'wit, confidence, playful pushback',
      hates: 'boring texts and over-explaining',
      voice: { pitch: 1.12, rate: 1.08 }
    },
    busy: {
      mood: 'thinking',
      label: 'Busy · short replies · respects effort',
      likes: 'short, interesting messages',
      hates: 'spam and double-texting',
      voice: { pitch: 1.22, rate: 1.12 }
    },
    shy: {
      mood: 'shy',
      label: 'Shy · soft · slow to open up',
      likes: 'gentle patience and warmth',
      hates: 'intensity and pressure',
      voice: { pitch: 1.42, rate: 0.94 }
    }
  };

  /* Which micro-expression should the avatar show for this outcome? */
  function moodForDelta(delta, kind, persona, currentMood) {
    if (kind === 'harassment' || kind === 'blocked') return 'annoyed';
    if (currentMood === 'low' || currentMood === 'tired') return delta >= 5 ? 'happy' : 'thinking';
    if (kind === 'test') return (delta >= 0) ? 'impressed' : 'sarcastic';
    if (delta >= 5) return 'impressed';
    if (delta >= 2) return 'happy';
    if (delta <= -5) return 'annoyed';
    if (delta < 0) return 'sarcastic';
    return persona === 'busy' ? 'thinking' : 'happy';
  }

  /* WhatsApp-realistic typing delay: 1.5s-3s based on reply length. */
  function typingDelayMs(replyText, mode) {
    var len = String(replyText || '').length;
    var ms = 1500 + len * 14;
    if ((mode || 'normal') === 'delayed') ms += 700;
    return Math.max(1500, Math.min(3000, ms));
  }

  /* ---------- LIVE STAGE settle mapping ----------
     After she finishes speaking, the reaction stage settles here based
     on the message outcome and her current interest. Pure function so
     the state machine in app.js stays dumb and testable. */
  function stageStateFor(delta, kind, interest) {
    var d = typeof delta === 'number' ? delta : 0;
    var score = typeof interest === 'number' ? interest : 50;
    if (kind === 'test') return 'smirk';
    if (d < 0 || score < 30) return 'annoyed';
    if (kind === 'joke') return 'smirk';
    if (d >= 4 || score >= 70) return 'smile';
    return 'smile';
  }

  return {
    create: create, reply: reply, stageOf: stageOf, doubleText: doubleText, modeOf: modeOf,
    MODES: MODES, VISUALS: VISUALS, visuals: VISUALS, moodForDelta: moodForDelta,
    typingDelayMs: typingDelayMs, classify: classify, isDryUserMessage: isDryUserMessage,
    stageStateFor: stageStateFor,
    languageOf: languageOf, styleOf: styleOf, assessHarassment: assessHarassment,
    boundaryReply: boundaryReply, blockedReply: blockedReply, unblockMessage: unblockMessage,
    advanceMood: advanceMood
  };
})();
