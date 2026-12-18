import { nav, now, paths, person } from '#/content/site'

import { LogoMark } from './LogoMark'

import styles from './SiteNav.module.css'

/** Floating ink pill: mark, mono links, and a marquee strip carrying the "now" line. */
export function SiteNav() {
  const ticker = `Now: ${now.headline} ${now.body}`

  return (
    <header className={styles.wrap}>
      <nav className={styles.pill} data-surface="ink" aria-label="Main">
        <div className={styles.row}>
          <a className={styles.mark} href={paths.home}>
            <LogoMark className={styles.logo} intro />
            <span className={styles.srOnly}>{person.name}, home</span>
          </a>
          <ul className={styles.links}>
            {nav.map((item) => (
              <li key={item.href}>
                <a className={styles.link} href={item.href}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.ticker}>
          <p className={styles.tickerTrack}>
            <span>{ticker}</span>
            <span aria-hidden="true">{ticker}</span>
          </p>
        </div>
      </nav>
    </header>
  )
}
