---
title: Documentation style guide
description: The voice, structure, and code-sample rules every alphaTab doc page follows.
unlisted: true
---

This is the reference every documentation page on this site follows. It applies to the introduction, all getting-started pages, guides, and tutorials. Reference pages under `reference/` are generated and exempt.

## Voice

Second person, present tense. Address the reader as *you*. Use imperatives for steps: *Install the package, import the module, call `render()`*. Keep sentences short — twelve to twenty words is the sweet spot. If a sentence runs longer, split it.

Cut hedging. Delete *just*, *simply*, *please*, *easily*, *basically*. Do not write *we recommend* — either recommend it or don't. Do not write *feel free to* — the reader already knows they are free.

alphaTab is an SDK. Use verbs that reflect ownership: *generate, instantiate, import, embed, wire up, integrate, render, load*. Avoid widget verbs: *drop in, plug in, add*. The reader is building something with alphaTab, not attaching it.

## Write like a human, not like AI

The AI tells that keep showing up in draft copy — remove them all:

- Empty transition sentences: *Let's dive into…, It's important to note that…, Now that we've covered…*
- Triads of adjectives that pad instead of describe: *fast, flexible, and reliable*, *modern, powerful, and intuitive*
- Pep-talk closers: *Happy coding!, You're all set!*
- Vague opener framings: *In today's fast-paced world…, More than ever before…*
- Prose that recaps content the reader already saw two paragraphs earlier

If a sentence tells the reader nothing they did not already know from the surrounding code or headings, delete it.

## Formatting

Bold is for genuine emphasis on a single term or a warning. It is not decoration. If a paragraph has three bolded phrases, remove all three and re-read — the paragraph usually stands without them.

Two uses of bold carry meaning: a UI element the reader has to find in a tool (**File > New Project**, the template **Empty Activity**), and a new term once, where it is defined, when it is not already a link or code. Bold is never a label: no bold lead-ins on list items, paragraphs or troubleshooting entries (`**Threads.**`, `**For**`, `**The view model.**`). Structure goes into headings, lists and sentences.

The same applies to `code` spans. Use them for identifiers, filenames, and literal syntax. Do not wrap ordinary nouns in backticks to make them look technical.

No filler headings. Every H2 and H3 introduces content the reader needs. Do not add an *Overview* that repeats the opening paragraph. Do not add a *Conclusion* that summarises what came above.

## Page shape

Every operational page opens with:

1. One sentence explaining what the page covers.
2. A copy-paste install or setup block.
3. A minimal runnable example.

Elaboration and edge cases come after those three. Concept content ("what alphaTab is") stays on the introduction page, not mixed into installation.

Installation and configuration use parallel pages: Web, .NET, and Kotlin each get their own. Tutorials, and feature pages that adopt it, use the site-wide platform switch instead. Put `<PlatformSwitch />` at the top of the page (`variant="runtime"` for Node.js / .NET / JVM content) and wrap platform-specific prose and code in `<Platform only="js">` (values `js`, `net`, `kotlin`, space-separated for several). Screenshots go into `<PlatformImage>`, and tabs that follow the same choice use `<Tabs groupId="platform">` with the values `js`, `net`, `kotlin`. The components come from `@site/src/components/Platform`. Headings are never inside a platform block: the table of contents lists every heading for every platform, so headings name the concept, not the platform. Other tabs are reserved for package managers (npm / pnpm / yarn) and other truly interchangeable choices.

## Feature pages {#feature-pages}

A page under `features/` shows a developer what alphaTab can do and how to build with it. Use this order: situation, demo, the recommended way, one complete snippet, options, limits, links.

- Name the reader's situation in the first sentence. If you cannot, the text does not belong on a feature page.
- Recommend: *Use X when …*, not only *X does …*.
- Show one task per snippet, in the way most readers need it. Add a demo if the neighbouring pages have one.
- Give a limit one sentence, and only if the reader will meet it.
- Leave out internals and measurements, unless the reader picks a value or a mode with them.
- Do not justify the design, and do not argue against workarounds. Say what works.
- Explain a topic on one page. Other pages link to it with one sentence.

> Before: *Since 1.10 every enabled player holds its own SoundFont copy; we measured 561 MB with four scores.*<br/>
> After: *Enable the player only for the score that plays. This keeps a page with many scores light.*

The complete contract of a member goes to its reference page (the JSDoc), a task across several features to a guide, and every change of behaviour or fixed bug to the release notes.

## Tutorial pages

A tutorial step teaches alphaTab concepts; the UI code around them is the vehicle. Every step follows the same order:

1. One sentence with the goal of the step, then a *You learn* list of the alphaTab concepts it teaches.
2. Concept sections in platform-neutral prose: what alphaTab does and why. Link [How alphaTab works](/docs/how-alphatab-works) and the [glossary](/docs/glossary) on the first use of a term.
3. Build sections with the code in `<Platform>` blocks.
4. `## Run it` with a `<PlatformImage>` of the expected result.
5. `<details><summary>If it does not work</summary>` with troubleshooting per platform.
6. Optionally `<details><summary>Under the hood</summary>` for detail an experienced reader wants and a beginner can skip.
7. `<details><summary>Complete files after this step</summary>` with every file of the step, per platform.
8. `## Go further` with links to the feature pages of the concepts.

Write for a developer who knows their platform's basics but has never used alphaTab and may not read music. Explain every alphaTab API on its first use: what it is and why the step uses it.

## Code samples

Every code sample must be paste-runnable. Include the imports at the top. Do not use `...` placeholders to hide setup. Do not write prose steps like *"first, create the API object as shown earlier"* — show the whole snippet again.

```js
// Good — runnable as-is
import * as alphaTab from '@coderline/alphatab';

const element = document.getElementById('alphaTab');
const api = new alphaTab.AlphaTabApi(element, { tex: true });
```

```js
// Bad — reader has to reconstruct the imports and the element
const api = new alphaTab.AlphaTabApi(element, {
    // ...settings
});
```

Never hard-code a package version in an install snippet. Write `\{{alphaTabVersion}}` or `\{{alphaSkiaVersion}}` in code blocks and inline code; the build replaces them with the versions the site is built for. For CDN URLs use the `@latest` tag.

## Canonical spellings

- `alphaTab` — lowercase *a*, capital *T*, always. Never *AlphaTab* in prose (only in class names like `AlphaTabApi`).
- `.NET` — not `.net`. Applies everywhere except inside package IDs that use lowercase.
- `music sheets` — two words.
- `SoundFont` — one word, capital *F*.
- `Web Worker` and `Audio Worklet` — two words each, both capitalised.
- `alphaTex` — one word, lowercase *a*, capital *T*.

## Cross-links

Link to canonical anchors with stable slugs. When the auto-generated slug is fragile, set it explicitly:

```md
## Configure the plugin {#configure-plugin}
```

Prefer relative links inside `docs/`: `[Configuration](configuration-web)` over the full URL. This keeps preview builds and local dev links working.

## Frontmatter

Every page has `title`, `description`, and `keywords` in the frontmatter. The `description` doubles as the summary line in `llms.txt`, so keep it to one factual sentence — no marketing, no adjectives.

```yaml
---
title: Installation (Web)
description: Install alphaTab in a web project via npm, a CDN, or a local copy, then render your first score.
keywords:
  - alphaTab
  - install
  - npm
  - CDN
  - web
  - browser
  - JavaScript
---
```

`keywords` must be a YAML array — either the block form shown above or the inline form `keywords: [alphaTab, install]`. A bare comma-separated string is rejected by Docusaurus.

## alphaTex terminology

alphaTex pages use one term per concept. Do not swap in synonyms.

- Use `metadata tag` for `\name`. Do not write `directive`, `command`, `keyword`, or `statement`.
- Use `property` for a `{ name arguments }` entry. Do not write `attribute`.
- Use `argument` for a value the writer supplies, `parameter` for the positional slot it fills, and `signature` for one accepted parameter list. A construct with more than one signature is `overloaded`.
- Scopes are `structural`, `score`, `staff`, `bar`, `beat`, and `note`. Every scope has an anchor on [`alphatex/syntax`](alphatex/syntax).
