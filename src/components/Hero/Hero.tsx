import type { ReactNode } from 'react'

import { closing, hero, now, whatIWorkOn } from '#/content/site'
import type { Cta } from '#/content/types'

import { HeroStage } from '../HeroStage/HeroStage'

import styles from './Hero.module.css'

export function Hero() {
  return (
    <HeroStage
      labelledBy="hero-title"
      callouts={hero.scene.callouts}
      notes={hero.scene.notes}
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
    >
      <section className={styles.panel} aria-labelledby="now-title">
        <p className={styles.eyebrow}>Now</p>
        <h2 id="now-title" className={styles.heading}>
          {now.headline}
        </h2>
        <p className={styles.lead}>{now.body}</p>
        <div className={styles.actions}>
          <CtaLink cta={now.cta} variant="secondary" />
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="work-on-title">
        <h2 id="work-on-title" className={styles.heading}>
          {whatIWorkOn.headline}
        </h2>
        <p className={styles.lead}>{whatIWorkOn.intro}</p>
        <ol className={styles.features}>
          {whatIWorkOn.items.map((item, index) => (
            <li key={item.title} className={styles.feature}>
              <span className={styles.index}>{String(index + 1).padStart(3, '0')} /</span>
              <h3 className={styles.featureTitle}>{item.title}</h3>
              <p className={styles.featureBody}>{item.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.panel} aria-labelledby="closing-title">
        <h2 id="closing-title" className={styles.heading}>
          {closing.headline}
        </h2>
        <p className={styles.lead}>{closing.body}</p>
        <div className={styles.actions}>
          <CtaLink cta={closing.cta} variant="primary" />
        </div>
      </section>
    </HeroStage>
  )
}

function CtaLink({ cta, variant }: { cta: Cta; variant: 'primary' | 'secondary' }) {
  return (
    <a
      className={`${styles.button} ${styles[variant]}`}
      href={cta.href}
      {...(cta.external ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {cta.label}
    </a>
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
