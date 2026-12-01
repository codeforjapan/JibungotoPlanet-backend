import { optionIntensityRates } from './data'

export const mergeActionIntensityRates = (orgRates: any, newRates: any) => {
  // actionIntensityRatesの展開
  return orgRates.map((item: any) => {
    let value = newRates?.find((air: any) => air.option === item.option)?.value
    if (value === null || value === undefined || isNaN(value)) {
      if (item.value === null || item.value === undefined) {
        value = 0 // 0で初期化
      } else {
        value = item.value
      }
    }
    return {
      option: item.option,
      value: Number(value),
      defaultValue: item.defaultValue,
      range: item.range
    }
  })
}

// 古いプロフィールには actionIntensityRates がないので、新規作成と同じ値で補う
// （フロントは配列があることを前提にしている）
// 一部の選択肢だけが欠けている場合は補わない（そろっているプロフィールの応答を変えないため）
export const withDefaultActionIntensityRates = (rates: any) => {
  return Array.isArray(rates) && rates.length > 0
    ? rates
    : mergeActionIntensityRates(optionIntensityRates, undefined)
}
