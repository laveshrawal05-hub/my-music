# Reality Swap Studio — Alpha 0.1

A small installable PWA prototype for personal video compositing. It is designed to be tried in Android Chrome without Play Store installation.

## Open the app

After GitHub Pages has published this folder, open:

https://laveshrawal05-hub.github.io/my-music/reality-swap-studio/

In Chrome on Android, use the browser menu and choose **Install app** or **Add to Home screen**.

## First use

1. Open the app while connected to Wi-Fi.
2. Select a short video (start with 5–10 seconds).
3. Select a close-up face photograph or a transparent character-head PNG.
4. Confirm that you own the media or have permission to edit it.
5. Tap **Load face engine** and allow the model to download.
6. Tap **Preview**.
7. Choose a background preset or import a background photo. Background replacement downloads the small person-segmentation model when first requested.
8. Tap **Export edited video** and keep the app open until the download finishes.

## What this alpha does

- Loads a local video and image from the device.
- Uses MediaPipe Face Landmarker to find facial landmarks in the video.
- Uses those landmarks to position and rotate a user-selected image over the face.
- Offers a simple person-segmentation background replacement, colour presets and custom background images.
- Records the canvas and attempts to retain the original audio track.
- Does not upload the user's selected media to this repository or an app server.

## Important limitations

This is an **image-compositing prototype**, not a neural face identity-transfer system. It does not synthesize a new face, reconstruct unseen angles, or make a single frontal photo look natural during large head turns. For best results, use a frontal, closely cropped photo; a transparent PNG head gives cleaner edges.

The phone is asked to process one face at low preview resolution. Inference is throttled to reduce load. On a low-memory phone, segmentation and face tracking together may still be slow. Start with short clips and close other apps.

The browser exports whichever recording format it supports: MP4 when available, otherwise WebM. Android Chrome support can vary by version. Keep the app open during export.

The first model download needs internet. The app shell can be cached for offline opening, but MediaPipe's external runtime and model files may need to be downloaded before offline processing works.

## Privacy and responsible use

All selected footage and images are read locally in the browser. Use only people and media you own or have permission to edit. The preview and export carry an **EDITED MEDIA** label. Do not use the app to impersonate a person or mislead viewers about what happened.

## Technical references

- MediaPipe Face Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
- MediaPipe Image Segmenter: https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter
- Canvas captureStream: https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream
- MediaRecorder: https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder

The MediaPipe Tasks Vision runtime and models are loaded from their public CDN/model locations on first use.

## Phone test checklist

- [ ] App opens from its GitHub Pages URL in Chrome.
- [ ] Add to Home screen creates a Reality Swap Studio icon.
- [ ] A short local video appears in the preview.
- [ ] Face engine loads and tracks a front-facing face during playback.
- [ ] A permission-confirmed image follows the tracked face.
- [ ] A custom background plus person cut-out renders without freezing.
- [ ] Export downloads a playable file and includes source audio.

Report the phone model, Android version, Chrome version, selected clip length, and any on-screen error when testing fails.
