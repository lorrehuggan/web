/**
 * Shapes for the site copy in `site.ts`.
 *
 * `href: null` means the copy doc has an open `[check]` for that link: render the
 * item without a link (or hide it) rather than inventing a target.
 */

/** Internal path or hash (`/`, `/#work`) or an absolute URL (`https://…`, `mailto:…`). */
export type Href = string

export interface Link {
  readonly label: string
  readonly href: Href
}

export interface Cta extends Link {
  /** True for targets that leave the site (open in a new tab, show an arrow, etc.). */
  readonly external?: boolean
}

export type SocialPlatform = 'github' | 'x' | 'linkedin'

export interface SocialLink extends Link {
  readonly platform: SocialPlatform
  /** Display form without the scheme, e.g. `github.com/lorrehuggan`. */
  readonly display: string
}

export interface Person {
  readonly name: string
  readonly email: string
  readonly socials: readonly SocialLink[]
}

export interface Hero {
  readonly eyebrow: string
  readonly headline: string
  readonly subcopy: string
  readonly primaryCta: Cta
  readonly secondaryCta: Cta
  /** Text drawn into the hero's 3D head. Decorative: hidden from assistive technology. */
  readonly scene: {
    /** Labels on the callout lines around the head, uppercased. At most eight are shown. */
    readonly callouts: readonly string[]
    /** Short statements set large on the head's paper cards. */
    readonly notes: readonly string[]
  }
}

export interface NowSection {
  readonly headline: string
  readonly body: string
  readonly cta: Cta
}

export interface ReceiptItem {
  readonly label: string
  /** What this line costs, in the receipt's `unit`. Omit for an open-ended line: it renders as `∞` and isn't counted. */
  readonly cost?: number
}

export interface ReceiptGroup {
  /** Group header ("Setup"); its total is the sum of its items' costs. */
  readonly label: string
  readonly items: readonly ReceiptItem[]
}

/**
 * The section revealed by the hero dive: headline and an odometer counter on
 * the left, an ASCII receipt that prints line by line on the right. The
 * counter climbs to the sum of every item's cost.
 */
export interface EstimateSection {
  readonly headline: string
  readonly body: string
  /** Mono caption under the counter. */
  readonly counterLabel: string
  /** Small chip next to the caption. */
  readonly chip: string
  readonly receipt: {
    readonly title: string
    /** Right-aligned next to the title. */
    readonly status: string
    /** Unit for group totals ("~8 min"), singular and plural. */
    readonly unit: { readonly one: string; readonly other: string }
    readonly groups: readonly ReceiptGroup[]
  }
}

export interface FeatureCard {
  readonly title: string
  readonly body: string
}

export interface FeaturesSection {
  readonly headline: string
  readonly intro: string
  /** Rendered in order; number labels (`001 /`) are derived from position. */
  readonly items: readonly FeatureCard[]
}

export interface RepoSection {
  readonly headline: string
  readonly body: string
  readonly link: Link
}

export interface ClosingSection {
  readonly headline: string
  readonly body: string
  readonly cta: Cta
}

export interface ProjectCard {
  readonly id: string
  readonly title: string
  /** Short meta shown in the year slot ("2026", "Coming soon", "Notes"). */
  readonly meta: string
  readonly description: string
  /** Alternative copy for layouts with more room. */
  readonly descriptionLong?: string
  /** `null` while the link is unconfirmed; render the card unlinked. */
  readonly href: Href | null
}

export interface ProjectsSection {
  readonly headline: string
  readonly intro: string
  readonly items: readonly ProjectCard[]
}

export interface ContactPage {
  readonly headline: string
  readonly body: string
  readonly email: Link
  readonly socials: readonly SocialLink[]
}

export interface Footer {
  readonly copyright: string
  readonly links: readonly SocialLink[]
}
