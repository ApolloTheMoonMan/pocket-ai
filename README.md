# Pocket AI

A private AI app for iPhone. It chats, writes, answers questions about photos and turns speech into text. The AI runs on the phone, and after setup it works with no connection.

## Put it on your iPhone

1. Push this folder to a GitHub repository. The included workflow publishes the app to GitHub Pages. (On a free GitHub plan, Pages needs the repository to be public. Your chats are never in it.)
2. Open `https://<your-username>.github.io/<repository>/` in Safari on the iPhone.
3. Tap Share, then **Add to Home Screen**.
4. Open Pocket AI from its icon and tap **Download the AI** (about 715 MB, so use Wi-Fi).
5. Tap the microphone once to download voice recognition (about 80 MB).

After that it works in airplane mode.

## What to know

- It needs iOS 26 or later.
- The AI is small. It is good at writing, summarizing and everyday questions, but it makes factual mistakes more often than large cloud AIs. It has no web access.
- Chats, photos and settings are stored only on the phone. Removing the app from the Home Screen erases them, so use **Settings > Export all chats** first.
- If iOS closes the app while the AI loads, choose the Light model (about 365 MB) in Settings.
- The Large model (about 1.75 GB) is smarter, but iOS may close the app if it runs out of memory.

## Work on it

`npm ci --ignore-scripts`, then `npm run dev`. The models are chosen in `src/models.js`.

Models: Qwen3.5 (Apache 2.0) and OpenAI Whisper, run with Transformers.js.
