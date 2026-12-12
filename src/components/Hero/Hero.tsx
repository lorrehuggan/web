import type { ReactNode } from 'react'

import { hero } from '#/content/site'

import { HeroStage } from '../HeroStage/HeroStage'

import styles from './Hero.module.css'

export function Hero() {
  return (
    <HeroStage
      labelledBy="hero-title"
      phrase={hero.spiral}
      cue={hero.scrollCue}
      copy={
        <div className={styles.copy}>
          <div className={styles.body}>
            <p className={styles.eyebrow}>{hero.eyebrow}</p>
            <h1 id="hero-title" className={styles.title}>
              {keepHyphenatedWords(hero.headline)}
            </h1>
            <p className={styles.lead}>{hero.subcopy}</p>
            <div className={styles.actions}>
              <a className={`${styles.button} ${styles.primary}`} href={hero.primaryCta.href}>
                {hero.primaryCta.label}
                <span className={styles.badge} aria-hidden="true" />
              </a>
              <a className={`${styles.button} ${styles.secondary}`} href={hero.secondaryCta.href}>
                {hero.secondaryCta.label}
              </a>
            </div>
          </div>
        </div>
      }
    />
  )
}

/** Keeps hyphenated words like "local-first" on one line instead of breaking at the hyphen. */
function keepHyphenatedWords(text: string) {
  const nodes: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(/\S+-\S+/g)) {
    nodes.push(text.slice(last, match.index))
    nodes.push(
      <span key={match.index} className={styles.nowrap}>
        {match[0]}
      </span>,
    )
    last = match.index + match[0].length
  }
  nodes.push(text.slice(last))
  return nodes
}
