import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'monthly'
export const ENTITY = '监测月报'
export const NAME = '监测月报'
export const OPERATION_TERM = "提交月报"
export const FIELDS = ["统计月份", "流域名称", "达标率", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["统计月份", "流域名称", "达标率"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交月报": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// === 跨模块业务逻辑 ===

/** 获取月报流域关联的站点（消费者：monthly→station） */
export function getStationsForBasin(basinName: string): EntryRow[] {
  return listRows('station').filter((r) =>
    String(r['所属流域']).includes(basinName)
  )
}

/** 获取月报流域的所有水质记录（消费者：monthly→water） */
export function getWaterRecordsForBasin(basinName: string): EntryRow[] {
  const stations = getStationsForBasin(basinName)
  const stationCodes = stations.map((s) => String(s['站点编号']))
  return listRows('water').filter((r) =>
    stationCodes.some((code) => String(r['采样点位']).includes(code) || String(r['采样点位']).includes(basinName))
  )
}

/** 获取月报流域的超标报警汇总（消费者：monthly→alert） */
export function getAlertSummaryForBasin(basinName: string): { total: number; byProject: Record<string, number> } {
  const stations = getStationsForBasin(basinName)
  const stationCodes = stations.map((s) => String(s['站点编号']))
  const alertRows = listRows('alert')
  const related = alertRows.filter((a) =>
    stationCodes.some((code) =>
      String(a['监测项目']).includes(code) || String(a['附注'] || '').includes(code)
    )
  )
  const byProject: Record<string, number> = {}
  for (const a of related) {
    const proj = String(a['监测项目'] || '未知')
    byProject[proj] = (byProject[proj] || 0) + 1
  }
  return { total: related.length, byProject }
}

/** 月报确认后触发数据审核（写入者：monthly→audit） */
export function createAuditOnMonthlyConfirm(monthlyRow: EntryRow): EntryRow | null {
  if (monthlyRow.status !== '已确认') return null
  const auditRows = listRows('audit')
  const id = Math.max(0, ...auditRows.map((r) => Number(r.id) || 0)) + 1
  const audit: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: false,
    审核编号: `AUDIT-${String(id).padStart(4, '0')}`,
    审核结论: '待审核',
    审核日期: new Date().toISOString().slice(0, 10),
    登记编号: `AUDIT-${String(id).padStart(4, '0')}`,
    负责人: String(monthlyRow['负责人'] || '审核组'),
    生效版本: `v1.${id}`,
    附注: `关联监测月报 ${monthlyRow['统计月份']} ${monthlyRow['流域名称']}`,
  }
  saveRows('audit', [...auditRows, audit])
  return audit
}

/** 流域综合月报数据计算（消费者-转换者：monthly→water/alert 汇总） */
export function basinMonthlySummary(basinName: string, month: string) {
  const waterRecs = getWaterRecordsForBasin(basinName)
  const alertSummary = getAlertSummaryForBasin(basinName)
  const stations = getStationsForBasin(basinName)
  const confirmedWater = waterRecs.filter((r) => r.status === '已确认').length

  return {
    basinName,
    month,
    stations: stations.length,
    stationCodes: stations.map((s) => String(s['站点编号'])),
    totalWaterRecords: waterRecs.length,
    confirmedWaterRecords: confirmedWater,
    alertCount: alertSummary.total,
    alertByProject: alertSummary.byProject,
  }
}