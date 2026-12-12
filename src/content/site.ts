/**
 * Site copy, from "Portfolio Site Copy (2026-12-01)" (draft by Rowling, not yet approved).
 *
 * Open `[check]` items from the doc are encoded here rather than guessed:
 * - `notesUrl` gates the Notes nav item, feature card 004 and the Agent notes link.
 * - Project links with no confirmed URL are `href: null`.
 * Dropped slots (reel, testimonials, awards, newsletter, contact form, cards 5–11)
 * are intentionally absent.
 */
import type {
  ClosingSection,
  ContactPage,
  EstimateSection,
  FeatureCard,
  FeaturesSection,
  Footer,
  Hero,
  Link,
  NowSection,
  Person,
  ProjectsSection,
  RepoSection,
} from './types'

/**
 * `[check]` Public URL for the "Most agent failures are boring tooling failures" post.
 * Setting it turns on the Notes nav item, feature card 004 and the Agent notes link.
 */
export const notesUrl: string | null = null

/** Single long scroll for now. Switch these to `/projects` and `/contact` if they become routes. */
export const paths = {
  home: '/',
  work: '/#work',
  contact: '/#contact',
} as const

export const person: Person = {
  name: 'Lorre Huggan',
  email: 'lorreslime@gmail.com',
  socials: [
    {
      platform: 'github',
      label: 'GitHub',
      href: 'https://github.com/lorrehuggan',
      display: 'github.com/lorrehuggan',
    },
    { platform: 'x', label: 'X', href: 'https://x.com/lorrehuggan', display: 'x.com/lorrehuggan' },
    {
      platform: 'linkedin',
      label: 'LinkedIn',
      href: 'https://linkedin.com/in/lorrehuggan',
      display: 'linkedin.com/in/lorrehuggan',
    },
  ],
}

const xProfile = 'https://x.com/lorrehuggan'
const orreRepo = 'https://github.com/TheSlimeCompany/orre'

export const nav: readonly Link[] = [
  { label: 'Home', href: paths.home },
  { label: 'Projects', href: paths.work },
  ...(notesUrl ? [{ label: 'Notes', href: notesUrl }] : []),
  { label: 'Contact', href: paths.contact },
]

export const hero: Hero = {
  eyebrow: 'Founder of The Slime Company. London.',
  headline: 'I build local-first software.',
  subcopy:
    'I write Rust and TypeScript. Ex-designer and founder-engineer. I build AI-native software, and the tooling that makes AI agents dependable. Rust is my love language.',
  primaryCta: { label: 'See the work', href: paths.work },
  secondaryCta: { label: 'Get in touch', href: paths.contact },
  scene: {
    callouts: [
      'Rust',
      'TypeScript',
      'Local-first',
      'Agent tools',
      'MCP servers',
      'Open source',
      'Ex-designer',
      'London',
    ],
    notes: [
      'Your data stays on your machine.',
      'Most agent failures are boring tooling failures.',
      'Rust is my love language.',
      'No bank login, no telemetry.',
      'The boring parts that make agents usable.',
      'Local-first software.',
    ],
  },
}

export const now: NowSection = {
  headline: "I'm building Orre in public.",
  body: 'An open source, local-first personal finance app, with an MCP server built in. v0.1 coming soon.',
  cta: { label: 'Follow along on X', href: xProfile, external: true },
}

/**
 * Section revealed by the hero dive (counter + printing receipt).
 *
 * TODO(lorre): the minute figures are illustrative placeholders. Swap in numbers
 * from your own agent runs. Keep the total under 100: a three-digit counter
 * doesn't fit the left column at desktop widths. An item without `cost` prints as `∞`.
 */
export const estimate: EstimateSection = {
  headline: 'Most agent failures are boring tooling failures.',
  body: "The model is rarely the problem. The tools around it are. Here's where a task's time goes.",
  counterLabel: 'Minutes lost per agent task',
  chip: 'Every run',
  receipt: {
    title: 'Agent run',
    status: 'Not the model',
    unit: { one: 'min', other: 'min' },
    groups: [
      {
        label: 'Setup',
        items: [
          { label: "Can't find the repo root", cost: 8 },
          { label: 'Wrong Node on the path', cost: 5 },
          { label: 'Missing env var, silent fail', cost: 10 },
        ],
      },
      {
        label: 'Permissions',
        items: [
          { label: 'Waits on a permission prompt', cost: 6 },
          { label: "Can't write outside the repo", cost: 4 },
        ],
      },
      {
        label: 'Tools',
        items: [
          { label: 'MCP server times out', cost: 6 },
          { label: 'Tool returns 4 MB of JSON', cost: 5 },
          { label: "Error just says 'failed'", cost: 9 },
        ],
      },
      {
        label: 'Checks',
        items: [
          { label: 'Passes locally, fails in CI', cost: 12 },
          { label: "Lint config it can't see", cost: 4 },
        ],
      },
      {
        label: 'Every run',
        items: [{ label: 'Rewrites the part that worked' }],
      },
    ],
  },
}

const writingCard: FeatureCard = {
  title: 'Writing',
  body: 'I write about building with agents. The first note is "Most agent failures are boring tooling failures."',
}

export const whatIWorkOn: FeaturesSection = {
  headline: 'What I work on.',
  intro: 'Most of my time goes into Orre, and into agent tooling. Your data stays on your machine.',
  items: [
    {
      title: 'Local-first software',
      body: 'Orre keeps your data on your machine. No bank login, no telemetry.',
    },
    {
      title: 'Agent tooling',
      body: 'I build the boring parts that make agents usable. MCP servers, clear permissions, tools an agent can actually run.',
    },
    {
      title: 'Rust and TypeScript',
      body: 'I write both. Rust is my love language.',
    },
    ...(notesUrl ? [writingCard] : []),
  ],
}

/** Optional section (`[check]` 7): embed a file tree, link out, or drop. */
export const repo: RepoSection = {
  headline: 'This is the actual repo.',
  body: 'Orre is open source. The code lives at github.com/TheSlimeCompany/orre.',
  link: { label: 'github.com/TheSlimeCompany/orre', href: orreRepo },
}

export const closing: ClosingSection = {
  headline: 'Say hello.',
  body: 'Email me, or find me on X, GitHub and LinkedIn.',
  cta: { label: 'Get in touch', href: paths.contact },
}

export const projects: ProjectsSection = {
  headline: 'Work.',
  intro: "What I'm building now, and a few things around it.",
  items: [
    {
      id: 'orre',
      title: 'Orre',
      meta: 'Coming soon',
      description:
        'Open source, local-first personal finance. A desktop app with an MCP server built in. No bank login, no telemetry. v0.1 coming soon.',
      descriptionLong:
        'Open source, local-first personal finance, written in Rust. A built-in MCP server lets AI clients read your money at the access level you choose. No bank login, no telemetry. v0.1 coming soon.',
      href: orreRepo,
    },
    {
      id: 'slime-company',
      title: 'The Slime Company',
      meta: '2026',
      description: 'The software house I founded.',
      descriptionLong: 'The software house I founded, building intelligent modern software.',
      // [check] No public site confirmed. Option: https://linkedin.com/company/slime-company
      href: null,
    },
    {
      id: 'agent-notes',
      title: 'Agent notes',
      meta: 'Notes',
      description: 'Most agent failures are boring tooling failures.',
      href: notesUrl,
    },
    {
      id: 'rust-community',
      title: 'Rust community',
      meta: '2023',
      description: 'Rust Nation UK regular. Panelist at SurrealDB World 2023.',
      // [check] No single URL; may move to the landing intro instead.
      href: null,
    },
  ],
}

export const contact: ContactPage = {
  headline: 'Say hello.',
  body: 'Email me at the address below, or find me on X, GitHub and LinkedIn.',
  email: { label: person.email, href: `mailto:${person.email}` },
  socials: person.socials,
}

export const footer: Footer = {
  copyright: `© 2026 ${person.name}`,
  links: person.socials,
}
