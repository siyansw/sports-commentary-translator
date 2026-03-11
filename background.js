// Background Service Worker — coordinator, Groq Whisper + Claude API

// --- State ---

let state = {
  isCapturing: false,
  settings: null,
};

// --- Message Router ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== 'background') return false;

  switch (message.type) {
    case 'START_CAPTURE':
      handleStartCapture(message.streamId, message.settings, sendResponse);
      return true;

    case 'STOP_CAPTURE':
      handleStopCapture();
      sendResponse({ success: true });
      return false;

    case 'GET_STATE':
      sendResponse({ isCapturing: state.isCapturing });
      return false;

    case 'AUDIO_CHUNK':
      handleAudioChunk(message.data, message.mimeType);
      return false;

    case 'OFFSCREEN_READY':
      sendResponse({ success: true });
      return false;

    case 'OFFSCREEN_ERROR':
      notifySidePanel('ERROR', { text: message.text, fatal: true });
      handleStopCapture();
      return false;

    case 'UPDATE_SETTINGS':
      if (message.settings) {
        state.settings = message.settings;
      }
      sendResponse({ success: true });
      return false;
  }

  return false;
});

// --- Tab Capture & Offscreen Document ---

async function handleStartCapture(streamId, settings, sendResponse) {
  try {
    if (settings) {
      state.settings = settings;
    } else {
      const stored = await chrome.storage.local.get([
        'apiKey', 'groqKey', 'sourceLang', 'targetLang', 'commentatorStyle',
      ]);
      state.settings = {
        apiKey: stored.apiKey || '',
        groqKey: stored.groqKey || '',
        sourceLang: stored.sourceLang || 'en-US',
        targetLang: stored.targetLang || 'Chinese (Mandarin)',
        commentatorStyle: stored.commentatorStyle || '张路',
      };
    }

    await ensureOffscreenDocument();

    await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'START_CAPTURE',
      streamId,
    });

    state.isCapturing = true;
    notifySidePanel('STATUS', { text: 'Capturing', className: 'status-capturing' });
    sendResponse({ success: true });
  } catch (err) {
    console.error('Start capture error:', err);
    sendResponse({ success: false, error: err.message });
  }
}

async function ensureOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
  });
  if (contexts.length > 0) return;

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA'],
    justification: 'Capture tab audio for transcription and translation',
  });
}

async function handleStopCapture() {
  state.isCapturing = false;

  try {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'STOP_CAPTURE' });
  } catch (err) {}

  try {
    await chrome.offscreen.closeDocument();
  } catch (err) {}

  notifySidePanel('STOPPED', {});
}

// --- Audio Chunk Processing ---
// Pipeline: Audio chunk → Groq Whisper (transcription) → Claude (styled translation)

async function handleAudioChunk(base64Audio, mimeType) {
  if (!state.isCapturing) return;

  if (!state.settings?.groqKey) {
    notifySidePanel('ERROR', { text: 'No Groq API key. Enter it in the side panel settings.', fatal: false });
    return;
  }
  if (!state.settings?.apiKey) {
    notifySidePanel('ERROR', { text: 'No Claude API key. Enter it in the side panel settings.', fatal: false });
    return;
  }

  try {
    notifySidePanel('STATUS', { text: 'Transcribing...', className: 'status-translating' });

    // Step 1: Transcribe with Groq Whisper
    const transcription = await transcribeWithWhisper(base64Audio, mimeType);

    if (!transcription || transcription.trim() === '') {
      // No speech detected in this chunk
      notifySidePanel('STATUS', { text: 'Listening...', className: 'status-capturing' });
      return;
    }

    // Show transcription in side panel
    notifySidePanel('TRANSCRIPTION', { text: transcription });

    // Step 2: Translate with Claude
    notifySidePanel('STATUS', { text: 'Translating...', className: 'status-translating' });

    const translation = await translateWithClaude(transcription);

    if (translation) {
      notifySidePanel('TRANSLATION', { text: translation });
      notifySidePanel('STATUS', { text: 'Translating', className: 'status-translating' });
    }
  } catch (err) {
    console.error('Audio processing error:', err);
    notifySidePanel('ERROR', { text: err.message, fatal: false });
  }
}

// --- Groq Whisper Transcription ---

async function transcribeWithWhisper(base64Audio, mimeType) {
  const { groqKey, sourceLang } = state.settings;

  // Convert base64 to Blob
  const binaryString = atob(base64Audio);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/webm' });

  // Build FormData for Whisper API
  const formData = new FormData();
  formData.append('file', blob, 'audio.webm');
  formData.append('model', 'whisper-large-v3');
  formData.append('response_format', 'text');

  // Send language hint (ISO 639-1 code)
  const langCode = (sourceLang || 'en-US').split('-')[0];
  formData.append('language', langCode);

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${groqKey}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    if (response.status === 401) {
      throw new Error('Invalid Groq API key');
    }
    throw new Error(`Whisper error ${response.status}: ${errorData.error?.message || 'Unknown'}`);
  }

  // response_format=text returns plain text
  const text = await response.text();
  return text.trim();
}

// --- Claude Translation ---

async function translateWithClaude(text) {
  const { apiKey, targetLang, commentatorStyle } = state.settings;

  const systemPrompt = buildSystemPrompt(targetLang, commentatorStyle);

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 1024,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: `Translate this live commentary:\n\n${text}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    if (response.status === 401) {
      throw new Error('Invalid Claude API key');
    }
    if (response.status === 429) {
      notifySidePanel('STATUS', { text: 'Rate limited — waiting...', className: 'status-error' });
      return null;
    }
    throw new Error(`Claude error ${response.status}: ${errorData.error?.message || 'Unknown'}`);
  }

  const data = await response.json();
  return data.content?.[0]?.text || '';
}

function buildSystemPrompt(targetLang, commentatorStyle) {
  let styleHints = '';

  const hints = {
    '张路': 'Zhang Lu is known for his calm, analytical style with deep tactical insights. He uses phrases like "好球！" and provides player background knowledge. He speaks in a measured, professorial tone but gets excited at key moments.',
    'Peter Drury': 'Peter Drury is known for poetic, dramatic commentary. He uses vivid metaphors, literary references, and builds tension masterfully. Famous for lines like "Oh what a goal!" with rising intonation.',
    'Ray Hudson': 'Ray Hudson is known for his wildly enthusiastic, hyperbolic style. He uses creative metaphors ("magisterial!"), makes unusual comparisons, and expresses unbridled joy at skillful play.',
    '黄健翔': 'Huang Jianxiang is known for his passionate, emotional style. Famous for his 2006 World Cup outburst. He builds excitement with rising volume and speed, and uses dramatic pauses.',
    '贺炜': 'He Wei is known for his poetic and literary commentary style, often quoting Chinese literature and philosophy. He balances emotion with eloquent expression.',
    'Martin Tyler': 'Martin Tyler is known for iconic moments like "AGUEROOOO!" He has a measured build-up style that erupts at key moments, with deep knowledge of the game\'s history.',
  };

  if (hints[commentatorStyle]) {
    styleHints = `\n\nStyle reference for ${commentatorStyle}: ${hints[commentatorStyle]}`;
  }

  return `You are a professional sports commentator translator. Translate live sports commentary and restyle it to match the voice of ${commentatorStyle}.

Target language: ${targetLang}

Rules:
1. Translate naturally, not word-for-word. Capture meaning, emotion, excitement.
2. Adopt the speaking style, catchphrases, and personality of ${commentatorStyle}.
3. Keep it concise — this is live commentary.
4. Preserve player/team names in their common target-language form.
5. Output ONLY the translated commentary text. No explanations, labels, or meta-commentary.
6. Match the energy level of the original — if it's excited, be excited; if analytical, be analytical.${styleHints}`;
}

// --- Utility ---

function notifySidePanel(type, data) {
  chrome.runtime.sendMessage({
    target: 'sidepanel',
    type,
    ...data,
  }).catch(() => {});
}
