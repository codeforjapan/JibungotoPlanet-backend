import request from 'supertest'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import app from '../../lib/lambda/profile-app'
import { optionIntensityRates } from '../../lib/lambda/actions/data'

// DynamoDB の代わりに、send を差し替えて使うテスト
const send = jest.spyOn(DynamoDBDocumentClient.prototype, 'send' as any)

afterEach(() => {
  send.mockReset()
})

// 34 個そろった保存済みの値（led だけ 1）
const completeRates = optionIntensityRates.map((r) => ({
  option: r.option,
  value: r.option === 'led' ? 1 : 0,
  defaultValue: r.defaultValue,
  range: r.range
}))

describe('Test profile GET and PUT without the database', () => {
  test('returns 404 for unknown profiles', async () => {
    send.mockResolvedValue({} as never)
    const resGet = await request(app).get('/profiles/unknown')
    expect(resGet.statusCode).toBe(404)
    const resPut = await request(app)
      .put('/profiles/unknown')
      .send({ estimate: true })
    expect(resPut.statusCode).toBe(404)
  })

  test.each([undefined, []])(
    'returns default actionIntensityRates when stored as %p',
    async (stored) => {
      send.mockResolvedValue({
        Item: { id: 'a', estimated: true, actionIntensityRates: stored }
      } as never)
      const res = await request(app).get('/profiles/a')
      expect(res.statusCode).toBe(200)
      const rates = res.body.actionIntensityRates
      expect(rates).toHaveLength(optionIntensityRates.length)
      expect(rates.every((r: any) => r.value === 0)).toBe(true)
    }
  )

  test.each([undefined, []])(
    'fills actionIntensityRates on PUT when stored as %p',
    async (stored) => {
      let saved: any
      send.mockImplementation((async (command: any) => {
        const name = command.constructor.name
        if (name === 'GetCommand') {
          return {
            Item: {
              id: 'a',
              shareId: 's',
              estimated: false,
              actionIntensityRates: stored
            }
          }
        }
        if (name === 'PutCommand') {
          saved = command.input.Item
          return {}
        }
        throw new Error('unexpected command ' + name)
      }) as any)

      const res = await request(app)
        .put('/profiles/a')
        .send({
          actionIntensityRates: [{ option: 'led', value: 1 }],
          estimate: false
        })
      expect(res.statusCode).toBe(200)
      const rates = res.body.data.actionIntensityRates
      expect(rates).toHaveLength(optionIntensityRates.length)
      expect(rates.find((r: any) => r.option === 'led').value).toBe(1)
      expect(rates.find((r: any) => r.option === 'zeh').value).toBe(0)
      expect(saved.actionIntensityRates).toEqual(rates)
    }
  )

  test('returns stored actionIntensityRates unchanged', async () => {
    send.mockResolvedValue({
      Item: { id: 'a', estimated: true, actionIntensityRates: completeRates }
    } as never)
    const res = await request(app).get('/profiles/a')
    expect(res.statusCode).toBe(200)
    expect(res.body.actionIntensityRates).toEqual(completeRates)
  })

  test('keeps stored actionIntensityRates that are not sent on PUT', async () => {
    let saved: any
    send.mockImplementation((async (command: any) => {
      const name = command.constructor.name
      if (name === 'GetCommand') {
        return {
          Item: {
            id: 'a',
            estimated: false,
            actionIntensityRates: completeRates
          }
        }
      }
      if (name === 'PutCommand') {
        saved = command.input.Item
        return {}
      }
      throw new Error('unexpected command ' + name)
    }) as any)

    const res = await request(app)
      .put('/profiles/a')
      .send({
        actionIntensityRates: [{ option: 'zeh', value: 1 }],
        estimate: false
      })
    expect(res.statusCode).toBe(200)
    expect(saved.actionIntensityRates).toEqual(
      completeRates.map((r) => (r.option === 'zeh' ? { ...r, value: 1 } : r))
    )
    expect(res.body.data.actionIntensityRates).toEqual(
      saved.actionIntensityRates
    )
  })

  test('returns stored answers when recalculation fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    const profile = {
      id: 'a',
      shareId: 's',
      estimated: false,
      housingAnswer: { residentCount: 2 }
    }
    send.mockImplementation((async (command: any) => {
      if (command.constructor.name === 'GetCommand') {
        return { Item: { ...profile } }
      }
      throw new Error('calculation failed')
    }) as any)

    const res = await request(app).get('/profiles/a')
    expect(res.statusCode).toBe(200)
    expect(res.body.housingAnswer).toEqual({ residentCount: 2 })
    expect(res.body.baselines).toEqual([])
    expect(res.body.estimations).toEqual([])
    expect(res.body.actions).toEqual([])
    // 再計算する経路でも、保存されていない actionIntensityRates を補って返す
    expect(res.body.actionIntensityRates).toHaveLength(
      optionIntensityRates.length
    )
    expect(error).toHaveBeenCalledWith(
      'ESTIMATE_FAILED id=a',
      expect.any(Error)
    )
    error.mockRestore()
  })

  test('returns stored estimates when saving the recalculation fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    const baselines = [{ domain: 'housing', item: 'rent', value: 1 }]
    let saved = false
    send.mockImplementation((async (command: any) => {
      const name = command.constructor.name
      if (name === 'GetCommand' && command.input.Key.id === 'a') {
        return {
          // 回答がないので、再計算は DB を読まずに成功する
          Item: { id: 'a', estimated: false, baselines }
        }
      }
      if (name === 'PutCommand') {
        saved = true
        // prd で起きていたように、NaN などで保存に失敗する
        throw new Error('Number NaN is not allowed')
      }
      return { Items: [] }
    }) as any)

    const res = await request(app).get('/profiles/a')
    expect(saved).toBe(true)
    expect(res.statusCode).toBe(200)
    expect(res.body.baselines).toEqual(baselines)
    expect(res.body.estimations).toEqual([])
    expect(res.body.actionIntensityRates).toHaveLength(
      optionIntensityRates.length
    )
    expect(error).toHaveBeenCalledWith(
      'ESTIMATE_FAILED id=a',
      expect.any(Error)
    )
    error.mockRestore()
  })
})
