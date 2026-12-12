import { createFileRoute } from '@tanstack/react-router'

import { Hero } from '#/components/Hero/Hero'
import { SiteNav } from '#/components/SiteNav/SiteNav'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <>
      <SiteNav />
      <main>
        <Hero />
      </main>
    </>
  )
}
