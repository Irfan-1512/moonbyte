(() => {
  const $ = (s) => document.querySelector(s);
  const make = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  };
  const sendBtn = $('#send-btn');
  const bgOrb = $('#bg-orb');
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let voiceOn = false, listening = false, rec = null, silences = 0, audio = null;
  let firstChatDone = false;

  // ---------- Live punctuation & grammar formatter ----------
  function formatSpeech(raw, isFinal = false) {
    if (!raw) return '';
    let t = raw.trim().replace(/\s+/g, ' ');

    // Spoken punctuation commands
    t = t
      .replace(/\s*\b(full stop|period)\b/gi, '.')
      .replace(/\s*\bcomma\b/gi, ',')
      .replace(/\s*\bquestion mark\b/gi, '?')
      .replace(/\s*\bexclamation (?:mark|point)\b/gi, '!')
      .replace(/\s*\bnew line\b/gi, '\n');

    // Fix common contractions & standalone "I"
    const contractions = {
      im: "I'm", ive: "I've", id: "I'd", ill: "I'll",
      dont: "don't", doesnt: "doesn't", didnt: "didn't",
      cant: "can't", couldnt: "couldn't", wont: "won't",
      wouldnt: "wouldn't", shouldnt: "shouldn't", isnt: "isn't",
      arent: "aren't", wasnt: "wasn't", werent: "werent".replace('werent', "weren't"),
      hasnt: "hasn't", havent: "haven't", hadnt: "hadn't",
      thats: "that's", whats: "what's", whos: "who's",
      wheres: "where's", whens: "when's", heres: "here's",
      theres: "there's", lets: "let's", youre: "you're",
      theyre: "they're", were: "were", its: "its",
    };
    t = t.replace(/\b([a-z]+)\b/gi, (word) => {
      const low = word.toLowerCase();
      if (low === 'i') return 'I';
      return contractions[low] || word;
    });

    // Comma after common introductory words
    t = t.replace(/^(hey|hi|hello|well|okay|ok|actually|honestly|basically|anyway|yes|no|sure|alright|so)\s+(?=[a-zA-Z])/i, '$1, ');

    // Comma before coordinating/subordinating connectors when preceded by words
    t = t.replace(/(\w)\s+\b(but|however|although|because|though)\b/gi, '$1, $2');

    // Capitalize first letter & letters after sentence-ending punctuation
    t = t.replace(/(^\s*|[.?!\n]\s*)([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase());

    // Clean spacing before punctuation
    t = t.replace(/\s+([,.?!])/g, '$1');

    // Add final ? or . once the phrase finishes
    if (isFinal && !/[.?!\n]$/.test(t)) {
      const lastChunk = t.split(/[.?!\n]/).pop().trim();
      const isQuestion = /^(what|why|how|when|where|who|which|whose|whom|can|could|would|should|will|shall|is|are|am|was|were|do|does|did|have|has|had|may|might)\b/i.test(lastChunk)
        || /\b(right|okay|ok|correct|no)\s*$/i.test(lastChunk);
      t += isQuestion ? '?' : '.';
    }

    return t;
  }

  // Small orb strip (hidden via CSS in all themes)
  const strip = make(`<div class="orb-strip">
    <button type="button" class="orb" aria-pressed="false" aria-label="Start hands-free voice mode"><i></i><i></i><i></i></button>
    <span class="orb-label" role="status">Tap the orb to talk</span></div>`);
  $('.input-area').before(strip);
  const orb = strip.querySelector('.orb');
  const label = strip.querySelector('.orb-label');

  // Status label under the big HUD orb when chat is empty
  const bgStatus = make('<div class="bg-orb-status" role="status">Tap orb to talk</div>');
  $('.main')?.append(bgStatus);

  // Live centered transcript (used only on the first chat)
  const liveCenter = make('<div class="live-transcript" aria-live="polite"></div>');
  $('.main')?.append(liveCenter);

  // Make the big orb accessible as a button in HUD empty state
  if (bgOrb) {
    bgOrb.setAttribute('role', 'button');
    bgOrb.setAttribute('tabindex', '0');
    bgOrb.setAttribute('aria-label', 'Start hands-free voice mode');
    bgOrb.addEventListener('click', toggleOrbVoice);
    bgOrb.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleOrbVoice();
      }
    });
  }

  function hasMessages() {
    return document.querySelectorAll('#chat-box .message.user').length > 0;
  }

  function refresh() {
    const active = hasMessages();
    if (active) firstChatDone = true;
    document.body.classList.toggle('chat-active', active);

    const state = sendBtn.disabled ? 'thinking'
      : window.speechSynthesis?.speaking ? 'speaking'
      : listening ? 'listening' : 'idle';
    strip.dataset.state = state;
    window.setOrbState?.(state);

    const text = {
      thinking: 'Thinking…',
      speaking: 'Speaking…',
      listening: 'Listening…',
      idle: voiceOn ? 'Getting ready…' : 'Tap orb to talk',
    }[state];

    if (label.textContent !== text && !label.dataset.error) label.textContent = text;
    if (bgStatus.textContent !== text && !bgStatus.dataset.error) bgStatus.textContent = text;
  }
  setInterval(refresh, 200);

  // Sounds (silent when muted)
  function beep(freq) {
    if (isMuted || !audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.05, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.15);
  }
  document.addEventListener('pointerdown', () => {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
  }, { once: true });

  // Reply sound + reveal effect
  new MutationObserver(() => {
    if (sendBtn.disabled) return beep(520);
    beep(880);
    const all = document.querySelectorAll('.message.assistant .msg-bubble');
    all[all.length - 1]?.classList.add('reveal');
  }).observe(sendBtn, { attributes: true, attributeFilter: ['disabled'] });

  // Voice shortcuts
  function shortcut(said) {
    const t = said.toLowerCase().replace(/[.!?,]/g, '').trim();
    const mode = t.match(/^(?:open |switch to )?(general|study|code|style|recipe|ppt) mode$/);
    if (mode) $(`.mode-btn[onclick*="'${mode[1]}'"]`)?.click();
    else if (t === 'change theme') toggleTheme();
    else if (t === 'new chat') clearMemory();
    else if (t === 'stop listening') stopVoice();
    else return false;
    return true;
  }

  // Hands-free loop with live line-by-line transcription + punctuation
  function listen() {
    if (!voiceOn) return;
    if (sendBtn.disabled || window.speechSynthesis?.speaking) return setTimeout(listen, 400);
    let rawHeard = '';
    const useCenter = !firstChatDone && !hasMessages();
    const input = $('#user-input');

    rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;

    rec.onresult = (e) => {
      let full = '';
      for (let i = 0; i < e.results.length; i++) {
        full += e.results[i][0].transcript;
      }
      rawHeard = full.trim();
      const formatted = formatSpeech(rawHeard, false);

      if (useCenter) {
        liveCenter.textContent = formatted;
        liveCenter.classList.toggle('is-visible', !!formatted);
      } else if (input) {
        input.value = formatted;
        syncSendState();
      }
    };

    rec.onerror = (e) => {
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(e.error)) {
        stopVoice(e.error === 'network' ? 'Voice needs internet.' : 'Allow mic, then tap again.');
      }
    };

    rec.onend = async () => {
      listening = false;
      liveCenter.textContent = '';
      liveCenter.classList.remove('is-visible');
      if (!voiceOn) return;
      if (!rawHeard) {
        if (++silences >= 3) return stopVoice('Paused. Tap orb to talk.');
        return listen();
      }
      silences = 0;
      const polished = formatSpeech(rawHeard, true);
      if (!shortcut(rawHeard)) {
        if (input) {
          input.value = polished;
          syncSendState();
        }
        firstChatDone = true;
        await sendMessage();
      }
      setTimeout(listen, 500);
    };

    rec.start();
    listening = true;
    beep(660);
  }

  function stopVoice(message = '') {
    voiceOn = listening = false;
    rec?.abort();
    liveCenter.textContent = '';
    liveCenter.classList.remove('is-visible');
    window.speechSynthesis?.cancel();
    orb.setAttribute('aria-pressed', 'false');
    orb.setAttribute('aria-label', 'Start hands-free voice mode');
    bgOrb?.setAttribute('aria-label', 'Start hands-free voice mode');
    if (message) {
      label.textContent = message;
      label.dataset.error = '1';
      bgStatus.textContent = message;
      bgStatus.dataset.error = '1';
    }
  }

  function toggleOrbVoice() {
    if (document.documentElement.getAttribute('data-theme') === 'hud' && hasMessages()) return;
    delete label.dataset.error;
    delete bgStatus.dataset.error;
    if (voiceOn) return stopVoice();
    if (!Rec) {
      label.dataset.error = '1';
      bgStatus.dataset.error = '1';
      label.textContent = bgStatus.textContent = 'Voice works in Chrome or Edge.';
      return;
    }
    voiceOn = true;
    silences = 0;
    orb.setAttribute('aria-pressed', 'true');
    orb.setAttribute('aria-label', 'Stop voice mode');
    bgOrb?.setAttribute('aria-label', 'Stop voice mode');
    listen();
  }

  orb.onclick = toggleOrbVoice;

  // ---------- Thin line SVG icons for HUD theme ----------
  const I = (d) => `<svg class="hud-icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    moon: I('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>'),
    general: I('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    study: I('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'),
    code: I('<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>'),
    style: I('<path d="M20.38 3.46 16 2 12 5 8 2 3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>'),
    recipe: I('<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>'),
    ppt: I('<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'),
    mic: I('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/>'),
    mute: I('<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>'),
    speaker: I('<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>'),
    copy: I('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
    check: I('<polyline points="20 6 9 17 4 12"/>'),
    trash: I('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>'),
    user: I('<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/>'),
    send: I('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>'),
    suit: I('<path d="M9 3h6l4 4-2 3-2-1v12H9V9L7 10 5 7l4-4z"/><path d="M9 3l3 5 3-5"/>'),
  };

  const hudTargets = () => [
    $('.sidebar-logo-icon'),
    $('#mute-btn'),
    $('.header-right button[onclick="deleteCurrentChat()"]'),
    $('#account-btn'),
    $('#mic-btn'),
    $('#send-btn'),
    $('#mode-title'),
    ...document.querySelectorAll('.mode-btn'),
    ...document.querySelectorAll('.sidebar-section .new-chat-btn'),
  ].filter(Boolean);

  function applyHudIcons() {
    const isHud = document.documentElement.getAttribute('data-theme') === 'hud';

    if (!isHud) {
      hudTargets().forEach((el) => {
        if (el.dataset.origHtml !== undefined) {
          el.innerHTML = el.dataset.origHtml;
        }
      });
      return;
    }

    const swap = (el, html) => {
      if (!el) return;
      if (el.dataset.origHtml === undefined) el.dataset.origHtml = el.innerHTML;
      if (!el.querySelector('svg')) el.innerHTML = html;
    };

    swap($('.sidebar-logo-icon'), ICONS.moon);
    swap($('#mute-btn'), ICONS.mute);
    swap($('.header-right button[onclick="deleteCurrentChat()"]'), ICONS.trash);
    swap($('#account-btn'), ICONS.user);
    swap($('#mic-btn'), ICONS.mic);
    swap($('#send-btn'), ICONS.send);

    const wardrobeBtn = [...document.querySelectorAll('.sidebar-section .new-chat-btn')]
      .find((b) => b.textContent.includes('My Wardrobe'));
    if (wardrobeBtn) swap(wardrobeBtn, `${ICONS.suit}<span>My Wardrobe</span>`);

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      if (btn.dataset.origHtml === undefined) btn.dataset.origHtml = btn.innerHTML;
      if (btn.querySelector('svg')) return;
      const m = (btn.getAttribute('onclick') || '').match(/switchMode\('(\w+)'/);
      if (m && ICONS[m[1]]) {
        const labelText = btn.textContent.replace(/^[^\w]+/, '').trim();
        btn.innerHTML = `${ICONS[m[1]]}<span>${labelText}</span>`;
      }
    });

    const modeTitle = $('#mode-title');
    const activeMode = $('.mode-btn.active');
    if (modeTitle && activeMode) {
      if (modeTitle.dataset.origHtml === undefined) modeTitle.dataset.origHtml = modeTitle.innerHTML;
      if (!modeTitle.querySelector('svg')) modeTitle.innerHTML = activeMode.innerHTML;
    }
  }

  applyHudIcons();
  new MutationObserver(applyHudIcons).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // Re-apply HUD SVG icons if app.js overwrites mic or account button text
  const watchIcon = (selector, svg) => {
    const el = $(selector);
    if (!el) return;
    new MutationObserver(() => {
      if (document.documentElement.getAttribute('data-theme') !== 'hud') return;
      if (!el.querySelector('svg')) el.innerHTML = svg;
    }).observe(el, { childList: true, characterData: true, subtree: true });
  };
  watchIcon('#mic-btn', ICONS.mic);
  watchIcon('#account-btn', ICONS.user);

  // HUD side panel (replaces the ASCII moon in HUD theme)
  const panel = make(`<div class="hud-panel">
    <strong class="hud-time"></strong><span class="hud-date"></span><span class="hud-batt"></span>
    <p>Say: “study mode”, “change theme”, “new chat”, “stop listening”</p></div>`);
  $('.sidebar-bottom').append(panel);
  const tick = () => {
    const now = new Date();
    panel.querySelector('.hud-time').textContent = now.toLocaleTimeString('en-IN');
    panel.querySelector('.hud-date').textContent =
      now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  tick();
  setInterval(tick, 1000);
  navigator.getBattery?.().then((b) => {
    const show = () => {
      panel.querySelector('.hud-batt').textContent =
        `Battery ${Math.round(b.level * 100)}%${b.charging ? ' ⚡' : ''}`;
    };
    show();
    b.onlevelchange = b.onchargingchange = show;
  }).catch(() => {});

  // Welcome screen, once per tab
  let seen = false;
  try {
    seen = sessionStorage.getItem('moonbyte-welcome');
    sessionStorage.setItem('moonbyte-welcome', '1');
  } catch (e) {}
  if (!seen) {
    const w = make('<button type="button" class="welcome" aria-label="Skip welcome screen"><span class="orb"><i></i><i></i><i></i></span>MOONBYTE ONLINE</button>');
    document.body.append(w);
    w.onclick = () => w.remove();
    setTimeout(() => w.remove(), 1600);
  }

  // ---------- Polish JS: state-aware send button, auto-grow, emoji-free HUD greeting ----------
  const inputEl = $('#user-input');
  const syncSendState = () => {
    if (!inputEl || !sendBtn) return;
    sendBtn.classList.toggle('is-empty', !inputEl.value.trim());
    if (inputEl.tagName === 'TEXTAREA') {
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(inputEl.scrollHeight, 160)}px`;
    }
  };
  if (inputEl) {
    inputEl.addEventListener('input', syncSendState);
    inputEl.addEventListener('keydown', () => setTimeout(syncSendState, 0));
    syncSendState();
  }

  const syncHudGreeting = () => {
    const bubble = $('#chat-box .message.assistant .msg-bubble');
    if (!bubble) return;
    if (bubble.dataset.origGreeting === undefined) bubble.dataset.origGreeting = bubble.innerHTML;
    const isHud = document.documentElement.getAttribute('data-theme') === 'hud';
    bubble.innerHTML = isHud
      ? bubble.dataset.origGreeting.replace(/\s*🌙\s*/g, ' ')
      : bubble.dataset.origGreeting;
  };
  syncHudGreeting();
  new MutationObserver(syncHudGreeting).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // ---------- Speaker icon sync + Copy button + Continue fallback ----------
  const syncMessageActions = () => {
    const isHud = document.documentElement.getAttribute('data-theme') === 'hud';

    document.querySelectorAll('#chat-box .message.assistant').forEach((msg) => {
      const listenBtn = msg.querySelector('.listen-btn');
      if (listenBtn) {
        if (listenBtn.dataset.origHtml === undefined) listenBtn.dataset.origHtml = listenBtn.innerHTML;
        if (isHud) {
          if (!listenBtn.querySelector('svg')) listenBtn.innerHTML = ICONS.speaker;
        } else if (listenBtn.innerHTML !== listenBtn.dataset.origHtml) {
          listenBtn.innerHTML = listenBtn.dataset.origHtml;
        }
      }

      const meta = listenBtn?.parentElement;
      if (meta && !meta.querySelector('.copy-btn')) {
        const copyBtn = make(`<button type="button" class="copy-btn" title="Copy message" aria-label="Copy message">${ICONS.copy}</button>`);
        copyBtn.onclick = async () => {
          const text = msg.querySelector('.msg-bubble')?.innerText?.trim() || '';
          if (!text) return;
          try {
            await navigator.clipboard.writeText(text);
            copyBtn.innerHTML = ICONS.check;
            copyBtn.classList.add('copied');
            setTimeout(() => {
              copyBtn.innerHTML = ICONS.copy;
              copyBtn.classList.remove('copied');
            }, 1400);
          } catch {}
        };
        listenBtn.after(copyBtn);
      }
    });

     };

  syncMessageActions();
  const chatBoxEl = $('#chat-box');
  if (chatBoxEl) {
    let syncing = false;
    const chatObs = new MutationObserver(() => {
      if (syncing) return;
      syncing = true;
      chatObs.disconnect();
      syncMessageActions();
      chatObs.observe(chatBoxEl, { childList: true, subtree: true });
      syncing = false;
    });
    chatObs.observe(chatBoxEl, { childList: true, subtree: true });
  }
  new MutationObserver(syncMessageActions).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
})();