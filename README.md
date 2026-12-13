<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/3a52d8c5-1e0a-4e46-918e-f7f60f8723a4

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Workspace additions

- **Maps:** Search places and optionally open them in Google Maps without a Maps API key. Current location is requested only when you press the location button; it is not saved or tracked.
- **Document notes:** Create editable study and project notes from an uploaded document, save them in this browser, and download them as Markdown. Creating notes sends the selected document to Gemini.
- **Keyboard shortcuts:** Press `?` to view shortcuts. `Ctrl/⌘ + Alt + N` starts a new chat, `Ctrl/⌘ + Alt + V` toggles Voice Companion, `Ctrl/⌘ + Alt + M` opens Maps, and `Ctrl/⌘ + Alt + L` opens Response Logs. Shortcuts are disabled while typing.
