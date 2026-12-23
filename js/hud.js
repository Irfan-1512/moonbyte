(() => {
  const $ = (s) => document.querySelector(s);
  const make = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  };
  const sendBtn = $('#send-btn');
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let voiceOn = false, listening = false, rec = null, silences = 0, audio = null;

  // Orb strip above the input
  const strip = make(`<div class="orb-strip">
    <button type="button" class="orb" aria-pressed="false" aria-label="Start hands-free voice mode"><i></i><i></i><i></i></button>
    <span class="orb-label" role="status">Tap the orb to talk</span></div>`);
  $('.input-area').before(strip);
  const orb = strip.querySelector('.orb');
  const label = strip.querySelector('.orb-label');

  function refresh() {
    const state = sendBtn.disabled ? 'thinking'
      : window.speechSynthesis?.speaking ? 'speaking'
      : listening ? 'listening' : 'idle';
    strip.dataset.state = state;
    const text = { thinking: 'Thinking…', speaking: 'Speaking…', listening: 'Listening…',
      idle: voiceOn ? 'Getting ready…' : 'Tap the orb to talk' }[state];
    if (label.textContent !== text && !label.dataset.error) label.textContent = text;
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
    const t = said.toLowerCase().replace(/[.!?]/g, '').trim();
    const mode = t.match(/^(?:open |switch to )?(general|study|code|style|recipe|ppt) mode$/);
    if (mode) $(`.mode-btn[onclick*="'${mode[1]}'"]`).click();
    else if (t === 'change theme') toggleTheme();
    else if (t === 'new chat') clearMemory();
    else if (t === 'stop listening') stopVoice();
    else return false;
    return true;
  }

  // Hands-free loop: listen, reply, speak, listen again
  function listen() {
    if (!voiceOn) return;
    if (sendBtn.disabled || window.speechSynthesis?.speaking) return setTimeout(listen, 400);
    let heard = '';
    rec = new Rec();
    rec.lang = 'en-IN';
    rec.onresult = (e) => { heard = e.results[0][0].transcript; };
    rec.onerror = (e) => {
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(e.error)) {
        stopVoice(e.error === 'network' ? 'Voice needs internet. Try again.' : 'Allow the microphone, then tap again.');
      }
    };
    rec.onend = async () => {
      listening = false;
      if (!voiceOn) return;
      if (!heard) {
        if (++silences >= 3) return stopVoice('Paused. Tap the orb to talk.');
        return listen();
      }
      silences = 0;
      if (!shortcut(heard)) {
        $('#user-input').value = heard;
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
    window.speechSynthesis?.cancel();
    orb.setAttribute('aria-pressed', 'false');
    orb.setAttribute('aria-label', 'Start hands-free voice mode');
    if (message) {
      label.textContent = message;
      label.dataset.error = '1';
    }
  }

  orb.onclick = () => {
    delete label.dataset.error;
    if (voiceOn) return stopVoice();
    if (!Rec) {
      label.dataset.error = '1';
      label.textContent = 'Voice works in Chrome or Edge. You can still type.';
      return;
    }
    voiceOn = true;
    silences = 0;
    orb.setAttribute('aria-pressed', 'true');
    orb.setAttribute('aria-label', 'Stop voice mode');
    listen();
  };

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
})();