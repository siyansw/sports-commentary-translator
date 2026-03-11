// Side Panel — settings, results display, stop control
// Capture is initiated from the popup; side panel shows results.

const $ = (sel) => document.querySelector(sel);

const elements = {
  apiKey: $('#apiKey'),
  groqKey: $('#groqKey'),
  sourceLang: $('#sourceLang'),
  targetLang: $('#targetLang'),
  commentatorStyle: $('#commentatorStyle'),
  startHint: $('#startHint'),
  stopBtn: $('#stopBtn'),
  status: $('#status'),
  transcription: $('#transcription'),
  translation: $('#translation'),
  transcriptionCount: $('#transcriptionCount'),
  translationCount: $('#translationCount'),
};

let isCapturing = false;
let transcriptionEntries = 0;
let translationEntries = 0;

// --- Settings Persistence ---

const SETTINGS_KEYS = ['apiKey', 'groqKey', 'sourceLang', 'targetLang', 'commentatorStyle'];

async function loadSettings() {
  const result = await chrome.storage.local.get(SETTINGS_KEYS);
  for (const key of SETTINGS_KEYS) {
    if (result[key] && elements[key]) {
      elements[key].value = result[key];
    }
  }
}

function saveSettings() {
  const settings = {};
  for (const key of SETTINGS_KEYS) {
    settings[key] = elements[key].value;
  }
  chrome.storage.local.set(settings);

  // Also update background if currently capturing
  if (isCapturing) {
    chrome.runtime.sendMessage({
      target: 'background',
      type: 'UPDATE_SETTINGS',
      settings,
    }).catch(() => {});
  }
}

for (const key of SETTINGS_KEYS) {
  elements[key].addEventListener('change', saveSettings);
  elements[key].addEventListener('input', saveSettings);
}

// --- UI Helpers ---

function setStatus(text, className) {
  elements.status.textContent = text;
  elements.status.className = `status ${className}`;
}

function addEntry(container, text, className = 'entry') {
  const div = document.createElement('div');
  div.className = className;

  const time = document.createElement('span');
  time.className = 'entry-time';
  time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const content = document.createElement('span');
  content.className = 'entry-text';
  content.textContent = text;

  div.appendChild(time);
  div.appendChild(content);

  const empty = container.querySelector('.empty-state');
  if (empty) empty.remove();

  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

function showEmptyStates() {
  elements.transcription.innerHTML = '<div class="empty-state">Transcription will appear here...</div>';
  elements.translation.innerHTML = '<div class="empty-state">Translation will appear here...</div>';
}

function clearOutput() {
  transcriptionEntries = 0;
  translationEntries = 0;
  elements.transcriptionCount.textContent = '0';
  elements.translationCount.textContent = '0';
  showEmptyStates();
}

function updateUI() {
  if (isCapturing) {
    elements.startHint.style.display = 'none';
    elements.stopBtn.style.display = 'block';
  } else {
    elements.startHint.style.display = 'block';
    elements.stopBtn.style.display = 'none';
  }
}

// --- Stop Control ---

async function stopCapture() {
  elements.stopBtn.disabled = true;

  try {
    await chrome.runtime.sendMessage({
      target: 'background',
      type: 'STOP_CAPTURE',
    });
  } catch (err) {
    // Ignore
  }

  isCapturing = false;
  updateUI();
  setStatus('Idle', 'status-idle');
  elements.stopBtn.disabled = false;
}

elements.stopBtn.addEventListener('click', stopCapture);

// --- Message Handling ---

chrome.runtime.onMessage.addListener((message) => {
  if (message.target !== 'sidepanel') return;

  switch (message.type) {
    case 'TRANSCRIPTION':
      addEntry(elements.transcription, message.text);
      transcriptionEntries++;
      elements.transcriptionCount.textContent = transcriptionEntries;
      break;

    case 'TRANSLATION':
      addEntry(elements.translation, message.text, 'entry translation-entry');
      translationEntries++;
      elements.translationCount.textContent = translationEntries;
      setStatus('Translating', 'status-translating');
      break;

    case 'STATUS':
      setStatus(message.text, message.className || 'status-capturing');
      if (message.text === 'Capturing') {
        isCapturing = true;
        updateUI();
        clearOutput();
        // Push current settings to background
        saveSettings();
      }
      break;

    case 'ERROR':
      setStatus(message.text, 'status-error');
      if (message.fatal) {
        isCapturing = false;
        updateUI();
      }
      break;

    case 'STOPPED':
      isCapturing = false;
      updateUI();
      setStatus('Idle', 'status-idle');
      break;
  }
});

// --- Init ---

loadSettings();
showEmptyStates();
updateUI();

// Check if already capturing (e.g., side panel reopened)
chrome.runtime.sendMessage({ target: 'background', type: 'GET_STATE' }).then((response) => {
  if (response && response.isCapturing) {
    isCapturing = true;
    updateUI();
    setStatus('Translating', 'status-translating');
  }
}).catch(() => {});
