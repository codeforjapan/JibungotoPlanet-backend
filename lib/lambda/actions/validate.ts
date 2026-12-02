import Ajv, { ErrorObject } from 'ajv'

const ajv = new Ajv({ allowUnionTypes: true })

// 回答には、質問の変更で使わなくなった古い項目も保存されているので、schema にない項目も許す。
// ただし数値は、極端な値が DynamoDB に保存できずエラーになるのを防ぐため、範囲を限る
const legacyAnswer = {
  type: ['string', 'number', 'boolean'],
  minimum: -1000000,
  maximum: 1000000,
  maxLength: 200
}

// 項目名を限る。constructor は DynamoDB への変換（marshall）で例外になって 500 になり、
// __proto__ は黙って消える。長さと項目の数も限らないと、PUT を重ねて 1 件が DynamoDB の上限 400KB を超えうる
const propertyNames = {
  minLength: 1,
  maxLength: 64,
  not: { enum: ['constructor', '__proto__'] }
}
const MAX_ANSWER_PROPERTIES = 100

const schema = {
  type: 'object',
  properties: {
    gender: { type: 'string', pattern: '^male$|^female$|^unknown$' },
    age: {
      type: 'string',
      pattern: '^10s$|^20s$|^30s$|^40s$|^50s$|^60s$|^70s-$'
    },
    region: {
      type: 'string',
      pattern:
        '^hokkaido$|^tohoku$|^kanto$|^tokai$|^kinki$|^chugoku$|^sikoku$|^kyusyu$|^okinawa$'
    },

    // アンケートとの連携で使う ID（monitorId など）。中身を限らないと、
    // 極端な数値や深い入れ子、大きすぎる値が DynamoDB に保存できず 500 になるため、平らな小さい値だけにする
    // null は PUT で無視される。これまで受け付けていたので、引き続き受け付ける
    additional_info: {
      type: ['object', 'null'],
      propertyNames,
      maxProperties: 20,
      additionalProperties: {
        type: ['string', 'number', 'boolean', 'null'],
        maxLength: 200,
        minimum: -1000000,
        maximum: 1000000
      }
    },

    // 数値の回答には上限を設ける。
    // 上限がないと極端な値（1e20 など）から計算した値が DynamoDB に保存できず、プロフィールが壊れるため
    housingAnswer: {
      type: 'object',
      properties: {
        // 住居人数の選択肢は1〜15人
        residentCount: { type: 'integer', minimum: 1, maximum: 15 },
        electricityMonthlyConsumption: {
          type: 'number',
          minimum: 0,
          maximum: 10000
        },
        useGas: { type: 'boolean' },
        gasMonthlyConsumption: { type: 'number', minimum: 0, maximum: 1000 },
        useKerosene: { type: 'boolean' },
        keroseneMonthlyConsumption: {
          type: 'number',
          minimum: 0,
          maximum: 1000
        },
        keroseneMonthCount: { type: 'number', minimum: 0, maximum: 12 },

        housingSizeKey: {
          type: 'string',
          pattern:
            '^1-room$|^2-room$|^3-room$|^4-room$|^5-6-room$|^7-more-room$|^unknown$'
        },
        housingInsulationFirstKey: {
          type: 'string',
          pattern: '^no-insulation$|^2-level$|^3-level$|^4-level$|^unknown$'
        },
        electricityIntensityKey: {
          type: 'string',
          pattern:
            '^conventional$|^30-renewable$|^50-renewable$|^100-renewable$|^solar-panel$|^unknown$'
        },
        electricitySeasonFactorKey: {
          type: 'string',
          pattern:
            '^january$|^february$|^march$|^april$|^may$|^june$|^july$|^august$|^september$|^october$|^november$|^december$'
        },
        energyHeatIntensityKey: {
          type: 'string',
          pattern: '^urban-gas$|^lpg$|^unknown$'
        },
        gasSeasonFactorKey: {
          type: 'string',
          pattern:
            '^january$|^february$|^march$|^april$|^may$|^june$|^july$|^august$|^september$|^october$|^november$|^december$'
        },
        housingAmountByRegionFirstKey: {
          type: 'string',
          pattern: '^northeast$|^middle$|^southwest$|^unknown$'
        }
      },
      additionalProperties: legacyAnswer,
      propertyNames,
      maxProperties: MAX_ANSWER_PROPERTIES
    },

    mobilityAnswer: {
      type: 'object',
      properties: {
        carIntensityFactorFirstKey: {
          type: 'string',
          pattern: '^gasoline$|^light$|^hv$|^phv$|^ev$|^unknown$'
        },
        carChargingKey: {
          type: 'string',
          pattern:
            '^charge-almost-at-home$|^use-charging-spots-occasionally$|^use-charging-spots-sometimes$|^use-charging-spots-usually$|^unknown$'
        },
        carPassengersFirstKey: {
          type: 'string',
          pattern: '^1$|^1-2$|^2$|^2-3$|^3$|^3-4$|^4-more$|^unknown$'
        },
        mileageByAreaFirstKey: {
          type: 'string',
          pattern:
            '^major-city-or-metropolitan-area$|^city-150k-more$|^city-50k-150k$|^area-less-than-50k$|^unknown$'
        },

        hasPrivateCar: { type: 'boolean' },
        privateCarAnnualMileage: {
          type: 'number',
          minimum: 0,
          maximum: 100000
        },
        // 移動時間の上限は、1週間・1年間の時間数
        trainWeeklyTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 7
        },
        busWeeklyTravelingTime: { type: 'number', minimum: 0, maximum: 24 * 7 },
        motorbikeWeeklyTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 7
        },
        otherCarWeeklyTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 7
        },
        hasTravelingTime: { type: 'boolean' },
        otherCarAnnualTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 365
        },
        trainAnnualTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 365
        },
        busAnnualTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 365
        },
        motorbikeAnnualTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 365
        },
        airplaneAnnualTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 365
        },
        ferryAnnualTravelingTime: {
          type: 'number',
          minimum: 0,
          maximum: 24 * 365
        }
      },
      additionalProperties: legacyAnswer,
      propertyNames,
      maxProperties: MAX_ANSWER_PROPERTIES
    },

    foodAnswer: {
      type: 'object',
      properties: {
        foodIntakeFactorKey: {
          type: 'string',
          pattern:
            '^very-little$|^somewhat-little$|^moderate$|^somewhat-much$|^very-much$|^unknown$'
        },
        foodDirectWasteFactorKey: {
          type: 'string',
          pattern:
            '^seldom$|^1-per-week$|^2-3-per-week$|^4-7-per-week$|^8-more-per-week$|^unknown$'
        },
        foodLeftoverFactorKey: {
          type: 'string',
          pattern:
            '^seldom$|^1-per-week$|^2-3-per-week$|^4-7-per-week$|^8-more-per-week$|^unknown$'
        },
        dishBeefFactorKey: {
          type: 'string',
          pattern:
            '^everyday$|^4-5-per-week$|^2-3-per-week$|^1-per-week$|^2-3-per-month$|^1-less-per-month$|^never$|^unknown$'
        },
        dishPorkFactorKey: {
          type: 'string',
          pattern:
            '^everyday$|^4-5-per-week$|^2-3-per-week$|^1-per-week$|^2-3-per-month$|^1-less-per-month$|^never$|^unknown$'
        },
        dishChickenFactorKey: {
          type: 'string',
          pattern:
            '^everyday$|^4-5-per-week$|^2-3-per-week$|^1-per-week$|^2-3-per-month$|^1-less-per-month$|^never$|^unknown$'
        },

        dishSeafoodFactorKey: {
          type: 'string',
          pattern:
            '^everyday$|^4-5-per-week$|^2-3-per-week$|^1-per-week$|^2-3-per-month$|^1-less-per-month$|^never$|^unknown$'
        },
        dairyFoodFactorKey: {
          type: 'string',
          pattern:
            '^3-more-per-day$|^2-per-day$|^1-per-day$|^half-of-week$|^1-2-less-per-week$|^never$|^unknown$'
        },
        alcoholFactorKey: {
          type: 'string',
          pattern:
            '^everyday$|^4-5-per-week$|^2-3-per-week$|^1-per-week$|^2-3-less-per-month$|^never$|^unknown$'
        },
        softDrinkSnackFactorKey: {
          type: 'string',
          pattern: '^3k-less$|^3k-5k$|^5k-10k$|^10k-15k$|^15k-more$|^unknown$'
        },
        eatOutFactorKey: {
          type: 'string',
          pattern: '^5k-less$|^5k-10k$|^10k-20k$|^20k-50k$|^50k-more$|^unknown$'
        }
      },
      additionalProperties: legacyAnswer,
      propertyNames,
      maxProperties: MAX_ANSWER_PROPERTIES
    },

    otherAnswer: {
      type: 'object',
      properties: {
        dailyGoodsAmountKey: {
          type: 'string',
          pattern:
            '^5k-less$|^5k-10k$|^10k-20k$|^20k-30k$|^30k-more$|^unknown$|^average-per-capita$'
        },
        communicationAmountKey: {
          type: 'string',
          pattern:
            '^5k-less$|^5k-10k$|^10k-20k$|^20k-30k$|^30k-more$|^unknown$|^average-per-capita$'
        },
        applianceFurnitureAmountKey: {
          type: 'string',
          pattern:
            '^50k-less$|^50k-100k$|^100k-200k$|^200k-300k$|^$|^300k-400k$|^400k-more$|^unknown$|^average-per-capita$'
        },
        serviceFactorKey: {
          type: 'string',
          pattern: '^5k-less$|^5k-10k$|^10k-20k$|^20k-50k$|^50k-more$|^unknown$'
        },
        hobbyGoodsFactorKey: {
          type: 'string',
          pattern: '^5k-less$|^5k-10k$|^10k-20k$|^20k-50k$|^50k-more$|^unknown$'
        },
        clothesBeautyFactorKey: {
          type: 'string',
          pattern: '^5k-less$|^5k-10k$|^10k-20k$|^20k-50k$|^50k-more$|^unknown$'
        },
        leisureSportsFactorKey: {
          type: 'string',
          pattern: '^5k-less$|^5k-10k$|^10k-20k$|^20k-50k$|^50k-more$|^unknown$'
        },
        travelFactorKey: {
          type: 'string',
          pattern:
            '^10k-less$|^10k-30k$|^30k-50k$|^50k-100k$|^100k-200k$|^200k-more$|^unknown$'
        }
      },
      additionalProperties: legacyAnswer,
      propertyNames,
      maxProperties: MAX_ANSWER_PROPERTIES
    },

    // 実施率は0〜1
    actionIntensityRates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          value: { type: ['number', 'null'], minimum: 0, maximum: 1 }
        }
      }
    }
  },
  additionalProperties: true
}

const validateSchema = ajv.compile(schema)

// DynamoDB は絶対値が 1e-130 未満の数値を保存できない（計算した値も同じく小さくなる）。
// 回答としても意味のない値なので、0 以外で絶対値が 1e-6 未満の数値は受け付けない
const MIN_ABS_NUMBER = 1e-6
const ANSWER_KEYS = [
  'housingAnswer',
  'mobilityAnswer',
  'foodAnswer',
  'otherAnswer'
]

export const isTooSmallNumber = (value: unknown) =>
  typeof value === 'number' && value !== 0 && Math.abs(value) < MIN_ABS_NUMBER

// 保存される回答・additional_info・実施率だけを調べる。schema を通った後なので、入れ子は深くならない
const findTooSmallNumber = (data: any): string | null => {
  for (const answerKey of [...ANSWER_KEYS, 'additional_info']) {
    for (const [key, value] of Object.entries(data?.[answerKey] ?? {})) {
      if (isTooSmallNumber(value)) return `/${answerKey}/${key}`
    }
  }
  const rates = data?.actionIntensityRates
  if (Array.isArray(rates)) {
    for (const [index, rate] of rates.entries()) {
      if (isTooSmallNumber(rate?.value)) {
        return `/actionIntensityRates/${index}/value`
      }
    }
  }
  return null
}

// 回答 1 つ・additional_info の大きさ（UTF-8 の JSON のバイト数）の上限。文字数の上限だけでは、絵文字などの
// 多バイト文字で大きくなり、回答ごとに PUT を重ねると 1 件が DynamoDB の上限 400KB を超えて保存できなくなる。
// 回答 4 つで 240KB、計算結果などを足しても 400KB に収まる（JSON は DynamoDB での大きさより大きく数える）
const MAX_ANSWER_BYTES = 60 * 1024
const MAX_ADDITIONAL_INFO_BYTES = 4 * 1024

const findTooLarge = (data: any) => {
  for (const [key, limit] of [
    ...ANSWER_KEYS.map((k) => [k, MAX_ANSWER_BYTES] as const),
    ['additional_info', MAX_ADDITIONAL_INFO_BYTES] as const
  ]) {
    const value = data?.[key]
    if (
      value !== undefined &&
      value !== null &&
      Buffer.byteLength(JSON.stringify(value), 'utf8') > limit
    ) {
      return { instancePath: `/${key}`, limit }
    }
  }
  return null
}

const validate = Object.assign(
  (data: any) => {
    if (!validateSchema(data)) {
      validate.errors = validateSchema.errors
      return false
    }
    const instancePath = findTooSmallNumber(data)
    if (instancePath !== null) {
      validate.errors = [
        {
          instancePath,
          schemaPath: '#/minAbsNumber',
          keyword: 'minAbsNumber',
          params: { limit: MIN_ABS_NUMBER },
          message: `must be 0 or at least ${MIN_ABS_NUMBER} in absolute value`
        }
      ]
      return false
    }
    const tooLarge = findTooLarge(data)
    if (tooLarge !== null) {
      validate.errors = [
        {
          instancePath: tooLarge.instancePath,
          schemaPath: '#/maxBytes',
          keyword: 'maxBytes',
          params: { limit: tooLarge.limit },
          message: `must be at most ${tooLarge.limit} bytes as JSON`
        }
      ]
      return false
    }
    validate.errors = null
    return true
  },
  { errors: null as ErrorObject[] | null | undefined, schema }
)

export { validate }
