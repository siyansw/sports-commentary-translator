// Offscreen Document — audio capture + MediaRecorder chunking
// Captures tab audio, routes it back to speakers, and sends audio chunks
// to the background for Claude-based transcription + translation.

let mediaStream = null;
let audioContext = null;
let recorder = null;
let chunkInterval = null;
let isRecording = false;

// --- Message Handling ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== 'offscreen') return;

  switch (message.type) {
    case 'START_CAPTURE':
      startCapture(message.streamId);
      sendResponse({ success: true });
      break;

    case 'STOP_CAPTURE':
      stopCapture();
      sendResponse({ success: true });
      break;
  }
});

// --- Audio Capture ---

async function startCapture(streamId) {
  try {
    // Get the tab's audio stream
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
        },
      },
    });

    // Route audio back to speakers so the user can still hear the stream
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(mediaStream);
    source.connect(audioContext.destination);

    // Start recording audio chunks
    isRecording = true;
    recordNextChunk();

    chrome.runtime.sendMessage({
      target: 'background',
      type: 'OFFSCREEN_READY',
    });
  } catch (err) {
    console.error('Capture error:', err);
    chrome.runtime.sendMessage({
      target: 'background',
      type: 'OFFSCREEN_ERROR',
      text: 'Audio capture failed: ' + err.message,
    });
  }
}

// --- MediaRecorder Chunking ---
// Records in ~10 second segments. Each stop/start cycle produces a complete
// valid audio file that can be sent to Claude for transcription.

function recordNextChunk() {
  if (!isRecording || !mediaStream) return;

  const chunks = [];

  recorder = new MediaRecorder(mediaStream, {
    mimeType: 'audio/webm;codecs=opus',
  });

  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.onstop = async () => {
    if (chunks.length === 0) return;

    try {
      const blob = new Blob(chunks, { type: 'audio/webm' });

      // Skip very small chunks (likely silence)
      if (blob.size < 1000) return;

      // Convert to base64
      const base64 = await blobToBase64(blob);

      // Send to background for Claude transcription + translation
      chrome.runtime.sendMessage({
        target: 'background',
        type: 'AUDIO_CHUNK',
        data: base64,
        mimeType: 'audio/webm',
      });
    } catch (err) {
      console.error('Chunk processing error:', err);
    }

    // Start next chunk
    if (isRecording) {
      recordNextChunk();
    }
  };

  recorder.start();

  // Stop after 10 seconds to create a complete audio segment
  chunkInterval = setTimeout(() => {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
    }
  }, 10000);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      // reader.result is "data:audio/webm;base64,<data>"
      const base64 = reader.result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// --- Stop & Cleanup ---

function stopCapture() {
  isRecording = false;

  if (chunkInterval) {
    clearTimeout(chunkInterval);
    chunkInterval = null;
  }

  if (recorder && recorder.state === 'recording') {
    try {
      recorder.stop(); // triggers onstop → sends final chunk
    } catch (err) {
      // Ignore
    }
  }
  recorder = null;

  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }

  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
}
