// 다나 Azure 인프라 (아키텍처 정의서 나-2)
// - 새로 만드는 것: dana-cae(다나 전용 Container Apps 환경), dana(Container App), 관리 ID, dana DB, dana-web·dana-photos 컨테이너
// - 같이 쓰는 것(existing): PostgreSQL 서버, Storage 계정, Container Registry
// - 2026-12-05: 구앱 환경(daoncare-env)이 Express 환경이라 앱별 사용자 도메인이 안 돼(ExpressCustomDomainsNotSupported)
//   다나 전용 일반 환경 dana-cae(WorkloadProfiles 모드, Consumption 프로필만, 기본요금 없음)를 만들고 서버를 dana로 옮겼다.
//   남은 것(지우지 않음, 정리는 팀장 승인 뒤 수동): 예전 dana-api(구앱 환경, 옛 APK가 씀),
//   dana-env·dana-server(모드를 안 적어 Express로 만들어진 첫 시도)
// - 비용 목표: 서버 늘 1개(12/20, 월 약 $5 추정, 학생 크레딧 연 $100 안), 비공개 네트워크 없음.
//   로그 보관소 dana-logs(12/26 희성님 결정)는 재시작 이유(시스템 로그)만, 하루 한도로 월 무료 5GB 안에 묶는다
//   Key Vault(Standard)는 필드 암호화 KEK용(보안설계 S1). 키 작업 건수 과금이고 서버가 10분 캐시하므로 아주 적다
// - 비밀번호 없음: DB는 Entra 인증, 서버는 관리 ID. 비밀값은 이 파일·매개변수 파일에 두지 않는다
targetScope = 'resourceGroup'

@description('리전. 학생 구독 허용 리전 중 일본 동부. 바꿀 때는 이 값 하나')
param location string = 'japaneast'

@description('구앱 Container Apps 환경 이름(더는 쓰지 않음. CI가 넘기던 값이라 남겨 둠)')
#disable-next-line no-unused-params
param envName string = ''
@description('다나 전용 Container Apps 환경 이름(새로 만듦)')
param danaEnvName string = 'dana-cae'
@description('같이 쓰는 기존 자원 이름(구앱이 만든 것)')
param postgresName string
param storageName string
param registryName string

@description('API 컨테이너 이미지. 처음에는 공개 예제 이미지')
param apiImage string = 'mcr.microsoft.com/k8se/quickstart:latest'
@description('예제 이미지 80, 다나 서버 8000')
param apiTargetPort int = 80

@secure()
@description('CI가 화면 묶음을 등록할 때 쓰는 내부 비밀. 배포 때 GitHub Secret에서 넘긴다. 비우면 내부 주소가 꺼진다')
param internalSecret string = ''

@secure()
@description('푸시(FCM HTTP v1) 발송용 서비스 계정 JSON. GitHub Secret DANA_FCM_SERVICE_ACCOUNT에서 넘긴다. 비우면 푸시를 보내지 않는다')
param fcmServiceAccount string = ''

@secure()
@description('공공데이터포털 일반 인증키(식약처 약 목록 배치). GitHub Secret DANA_DATA_GO_KR_KEY에서 넘긴다. 비우면 약 목록 배치를 건너뛴다')
param dataGoKrKey string = ''

@description('붙일 사용자 도메인(Cloudflare DNS에 CNAME·TXT를 넣은 뒤). 비우면 기본 주소만. CI의 infra/domain.sh가 DNS를 보고 정한다')
param apiHostname string = ''
param webHostname string = ''
@description('도메인마다 무료 관리 인증서를 붙일지. 이름을 앱에 먼저 올린(Disabled) 다음 배포에서 true')
param bindApi bool = false
param bindWeb bool = false

@description('관리자 이름(dana-admin, D-A2). 비우면 관리자 웹이 꺼진다. CI의 infra/domain.sh가 인증서 · DNS를 보고 정한다')
param adminHostname string = ''
@secure()
@description('관리자 이름의 Cloudflare Origin CA 인증서(PFX, base64). CI가 GitHub Secrets의 PEM에서 만든다. 비밀값')
param adminCertPfx string = ''
@secure()
@description('위 PFX 암호(CI가 그때그때 만든 임의 값)')
param adminCertPassword string = ''
@description('Cloudflare Access 팀 도메인 · AUD 태그(서버의 JWT 재검증). GitHub Secrets에서 넘긴다')
@secure()
param cfAccessTeam string = ''
@secure()
param cfAccessAud string = ''
@secure()
@description('관리자 메일 명단(쉼표). GitHub Secret DANA_ADMIN_EMAILS. 서버는 해시만 남긴다')
param adminEmails string = ''

@description('IDN Google 계정 연결: Google ID 토큰을 받을 클라이언트 ID(공개 값, 쉼표로 여럿, 웹 클라이언트 ID 먼저). 비우면 계정 주소는 IDN0005(준비 전)')
param googleClientIds string = ''
@secure()
@description('IDN Google sub · 초대 주소를 HMAC할 서버 비밀 키. GitHub Secret DANA_IDENTITY_PEPPER에서 넘긴다. 한번 정하면 바꾸지 않는다(바꾸면 가입한 사람을 못 찾음). 비우면 IDN0005')
param identityPepper string = ''
@secure()
@description('카카오 로그인: 카카오 ID 토큰을 받을 네이티브 앱 키(쉼표로 여럿). GitHub Secret DANA_KAKAO_NATIVE_KEY에서 넘긴다. 비우면 카카오 가입은 IDN0005(준비 전)')
param kakaoAppKeys string = ''

@secure()
@description('운영자 메일(신고 · 답 · 묶음)을 보내고 받는 Gmail 주소. GitHub Secret RELEASE_MAIL_USER. 신고 글이 담기므로 받는 사람도 이 주소 하나뿐이다(출시 메일 명단을 쓰지 않는다). 비우면 메일을 보내지 않는다')
param mailUser string = ''
@secure()
@description('그 계정의 앱 비밀번호. GitHub Secret RELEASE_MAIL_APP_PASSWORD. 비우면 메일을 보내지 않는다')
param mailAppPassword string = ''

@description('앱 링크 확인용 APK 서명 인증서 SHA-256(공개값, 쉼표로 여럿). 비우면 assetlinks.json 없음')
param androidCertSha256 string = ''
@description('관리자 상태판 크레딧 잔액(수동, 형식 금액@YYYY-MM-DD). 비우면 상태판에 잔액 줄을 안 보인다')
param costCredit string = ''

@description('Key Vault 이름(전 세계에서 하나). 기본은 자원 그룹으로 만든 고정 이름')
param keyVaultName string = 'dana-kv-${uniqueString(resourceGroup().id)}'

var tags = { app: 'dana', env: 'family', costTarget: 'zero' }

// 다나 전용 일반 환경. Consumption 프로필만(사용한 만큼만, 0까지 줄면 0원). 로그는 Azure Monitor로 보내 아래 진단 설정이 고른 것만 보관한다
// 모드를 적지 않으면 Azure가 Express 환경으로 만든다(사용자 도메인 안 됨, 모드는 나중에 못 바꿈) → WorkloadProfiles를 명시
resource env 'Microsoft.App/managedEnvironments@2026-07-01' = {
  name: danaEnvName
  location: location
  tags: tags
  properties: {
    environmentMode: 'WorkloadProfiles'
    workloadProfiles: [ { name: 'Consumption', workloadProfileType: 'Consumption' } ]
    zoneRedundant: false
    appLogsConfiguration: { destination: 'azure-monitor' }
  }
}
// 로그 보관소(12/26): '왜 재시작했나 · 점검이 왜 실패했나'를 30일 남긴다.
// 앱이 찍는 글(ContainerAppConsoleLogs)은 오류 글에 입력값이 섞일 수 있어 보관하지 않는다
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'dana-logs'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    // 하루 0.1GB × 31일 = 3.1GB < 무료 5GB(결제 계정당 월). 넘으면 그날은 더 받지 않는다
    workspaceCapping: { dailyQuotaGb: json('0.1') }
  }
}
resource envLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: env
  name: 'dana-system-logs'
  properties: {
    workspaceId: logs.id
    logs: [ { category: 'ContainerAppSystemLogs', enabled: true } ]
  }
}
resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: postgresName
}
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: storageName
}
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: registryName
}
resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' existing = {
  parent: storage
  name: 'default'
}

// 앱마다 DB 하나. 이 DB 안의 권한은 infra/sql/dana-role.sql 로 준다(Bicep으로는 DB 안 권한을 줄 수 없음)
resource danaDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: 'dana'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

resource webContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'dana-web'
  properties: { publicAccess: 'None' }
}
resource photoContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'dana-photos'
  properties: { publicAccess: 'None' }
}
// 자체 배포 APK(자체배포 설계서 v4.1 D-1 B안): 비공개, 서버가 읽어 전송
resource apkContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'dana-apk'
  properties: { publicAccess: 'None' }
}

resource apiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'dana-api-id'
  location: location
  tags: tags
}

var acrPullRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
var blobContributorRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')

resource acrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, apiIdentity.id, 'acrpull')
  properties: { roleDefinitionId: acrPullRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}
// 관리자 상태판 Azure 비용: 리소스 그룹 한정 Cost Management Reader(읽기만, A1 결정 12/13)
var costReaderRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '72fafb9e-0641-4937-9268-a91bfd8191a3')
resource costReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, apiIdentity.id, 'costreader')
  properties: { roleDefinitionId: costReaderRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}
// Blob 권한은 다나 컨테이너(dana-web · dana-photos · dana-apk)에만(구앱 photos에는 주지 않는다)
resource webBlobRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: webContainer
  name: guid(webContainer.id, apiIdentity.id, 'blob')
  properties: { roleDefinitionId: blobContributorRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}
resource photoBlobRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: photoContainer
  name: guid(photoContainer.id, apiIdentity.id, 'blob')
  properties: { roleDefinitionId: blobContributorRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}
resource apkBlobRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: apkContainer
  name: guid(apkContainer.id, apiIdentity.id, 'blob')
  properties: { roleDefinitionId: blobContributorRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}

// 필드 암호화 KEK(보안설계서 5장). 키는 Key Vault 밖으로 나오지 않고 서버는 감싸기·풀기만 한다
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: keyVaultName
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: 'Enabled'
  }
}
resource kek 'Microsoft.KeyVault/vaults/keys@2023-07-01' = {
  parent: vault
  name: 'dana-kek'
  properties: { kty: 'RSA', keySize: 3072, keyOps: [ 'wrapKey', 'unwrapKey' ] }
}
// Key Vault Crypto Service Encryption User: 키 읽기·감싸기·풀기만
var kvCryptoUserRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'e147488a-f6f5-4113-8e2d-b22465e65bf6')
resource kekRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: kek
  name: guid(kek.id, apiIdentity.id, 'kek')
  properties: { roleDefinitionId: kvCryptoUserRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}

var useAcr = startsWith(apiImage, registry.properties.loginServer)
// 관리자 웹은 이름 · 인증서 · 팀 · AUD · 명단이 모두 있을 때만 켠다(하나라도 없으면 꺼짐 — 흉내 내지 않음)
var adminOn = !empty(adminHostname) && !empty(adminCertPfx) && !empty(cfAccessTeam) && !empty(cfAccessAud) && !empty(adminEmails)
var mailOn = !empty(mailUser) && !empty(mailAppPassword)
var secretList = concat(
  empty(internalSecret) ? [] : [ { name: 'internal-secret', value: internalSecret } ],
  empty(fcmServiceAccount) ? [] : [ { name: 'fcm-sa', value: fcmServiceAccount } ],
  empty(dataGoKrKey) ? [] : [ { name: 'data-go-kr-key', value: dataGoKrKey } ],
  empty(identityPepper) ? [] : [ { name: 'identity-pepper', value: identityPepper } ],
  empty(kakaoAppKeys) ? [] : [ { name: 'kakao-app-keys', value: kakaoAppKeys } ],
  mailOn ? [ { name: 'mail-user', value: mailUser }, { name: 'mail-app-password', value: mailAppPassword } ] : [],
  adminOn ? [ { name: 'cf-access-team', value: cfAccessTeam }, { name: 'cf-access-aud', value: cfAccessAud }, { name: 'admin-emails', value: adminEmails } ] : [])
var serverEnv = concat([
  { name: 'DANA_DB_HOST', value: postgres.properties.fullyQualifiedDomainName }
  { name: 'DANA_DB_NAME', value: 'dana' }
  { name: 'DANA_DB_USER', value: apiIdentity.name }
  { name: 'DANA_AZURE_CLIENT_ID', value: apiIdentity.properties.clientId }
  { name: 'DANA_BUNDLE_BLOB_ACCOUNT', value: storage.name }
  { name: 'DANA_BUNDLE_BLOB_CONTAINER', value: 'dana-web' }
  { name: 'DANA_APK_BLOB_CONTAINER', value: 'dana-apk' }
  // 판까지 고정한 키 id. 키를 바꾸면 이 값만 새 판으로(이전 판은 person_key.kek_version으로 풀린다)
  { name: 'DANA_KEYVAULT_KEY_ID', value: kek.properties.keyUriWithVersion }
  { name: 'DANA_COST_SCOPE', value: resourceGroup().id }
  { name: 'DANA_CORS_ORIGINS', value: empty(webHostname) ? 'https://localhost' : 'https://localhost,https://${webHostname}' }
], empty(internalSecret) ? [] : [ { name: 'DANA_INTERNAL_SECRET', secretRef: 'internal-secret' } ],
  empty(fcmServiceAccount) ? [] : [ { name: 'DANA_FCM_SERVICE_ACCOUNT', secretRef: 'fcm-sa' } ],
  empty(dataGoKrKey) ? [] : [ { name: 'DANA_DATA_GO_KR_KEY', secretRef: 'data-go-kr-key' } ],
  empty(androidCertSha256) ? [] : [ { name: 'DANA_ANDROID_CERT_SHA256', value: androidCertSha256 } ],
  empty(googleClientIds) ? [] : [ { name: 'DANA_GOOGLE_CLIENT_IDS', value: googleClientIds } ],
  empty(identityPepper) ? [] : [ { name: 'DANA_IDENTITY_PEPPER', secretRef: 'identity-pepper' } ],
  empty(kakaoAppKeys) ? [] : [ { name: 'DANA_KAKAO_APP_KEYS', secretRef: 'kakao-app-keys' } ],
  mailOn ? [
    { name: 'DANA_MAIL_USER', secretRef: 'mail-user' }
    { name: 'DANA_MAIL_TO', secretRef: 'mail-user' }
    { name: 'DANA_MAIL_APP_PASSWORD', secretRef: 'mail-app-password' }
  ] : [],
  empty(costCredit) ? [] : [ { name: 'DANA_COST_CREDIT', value: costCredit } ],
  adminOn ? [
    { name: 'DANA_ADMIN_HOST', value: adminHostname }
    { name: 'DANA_CF_ACCESS_TEAM', secretRef: 'cf-access-team' }
    { name: 'DANA_CF_ACCESS_AUD', secretRef: 'cf-access-aud' }
    { name: 'DANA_ADMIN_EMAILS', secretRef: 'admin-emails' }
  ] : [])

// 사용자 도메인(아키텍처 나-2.3). 인증서는 Container Apps 무료 관리 인증서(CNAME 확인)
// 순서: ① DNS(CNAME·asuid TXT) → ② 이름만 올리기(Disabled) → ③ 인증서 발급·SniEnabled. ②·③은 CI가 이어서 한다
var domains = filter([
  { name: apiHostname, bind: bindApi }
  { name: webHostname, bind: bindWeb }
], d => !empty(d.name))
var certDomains = filter(domains, d => d.bind)

resource certs 'Microsoft.App/managedEnvironments/managedCertificates@2024-03-01' = [for d in certDomains: {
  parent: env
  name: 'dana-${replace(d.name, '.', '-')}'
  location: location // 같이 쓰는 환경과 같은 리전(일본 동부)
  tags: tags
  properties: { subjectName: d.name, domainControlValidation: 'CNAME' }
}]

// 관리자 이름의 인증서: Cloudflare Origin CA(프록시 켬 + Full strict, D-A2 원칙 예외 승인 12/13). Azure 관리 인증서는 쓰지 않는다
resource adminCert 'Microsoft.App/managedEnvironments/certificates@2024-03-01' = if (adminOn) {
  parent: env
  name: 'dana-admin-origin'
  location: location
  tags: tags
  properties: { value: adminCertPfx, password: adminCertPassword }
}
var appDomains = [for d in domains: d.bind
  ? { name: d.name, bindingType: 'SniEnabled', certificateId: '${env.id}/managedCertificates/dana-${replace(d.name, '.', '-')}' }
  : { name: d.name, bindingType: 'Disabled' }]
var adminDomains = adminOn ? [ { name: adminHostname, bindingType: 'SniEnabled', certificateId: '${env.id}/certificates/dana-admin-origin' } ] : []

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'dana'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${apiIdentity.id}': {} }
  }
  properties: {
    environmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      ingress: {
        external: true
        targetPort: apiTargetPort
        transport: 'auto'
        allowInsecure: false
        // 관리 인증서는 이름을 앱에 올린 다음 배포에서 붙인다(처음은 Disabled로 이름만 등록)
        customDomains: concat(appDomains, adminDomains)
      }
      registries: useAcr ? [ { server: registry.properties.loginServer, identity: apiIdentity.id } ] : []
      secrets: secretList
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          env: serverEnv
          probes: [
            { type: 'Liveness', httpGet: { path: '/healthz', port: apiTargetPort }, periodSeconds: 30 }
          ]
        }
      ]
      // 12/20 희성님 B안: 늘 1개(콜드 스타트 없앰, 월 약 $5 추정·비용 모니터링). 가족 규모라 최대 1개
      // 되돌리기 = minReplicas 0
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [ acrPull, certs, adminCert ]
}

// 서버 멈춤 원인 보기(12/26 희성님 결정): 서버 관리 ID가 다나 앱 · DB 서버 · 로그 보관소의 숫자와 상태를 읽기만 한다
var monitorReaderRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '43d0d8ad-25c7-4714-9337-8ba259a9fe05')
resource apiMonitor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: api
  name: guid(api.id, apiIdentity.id, 'monitor')
  properties: { roleDefinitionId: monitorReaderRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}
resource dbMonitor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: postgres
  name: guid(postgres.id, apiIdentity.id, 'monitor')
  properties: { roleDefinitionId: monitorReaderRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}
resource logsMonitor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: logs
  name: guid(logs.id, apiIdentity.id, 'monitor')
  properties: { roleDefinitionId: monitorReaderRole, principalId: apiIdentity.properties.principalId, principalType: 'ServicePrincipal' }
}

// 주기 작업(tick·drugs) — Container Apps Job 예약 트리거(배치 러너 지시문 v0.1, 안 A-2). 다나 이미지일 때만
// (if 조건은 배포 시작 때 알 수 있어야 해서 registry 속성 대신 이름으로 본다)
module jobs 'jobs.bicep' = if (startsWith(toLower(apiImage), '${toLower(registryName)}.azurecr.io/')) {
  name: 'dana-jobs'
  params: {
    location: location
    tags: tags
    environmentId: env.id
    image: apiImage
    registryServer: registry.properties.loginServer
    identityId: apiIdentity.id
    secrets: { list: secretList }
    env: serverEnv
  }
  dependsOn: [ acrPull ]
}

output apiName string = api.name
output apiUrl string = 'https://${api.properties.configuration.ingress.fqdn}'
output apiIdentityName string = apiIdentity.name
output apiIdentityClientId string = apiIdentity.properties.clientId
