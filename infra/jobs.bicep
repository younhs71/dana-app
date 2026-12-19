// 다나 주기 작업(Azure Container Apps Job, 예약 트리거) — 배치 러너 구성 지시문 v0.1, 안 A-2(직접형)
// - GitHub 일정(cron)·팀장 PC 러너 대신 dana-cae 안에서 돈다. 서버 앱(dana)을 깨우지 않고,
//   서버 이미지 그대로 `python -m dana.jobs <이름>`이 DB에 바로 붙어 내부 주소와 같은 함수를 부른다.
// - 관리 ID·환경 변수·비밀값은 서버와 같은 것(dana-api-id)을 쓴다 → DB 권한을 새로 주지 않는다.
// - 소비 요금제: 도는 동안만 활성 단가로 과금(유휴 요금 없음), 구독 무료량(vCPU 18만 초·36만 GiB초/월)을 서버와 함께 쓴다.
// - 일정은 UTC(Container Apps Job 예약 트리거 기준). 한국 시각 = UTC + 9
targetScope = 'resourceGroup'

param location string
param tags object
@description('다나 전용 Container Apps 환경 id(dana-cae)')
param environmentId string
@description('서버와 같은 이미지(ACR)')
param image string
param registryServer string
@description('서버 관리 ID(dana-api-id) 자원 id')
param identityId string
@secure()
@description('서버와 같은 Container Apps 비밀값 목록 { list: [ {name, value} ] }')
param secrets object
@description('서버와 같은 환경 변수(비밀값은 secretRef로만)')
param env array

@description('tick: 24시간 20분마다(하루 72번). 12/20 K-02: 밤(23:40~07:00)에 멈춰 늦은 약 보호자 알림이 빠지던 것을 고침')
param tickCron string = '*/20 * * * *'
@description('drugs: 한국 23:00 한 번 끝까지 + 01:00 이어 받기 한 번 = UTC 14·16시')
param drugsCron string = '0 14,16 * * *'

var registries = [ { server: registryServer, identity: identityId } ]
var size = { cpu: json('0.25'), memory: '0.5Gi' }

// 보호자 알림(S7·SC03·SC06·SC13) + 30일 지난 기록 파기. 한 번에 몇 초. 실패해도 20분 뒤 다음 실행이 잇는다
resource tick 'Microsoft.App/jobs@2024-03-01' = {
  name: 'dana-job-tick'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identityId}': {} } }
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: { cronExpression: tickCron, parallelism: 1, replicaCompletionCount: 1 }
      replicaTimeout: 120
      replicaRetryLimit: 0
      registries: registries
      secrets: secrets.list
    }
    template: {
      containers: [
        {
          name: 'tick'
          image: image
          command: [ 'python', '-m', 'dana.jobs', 'tick' ]
          resources: size
          env: env
        }
      ]
    }
  }
}

// 약 목록(식약처 공공데이터 3종) 밤 배치. 할 일이 끝나거나(22시간 주기) 원천 오류면 바로 끝난다.
// 쪽마다 커밋하므로 끊겨도 01시 실행이 받은 데부터 잇는다 → 재시도 0
resource drugs 'Microsoft.App/jobs@2024-03-01' = {
  name: 'dana-job-drugs'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identityId}': {} } }
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: { cronExpression: drugsCron, parallelism: 1, replicaCompletionCount: 1 }
      replicaTimeout: 3600
      replicaRetryLimit: 0
      registries: registries
      secrets: secrets.list
    }
    template: {
      containers: [
        {
          name: 'drugs'
          image: image
          command: [ 'python', '-m', 'dana.jobs', 'drugs' ]
          resources: size
          // 한 실행에서 되풀이할 한도(초). replicaTimeout(3600)보다 짧게
          env: concat(env, [ { name: 'DANA_JOB_DRUGS_LIMIT_S', value: '3000' } ])
        }
      ]
    }
  }
}

output tickJob string = tick.name
output drugsJob string = drugs.name
