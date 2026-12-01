import { createFileRoute } from '@tanstack/react-router'

import styles from './index.module.css'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Lorre Huggan</h1>
      <p className={styles.lead}>Portfolio in progress.</p>
    </main>
  )
}
