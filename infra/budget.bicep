// 구독 예산 알림(팀장 12/5: 학생 구독 연 100달러 안에서). 구앱·다나 모두 같은 구독이라 구독 전체에 건다
// - 받는 사람은 구독 소유자 역할(메일 주소를 저장소에 두지 않는다)
// - 학생 구독(크레딧)은 다 쓰면 자원이 멈춘다 → 이 알림은 멈추기 전에 알아채는 안전장치
// - 배포: CI가 `az deployment sub create`로(권한·구독 종류 때문에 실패해도 서버 배포는 막지 않음)
targetScope = 'subscription'

@description('예산 시작일(달의 1일, 바꾸지 않는다)')
param startDate string = '2026-12-01'
@description('연 예산(USD)')
param yearlyAmount int = 100
@description('월 예산(USD). 연 100달러 ÷ 12')
param monthlyAmount int = 8

var roles = [ 'Owner' ]

resource yearly 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'dana-yearly'
  properties: {
    category: 'Cost'
    amount: yearlyAmount
    timeGrain: 'Annually'
    timePeriod: { startDate: startDate }
    notifications: {
      actual50: { enabled: true, operator: 'GreaterThan', threshold: 50, thresholdType: 'Actual', contactRoles: roles, contactEmails: [] }
      actual80: { enabled: true, operator: 'GreaterThan', threshold: 80, thresholdType: 'Actual', contactRoles: roles, contactEmails: [] }
      actual100: { enabled: true, operator: 'GreaterThan', threshold: 100, thresholdType: 'Actual', contactRoles: roles, contactEmails: [] }
    }
  }
}

resource monthly 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'dana-monthly'
  properties: {
    category: 'Cost'
    amount: monthlyAmount
    timeGrain: 'Monthly'
    timePeriod: { startDate: startDate }
    notifications: {
      forecast100: { enabled: true, operator: 'GreaterThan', threshold: 100, thresholdType: 'Forecasted', contactRoles: roles, contactEmails: [] }
      actual100: { enabled: true, operator: 'GreaterThan', threshold: 100, thresholdType: 'Actual', contactRoles: roles, contactEmails: [] }
    }
  }
}
