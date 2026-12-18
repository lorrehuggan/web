import type { ReactNode } from 'react'

import { PanelShader } from '../PanelShader/PanelShader'

import styles from './HeroStage.module.css'

/**
 * Split hero: a moving gradient panel is pinned in the right half of the viewport
 * while the left column scrolls past it. `copy` opens the left column at full
 * viewport height; `children` follow it. Below 56rem the layout stacks: copy,
 * then the panel, then the rest.
 */

export interface HeroStageProps {
  /** Left column opener (eyebrow, heading, CTAs). */
  readonly copy: ReactNode
  /** Further left-column content that scrolls past the pinned panel. */
  readonly children?: ReactNode
  /** Id of the heading inside `copy`, for the section's accessible name. */
  readonly labelledBy?: string
}

export function HeroStage({ copy, children, labelledBy }: HeroStageProps) {
  return (
    <section className={styles.stage} aria-labelledby={labelledBy}>
      <div className={styles.copy}>{copy}</div>
      <div className={styles.aside} aria-hidden="true">
        <div className={styles.pin}>
          <div className={styles.panel}>
            <PanelShader />
          </div>
        </div>
      </div>
      {children ? <div className={styles.flow}>{children}</div> : null}
    </section>
  )
}
