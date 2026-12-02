import { validate } from '../../lib/lambda/actions/validate'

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

  test('limits key names, string lengths and item counts', () => {
    for (const key of ['constructor', '__proto__', '', 'k'.repeat(65)]) {
      expect(
        validate({ foodAnswer: JSON.parse(`{${JSON.stringify(key)}: 1}`) })
      ).toBe(false)
      expect(
        validate({
          additional_info: JSON.parse(`{${JSON.stringify(key)}: "x"}`)
        })
      ).toBe(false)
    }
    expect(
      validate({ foodAnswer: { ['k'.repeat(64)]: 'a'.repeat(200) } })
    ).toBe(true)
    expect(validate({ foodAnswer: { foo: 'a'.repeat(201) } })).toBe(false)
    const many: any = {}
    for (let i = 0; i < 101; i++) many['k' + i] = 1
    expect(validate({ otherAnswer: many })).toBe(false)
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
})
