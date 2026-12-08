# SuperSub Web design

## Direction

Persian subtitle making should feel like an editing tool, not a settings dashboard. The distinctive element is the yellow Persian headline and selection marker; the rest of the interface is quiet and task-focused.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| Ink | `#101010` | Dark canvas |
| Charcoal | `#191919` | Editing surfaces |
| Raised graphite | `#222222` | Inputs and selected rows |
| Chalk | `#F4F4F0` | Main text and light-mode canvas |
| Signal yellow | `#F5ED03` | Main action, focus, active cue |
| Smoke | `#A3A39D` | Supporting copy |

Light mode reverses the canvas and text roles while retaining the yellow selection accent. Edges define editing areas; avoid decorating each control as a separate card.

## Type

- Vazirmatn is the interface and Persian subtitle face.
- Martian Mono is reserved for timecodes and numerical values.
- Sentence case Persian labels, right-aligned text, native Persian numerals for UI copy, ASCII numerals in exported SRT timestamps.

## Layout concepts

Mobile is the primary composition. The action stays at the bottom, above the device safe area.

```text
┌──────────────────────────────┐
│ SuperSub              GPU  ◐ │
│                              │
│  ویدیو را انتخاب کنید       │
│  [ local file picker ]       │
│  مدل‌ها                      │
└──────────────────────────────┘
     ↓ after selecting a file
┌──────────────────────────────┐
│ project title        models  │
│ ┌──────────────────────────┐ │
│ │         video            │ │
│ └──────────────────────────┘ │
│ transcript cue list          │
│ cue editor                   │
│                              │
│ [ SRT export ] [ Generate ]  │
└──────────────────────────────┘
```

Desktop keeps the same reading order but places the editor beside the preview. The cue list follows the preview; the focused cue editor stays adjacent. Model setup opens as a sheet on phones and a centered dialog on larger screens.

```text
┌────────────────────────────────────────┐
│ brand                       device mode│
│ ┌─────────────────────────┐ ┌────────┐ │
│ │ video preview           │ │ editor │ │
│ └─────────────────────────┘ │ fields │ │
│ caption list                └────────┘ │
│ timeline/cue navigation                 │
│                      SRT   Generate     │
└────────────────────────────────────────┘
```

## Principles

- Mobile first, one clear action at a time.
- Persian RTL is the default document direction. Timecodes and model names retain their own LTR direction.
- Video files remain ephemeral. Browser storage contains subtitles, settings and model weights only.
- GPU status describes the actual selected runtime. A detected WebGPU adapter does not imply that every model engine uses it.
- Give model downloads explicit sizes and progress. Never download weights at page load.
- Errors name the next useful action; loading and generation can be cancelled.
- Respect reduced motion, visible keyboard focus, touch-sized controls and safe-area insets.
