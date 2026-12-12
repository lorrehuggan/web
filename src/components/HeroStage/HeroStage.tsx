import type { ReactNode } from 'react'

import { HeadScene } from '../HeadScene/HeadScene'

import styles from './HeroStage.module.css'

/**
 * Split hero: the head scene is pinned in the right half of the viewport while
 * the left column scrolls past it. `copy` opens the left column at full
 * viewport height; `children` follow it. Below 56rem the layout stacks: copy,
 * then the scene, then the rest.
 */

export interface HeroStageProps {
  /** Left column opener (eyebrow, heading, CTAs). */
  readonly copy: ReactNode
  /** Further left-column content that scrolls past the pinned scene. */
  readonly children?: ReactNode
  /** Labels for the callouts around the head. */
  readonly callouts: readonly string[]
  /** Statements set on the head's paper cards. */
  readonly notes: readonly string[]
  /** Id of the heading inside `copy`, for the section's accessible name. */
  readonly labelledBy?: string
}

export function HeroStage({ copy, children, callouts, notes, labelledBy }: HeroStageProps) {
  return (
    <section className={styles.stage} aria-labelledby={labelledBy}>
      <div className={styles.copy}>{copy}</div>
      <div className={styles.aside}>
        <div className={styles.pin}>
          <HeadScene callouts={callouts} notes={notes} />
        </div>
      </div>
      {children ? <div className={styles.flow}>{children}</div> : null}
    </section>
  )
}
