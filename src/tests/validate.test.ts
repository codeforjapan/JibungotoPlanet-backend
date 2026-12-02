import fs from 'fs'
import path from 'path'
import { validate } from '../../lib/lambda/actions/validate'
import { optionIntensityRates } from '../../lib/lambda/actions/data'
import { itemSize } from './item-size'

const ANSWER_KEYS = [
  'housingAnswer',
  'mobilityAnswer',
  'foodAnswer',
  'otherAnswer'
]

// DynamoDB を使わないテスト
describe('Test validate limits', () => {
  test('accepts values at the limits', () => {
    expect(
      validate({
        housingAnswer: {
          residentCount: 15,
          electricityMonthlyConsumption: 10000,
          gasMonthlyConsumption: 1000,
          keroseneMonthlyConsumption: 1000,
          keroseneMonthCount: 12
        },
        mobilityAnswer: {
          privateCarAnnualMileage: 100000,
          trainWeeklyTravelingTime: 168,
          airplaneAnnualTravelingTime: 8760
        }
      })
    ).toBe(true)
  })

  test.each([
    { housingAnswer: { residentCount: 16 } },
    { housingAnswer: { residentCount: 2.5 } },
    { housingAnswer: { electricityMonthlyConsumption: 10001 } },
    { housingAnswer: { gasMonthlyConsumption: 1001 } },
    { housingAnswer: { keroseneMonthlyConsumption: 1001 } },
    { housingAnswer: { keroseneMonthCount: 13 } },
    { mobilityAnswer: { privateCarAnnualMileage: 100001 } },
    { mobilityAnswer: { busWeeklyTravelingTime: 169 } },
    { mobilityAnswer: { ferryAnnualTravelingTime: 8761 } }
  ])('rejects values over the limits: %j', (body) => {
    expect(validate(body)).toBe(false)
  })

  test('accepts legacy answer keys, but limits their numbers', () => {
    expect(
      validate({
        mobilityAnswer: { trainAnnuallyTravelingTime: 10, privateCarType: 'x' }
      })
    ).toBe(true)
    expect(validate({ housingAnswer: { foo: 1e20 } })).toBe(false)
    expect(validate({ foodAnswer: { foo: { bar: 1 } } })).toBe(false)
  })

  test('limits action intensity rates to 0-1', () => {
    expect(
      validate({
        actionIntensityRates: [
          { option: 'zeh', value: 0.5, defaultValue: 1, range: [0, 1] },
          { option: 'ec', value: null }
        ]
      })
    ).toBe(true)
    expect(
      validate({ actionIntensityRates: [{ option: 'zeh', value: 2 }] })
    ).toBe(false)
    expect(
      validate({ actionIntensityRates: [{ option: 'zeh', value: Infinity }] })
    ).toBe(false)
  })

  test('rejects non-zero numbers too small for DynamoDB', () => {
    expect(
      validate({ housingAnswer: { electricityMonthlyConsumption: 1e-200 } })
    ).toBe(false)
    expect(validate.errors?.[0].instancePath).toBe(
      '/housingAnswer/electricityMonthlyConsumption'
    )
    expect(validate({ foodAnswer: { foo: 5e-324 } })).toBe(false)
    expect(
      validate({ actionIntensityRates: [{ option: 'zeh', value: 1e-7 }] })
    ).toBe(false)
    expect(
      validate({
        housingAnswer: { electricityMonthlyConsumption: 0, residentCount: 1 },
        mobilityAnswer: { trainWeeklyTravelingTime: 0.5 },
        actionIntensityRates: [{ option: 'zeh', value: 0 }]
      })
    ).toBe(true)
    expect(validate.errors).toBeNull()
  })

  test('checks only answers and rates for too small numbers', () => {
    expect(validate({ estimate: 1e-7 })).toBe(true)
    let deep: any = []
    for (let i = 0; i < 40000; i++) deep = [deep]
    expect(validate({ x: deep })).toBe(true)
  })

  test('limits additional_info to small flat values', () => {
    expect(
      validate({
        additional_info: { monitorId: 'abc123', enqId: null, ResponseID: 12 }
      })
    ).toBe(true)
    expect(validate({ additional_info: { x: { y: 1 } } })).toBe(false)
    expect(validate({ additional_info: { x: 1e20 } })).toBe(false)
    expect(validate({ additional_info: { x: 1e-200 } })).toBe(false)
    expect(validate({ additional_info: { x: 'a'.repeat(201) } })).toBe(false)
    expect(validate({ additional_info: 'x' })).toBe(false)
    const many: any = {}
    for (let i = 0; i < 21; i++) many['k' + i] = 1
    expect(validate({ additional_info: many })).toBe(false)
  })

  test.each(ANSWER_KEYS)(
    'limits item names, string lengths and item counts in %s',
    (answerKey) => {
      for (const key of ['constructor', '__proto__', '', 'k'.repeat(65)]) {
        expect(
          validate({ [answerKey]: JSON.parse(`{${JSON.stringify(key)}: 1}`) })
        ).toBe(false)
      }
      expect(
        validate({ [answerKey]: { ['k'.repeat(64)]: 'a'.repeat(200) } })
      ).toBe(true)
      expect(validate({ [answerKey]: { foo: 'a'.repeat(201) } })).toBe(false)
      const many: any = {}
      for (let i = 0; i < 101; i++) many['k' + i] = 1
      expect(validate({ [answerKey]: many })).toBe(false)
    }
  )

  test('limits additional_info item names', () => {
    for (const key of ['constructor', '__proto__', '', 'k'.repeat(65)]) {
      expect(
        validate({
          additional_info: JSON.parse(`{${JSON.stringify(key)}: "x"}`)
        })
      ).toBe(false)
    }
  })

  const emoji = (n: number) => '😀'.repeat(n)
  const bigAnswer = (count: number) => {
    const a: any = {}
    for (let i = 0; i < count; i++) a[emoji(60) + i] = emoji(200)
    return a
  }

  test.each(ANSWER_KEYS)('limits the size of %s in bytes', (answerKey) => {
    // 絵文字は 1 文字 4 バイト。文字数の上限を守っていても、バイト数の上限を超えるものは 400
    expect(validate({ [answerKey]: bigAnswer(50) })).toBe(true)
    expect(validate({ [answerKey]: bigAnswer(70) })).toBe(false)
    expect(validate.errors?.[0].keyword).toBe('maxBytes')
  })

  test('limits the size of additional_info in bytes', () => {
    expect(validate({ additional_info: bigAnswer(3) })).toBe(true)
    expect(validate({ additional_info: bigAnswer(5) })).toBe(false)
  })

  test('keeps the largest valid profile under the DynamoDB item limit', () => {
    // 4 つの回答と additional_info を、それぞれ上限ぎりぎりの絵文字で埋める（PUT を重ねた場合と同じ）
    const fill = (key: string, value: string) => {
      const a: any = {}
      for (let i = 0; ; i++) {
        const next = { ...a, ['😀'.repeat(60) + i]: value }
        if (!validate({ [key]: next })) return a
        Object.assign(a, next)
      }
    }
    const answers: any = {}
    for (const key of ANSWER_KEYS) answers[key] = fill(key, '😀'.repeat(200))
    const additionalInfo = fill('additional_info', '😀'.repeat(200))
    const readCsv = (file: string) =>
      fs
        .readFileSync(path.join(__dirname, '../../data', file), 'utf8')
        .trim()
        .split('\n')
        .slice(1)
        .map((line) => line.split(','))
    // 計算結果は多めに数える: footprint.csv の全行を baselines と estimations に、option.csv の全行を actions に入れる。
    // （DynamoDB の footprint・option テーブルの行数が CSV と同じことを前提にする。余裕は約 2 倍ある）
    const estimates = readCsv('footprint.csv').map(
      ([dirDomain, itemType, subdomain, value, unit]) => {
        const [domain, item, type] = `${dirDomain}_${itemType}`
          .replace(/^baseline_/, '')
          .split('_')
        return {
          domain,
          item,
          type,
          subdomain,
          value: Number(value) || 0,
          unit
        }
      }
    )
    const actions = readCsv('option.csv').map(([option, key, value]) => {
      const [domain, item, type] = key.split('_')
      return {
        option,
        domain,
        item,
        type,
        value: Number(value) || 0,
        subdomain: 'construction-maintenance',
        unit: 'kg-co2e'
      }
    })
    const profile = {
      id: '237220a7-0c0e-42ea-9879-243398f0222b',
      shareId: 'abcdefghij',
      estimated: true,
      gender: 'unknown',
      age: '70s-',
      region: 'okinawa',
      additional_info: additionalInfo,
      actionIntensityRates: optionIntensityRates.map((r) => ({
        ...r,
        value: 0.5
      })),
      ...answers,
      baselines: estimates,
      estimations: estimates,
      actions,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
    expect(itemSize(profile)).toBeLessThan(400 * 1024)
  })

  test('accepts null, empty and boundary additional_info', () => {
    expect(validate({ additional_info: null })).toBe(true)
    expect(validate({ additional_info: {} })).toBe(true)
    expect(
      validate({ additional_info: { a: 'a'.repeat(200), b: 1000000 } })
    ).toBe(true)
    expect(validate({ additional_info: { b: 1000001 } })).toBe(false)
    expect(validate({ additional_info: ['x'] })).toBe(false)
  })

  test('estimates item sizes as DynamoDB documents', () => {
    // 名前 1 バイト + Map 3 バイト
    expect(itemSize({ a: {} })).toBe(4)
    // 名前 1 + 文字列 3 バイト（あ）
    expect(itemSize({ a: 'あ' })).toBe(4)
    // 名前 1 + List 3 + 要素 (1 + 数値 2)
    expect(itemSize({ a: [12] })).toBe(7)
  })
})
