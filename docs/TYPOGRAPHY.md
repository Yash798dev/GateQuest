# Typography

## Families

| Token | Family | Tailwind | Used for |
|---|---|---|---|
| `--font-heading` | Plus Jakarta Sans 400–800 | `font-display` | Headings, navigation, buttons, tabs, badges, form labels, statistics |
| `--font-body` | Inter 400–700 | `font-sans` (default) | Questions, options, explanations, paragraphs, tables, inputs |
| `--font-mono` | System monospace | `font-mono` | Code, IDs and answer keys only. No web font |

## Scale

Sizes are fluid `clamp()` values defined in `frontend/src/styles/globals.css` and exposed as Tailwind classes.

| Class | 360px | Top size | Use |
|---|---|---|---|
| `text-hero` | 36 | 64 at 1280 | Landing hero |
| `text-page` | 26 | 36 at 1280 | Page headings |
| `text-section` | 21 | 28 at 1280 | Section headings |
| `text-card` | 17 | 21 at 1280 | Card and dialog headings |
| `text-question` | 16 | 18 at 1280 | Question statements |
| `text-base` | 15 | 16 at 768 | Options, explanations |
| `text-sm` | 13 | 14 at 768 | Navigation, descriptions, tables |
| `text-xs` | 12 | 13 at 768 | Metadata, hints |
| `text-2xs` | 11 | 12 at 768 | Badges and micro labels. The smallest size allowed |

`text-lg`, `text-xl` and larger Tailwind defaults remain for numbers.

## Rules

- Use a class from the scale, not `text-[13px]`. The scientific calculator is the one exception, because it is a fixed-size widget.
- A new size name must also be added to `frontend/src/utils/cn.ts`. Otherwise `tailwind-merge` treats it as a colour and drops classes.
- Line height: questions 1.75, options 1.7, explanations 1.8.
- Weights: 400 reading, 500 questions, 600 buttons and labels, 700 headings and statistics, 800 hero and major emphasis.
- Long-form text goes in `.reading` (75ch measure; wide maths scrolls inside the block). `RichText` and `Markdown` already apply it.
- Inputs are 16px on phones so iOS does not zoom on focus.

## What the audit found (before this system)

- Three web fonts (Fraunces, Outfit, JetBrains Mono).
- About 600 hardcoded pixel sizes across 20 or so distinct values, many between 8px and 11px.
- Page headings styled differently from page to page.
- Explanation text at 13–14px, smaller than the question it explained.
