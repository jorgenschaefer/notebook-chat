import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { INGESTION_TOPIC } from '@/lib/ingestion/ingestionQueue'

interface DeploymentConfig {
  git?: { deploymentEnabled?: boolean | Record<string, boolean> }
  functions?: Record<string, { experimentalTriggers?: { type: string; topic: string }[] }>
}

const deploymentConfig: DeploymentConfig = JSON.parse(readFileSync('vercel.json', 'utf8'))

const queueTriggers = Object.entries(deploymentConfig.functions ?? {}).flatMap(
  ([handler, { experimentalTriggers = [] }]) =>
    experimentalTriggers.map((trigger) => ({ handler, ...trigger })),
)

describe('the deployment configuration', () => {
  it('leaves no automatic deploy on any branch, which would ship a commit before its tests ran', () => {
    expect(deploymentConfig.git?.deploymentEnabled).toBe(false)
  })

  it('triggers every queue consumer on a route handler that answers POST', async () => {
    expect(queueTriggers.length).toBeGreaterThan(0)

    for (const { handler } of queueTriggers) {
      expect(handler).toMatch(/^app\/(.+\/)?route\.ts$/)

      const consumer = await import(join(process.cwd(), handler))

      expect(consumer.POST).toBeTypeOf('function')
    }
  })

  it('subscribes a consumer to the ingestion topic, without which a published source reaches nobody', () => {
    const consumer = queueTriggers.find((trigger) => trigger.topic === INGESTION_TOPIC)

    expect(consumer).toMatchObject({ type: 'queue/v2beta' })
  })
})
