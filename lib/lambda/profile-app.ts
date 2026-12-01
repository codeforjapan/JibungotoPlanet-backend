import { validate } from './actions/validate'
import { estimateMobility } from './actions/mobility'
import { estimateHousing } from './actions/housing'
import { estimateFood } from './actions/food'
import { estimateOther } from './actions/other'
import { calculateActions } from './actions/action'
import { optionIntensityRates } from './actions/data'

const { DynamoDBClient } = require('@aws-sdk/client-dynamodb')
const { DynamoDBDocumentClient, GetCommand, PutCommand } = require('@aws-sdk/lib-dynamodb')
const bodyParser = require('body-parser')
const { v4: uuid } = require('uuid')
const shortid = require('shortid')
import express from 'express'
import { defaultBody, errorHandler, notFound } from './express-handlers'

const FOOTPRINT_TABLE_NAME = process.env.FOOTPRINT_TABLE_NAME || ''
const PARAMETER_TABLE_NAME = process.env.PARAMETER_TABLE_NAME || ''
const PROFILE_TABLE_NAME = process.env.PROFILE_TABLE_NAME || ''
const OPTION_TABLE_NAME = process.env.OPTION_TABLE_NAME || ''
const MOCK = process.env.LOCALSTACK_HOSTNAME ? true : false

let dynamoParam = {}
let footprintTableName = FOOTPRINT_TABLE_NAME
let parameterTableName = PARAMETER_TABLE_NAME
let profileTableName = PROFILE_TABLE_NAME
let optionTableName = OPTION_TABLE_NAME

if (MOCK) {
  // for mock and localstack
  dynamoParam = {
    endpoint: `http://${process.env.LOCALSTACK_HOSTNAME}:4566`,
    region: 'ap-northeast-1',
    credentials: {
      accessKeyId: 'testUser',
      secretAccessKey: 'testAccessKey'
    }
  }
  footprintTableName = 'localJibungotoPlanetfootprint'
  parameterTableName = 'localJibungotoPlanetparameter'
  profileTableName = 'localJibungotoPlanetprofile'
  optionTableName = 'localJibungotoPlanetoption'
}

const client = new DynamoDBClient(dynamoParam)
const dynamodb = DynamoDBDocumentClient.from(client)

const path = '/profiles'

// declare a new express app
const app: express.Express = express()
app.use(bodyParser.json())
app.use(defaultBody)

// Enable CORS for all methods
app.use(function (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  res.header('Access-Control-Allow-Origin', '*')
  res.header('Access-Control-Allow-Headers', '*')
  next()
})

const toResponse = (profile: any, estimate: any) => {
  const common = {
    id: profile.id,
    shareId: profile.shareId,

    gender: profile.gender,
    age: profile.age,
    region: profile.region,
    additional_info: profile.additional_info,

    actionIntensityRates: profile.actionIntensityRates,
    mobilityAnswer: profile.mobilityAnswer,
    housingAnswer: profile.housingAnswer,
    foodAnswer: profile.foodAnswer,
    otherAnswer: profile.otherAnswer
  }

  return estimate
    ? {
        ...common,
        baselines: profile.baselines,
        estimations: profile.estimations,
        actions: profile.actions
      }
    : common
}

/*****************************************
 * HTTP Get method for get single object *
 *****************************************/

app.get(path + '/:id', async (req: express.Request, res: express.Response) => {
  try {
    const data = await dynamodb.send(new GetCommand({
      TableName: profileTableName,
      Key: { id: req.params.id }
    }))

    const profile = data.Item
    if (!profile) {
      res.statusCode = 404
      res.json({ error: 'Could not find item: ' + req.params.id })
      return
    }

    // 計算がされていない場合は遅延初期化
    if (!profile.estimated) {
      const stored = {
        estimated: profile.estimated,
        updatedAt: profile.updatedAt,
        baselines: profile.baselines,
        estimations: profile.estimations,
        actions: profile.actions
      }
      try {
        await updateProfile(dynamodb, profile)
        profile.estimated = true
        profile.updatedAt = new Date().toISOString()
        await dynamodb.send(new PutCommand({
          TableName: profileTableName,
          Item: profile
        }))
      } catch (err) {
        // 再計算や保存に失敗しても、保存済みの内容を返す
        // （500 を返すと、開くたびに同じ失敗を繰り返し、プロフィールを開けなくなるため）
        console.error(`ESTIMATE_FAILED id=${profile.id}`, err)
        Object.assign(profile, stored)
        // 一度も計算できていない場合でも、フロントが扱えるように空の配列を返す
        profile.baselines = profile.baselines || []
        profile.estimations = profile.estimations || []
        profile.actions = profile.actions || []
      }
    }

    res.json(toResponse(profile, true))
  } catch (err) {
    res.statusCode = 500
    res.json({ error: 'Could not load item: ' + err })
  }
})

const mergeActionIntensityRates = (orgRates: any, newRates: any) => {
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

const updateProfile = async (dynamodb: any, profile: any) => {
  profile.baselines = []
  profile.estimations = []

  if (profile.housingAnswer) {
    const { baselines, estimations } = await estimateHousing(
      dynamodb,
      profile.housingAnswer,
      profile.mobilityAnswer,
      footprintTableName,
      parameterTableName
    )
    profile.baselines = profile.baselines.concat(baselines)
    profile.estimations = profile.estimations.concat(estimations)
  }

  if (profile.mobilityAnswer) {
    const { baselines, estimations } = await estimateMobility(
      dynamodb,
      profile.housingAnswer,
      profile.mobilityAnswer,
      footprintTableName,
      parameterTableName
    )
    profile.baselines = profile.baselines.concat(baselines)
    profile.estimations = profile.estimations.concat(estimations)
  }

  if (profile.foodAnswer) {
    const { baselines, estimations } = await estimateFood(
      dynamodb,
      profile.foodAnswer,
      footprintTableName,
      parameterTableName
    )
    profile.baselines = profile.baselines.concat(baselines)
    profile.estimations = profile.estimations.concat(estimations)
  }

  if (profile.otherAnswer) {
    const { baselines, estimations } = await estimateOther(
      dynamodb,
      profile.housingAnswer,
      profile.otherAnswer,
      footprintTableName,
      parameterTableName
    )
    profile.baselines = profile.baselines.concat(baselines)
    profile.estimations = profile.estimations.concat(estimations)
  }

  profile.actions = await calculateActions(
    dynamodb,
    profile.baselines,
    profile.estimations,
    profile.housingAnswer,
    profile.mobilityAnswer,
    profile.foodAnswer,
    parameterTableName,
    optionTableName
  )
}

/************************************
 * HTTP put method for insert object *
 *************************************/

app.put(path + '/:id', async (req: express.Request, res: express.Response) => {
  const id = req.params.id
  const estimate = req.body.estimate
  const body: any = req.body

  if (validate(req.body)) {
    try {
      const data = await dynamodb.send(new GetCommand({
        TableName: profileTableName,
        Key: { id }
      }))
      const profile = data.Item
      if (!profile) {
        res.statusCode = 404
        res.json({ error: 'Could not find item: ' + id })
        return
      }

      if (body.mobilityAnswer) {
        profile.mobilityAnswer = body.mobilityAnswer
      }
      if (body.housingAnswer) {
        profile.housingAnswer = body.housingAnswer
      }
      if (body.foodAnswer) {
        profile.foodAnswer = body.foodAnswer
      }
      if (body.otherAnswer) {
        profile.otherAnswer = body.otherAnswer
      }
      if (body.gender) {
        profile.gender = body.gender
      }
      if (body.age) {
        profile.age = body.age
      }
      if (body.region) {
        profile.region = body.region
      }
      if (body.additional_info) {
        profile.additional_info = body.additional_info
      }

      // 2022-07 の公開前に作られたプロフィールには actionIntensityRates がないので、新規作成と同じ選択肢で補う
      profile.actionIntensityRates = mergeActionIntensityRates(
        profile.actionIntensityRates ?? optionIntensityRates,
        body.actionIntensityRates
      )
      profile.estimated = false

      if (estimate) {
        await updateProfile(dynamodb, profile)
        profile.updatedAt = new Date().toISOString()
        profile.estimated = true
      }

      await dynamodb.send(new PutCommand({
        TableName: profileTableName,
        Item: profile
      }))
      res.json({
        success: 'put call succeed!',
        url: req.url,
        data: toResponse(profile, estimate)
      })
    } catch (err) {
      res.statusCode = 500
      res.json({ error: 'Could not load items: ' + err })
    }
  } else {
    res.statusCode = 400
    res.json({ error: validate.errors })
  }
})

/************************************
 * HTTP post method for insert object *
 *************************************/

app.post(path, async (req: express.Request, res: express.Response) => {
  if (validate(req.body)) {
    try {
      const body: any = req.body
      const estimate = body.estimate

      const profile = {
        estimated: false,
        id: uuid(),
        shareId: shortid.generate(),
        mobilityAnswer: body.mobilityAnswer,
        housingAnswer: body.housingAnswer,
        foodAnswer: body.foodAnswer,
        otherAnswer: body.otherAnswer,
        gender: body.gender,
        age: body.age,
        region: body.region,
        additional_info: body.additional_info,

        baselines: [],
        estimations: [],
        actionIntensityRates: [],

        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }

      profile.actionIntensityRates = mergeActionIntensityRates(
        optionIntensityRates,
        body.actionIntensityRates
      )

      if (estimate) {
        await updateProfile(dynamodb, profile)
        profile.estimated = true
      }

      await dynamodb.send(new PutCommand({
        TableName: profileTableName,
        Item: profile
      }))
      res.json({
        success: 'post call succeed!',
        url: req.url,
        data: toResponse(profile, estimate)
      })
    } catch (err) {
      res.statusCode = 500
      res.json({ error: err, url: req.url, body: req.body })
    }
  } else {
    res.statusCode = 400
    res.json({ error: validate.errors })
  }
})

app.use(notFound)
app.use(errorHandler)

// Export the app object. When executing the application local this does nothing. However,
// to port it to AWS Lambda we will create a wrapper around that will load the app from
// this file
export default app

// データ修正スクリプト（data/fix-profile-answers.ts）から再計算に使う
export { updateProfile }
