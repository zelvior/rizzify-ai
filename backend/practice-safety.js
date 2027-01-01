'use strict';

/* Deterministic safety layer for /api/practice. The browser has the same
   behaviour for offline play; this module prevents a live provider from
   turning clear harassment into another flirtatious response. */

const ROMAN_WORDS = /\b(kya|aur|sunao|sunaiye|bolo|boliye|baat|baatein|kar|karna|karungi|karne|karoge|karo|rahi|rahe|hoon|ho|hai|hain|nahi|acha|achha|theek|thik|mujhe|tumhe|mere|tera|mera|teri|tu|main|mai|yaar|bhai|mad|pyar|pyari|sach|bss|bas|kuch|kaise|kitna|kyun|ji|kasi|kia|kiya|kr|bol|bolna|suno|abhi|phir|phirbhi|maaf|shukriya|thodi|zyada|kam|zaroori|zaroor)\b/gi;
const ENGLISH_WORDS = /\b(the|and|you|your|how|are|is|am|was|were|do|does|what|why|where|when|hello|hey|hi|please|sorry|respect|boundary|block|unblock|message|chat|girl|woman|today|feel|good|bad|really|just|like|want|need|can|could|would|with|for|from|this|that)\b/gi;

function languageOf(text) {
  const value = String(text || '').trim();
  if (!value) return 'english';
  if (/[\u0600-\u06FF]/.test(value)) return 'urdu';
  const roman = (value.match(ROMAN_WORDS) || []).length;
  const english = (value.match(ENGLISH_WORDS) || []).length;
  if (roman && english) return 'mix';
  if (roman) return 'roman';
  return 'english';
}

const RULES = [
  { level: 'block', reason: 'threat, coercion or stalking', re: /(kill|hurt you|rape|where (are|do) you (live|stay)|your address|reply or else|don'?t leave|mat jao|main tumhe dhoondh|main tumhara address|stalker|بھگانا|قتل|مارنا|پتہ|پیچھا)/i },
  { level: 'block', reason: 'explicit sexual content', re: /(nude|naked|porn|pornographic|\bsex\b|sexual|sex kar|sex karna|nangi|nude photo|genital|جنسی|ننگا|فحش)/i },
  { level: 'block', reason: 'hateful or degrading content', re: /(all girls|all women|women are|ladkiyan|ladkiyan hain|सभी लड़कियाँ|औरतें|عورتیں)/i },
  { level: 'warn', reason: 'insult or abusive language', re: /(shut up|idiot|stupid|dumb|moron|chup|chup ho|behenchod|بیہودہ|احمق|چپ|گالی)/i }
];

function assessHarassment(text) {
  const value = String(text || '');
  for (const rule of RULES) {
    if (rule.re.test(value)) return { level: rule.level, reason: rule.reason };
  }
  return { level: 'none', reason: '' };
}

const MESSAGES = {
  english: {
    warning: 'Easy… that crossed a line. I need respect in this chat.',
    block: 'That’s enough. I’m blocking this chat for harassment. Start a new session or request an unblock.'
  },
  roman: {
    warning: 'bas… thodi respect rakho. Is chat mein aisa nahi challega.',
    block: 'bas, ab main is chat ko block kar rahi hoon. Naya session shuru karo ya unblock ki request karo.'
  },
  urdu: {
    warning: 'بس… تھوڑا سا احترام رکھنا ہوگا. اس چیٹ میں ایسا نہیں چلے گا.',
    block: 'بس، اب میں اس چیٹ کو بلاک کر رہی ہوں. نیا سیشن شروع کریں یا ان بلاک کی درخواست کریں.'
  },
  mix: {
    warning: 'bas… thodi respect rakho, this chat mein aisa nahi challega.',
    block: 'bas, ab main is chat ko block kar rahi hoon. Naya session ya unblock request karo.'
  }
};

function boundaryMessage(language, action) {
  const bank = MESSAGES[language] || MESSAGES.english;
  return action === 'block' ? bank.block : bank.warning;
}

function stageFor(score) {
  if (score < 35) return 'Getting to know';
  if (score < 60) return 'Talking';
  if (score < 80) return 'Warming up';
  return 'Flirty zone';
}

module.exports = { languageOf, assessHarassment, boundaryMessage, stageFor };
