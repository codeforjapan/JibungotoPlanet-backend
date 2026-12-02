import { marshall } from '@aws-sdk/util-dynamodb'

// DynamoDB での 1 件の大きさ（バイト）を、公開されている数え方で見積もる
// https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/CapacityUnitCalculations.html
const sizeOfValue = (attr: any): number => {
  if ('S' in attr) return Buffer.byteLength(attr.S, 'utf8')
  // 数値は、有効桁 2 桁ごとに 1 バイトと 1 バイト（多めに数える）
  if ('N' in attr) return Math.ceil(attr.N.replace(/[-.]/g, '').length / 2) + 1
  if ('BOOL' in attr || 'NULL' in attr) return 1
  if ('L' in attr) {
    return 3 + attr.L.reduce((n: number, v: any) => n + 1 + sizeOfValue(v), 0)
  }
  if ('M' in attr) {
    return (
      3 +
      Object.entries(attr.M).reduce(
        (n: number, [k, v]) =>
          n + 1 + Buffer.byteLength(k, 'utf8') + sizeOfValue(v),
        0
      )
    )
  }
  throw new Error('unknown attribute ' + JSON.stringify(attr))
}

export const itemSize = (item: any) =>
  Object.entries(
    marshall(item, { removeUndefinedValues: true }) as Record<string, any>
  ).reduce((n, [k, v]) => n + Buffer.byteLength(k, 'utf8') + sizeOfValue(v), 0)
