// All text on the landing page (U3.1), in one place so it can be edited without touching
// the markup. Only true claims: no numbers, testimonials, logos, or speed or accuracy
// promises for the AI.

export const NAV_COPY = {
  skipLink: "Skip to content",
  links: [
    { href: "/#features", label: "Features" },
    { href: "/#how-it-works", label: "How it works" },
  ],
  menuLabel: "Page sections",
  signIn: "Sign in",
  startDrawing: "Start drawing",
} as const;

export const HERO_COPY = {
  title: "Draw diagrams together, or describe one and let AI start it",
  subtitle:
    "A shared whiteboard for flowcharts and sketches. Edit with others in real time, or type a prompt and get a diagram you can change.",
  primary: "Start drawing",
  secondary: "Create free account",
  note: "No account needed to start. Sign in to save, share and use AI.",
  // TODO(copy): describe the real diagram once public/landing/hero.svg is supplied.
  imageAlt:
    "A flow diagram drawn in the app: labelled boxes connected by arrows, showing the steps of a process.",
} as const;

export type FeatureIcon = "tools" | "ai" | "collab" | "share" | "export" | "keyboard";

export const FEATURES_COPY = {
  title: "Features",
  intro: "Everything you need to sketch a diagram, alone or with your team.",
  chipLabel: "Example prompt:",
  items: [
    {
      icon: "tools",
      title: "Infinite canvas",
      text: "Pan and zoom freely. Rectangles, ellipses, diamonds, arrows, lines, free drawing, text and images.",
    },
    {
      icon: "ai",
      title: "AI text to diagram",
      text: "Describe a diagram in a sentence and get editable shapes and arrows. 15 prompts a day with an account.",
      chip: "create CI/CD flow diagram",
    },
    {
      icon: "collab",
      title: "Real-time collaboration",
      text: "Edit the same canvas together and see everyone's named cursor as they move.",
    },
    {
      icon: "share",
      title: "Share by link",
      text: "Create a link with Viewer or Editor access. Turn it off or reset it at any time.",
    },
    {
      icon: "export",
      title: "Export",
      text: "Save as PNG or SVG, copy as PNG, or keep the whole scene as a JSON file you can open again.",
    },
    {
      icon: "keyboard",
      title: "Keyboard shortcuts",
      text: "A single key for every tool, plus undo, redo, copy, paste, save and open.",
    },
  ] satisfies { icon: FeatureIcon; title: string; text: string; chip?: string }[],
} as const;

export const STEPS_COPY = {
  title: "How it works",
  steps: [
    {
      title: "Describe",
      text: "Type what you need and let AI draw a first version, or start from a blank canvas.",
    },
    {
      title: "Edit",
      text: "Move, resize and restyle shapes. Arrows stay attached to the shapes they connect.",
    },
    {
      title: "Share",
      text: "Send a link with Viewer or Editor access. Changes show up for everyone as they happen.",
    },
  ],
} as const;

export const COLLAB_COPY = {
  title: "See who is drawing",
  text: "Everyone on a canvas has a cursor with their name, so you always know who is working where.",
  // Illustration only (aria-hidden): example names on the animated cursors.
  cursorNames: ["Maya", "Jonas", "Priya"],
} as const;

export const CTA_COPY = {
  title: "Start a diagram now",
  text: "No sign-up needed. Guest drawings stay in this browser.",
  primary: "Start drawing",
  secondary: "Create free account",
} as const;

export const FOOTER_COPY = {
  navLabel: "Footer",
  links: [
    { href: "/draw", label: "Start drawing" },
    { href: "/signin", label: "Sign in" },
    { href: "/signup", label: "Sign up" },
    { href: "/privacy", label: "Privacy" },
  ],
} as const;
