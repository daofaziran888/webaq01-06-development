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
  // 同一版月报只生成一次审核任务：已有审核登记该登记编号时不重复送审
  const monthlyCode = String(monthlyRow['登记编号'] || '')
  if (monthlyCode && auditRows.some((row) => String(row['附注'] || '').includes(monthlyCode))) {
    return null
  }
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
    // 带上月报登记编号与版本，审核结论才能精确回写到这一版月报台账
    附注: `关联监测月报 ${monthlyRow['登记编号'] || ''}（${monthlyRow['统计月份']} ${monthlyRow['流域名称']} ${monthlyRow['生效版本'] || ''}）`,
  }
  saveRows('audit', [...auditRows, audit])
  return audit
}

// === 当期正式月报：只有审核通过的版本才能作为正式可交付结果 ===

/** 审核结论是否为「通过」（注意「不通过」也包含「通过」二字，要先排除） */
export function isApprovedConclusion(conclusion: string): boolean {
  const text = conclusion.trim()
  if (!text || text === '待审核') return false
  if (isRejectedConclusion(text)) return false
  return text.includes('通过') || text.includes('合格')
}

/** 审核结论是否为「驳回/不通过」 */
export function isRejectedConclusion(conclusion: string): boolean {
  const text = conclusion.trim()
  return text.includes('不通过') || text.includes('驳回')
}

export type MonthlyRevisionState = '已审定' | '未通过' | '候审中' | '编制中'

export type MonthlyRevision = {
  row: EntryRow
  version: string
  conclusion: string
  auditNo: string
  state: MonthlyRevisionState
}

export type OfficialMonthlyResult = {
  month: string
  basin: string
  deliverable: boolean
  /** 当期正式版（最新一版审核通过的月报），暂不可交付时为 undefined */
  row?: EntryRow
  auditNo?: string
  conclusion?: string
  auditDate?: string
  /** 暂不可交付时的具体原因 */
  reason?: string
  /** 可交付时的说明（含审核依据） */
  summary?: string
  revisions: MonthlyRevision[]
}

function revisionState(row: EntryRow): MonthlyRevisionState {
  const conclusion = String(row['审核结论'] || '')
  if (isApprovedConclusion(conclusion)) return '已审定'
  if (isRejectedConclusion(conclusion)) return '未通过'
  // 已送审（提交月报后状态为已确认）但台账上还没有审核结论：正在候审
  if (row.status === '已确认') return '候审中'
  return '编制中'
}

function describeRevisions(revisions: MonthlyRevision[], state: MonthlyRevisionState): string {
  return revisions
    .filter((rev) => rev.state === state)
    .map((rev) => rev.version || `#${rev.row.id}`)
    .join('、')
}

/**
 * 查询某流域某统计月份的当期正式月报。
 * 同一流域月份可以有多次修订，只有最新一版审核通过的月报可交付；
 * 候审中、未通过的修订版都不会混入正式下载。
 */
export function officialMonthlyReport(basin: string, month: string): OfficialMonthlyResult {
  const targetBasin = basin.trim()
  const targetMonth = month.trim()
  const rows = listRows('monthly').filter(
    (row) => String(row['流域名称'] || '').trim() === targetBasin && String(row['统计月份'] || '').trim() === targetMonth,
  )
  const revisions: MonthlyRevision[] = rows.map((row) => ({
    row,
    version: String(row['生效版本'] || ''),
    conclusion: String(row['审核结论'] || ''),
    auditNo: String(row['审核编号'] || ''),
    state: revisionState(row),
  }))
  const base = { month: targetMonth, basin: targetBasin, revisions }

  if (revisions.length === 0) {
    return { ...base, deliverable: false, reason: `暂不可交付：${targetMonth} ${targetBasin} 尚未登记监测月报` }
  }

  // 最新已审定版本：登记 id 最大的审核通过版本
  const approved = revisions.filter((rev) => rev.state === '已审定')
  const current = approved.sort((a, b) => Number(b.row.id) - Number(a.row.id))[0]
  if (current) {
    const pending = revisions.filter((rev) => rev.state === '候审中')
    const pendingNote = pending.length > 0 ? `；另有修订版 ${describeRevisions(revisions, '候审中')} 候审中，未计入正式下载` : ''
    return {
      ...base,
      deliverable: true,
      row: current.row,
      auditNo: current.auditNo,
      conclusion: current.conclusion,
      auditDate: String(current.row['审核日期'] || ''),
      summary:
        `当期正式月报：${current.row['登记编号']}（${current.version || '未标版本'}，达标率${current.row['达标率']}）` +
        `，审核依据：${current.auditNo || '未登记审核编号'} ${current.conclusion}${pendingNote}`,
    }
  }

  const rejected = revisions.filter((rev) => rev.state === '未通过')
  const pending = revisions.filter((rev) => rev.state === '候审中')
  const drafting = revisions.filter((rev) => rev.state === '编制中')
  const parts: string[] = []
  if (drafting.length > 0) parts.push(`${describeRevisions(revisions, '编制中')} 尚在编制中未送审`)
  if (pending.length > 0) parts.push(`${describeRevisions(revisions, '候审中')} 已送审正在候审`)
  if (rejected.length > 0) {
    const detail = rejected
      .map((rev) => `${rev.version || `#${rev.row.id}`}（${rev.conclusion}）`)
      .join('、')
    parts.push(`${detail} 审核未通过`)
  }
  return {
    ...base,
    deliverable: false,
    reason: `暂不可交付：${targetMonth} ${targetBasin} ${parts.join('，')}，没有审核通过的正式版本`,
  }
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

/** 当期正式月报 CSV：只有一行已审定版本，并带上审核编号与审核结论 */
export function buildOfficialMonthlyCsv(result: OfficialMonthlyResult): { filename: string; content: string } {
  if (!result.deliverable || !result.row) {
    throw new Error(result.reason || '暂不可交付')
  }
  const header = ['统计月份', '流域名称', '达标率', '登记编号', '负责人', '生效版本', '审核编号', '审核结论', '审核日期', '附注']
  const row = result.row
  const line = [
    row['统计月份'],
    row['流域名称'],
    row['达标率'],
    row['登记编号'],
    row['负责人'],
    row['生效版本'],
    result.auditNo ?? '',
    result.conclusion ?? '',
    result.auditDate ?? '',
    row['附注'],
  ]
  const content = `\uFEFF${[header, line].map((cells) => cells.map(csvCell).join(',')).join('\n')}`
  return { filename: `正式月报-${result.basin}-${result.month}.csv`, content }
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