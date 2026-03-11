# Sports Commentary Translator

A Chrome extension that captures live sports commentary audio from any browser tab, transcribes it in real-time, and translates it in the style of famous commentators using AI.

## How It Works

1. **Capture** — Uses Chrome's Tab Capture API to grab audio from any tab (live streams, YouTube, etc.)
2. **Transcribe** — Sends audio chunks to Groq's Whisper API for fast speech-to-text
3. **Translate & Restyle** — Claude AI translates the transcription into your target language, rewritten in the voice of your chosen commentator

## Commentator Styles

Pick from built-in presets or type any commentator's name:

| Commentator | Style |
|---|---|
| **张路** (Zhang Lu) | Calm, analytical, tactical insights |
| **Peter Drury** | Poetic, dramatic, literary metaphors |
| **Ray Hudson** | Wild enthusiasm, creative hyperbole |
| **黄健翔** (Huang Jianxiang) | Passionate, emotional, explosive energy |
| **贺炜** (He Wei) | Poetic, philosophical, literary references |
| **Martin Tyler** | Measured build-up, iconic eruptions |

## Supported Languages

**Source:** English, Spanish, Portuguese, French, German, Italian, Japanese, Korean, Chinese, Arabic

**Target:** All of the above plus Hindi and Russian

## Setup

### Prerequisites

- A [Claude API key](https://console.anthropic.com/) from Anthropic
- A [Groq API key](https://console.groq.com/) (free tier available)

### Install

1. Clone this repo
2. Open `chrome://extensions` in Chrome
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select this folder
5. Click the extension icon and open the side panel
6. Enter your API keys in the settings

### Usage

1. Open any tab with sports audio (live stream, YouTube, etc.)
2. Click the extension icon in the toolbar — a popup appears showing the current tab
3. Click **Start Capturing** in the popup
4. The side panel shows live transcription and translated commentary
5. Click **Stop Translating** in the side panel when done

## Architecture

```
popup.html/js        — Initiates tab capture (requires extension icon click for permission)
    ↓ streamId
background.js        — Coordinates pipeline: manages state, calls Groq + Claude APIs
    ↓ audio stream
offscreen.html/js    — Captures tab audio via MediaRecorder, sends 10s chunks
    ↓ transcription + translation
sidepanel.html/js    — Displays settings, live transcription, and styled translation
```

Built with Chrome Extension Manifest V3.

## License

MIT
