import request from 'supertest'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import app from '../../lib/lambda/share-app'
import { optionIntensityRates } from '../../lib/lambda/actions/data'

// DynamoDB の代わりに、send を差し替えて使うテスト
const send = jest.spyOn(DynamoDBDocumentClient.prototype, 'send' as any)

afterEach(() => {
  send.mockReset()
})

describe('Test share GET without the database', () => {
  test('returns default actionIntensityRates for profiles saved without them', async () => {
    send.mockResolvedValue({
      Items: [{ shareId: 's', estimated: true, baselines: [] }]
    } as never)
    const res = await request(app).get('/shares/s')
    expect(res.statusCode).toBe(200)
    const rates = res.body.actionIntensityRates
    expect(rates).toHaveLength(optionIntensityRates.length)
    expect(rates.every((r: any) => r.value === 0)).toBe(true)
  })
})
